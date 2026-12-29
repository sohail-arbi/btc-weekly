import { getBybitCoins, splitContract } from './bybitCoins.js';
import { DAILY_CAP, STEP_MS, fetchCandles } from './candleSources.js';
import { VWAP_ANCHORS, calculateEMASeries, computeAnchoredVwap, getVwapAnchorTimestamps, typicalRange } from './confluenceEngine.js';
import { RANGE_COINS } from './rangeCoins.js';
import { TREND_MAX_AGE, findConfluence, findLevelZones, findTrendBreak, zoneAtEntry } from './trendEngine.js';

const WORKERS = 40;
/** Enough for an EMA 200 that agrees with TradingView */
const BARS = 700;
const DAYS = 400;
const LEAST = 130;
/** Candles shown before the trend starts on the small chart */
const LEAD = 6;
const EMA_NAMES = { '1h': '1h EMA 200', '4h': '4h EMA 200', '1d': '1D EMA 200' };
const VWAP_NAMES = { week: 'Weekly VWAP', month: 'Monthly VWAP', quarter: 'Quarterly VWAP', year: 'Yearly VWAP' };

/** The shape the EMA × VWAP engine reads. Volume goes from dollars back to coins, which a VWAP needs. */
const toEngine = (b) => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c, vol: (b.v * 4) / (b.o + b.h + b.l + b.c) });

/** All Bybit coins, then the coins of the fixed list that Bybit does not have */
async function allCoins(now) {
  const bybit = await getBybitCoins(now);
  const have = new Set(bybit.map((c) => splitContract(c.base).name));
  return [...bybit.map((c) => ({ ...c, bybit: true })), ...RANGE_COINS.filter((c) => !have.has(c.base))];
}

function buildLevels(series, dailyCut, now) {
  const levels = [];
  for (const [tf, bars] of Object.entries(series)) {
    const ema = bars && calculateEMASeries(bars.map((b) => b.c), 200)?.at(-1);
    if (ema) levels.push({ kind: 'ema', name: EMA_NAMES[tf], price: ema });
  }
  const anchors = getVwapAnchorTimestamps(now);
  const h4 = series['4h'].map(toEngine);
  const d1 = series['1d']?.map(toEngine);
  for (const anchor of VWAP_ANCHORS) {
    // Without the start of the period the VWAP would be wrong
    if (dailyCut && anchors[anchor] < Math.min(series['1d'][0].t, series['4h'][0].t)) continue;
    const price = computeAnchoredVwap(anchors[anchor], h4, d1);
    if (price) levels.push({ kind: 'vwap', from: anchors[anchor], name: VWAP_NAMES[anchor], price });
  }
  return levels;
}

async function scanCoin(coin, now) {
  const [h1, h4] = await Promise.all(['1h', '4h'].map((tf) => fetchCandles(coin, tf, BARS, now, LEAST)));
  if (!h1 || !h4) return null;
  const setups = [];
  for (const [tf, { bars, source }] of [['1h', h1], ['4h', h4]]) {
    const finished = bars.filter((b) => b.t + STEP_MS[tf] <= now).length;
    const found = findTrendBreak(bars, TREND_MAX_AGE[tf], finished);
    if (found) setups.push({ tf, bars, source, found });
  }
  if (!setups.length) return [];

  const d1 = await fetchCandles(coin, '1d', DAYS, now, 2);
  const dailyCut = Boolean(d1) && d1.bars.length >= (DAILY_CAP[d1.source] ?? Infinity);
  const dayVolume = h1.bars.filter((b) => b.t >= now - 86400000).reduce((sum, b) => sum + b.v, 0);
  // Finished days only, like the EMA × VWAP page
  const normalDay = d1 && typicalRange(d1.bars.slice(0, -1).map(toEngine));
  return setups.map(({ tf, bars, source, found }) => {
    // A 1h setup is checked against 1h, 4h and 1D; a 4h setup against 4h and 1D
    const levels = buildLevels({ ...(tf === '1h' && { '1h': h1.bars }), '4h': h4.bars, '1d': d1?.bars }, dailyCut, now);
    const { pocHits, fibs, ema, vwap, score } = findConfluence(bars, found, levels);
    const from = Math.max(0, found.start - LEAD);
    const shown = bars.slice(from);
    const lo = Math.min(...shown.map((b) => b.l));
    const hi = Math.max(...shown.map((b) => b.h));
    // The EMA × VWAP page has no 1h levels. Zones outside the chart are too far away to matter.
    const levelZones = findLevelZones(levels.filter((l) => l.name !== EMA_NAMES['1h']), normalDay)
      .filter((z) => z.high >= lo && z.low <= hi)
      .map((z) => ({ ...z, atEntry: zoneAtEntry(z, found) }))
      .sort((a, b) => b.atEntry - a.atEntry || b.names.length - a.names.length);
    return {
      base: coin.base,
      former: coin.former ?? null,
      bybit: Boolean(coin.bybit),
      source,
      tf,
      dayVolume,
      side: found.side,
      stage: found.stage,
      price: bars[bars.length - 1].c,
      zone: found.zone,
      entry: found.entry,
      stop: found.stop,
      target: found.target,
      rr: found.rr,
      touches: found.touches,
      pocHits,
      fibs,
      ema,
      vwap,
      score,
      levelZones,
      brokeAt: bars[found.at].t + STEP_MS[tf],
      startIndex: found.start - from,
      breakIndex: found.at - from,
      blockIndex: found.block - from,
      startPrice: found.startPrice,
      slope: found.slope,
      bars: shown.map((b) => [b.o, b.h, b.l, b.c]),
    };
  });
}

export async function scanTrendBreaks() {
  const now = Date.now();
  const coins = await allCoins(now);
  const queue = [...coins];
  const items = [];
  const missing = [];
  const worker = async () => {
    while (queue.length) {
      const coin = queue.shift();
      const setups = await scanCoin(coin, now);
      if (setups) items.push(...setups);
      else missing.push(coin.base);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  if (missing.length === coins.length) throw new Error('No exchange answered');
  const atEntry = (i) => Number(Boolean(i.levelZones[0]?.atEntry));
  items.sort((a, b) => atEntry(b) - atEntry(a) || b.score - a.score || b.brokeAt - a.brokeAt || b.dayVolume - a.dayVolume);
  return { scannedAt: now, coins: coins.length - missing.length, missing, items };
}

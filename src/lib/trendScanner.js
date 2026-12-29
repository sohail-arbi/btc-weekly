import { STEP_MS, fetchCandles } from './candleSources.js';
import { VWAP_ANCHORS, calculateEMASeries, computeAnchoredVwap, getVwapAnchorTimestamps } from './confluenceEngine.js';
import { RANGE_COINS } from './rangeCoins.js';
import { TREND_MAX_AGE, findConfluence, findTrendBreak } from './trendEngine.js';

const WORKERS = 20;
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

function buildLevels(series, now) {
  const levels = [];
  for (const [tf, bars] of Object.entries(series)) {
    const ema = bars && calculateEMASeries(bars.map((b) => b.c), 200)?.at(-1);
    if (ema) levels.push({ kind: 'ema', name: EMA_NAMES[tf], price: ema });
  }
  const anchors = getVwapAnchorTimestamps(now);
  const h4 = series['4h'].map(toEngine);
  const d1 = series['1d']?.map(toEngine);
  for (const anchor of VWAP_ANCHORS) {
    const price = computeAnchoredVwap(anchors[anchor], h4, d1);
    if (price) levels.push({ kind: 'vwap', name: VWAP_NAMES[anchor], price });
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
  const dayVolume = h1.bars.filter((b) => b.t >= now - 86400000).reduce((sum, b) => sum + b.v, 0);
  return setups.map(({ tf, bars, source, found }) => {
    // A 1h setup is checked against 1h, 4h and 1D; a 4h setup against 4h and 1D
    const levels = buildLevels({ ...(tf === '1h' && { '1h': h1.bars }), '4h': h4.bars, '1d': d1?.bars }, now);
    const { pocHits, fibs, ema, vwap, score } = findConfluence(bars, found, levels);
    const from = Math.max(0, found.start - LEAD);
    return {
      base: coin.base,
      former: coin.former,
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
      brokeAt: bars[found.at].t + STEP_MS[tf],
      startIndex: found.start - from,
      breakIndex: found.at - from,
      blockIndex: found.block - from,
      startPrice: found.startPrice,
      slope: found.slope,
      bars: bars.slice(from).map((b) => [b.o, b.h, b.l, b.c]),
    };
  });
}

export async function scanTrendBreaks() {
  const now = Date.now();
  const queue = [...RANGE_COINS];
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
  if (missing.length === RANGE_COINS.length) throw new Error('No exchange answered');
  items.sort((a, b) => b.score - a.score || b.brokeAt - a.brokeAt || b.dayVolume - a.dayVolume);
  return { scannedAt: now, coins: RANGE_COINS.length - missing.length, missing, items };
}

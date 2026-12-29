import { getBybitCoins, splitContract } from './bybitCoins.js';
import { DAILY_CAP, STEP_MS, fetchCandles } from './candleSources.js';
import { VWAP_ANCHORS, calculateEMASeries, computeAnchoredVwap, getVwapAnchorTimestamps, typicalRange } from './confluenceEngine.js';
import { RANGE_COINS } from './rangeCoins.js';
import { MIN_LEVELS, TREND_MAX_AGE, findCleanMove, findExtras, findTrendBreak, hasCleanCandles, isCleanSetup, isStrongCandle, levelsAround } from './trendEngine.js';

const WORKERS = 40;
/** Candles judged for quality, up to the current one */
const QUALITY_BARS = 100;
/** Enough for an EMA 200 that agrees with TradingView */
const BARS = 700;
const DAYS = 700;
const LEAST = 130;
/** Candles shown before the trend starts on the small chart */
const LEAD = 6;
const VWAP_NAMES = { week: 'Weekly VWAP', month: 'Monthly VWAP', quarter: 'Quarterly VWAP', year: 'Yearly VWAP' };

/** The shape the EMA × VWAP engine reads. Volume goes from dollars back to coins, which a VWAP needs. */
const toEngine = (b) => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c, vol: (b.v * 4) / (b.o + b.h + b.l + b.c) });

/** Every Bybit coin, then the coins of the fixed list that Bybit does not have */
async function allCoins(now) {
  const bybit = await getBybitCoins(now);
  const have = new Set(bybit.map((c) => splitContract(c.base).name));
  return [...bybit.map((c) => ({ ...c, bybit: true })), ...RANGE_COINS.filter((c) => !have.has(c.base))];
}

/** The six levels that count: the 4h and 1D EMA 200 and the weekly to yearly VWAPs */
function buildLevels(h4, d1, dailyCut, now) {
  const levels = [];
  for (const [name, bars] of [['4h EMA 200', h4], ['1D EMA 200', d1]]) {
    const price = calculateEMASeries(bars.map((b) => b.c), 200)?.at(-1);
    if (price) levels.push({ name, price });
  }
  const anchors = getVwapAnchorTimestamps(now);
  const candles4h = h4.map(toEngine);
  const candles1d = d1.map(toEngine);
  for (const anchor of VWAP_ANCHORS) {
    // Without the start of the period the VWAP would be wrong
    if (dailyCut && anchors[anchor] < Math.min(d1[0].t, h4[0].t)) continue;
    const price = computeAnchoredVwap(anchors[anchor], candles4h, candles1d);
    if (price) levels.push({ name: VWAP_NAMES[anchor], price, from: anchors[anchor] });
  }
  return levels;
}

async function scanCoin(coin, now) {
  const [h1, h4] = await Promise.all(['1h', '4h'].map((tf) => fetchCandles(coin, tf, BARS, now, LEAST)));
  if (!h1 || !h4) return null;
  const setups = [];
  const moves = [];
  const dayVolume = coin.volume ?? h1.bars.filter((b) => b.t >= now - 86400000).reduce((sum, b) => sum + b.v, 0);
  /** What a card needs to draw the trendline, for both sections */
  const card = (tf, bars, source, found) => {
    const from = Math.max(0, found.start - LEAD);
    return {
      base: coin.base,
      former: coin.former ?? null,
      bybit: Boolean(coin.bybit),
      source,
      tf,
      dayVolume,
      side: found.side,
      price: bars[bars.length - 1].c,
      taps: found.taps.map((t) => t - from),
      strongBreak: isStrongCandle(bars[found.at], found.side),
      brokeAt: bars[found.at].t + STEP_MS[tf],
      startIndex: found.start - from,
      breakIndex: found.at - from,
      startPrice: found.startPrice,
      slope: found.slope,
      bars: bars.slice(from).map((b) => [b.o, b.h, b.l, b.c]),
    };
  };
  for (const [tf, { bars, source }] of [['1h', h1], ['4h', h4]]) {
    const finished = bars.filter((b) => b.t + STEP_MS[tf] <= now).length;
    const move = findCleanMove(bars, TREND_MAX_AGE[tf], finished);
    if (move) moves.push({ ...card(tf, bars, source, move), breakPrice: move.from });
    const found = findTrendBreak(bars, TREND_MAX_AGE[tf], finished);
    const chart = found && bars.slice(Math.max(0, found.start - LEAD)).slice(-QUALITY_BARS);
    if (found && hasCleanCandles(chart)) setups.push({ tf, bars, source, found });
  }
  if (!setups.length) return { setups: [], moves };

  const d1 = await fetchCandles(coin, '1d', DAYS, now, 2);
  // Finished days only, like the EMA × VWAP page. A coin without 20 of them cannot be judged.
  const normalDay = d1 && typicalRange(d1.bars.slice(0, -1).map(toEngine));
  if (!normalDay) return { setups: [], moves };
  const levels = buildLevels(h4.bars, d1.bars, d1.bars.length >= (DAILY_CAP[d1.source] ?? Infinity), now);
  const stackedSetups = setups.flatMap(({ tf, bars, source, found }) => {
    const stacked = levelsAround(levels, found, normalDay, bars[bars.length - 1].c);
    if (stacked.length < MIN_LEVELS) return [];
    const base = card(tf, bars, source, found);
    return [{
      ...base,
      stage: found.stage,
      clean: isCleanSetup(bars, found),
      zone: found.zone,
      entry: found.entry,
      stop: found.stop,
      target: found.target,
      rr: found.rr,
      ...findExtras(bars, found),
      levels: stacked.map(({ name, price }) => ({ name, price })),
      blockIndex: base.breakIndex - (found.at - found.block),
    }];
  });
  return { setups: stackedSetups, moves };
}

export async function scanTrendBreaks() {
  const now = Date.now();
  const coins = await allCoins(now);
  const queue = [...coins];
  const items = [];
  const moves = [];
  const missing = [];
  const worker = async () => {
    while (queue.length) {
      const coin = queue.shift();
      const got = await scanCoin(coin, now);
      if (!got) {
        missing.push(coin.base);
        continue;
      }
      items.push(...got.setups);
      moves.push(...got.moves);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  if (missing.length === coins.length) throw new Error('No exchange answered');
  items.sort((a, b) => b.levels.length - a.levels.length || b.brokeAt - a.brokeAt || b.dayVolume - a.dayVolume);
  moves.sort((a, b) => b.brokeAt - a.brokeAt || b.dayVolume - a.dayVolume);
  return { scannedAt: now, coins: coins.length - missing.length, missing, items, moves };
}

import { fetchCandles } from './candleSources.js';
import { RANGE_COINS } from './rangeCoins.js';
import { MAX_AGE, findBreak } from './rangeEngine.js';

const WORKERS = 20;
const BARS = 200;
const STEP_MS = { '15m': 900000, '1h': 3600000 };
/** Candles shown before the range on the small chart */
const LEAD = 8;

async function scanCoin(coin, tf, now) {
  const got = await fetchCandles(coin, tf, BARS, now);
  if (!got) return { ok: false, item: null };
  const { source, bars } = got;
  // Only finished candles decide a break; the running one just gives the current price
  const finished = bars.filter((b) => b.t + STEP_MS[tf] <= now);
  const found = findBreak(finished, MAX_AGE[tf]);
  if (!found) return { ok: true, item: null };
  const from = Math.max(0, found.at - found.range.length - LEAD);
  return {
    ok: true,
    item: {
      base: coin.base,
      former: coin.former,
      source,
      dayVolume: finished.filter((b) => b.t >= now - 86400000).reduce((sum, b) => sum + b.v, 0),
      tf,
      side: found.side,
      stage: found.stage,
      price: bars[bars.length - 1].c,
      top: found.range.top,
      bottom: found.range.bottom,
      extreme: found.extreme,
      length: found.range.length,
      topTouches: found.range.topTouches,
      bottomTouches: found.range.bottomTouches,
      volumeRatio: found.volumeRatio,
      // Moments when the candle closed, which is when it became known
      brokeAt: finished[found.at].t + STEP_MS[tf],
      stageAt: finished[found.stageAt].t + STEP_MS[tf],
      rangeFrom: found.at - found.range.length - from,
      breakIndex: found.at - from,
      bars: bars.slice(from).map((b) => [b.o, b.h, b.l, b.c]),
    },
  };
}

export async function scanRanges() {
  const now = Date.now();
  const queue = RANGE_COINS.flatMap((coin) => [[coin, '15m'], [coin, '1h']]);
  const items = [];
  const answered = new Set();
  const worker = async () => {
    while (queue.length) {
      const [coin, tf] = queue.shift();
      const { ok, item } = await scanCoin(coin, tf, now);
      if (ok) answered.add(coin.base);
      if (item) items.push(item);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  if (!answered.size) throw new Error('No exchange answered');
  items.sort((a, b) => b.brokeAt - a.brokeAt || b.dayVolume - a.dayVolume);
  const missing = RANGE_COINS.filter((c) => !answered.has(c.base)).map((c) => c.base);
  return { scannedAt: now, coins: answered.size, missing, items };
}

import { fetchTopCoins } from './coinUniverse.js';
import { GOOD_COINS } from './goodCoins.js';
import { MAX_AGE, findBreak } from './rangeEngine.js';

const HOSTS = ['https://data-api.binance.vision', 'https://api.binance.com'];
const COINS = 150;
const WORKERS = 20;
const BARS = 200;
const STEP_MS = { '15m': 900000, '1h': 3600000 };
/** Candles shown before the range on the small chart */
const LEAD = 8;

async function fetchBars(symbol, tf) {
  for (const host of HOSTS) {
    try {
      const res = await fetch(`${host}/api/v3/klines?symbol=${symbol}&interval=${tf}&limit=${BARS}`, {
        signal: AbortSignal.timeout(6000),
        cache: 'no-store',
      });
      if (!res.ok) continue;
      const rows = await res.json();
      return rows.map((k) => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[7] }));
    } catch {
      // Try the next host
    }
  }
  return null;
}

async function scanCoin(coin, tf, now) {
  const bars = await fetchBars(coin.symbol, tf);
  if (!bars?.length) return { ok: false, item: null };
  // Only finished candles decide a break; the running one just gives the current price
  const finished = bars.filter((b) => b.t + STEP_MS[tf] <= now);
  const found = findBreak(finished, MAX_AGE[tf]);
  if (!found) return { ok: true, item: null };
  const from = Math.max(0, found.at - found.range.length - LEAD);
  return {
    ok: true,
    item: {
      symbol: coin.symbol,
      base: coin.base,
      volumeRank: coin.volumeRank,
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
  // Established coins are always in; the rest of the places go to the most traded ones
  const good = new Set(GOOD_COINS);
  const ranked = await fetchTopCoins(1000);
  const coins = [...ranked.filter((c) => good.has(c.base)), ...ranked.filter((c) => !good.has(c.base))].slice(0, COINS);
  const now = Date.now();
  const queue = coins.flatMap((coin) => [[coin, '15m'], [coin, '1h']]);
  const items = [];
  const answered = new Set();
  const worker = async () => {
    while (queue.length) {
      const [coin, tf] = queue.shift();
      const { ok, item } = await scanCoin(coin, tf, now);
      if (ok) answered.add(coin.symbol);
      if (item) items.push(item);
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  if (!answered.size) throw new Error('Binance did not answer');
  items.sort((a, b) => b.brokeAt - a.brokeAt || a.volumeRank - b.volumeRank);
  return { scannedAt: now, coins: answered.size, items };
}

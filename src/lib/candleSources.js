/** Reads candles from several exchanges in one shape: oldest first, volume in dollars. */
export const STEP_MS = { '15m': 900000, '1h': 3600000, '4h': 14400000, '1d': 86400000 };
/** Exchange names for our timeframes, where they differ */
const NAMES = {
  okx: { '1h': '1H', '4h': '4H', '1d': '1Dutc' },
  kucoin: { '15m': '15min', '1h': '1hour', '4h': '4hour', '1d': '1day' },
  bitget: { '15m': '15min', '1d': '1Dutc' },
  bitgetPerp: { '1h': '1H', '4h': '4H', '1d': '1Dutc' },
};
const bar = (t, o, h, l, c, v) => ({ t: +t, o: +o, h: +h, l: +l, c: +c, v: +v });
const binance = (host) => ({
  url: (base, tf, n) => `${host}/api/v3/klines?symbol=${encodeURIComponent(base)}USDT&interval=${tf}&limit=${n}`,
  read: (d) => d.map((k) => bar(k[0], k[1], k[2], k[3], k[4], k[7])),
});

export const SOURCES = {
  binance: [binance('https://data-api.binance.vision'), binance('https://api.binance.com')],
  okx: [{
    url: (base, tf, n) => `https://www.okx.com/api/v5/market/candles?instId=${base}-USDT&bar=${NAMES.okx[tf] ?? tf}&limit=${n}`,
    read: (d) => d.data.map((k) => bar(k[0], k[1], k[2], k[3], k[4], k[7])),
  }],
  gate: [{
    url: (base, tf, n) => `https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${base}_USDT&interval=${tf}&limit=${n}`,
    read: (d) => d.map((k) => bar(k[0] * 1000, k[5], k[3], k[4], k[2], k[1])),
  }],
  gatePerp: [{
    url: (base, tf, n) => `https://api.gateio.ws/api/v4/futures/usdt/candlesticks?contract=${base}_USDT&interval=${tf}&limit=${n}`,
    read: (d) => d.map((k) => bar(k.t * 1000, k.o, k.h, k.l, k.c, k.sum)),
  }],
  bitgetPerp: [{
    url: (base, tf, n) =>
      `https://api.bitget.com/api/v2/mix/market/candles?symbol=${base}USDT&productType=USDT-FUTURES&granularity=${NAMES.bitgetPerp[tf] ?? tf}&limit=${n}`,
    read: (d) => d.data.map((k) => bar(k[0], k[1], k[2], k[3], k[4], k[6])),
  }],
  kucoin: [{
    url: (base, tf, n, now) =>
      `https://api.kucoin.com/api/v1/market/candles?symbol=${base}-USDT&type=${NAMES.kucoin[tf]}&startAt=${Math.floor((now - n * STEP_MS[tf]) / 1000)}&endAt=${Math.floor(now / 1000)}`,
    read: (d) => d.data.map((k) => bar(k[0] * 1000, k[1], k[3], k[4], k[2], k[6])),
  }],
  bitget: [{
    url: (base, tf, n) => `https://api.bitget.com/api/v2/spot/market/candles?symbol=${base}USDT&granularity=${NAMES.bitget[tf] ?? tf}&limit=${n}`,
    read: (d) => d.data.map((k) => bar(k[0], k[1], k[2], k[3], k[4], k[6])),
  }],
  whitebit: [{
    url: (base, tf, n) => `https://whitebit.com/api/v1/public/kline?market=${base}_USDT&interval=${tf}&limit=${n}`,
    read: (d) => d.result.map((k) => bar(k[0] * 1000, k[1], k[3], k[4], k[2], k[6])),
  }],
};

/** Daily candles some exchanges hold back: history that ends there is cut off, not new */
export const DAILY_CAP = { bitgetPerp: 90, okx: 300 };

const scaled = (bars, by) => (by === 1 ? bars : bars.map((b) => ({ ...b, o: b.o * by, h: b.h * by, l: b.l * by, c: b.c * by })));

/**
 * Tries each exchange in turn. Returns { source, bars } or null when none has enough candles.
 * A coin has `sources`, or `markets` when its symbol or contract size differs between exchanges.
 * With `least`, a shorter history is accepted once every exchange has been tried (new listings).
 */
export async function fetchCandles(coin, tf, count, now, least = Infinity) {
  let longest = null;
  for (const { source, symbol, scale } of coin.markets ?? coin.sources.map((source) => ({ source, symbol: coin.base, scale: 1 }))) {
    for (const { url, read } of SOURCES[source]) {
      try {
        const res = await fetch(url(symbol, tf, count, now), { signal: AbortSignal.timeout(6000), cache: 'no-store' });
        if (!res.ok) continue;
        const bars = scaled(read(await res.json()), scale).sort((a, b) => a.t - b.t);
        // An old last candle means the pair stopped trading there
        if (!bars.length || now - bars[bars.length - 1].t >= 4 * STEP_MS[tf]) continue;
        if (bars.length >= count / 2) return { source, bars };
        if (bars.length >= least && bars.length > (longest?.bars.length ?? 0)) longest = { source, bars };
      } catch {
        // Try the next one
      }
    }
  }
  return longest;
}

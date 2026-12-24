/** Reads candles from several exchanges in one shape: oldest first, volume in dollars. */
const STEP_MS = { '15m': 900000, '1h': 3600000 };
const bar = (t, o, h, l, c, v) => ({ t: +t, o: +o, h: +h, l: +l, c: +c, v: +v });
const binance = (host) => ({
  url: (base, tf, n) => `${host}/api/v3/klines?symbol=${encodeURIComponent(base)}USDT&interval=${tf}&limit=${n}`,
  read: (d) => d.map((k) => bar(k[0], k[1], k[2], k[3], k[4], k[7])),
});

export const SOURCES = {
  binance: [binance('https://data-api.binance.vision'), binance('https://api.binance.com')],
  okx: [{
    url: (base, tf, n) => `https://www.okx.com/api/v5/market/candles?instId=${base}-USDT&bar=${tf === '1h' ? '1H' : tf}&limit=${n}`,
    read: (d) => d.data.map((k) => bar(k[0], k[1], k[2], k[3], k[4], k[7])),
  }],
  gate: [{
    url: (base, tf, n) => `https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${base}_USDT&interval=${tf}&limit=${n}`,
    read: (d) => d.map((k) => bar(k[0] * 1000, k[5], k[3], k[4], k[2], k[1])),
  }],
  kucoin: [{
    url: (base, tf, n, now) =>
      `https://api.kucoin.com/api/v1/market/candles?symbol=${base}-USDT&type=${tf === '1h' ? '1hour' : '15min'}&startAt=${Math.floor((now - n * STEP_MS[tf]) / 1000)}&endAt=${Math.floor(now / 1000)}`,
    read: (d) => d.data.map((k) => bar(k[0] * 1000, k[1], k[3], k[4], k[2], k[6])),
  }],
  bitget: [{
    url: (base, tf, n) => `https://api.bitget.com/api/v2/spot/market/candles?symbol=${base}USDT&granularity=${tf === '1h' ? '1h' : '15min'}&limit=${n}`,
    read: (d) => d.data.map((k) => bar(k[0], k[1], k[2], k[3], k[4], k[6])),
  }],
  whitebit: [{
    url: (base, tf, n) => `https://whitebit.com/api/v1/public/kline?market=${base}_USDT&interval=${tf}&limit=${n}`,
    read: (d) => d.result.map((k) => bar(k[0] * 1000, k[1], k[3], k[4], k[2], k[6])),
  }],
};

/** Tries each exchange in turn. Returns { source, bars } or null when none has enough candles. */
export async function fetchCandles(coin, tf, count, now) {
  for (const source of coin.sources) {
    for (const { url, read } of SOURCES[source]) {
      try {
        const res = await fetch(url(coin.base, tf, count, now), { signal: AbortSignal.timeout(6000), cache: 'no-store' });
        if (!res.ok) continue;
        const bars = read(await res.json()).sort((a, b) => a.t - b.t);
        // An old last candle means the pair stopped trading there
        if (bars.length >= count / 2 && now - bars[bars.length - 1].t < 4 * STEP_MS[tf]) return { source, bars };
      } catch {
        // Try the next one
      }
    }
  }
  return null;
}

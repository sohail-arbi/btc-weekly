import { TIMEFRAMES, parseBinanceKlines, parseBinanceOi, parseBybitOi } from '@/flow/flow';

/**
 * Binance futures and Bybit are called from the visitor's browser, not from our server.
 * Both refuse some countries, and hosting is often in one of them.
 */
async function getJson(url, signal) {
  const timeout = AbortSignal.timeout(12000);
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Splits a period into requests of at most `limit` candles and joins the answers */
async function getPages(from, to, step, limit, load) {
  const parts = [];
  for (let start = from; start < to; start += limit * step) parts.push([start, Math.min(to, start + limit * step) - 1]);
  const rows = (await Promise.all(parts.map(([a, b]) => load(a, b)))).flat();
  if (!rows.length) throw new Error('No data');
  return rows;
}

async function fetchKlines(base, symbol, tf, from, to, signal) {
  const rows = await getPages(from, to, TIMEFRAMES[tf], 1000, (a, b) =>
    getJson(`${base}/klines?symbol=${symbol}&interval=${tf}&startTime=${a}&endTime=${b}&limit=1000`, signal)
  );
  return parseBinanceKlines(rows);
}

export const fetchPerpBars = (...args) => fetchKlines('https://fapi.binance.com/fapi/v1', ...args);
/** Binance spot comes from its public data host, which answers in every country */
export const fetchBinanceSpotBars = (...args) => fetchKlines('https://data-api.binance.vision/api/v3', ...args);

/** Open interest is not published faster than every 5 minutes */
const oiPeriod = (tf) => (tf === '1m' ? '5m' : tf);

export async function fetchBinanceOi(symbol, tf, from, to, signal) {
  const period = oiPeriod(tf);
  const rows = await getPages(from, to, TIMEFRAMES[period], 500, (a, b) =>
    getJson(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${symbol}&period=${period}&startTime=${a}&endTime=${b}&limit=500`, signal)
  );
  return parseBinanceOi(rows);
}

export async function fetchBybitOi(symbol, tf, from, to, signal) {
  const period = oiPeriod(tf);
  const interval = period === '1h' ? '1h' : period.replace('m', 'min');
  const rows = await getPages(from, to, TIMEFRAMES[period], 200, async (a, b) => {
    const json = await getJson(
      `https://api.bybit.com/v5/market/open-interest?category=linear&symbol=${symbol}&intervalTime=${interval}&startTime=${a}&endTime=${b}&limit=200`,
      signal
    );
    if (json.retCode !== 0) throw new Error(json.retMsg || 'Bybit error');
    return json.result?.list ?? [];
  });
  return parseBybitOi(rows);
}

const SPOT_PREFIX = 'wolf_spot_flow_v2:';
const KEEP_MS = 4 * 86400000;

export function readSpotCache(product, start) {
  try {
    const raw = window.localStorage.getItem(`${SPOT_PREFIX}${product}:${start}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSpotCache(product, hour) {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(SPOT_PREFIX) && Number(key.split(':')[2]) < Date.now() - KEEP_MS) window.localStorage.removeItem(key);
    }
    window.localStorage.setItem(`${SPOT_PREFIX}${product}:${hour.start}`, JSON.stringify(hour));
  } catch {
    // Storage full or blocked: the hour is simply loaded again next time
  }
}

async function fetchSpotRounds(product, start, signal) {
  // A busy hour can take several rounds; each one continues where the last stopped
  for (let round = 0; round < 8; round++) {
    const res = await fetch(`/api/coinbase-flow?product=${product}&start=${start}`, { signal });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
    if (json.pending) continue;
    const hour = { start, delta: json.delta, close: json.close, complete: json.complete };
    if (hour.complete) saveSpotCache(product, hour);
    return hour;
  }
  throw new Error('Coinbase is taking too long');
}

const pause = (ms, signal) =>
  new Promise((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(id);
      reject(signal.reason);
    }, { once: true });
  });

/** Coinbase limits how fast trades can be read, so a refused hour is simply asked for again a little later */
export async function fetchSpotHour(product, start, signal) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchSpotRounds(product, start, signal);
    } catch (err) {
      if (signal.aborted || attempt >= 6) throw err;
      await pause(attempt * 2000, signal);
    }
  }
}

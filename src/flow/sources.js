import { STEP_MS, parseBinanceKlines, parseBinanceOi, parseBybitOi } from '@/flow/flow';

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

export async function fetchPerpBars(symbol, from, to, signal) {
  const rows = await getJson(
    `https://fapi.binance.com/fapi/v1/klines?symbol=${symbol}&interval=5m&startTime=${from}&endTime=${to - 1}&limit=1000`,
    signal
  );
  if (!Array.isArray(rows) || !rows.length) throw new Error('No candles');
  return parseBinanceKlines(rows);
}

export async function fetchBinanceOi(symbol, from, to, signal) {
  const rows = await getJson(
    `https://fapi.binance.com/futures/data/openInterestHist?symbol=${symbol}&period=5m&startTime=${from}&endTime=${to}&limit=500`,
    signal
  );
  if (!Array.isArray(rows) || !rows.length) throw new Error('No open interest');
  return parseBinanceOi(rows);
}

export async function fetchBybitOi(symbol, from, to, signal) {
  // 200 readings per request, so a day needs two
  const span = 199 * STEP_MS;
  const parts = [];
  for (let start = from; start < to; start += span + STEP_MS) parts.push([start, Math.min(to, start + span)]);
  const pages = await Promise.all(
    parts.map(async ([start, end]) => {
      const json = await getJson(
        `https://api.bybit.com/v5/market/open-interest?category=linear&symbol=${symbol}&intervalTime=5min&startTime=${start}&endTime=${end}&limit=200`,
        signal
      );
      if (json.retCode !== 0) throw new Error(json.retMsg || 'Bybit error');
      return json.result?.list ?? [];
    })
  );
  const rows = pages.flat();
  if (!rows.length) throw new Error('No open interest');
  return parseBybitOi(rows);
}

/** Price only, used when Binance does not answer. Coinbase allows 300 candles per request. */
export async function fetchSpotPrices(product, from, to, signal) {
  const query = `granularity=300&start=${new Date(from).toISOString()}&end=${new Date(to).toISOString()}`;
  const rows = await getJson(`https://api.exchange.coinbase.com/products/${product}/candles?${query}`, signal);
  if (!Array.isArray(rows) || !rows.length) throw new Error('No candles');
  return rows.map((k) => ({ time: k[0] * 1000, close: Number(k[4]) }));
}

const SPOT_PREFIX = 'wolf_spot_flow_v1:';
const KEEP_MS = 3 * 86400000;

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

export async function fetchSpotHour(product, start, signal) {
  // A busy hour can take several rounds; each one continues where the last stopped
  for (let round = 0; round < 6; round++) {
    const res = await fetch(`/api/coinbase-flow?product=${product}&start=${start}`, { signal });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
    if (json.pending) continue;
    const hour = { start, delta: json.delta, volume: json.volume, close: json.close, complete: json.complete };
    if (hour.complete) saveSpotCache(product, hour);
    return hour;
  }
  throw new Error('Coinbase is taking too long');
}

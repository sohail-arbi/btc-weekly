import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

export const maxDuration = 60;

const FIFTEEN_MIN_MS = 15 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_LIMIT = 1000;
const PAGE_SPAN_MS = PAGE_LIMIT * FIFTEEN_MIN_MS; // 1000 * 15m = 250h (~10.42 days)
const BATCH_CONCURRENCY = 12;
const MAX_DAYS = 1827; // 5 years + leap-day buffer

const ALLOWED_EXCHANGES = new Set(['binance', 'bybit']);
const SYMBOL_REGEX = /^[A-Z0-9]{4,16}$/;

const DATA_DIR =
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
    ? '/tmp'
    : process.cwd();

const CACHE_DIR = path.join(DATA_DIR, '.analog-cache');
const memoryCache = new Map();
const inFlightMap = new Map();

function ensureCacheDir() {
  try {
    if (!fs.existsSync(CACHE_DIR)) {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
    }
  } catch {}
}

function getCacheFilePath(exchange, symbol) {
  return path.join(CACHE_DIR, `${exchange}-${symbol}-15m.json`);
}

function readDiskCache(exchange, symbol) {
  try {
    const filePath = getCacheFilePath(exchange, symbol);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.candles) && parsed.candles.length > 0) {
      return parsed;
    }
  } catch {}
  return null;
}

function writeDiskCache(exchange, symbol, record) {
  try {
    ensureCacheDir();
    const filePath = getCacheFilePath(exchange, symbol);
    fs.writeFileSync(filePath, JSON.stringify(record), 'utf-8');
  } catch (err) {
    console.warn('[analog-candles] Failed to persist disk cache:', err?.message);
  }
}

function mergeTuples(existing, incoming, cutoffMs) {
  const map = new Map();
  for (let i = 0; i < existing.length; i++) {
    const c = existing[i];
    if (c[0] >= cutoffMs) map.set(c[0], c);
  }
  for (let i = 0; i < incoming.length; i++) {
    const c = incoming[i];
    if (c[0] >= cutoffMs) map.set(c[0], c);
  }
  return Array.from(map.values()).sort((a, b) => a[0] - b[0]);
}

async function fetchJsonWithTimeout(url, timeoutMs = 8000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'WolfTerminal/3.0 AnalogExplorer' },
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status} from ${url}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function fetchBinanceChunk(baseUrl, symbol, startTime, endTime) {
  const url = `${baseUrl}/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=15m&startTime=${startTime}&endTime=${endTime}&limit=${PAGE_LIMIT}`;
  const data = await fetchJsonWithTimeout(url, 10000);
  if (!Array.isArray(data)) return [];
  const out = [];
  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const t = Number(row[0]);
    const o = Number(row[1]);
    const h = Number(row[2]);
    const l = Number(row[3]);
    const c = Number(row[4]);
    const v = Number(row[5] || 0);
    if (Number.isFinite(t) && Number.isFinite(o) && o > 0) {
      out.push([t, o, h, l, c, v]);
    }
  }
  return out;
}

async function fetchBybitChunk(symbol, startTime, endTime) {
  const url = `https://api.bybit.com/v5/market/kline?category=linear&symbol=${encodeURIComponent(symbol)}&interval=15&start=${startTime}&end=${endTime}&limit=${PAGE_LIMIT}`;
  const data = await fetchJsonWithTimeout(url, 10000);
  const list = data?.result?.list;
  if (!Array.isArray(list)) return [];
  const out = [];
  // Bybit returns newest first
  for (let i = list.length - 1; i >= 0; i--) {
    const row = list[i];
    const t = Number(row[0]);
    const o = Number(row[1]);
    const h = Number(row[2]);
    const l = Number(row[3]);
    const c = Number(row[4]);
    const v = Number(row[5] || 0);
    if (Number.isFinite(t) && Number.isFinite(o) && o > 0) {
      out.push([t, o, h, l, c, v]);
    }
  }
  return out;
}

async function resolveBinanceEndpoint(symbol, nowMs) {
  const probeStart = nowMs - 2 * FIFTEEN_MIN_MS;
  const endpoints = [
    { url: 'https://api.binance.com', source: 'binance' },
    { url: 'https://data-api.binance.vision', source: 'binance_vision' },
  ];
  let lastErr = null;
  for (const ep of endpoints) {
    try {
      const sample = await fetchBinanceChunk(ep.url, symbol, probeStart, nowMs);
      if (sample.length >= 0) return ep;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All Binance endpoints failed');
}

async function fetchRangeBatched(exchange, symbol, startMs, endMs) {
  const alignedStart = Math.floor(startMs / FIFTEEN_MIN_MS) * FIFTEEN_MIN_MS;
  const ranges = [];
  for (let cursor = alignedStart; cursor <= endMs; cursor += PAGE_SPAN_MS) {
    ranges.push([cursor, Math.min(endMs, cursor + PAGE_SPAN_MS - 1)]);
  }

  let binanceEp = null;
  let source = exchange;
  if (exchange === 'binance') {
    binanceEp = await resolveBinanceEndpoint(symbol, endMs);
    source = binanceEp.source;
  }

  const allTuples = [];
  for (let i = 0; i < ranges.length; i += BATCH_CONCURRENCY) {
    const batch = ranges.slice(i, i + BATCH_CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map(([s, e]) =>
        exchange === 'bybit'
          ? fetchBybitChunk(symbol, s, e)
          : fetchBinanceChunk(binanceEp.url, symbol, s, e)
      )
    );
    let succeeded = 0;
    for (const r of results) {
      if (r.status === 'fulfilled') {
        succeeded++;
        if (r.value.length > 0) allTuples.push(...r.value);
      }
    }
    if (succeeded === 0) {
      // Retry batch once against fallback if Binance main failed mid-way
      if (exchange === 'binance' && binanceEp.url === 'https://api.binance.com') {
        binanceEp = { url: 'https://data-api.binance.vision', source: 'binance_vision' };
        source = binanceEp.source;
        const retryResults = await Promise.allSettled(
          batch.map(([s, e]) => fetchBinanceChunk(binanceEp.url, symbol, s, e))
        );
        for (const r of retryResults) {
          if (r.status === 'fulfilled' && r.value.length > 0) allTuples.push(...r.value);
        }
      }
    }
  }

  return { tuples: allTuples, source };
}

async function loadOrSyncCache(exchange, symbol, days, force) {
  const key = `${exchange}:${symbol}`;
  if (inFlightMap.has(key)) return inFlightMap.get(key);

  const task = (async () => {
    const nowMs = Date.now();
    const cutoffMs = nowMs - days * ONE_DAY_MS;
    const targetStartMs = Math.floor(cutoffMs / FIFTEEN_MIN_MS) * FIFTEEN_MIN_MS;

    let cached = memoryCache.get(key);
    let cacheLayer = 'server-memory';
    if (!cached) {
      cached = readDiskCache(exchange, symbol);
      if (cached) {
        memoryCache.set(key, cached);
        cacheLayer = 'server-disk';
      }
    }

    const hasSufficientHistory =
      !force &&
      cached &&
      Array.isArray(cached.candles) &&
      cached.candles.length > 0 &&
      ((cached.requestedDays ?? 0) >= days - 7 ||
        cached.candles[0][0] <= targetStartMs + 7 * ONE_DAY_MS);

    if (hasSufficientHistory) {
      const lastTs = cached.candles[cached.candles.length - 1][0];
      const ageMs = nowMs - (cached.updatedAt || 0);
      // Fresh enough (< 45s): serve directly from cache
      if (ageMs < 45 * 1000 && nowMs - lastTs < 30 * 60 * 1000) {
        return { record: cached, cacheLayer };
      }

      // Incremental sync: fetch only candles since last cached timestamp minus overlap
      const syncFrom = Math.max(targetStartMs, lastTs - 3 * FIFTEEN_MIN_MS);
      try {
        const { tuples, source } = await fetchRangeBatched(exchange, symbol, syncFrom, nowMs);
        const merged = mergeTuples(cached.candles, tuples, cutoffMs);
        const updated = {
          exchange,
          symbol,
          source: source || cached.source,
          requestedDays: Math.max(cached.requestedDays ?? 0, days),
          updatedAt: nowMs,
          candles: merged,
        };
        memoryCache.set(key, updated);
        writeDiskCache(exchange, symbol, updated);
        return { record: updated, cacheLayer };
      } catch (err) {
        console.warn('[analog-candles] Incremental sync failed, serving cached:', err?.message);
        return { record: cached, cacheLayer };
      }
    }

    // Full batched fetch (up to 5 years)
    const { tuples, source } = await fetchRangeBatched(exchange, symbol, targetStartMs, nowMs);
    if (!tuples.length) {
      throw new Error(`No 15m klines returned from ${exchange} for ${symbol}.`);
    }
    const merged = mergeTuples([], tuples, cutoffMs);
    const record = {
      exchange,
      symbol,
      source,
      requestedDays: days,
      updatedAt: nowMs,
      candles: merged,
    };
    memoryCache.set(key, record);
    writeDiskCache(exchange, symbol, record);
    return { record, cacheLayer: 'network' };
  })();

  inFlightMap.set(key, task);
  try {
    return await task;
  } finally {
    inFlightMap.delete(key);
  }
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawExchange = (searchParams.get('exchange') || 'binance').toLowerCase();
    const exchange = ALLOWED_EXCHANGES.has(rawExchange) ? rawExchange : 'binance';

    const rawSymbol = (searchParams.get('symbol') || 'BTCUSDT').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!SYMBOL_REGEX.test(rawSymbol)) {
      return NextResponse.json(
        { success: false, error: 'Invalid symbol format.' },
        { status: 400 }
      );
    }

    const days = Math.max(1, Math.min(MAX_DAYS, parseInt(searchParams.get('days') || String(MAX_DAYS), 10) || MAX_DAYS));
    const sinceParam = searchParams.get('since');
    const sinceMs = sinceParam ? Math.max(0, Number(sinceParam) || 0) : 0;
    const force = searchParams.get('force') === '1';

    // Ultra-fast path for incremental 60s refresh / IndexedDB delta sync
    if (sinceMs > 0 && !force) {
      const nowMs = Date.now();
      // Clamp incremental fetch window to max 30 days
      const clampedSince = Math.max(nowMs - 30 * ONE_DAY_MS, sinceMs);
      const { tuples, source } = await fetchRangeBatched(exchange, rawSymbol, clampedSince, nowMs);
      const sorted = mergeTuples([], tuples, clampedSince);

      // Keep server cache warm if it already exists
      const key = `${exchange}:${rawSymbol}`;
      const existing = memoryCache.get(key) || readDiskCache(exchange, rawSymbol);
      if (existing && Array.isArray(existing.candles) && existing.candles.length > 0 && sorted.length > 0) {
        const cutoffMs = nowMs - MAX_DAYS * ONE_DAY_MS;
        const merged = mergeTuples(existing.candles, sorted, cutoffMs);
        const updated = {
          ...existing,
          source: source || existing.source,
          updatedAt: nowMs,
          candles: merged,
        };
        memoryCache.set(key, updated);
        writeDiskCache(exchange, rawSymbol, updated);
      }

      return NextResponse.json({
        success: true,
        exchange,
        symbol: rawSymbol,
        source,
        cacheLayer: 'network',
        incremental: true,
        fetchedAtMs: nowMs,
        candles: sorted,
      });
    }

    const { record, cacheLayer } = await loadOrSyncCache(exchange, rawSymbol, days, force);

    return NextResponse.json({
      success: true,
      exchange,
      symbol: rawSymbol,
      source: record.source,
      cacheLayer,
      incremental: false,
      fetchedAtMs: record.updatedAt,
      candles: record.candles,
    });
  } catch (err) {
    if (err?.digest === 'NEXT_PRERENDER_INTERRUPTED') throw err;
    console.error('[analog-candles] API error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load 15m klines.' },
      { status: 500 }
    );
  }
}

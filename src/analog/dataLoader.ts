import type { AnalogDataset, Candle, CandleTuple, ExchangeId } from './types.ts';
import { candlesToTuples, tuplesToCandles } from './types.ts';

export const FIFTEEN_MIN_MS = 15 * 60 * 1000;
export const ONE_DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_HISTORY_DAYS = 1827; // 5 years + leap-day buffer
/** The API returns at most 30 days of new candles, so an older local cache must be reloaded in full */
export const MAX_INCREMENTAL_DAYS = 29;

const IDB_NAME = 'wolf_analog_explorer_db';
const IDB_VERSION = 1;
const IDB_STORE = 'klines_15m';

interface StoredCacheRecord {
  key: string;
  exchange: ExchangeId;
  symbol: string;
  source: string;
  requestedDays?: number;
  tuples: CandleTuple[];
  updatedAt: number;
}

/** Merges and deduplicates candles by UTC open timestamp, sorting ascending */
export function mergeCandles(existing: Candle[], incoming: Candle[]): Candle[] {
  if (!incoming.length) return existing;
  const map = new Map<number, Candle>();
  for (let i = 0; i < existing.length; i++) {
    map.set(existing[i].time, existing[i]);
  }
  for (let i = 0; i < incoming.length; i++) {
    map.set(incoming[i].time, incoming[i]);
  }
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

// ─── IndexedDB Client Cache ────────────────────────────────────────────────────

function getCacheKey(exchange: ExchangeId, symbol: string): string {
  return `${exchange}:${symbol}:15m`;
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIdbCache(exchange: ExchangeId, symbol: string): Promise<StoredCacheRecord | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(getCacheKey(exchange, symbol));
      req.onsuccess = () => resolve((req.result as StoredCacheRecord) || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      db.close();
    }
  });
}

async function writeIdbCache(record: StoredCacheRecord): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

// ─── API Client Loader (Server Cache + IndexedDB Incremental Sync) ─────────────

export interface LoadProgress {
  stage: 'checking-cache' | 'fetching-history' | 'refreshing-live' | 'done';
  message: string;
  candleCount?: number;
}

interface ApiCandlesResponse {
  success: boolean;
  error?: string;
  exchange: ExchangeId;
  symbol: string;
  source: string;
  cacheLayer: 'server-disk' | 'server-memory' | 'network';
  incremental: boolean;
  complete?: boolean;
  fetchedAtMs: number;
  candles: CandleTuple[];
}

/**
 * Loads 2 years of 15m candles using a two-tier cache:
 * 1. Client IndexedDB for instant repeat visits
 * 2. Server-side JSON cache API (/api/analog-candles) which paginates Binance/Bybit
 *    and supports incremental delta fetches (`?since=<ms>`).
 */
export async function loadAnalogDataset(
  exchange: ExchangeId,
  symbol: string,
  options: {
    forceRefresh?: boolean;
    onProgress?: (progress: LoadProgress) => void;
    signal?: AbortSignal;
  } = {}
): Promise<AnalogDataset> {
  const { forceRefresh = false, onProgress, signal } = options;

  onProgress?.({ stage: 'checking-cache', message: 'Checking local IndexedDB cache...' });
  const idbRecord = forceRefresh ? null : await readIdbCache(exchange, symbol);
  const nowMs = Date.now();
  const cutoffMs = nowMs - MAX_HISTORY_DAYS * ONE_DAY_MS;

  let baseCandles: Candle[] = [];
  let cacheSource = 'unknown';

  if (idbRecord?.tuples?.length) {
    baseCandles = tuplesToCandles(idbRecord.tuples).filter((c) => c.time >= cutoffMs);
    cacheSource = idbRecord.source;
  }

  // Consider IndexedDB full enough if it was already fetched for the 5y window (even if symbol is younger)
  // OR if it covers at least 4.6 years (~160k candles).
  const hasFullLocalHistory =
    baseCandles.length > 0 &&
    nowMs - baseCandles[baseCandles.length - 1].time < MAX_INCREMENTAL_DAYS * ONE_DAY_MS &&
    ((idbRecord?.requestedDays ?? 0) >= MAX_HISTORY_DAYS - 7 ||
      (baseCandles.length >= 150000 && baseCandles[0].time <= nowMs - 1650 * ONE_DAY_MS));

  const sinceMs = hasFullLocalHistory
    ? Math.max(cutoffMs, baseCandles[baseCandles.length - 1].time - 2 * FIFTEEN_MIN_MS)
    : 0;

  onProgress?.({
    stage: sinceMs > 0 ? 'refreshing-live' : 'fetching-history',
    message:
      sinceMs > 0
        ? `Syncing new candles from ${exchange.toUpperCase()} (${baseCandles.length.toLocaleString()} cached)...`
        : `Loading up to 5 years of 15m ${symbol} candles from ${exchange.toUpperCase()}...`,
    candleCount: baseCandles.length,
  });

  const params = new URLSearchParams({
    exchange,
    symbol,
    days: String(MAX_HISTORY_DAYS),
  });
  if (sinceMs > 0) params.set('since', String(sinceMs));
  if (forceRefresh) params.set('force', '1');

  let finalCandles = baseCandles;
  let finalSource = cacheSource;
  let cacheLayer: AnalogDataset['meta']['cacheLayer'] = 'indexeddb';
  let incrementalAdded = 0;
  let fetchedAtMs = nowMs;

  try {
    const res = await fetch(`/api/analog-candles?${params.toString()}`, { signal });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody?.error || `API request failed (${res.status})`);
    }
    const json: ApiCandlesResponse = await res.json();
    if (!json.success || !Array.isArray(json.candles)) {
      throw new Error(json.error || 'Invalid candle payload');
    }

    const incoming = tuplesToCandles(json.candles);
    const prevLen = baseCandles.length;
    finalCandles = (sinceMs > 0 ? mergeCandles(baseCandles, incoming) : incoming).filter(
      (c) => c.time >= cutoffMs
    );
    incrementalAdded = Math.max(0, finalCandles.length - prevLen);
    finalSource = json.source || exchange;
    fetchedAtMs = json.fetchedAtMs || nowMs;
    cacheLayer = sinceMs > 0 && hasFullLocalHistory ? 'indexeddb' : json.cacheLayer;

    // Persist compact tuples to IndexedDB asynchronously
    if (finalCandles.length > 0 && json.complete !== false) {
      void writeIdbCache({
        key: getCacheKey(exchange, symbol),
        exchange,
        symbol,
        source: finalSource,
        requestedDays: MAX_HISTORY_DAYS,
        tuples: candlesToTuples(finalCandles),
        updatedAt: fetchedAtMs,
      });
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    // If we already have local IndexedDB history, serve it gracefully rather than failing hard
    if (!hasFullLocalHistory) {
      throw err;
    }
    console.warn('[Analog Explorer] Live sync failed, using IndexedDB cache:', err);
  }

  onProgress?.({
    stage: 'done',
    message: `Loaded ${finalCandles.length.toLocaleString()} candles.`,
    candleCount: finalCandles.length,
  });

  return {
    candles: finalCandles,
    meta: {
      exchange,
      symbol,
      source: finalSource,
      candleCount: finalCandles.length,
      firstCandleMs: finalCandles[0]?.time ?? null,
      lastCandleMs: finalCandles[finalCandles.length - 1]?.time ?? null,
      fetchedAtMs,
      cacheLayer,
      incrementalAdded,
    },
  };
}

/**
 * Lightweight 60s incremental refresh of today's live 15m candles only.
 */
export async function refreshLatestCandles(
  currentDataset: AnalogDataset,
  signal?: AbortSignal
): Promise<AnalogDataset> {
  const { exchange, symbol } = currentDataset.meta;
  const lastTime = currentDataset.meta.lastCandleMs;
  const sinceMs = lastTime ? Math.max(0, lastTime - 3 * FIFTEEN_MIN_MS) : Date.now() - ONE_DAY_MS;

  const params = new URLSearchParams({
    exchange,
    symbol,
    since: String(sinceMs),
  });

  const res = await fetch(`/api/analog-candles?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(`Refresh failed (${res.status})`);
  const json: ApiCandlesResponse = await res.json();
  if (!json.success || !Array.isArray(json.candles)) {
    throw new Error(json.error || 'Invalid refresh response');
  }

  const incoming = tuplesToCandles(json.candles);
  const cutoffMs = Date.now() - MAX_HISTORY_DAYS * ONE_DAY_MS;
  const merged = mergeCandles(currentDataset.candles, incoming).filter((c) => c.time >= cutoffMs);
  const fetchedAtMs = json.fetchedAtMs || Date.now();

  void writeIdbCache({
    key: getCacheKey(exchange, symbol),
    exchange,
    symbol,
    source: json.source || currentDataset.meta.source,
    requestedDays: MAX_HISTORY_DAYS,
    tuples: candlesToTuples(merged),
    updatedAt: fetchedAtMs,
  });

  return {
    candles: merged,
    meta: {
      ...currentDataset.meta,
      source: json.source || currentDataset.meta.source,
      candleCount: merged.length,
      firstCandleMs: merged[0]?.time ?? null,
      lastCandleMs: merged[merged.length - 1]?.time ?? null,
      fetchedAtMs,
      cacheLayer: 'live-refresh',
      incrementalAdded: Math.max(0, merged.length - currentDataset.candles.length),
    },
  };
}

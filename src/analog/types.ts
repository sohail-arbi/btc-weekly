import type { ExchangeId } from './config.ts';

/** 15m OHLCV candle with UTC open timestamp in milliseconds */
export interface Candle {
  /** Open time in UTC milliseconds */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Compact tuple stored in server cache and IndexedDB to keep 2y (~70k candles) small & fast */
export type CandleTuple = [time: number, open: number, high: number, low: number, close: number, volume: number];

/** One UTC trading day (00:00–24:00 UTC) grouped from 15m candles */
export interface UtcSession {
  /** YYYY-MM-DD in UTC */
  date: string;
  /** UTC midnight open timestamp in ms */
  startMs: number;
  /** UTC day of week: 0 = Sun, 1 = Mon, ..., 6 = Sat */
  dayOfWeek: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** True when the session has >= 92 of 96 expected 15m candles */
  isComplete: boolean;
  /** Candles sorted chronologically by UTC timestamp */
  candles: Candle[];
}

export interface AnalogDatasetMeta {
  exchange: ExchangeId;
  symbol: string;
  source: string;
  candleCount: number;
  sessionCount: number;
  firstCandleMs: number | null;
  lastCandleMs: number | null;
  fetchedAtMs: number;
  cacheLayer: 'server-disk' | 'server-memory' | 'indexeddb' | 'live-refresh' | 'network';
  incrementalAdded: number;
}

export interface AnalogDataset {
  candles: Candle[];
  sessions: UtcSession[];
  meta: AnalogDatasetMeta;
}

export function tuplesToCandles(tuples: CandleTuple[]): Candle[] {
  const out = new Array<Candle>(tuples.length);
  for (let i = 0; i < tuples.length; i++) {
    const t = tuples[i];
    out[i] = {
      time: t[0],
      open: t[1],
      high: t[2],
      low: t[3],
      close: t[4],
      volume: t[5],
    };
  }
  return out;
}

export function candlesToTuples(candles: Candle[]): CandleTuple[] {
  const out = new Array<CandleTuple>(candles.length);
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    out[i] = [c.time, c.open, c.high, c.low, c.close, c.volume];
  }
  return out;
}

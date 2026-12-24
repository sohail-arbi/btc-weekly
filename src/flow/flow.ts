const MINUTE_MS = 60000;
export const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;

export type RangeId = 'last24' | 'today' | 'yesterday' | 'days3';
export type TimeframeId = '1m' | '5m' | '15m' | '30m' | '1h';

export const TIMEFRAMES: Record<TimeframeId, number> = {
  '1m': MINUTE_MS,
  '5m': 5 * MINUTE_MS,
  '15m': 15 * MINUTE_MS,
  '30m': 30 * MINUTE_MS,
  '1h': HOUR_MS,
};
/** Exchanges publish open interest every 5 minutes at best */
export const MIN_OI_STEP_MS = 5 * MINUTE_MS;

export interface FlowBar {
  time: number;
  close: number;
  /** Market buys minus market sells, in coins */
  delta: number;
}

export interface OiPoint {
  time: number;
  oi: number;
}

/** One hour of Coinbase flow in 60 one-minute steps */
export interface SpotHour {
  start: number;
  delta: number[];
  close: (number | null)[];
  complete: boolean;
}

export interface FlowPoint {
  time: number;
  price: number | null;
  perpCvd: number | null;
  binanceSpotCvd: number | null;
  coinbaseCvd: number | null;
  oi: number | null;
}

export interface FlowSeries {
  points: FlowPoint[];
  priceSource: 'Binance perp' | 'Binance spot' | 'Coinbase spot' | null;
  oiSources: string[];
}

export function rangeFor(id: RangeId, nowMs: number): { from: number; to: number } {
  const today = Math.floor(nowMs / DAY_MS) * DAY_MS;
  if (id === 'today') return { from: today, to: nowMs };
  if (id === 'yesterday') return { from: today - DAY_MS, to: today };
  // Start on a full hour, because spot flow is loaded hour by hour
  const hours = id === 'days3' ? 71 : 23;
  return { from: Math.floor(nowMs / HOUR_MS) * HOUR_MS - hours * HOUR_MS, to: nowMs };
}

export function hoursIn(from: number, to: number): number[] {
  const out: number[] = [];
  for (let t = Math.floor(from / HOUR_MS) * HOUR_MS; t < to; t += HOUR_MS) out.push(t);
  return out;
}

/** Binance candles, spot or futures: index 5 is total volume, index 9 is volume bought at market */
export function parseBinanceKlines(rows: unknown[][]): FlowBar[] {
  return rows.map((k) => ({ time: Number(k[0]), close: Number(k[4]), delta: 2 * Number(k[9]) - Number(k[5]) }));
}

export function parseBinanceOi(rows: { timestamp: number; sumOpenInterest: string }[]): OiPoint[] {
  return rows.map((r) => ({ time: Number(r.timestamp), oi: Number(r.sumOpenInterest) }));
}

export function parseBybitOi(rows: { timestamp: string; openInterest: string }[]): OiPoint[] {
  return rows.map((r) => ({ time: Number(r.timestamp), oi: Number(r.openInterest) }));
}

/** Latest reading at or before each step, if it is at most 15 minutes (or one step) old */
function alignOi(points: OiPoint[], times: number[], stepMs: number): (number | null)[] {
  const sorted = [...points].sort((a, b) => a.time - b.time);
  const maxAge = Math.max(3 * MIN_OI_STEP_MS, stepMs);
  let i = -1;
  return times.map((t) => {
    while (i + 1 < sorted.length && sorted[i + 1].time <= t) i++;
    return i >= 0 && t - sorted[i].time <= maxAge ? sorted[i].oi : null;
  });
}

export function buildSeries(
  from: number,
  to: number,
  perp: FlowBar[] | null,
  oi: Record<string, OiPoint[] | null>,
  binanceSpot: FlowBar[] | null,
  coinbase: SpotHour[],
  stepMs: number = TIMEFRAMES['5m']
): FlowSeries {
  const times: number[] = [];
  for (let t = Math.ceil(from / stepMs) * stepMs; t < to; t += stepMs) times.push(t);
  const perpBy = new Map((perp ?? []).map((b) => [b.time, b]));
  const binanceSpotBy = new Map((binanceSpot ?? []).map((b) => [b.time, b]));
  const spotBy = new Map(coinbase.map((h) => [h.start, h]));

  // Only add exchanges together where every one of them has a value, so a gap never looks like an OI drop
  const oiSources = Object.keys(oi).filter((k) => oi[k]?.length);
  const aligned = oiSources.map((k) => alignOi(oi[k]!, times, stepMs));

  // While spot hours are still loading, use only the unbroken stretch up to the latest one
  let spotFrom = Infinity;
  for (const h of hoursIn(from, to).reverse()) {
    if (!spotBy.has(h)) break;
    spotFrom = h;
  }

  let perpSum = 0;
  let spotSum = 0;
  let binanceSpotSum = 0;
  const hasPerp = perpBy.size > 0;
  const points = times.map((time, i): FlowPoint => {
    const bar = perpBy.get(time);
    if (bar) perpSum += bar.delta;
    const spotBar = binanceSpotBy.get(time);
    if (spotBar) binanceSpotSum += spotBar.delta;
    const hour = spotBy.get(Math.floor(time / HOUR_MS) * HOUR_MS);
    const slot = Math.floor((time % HOUR_MS) / MINUTE_MS);
    const slots = stepMs / MINUTE_MS;
    const sum = (list: number[]) => list.slice(slot, slot + slots).reduce((a, b) => a + b, 0);
    const spotOn = time >= spotFrom && hour !== undefined;
    if (spotOn) spotSum += sum(hour.delta);
    const values = aligned.map((a) => a[i]);
    return {
      time,
      price: hasPerp ? (bar?.close ?? null) : (spotBar?.close ?? hour?.close.slice(slot, slot + slots).findLast((v) => v !== null) ?? null),
      perpCvd: bar ? perpSum : null,
      binanceSpotCvd: spotBar ? binanceSpotSum : null,
      coinbaseCvd: spotOn ? spotSum : null,
      oi: values.length && values.every((v) => v !== null) ? (values as number[]).reduce((a, b) => a + b, 0) : null,
    };
  });
  return {
    points,
    priceSource: hasPerp ? 'Binance perp' : binanceSpotBy.size ? 'Binance spot' : coinbase.length ? 'Coinbase spot' : null,
    oiSources,
  };
}

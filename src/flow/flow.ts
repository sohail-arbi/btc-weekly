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
  volume: number;
}

export interface OiPoint {
  time: number;
  oi: number;
}

/** One hour of Coinbase flow in 60 one-minute steps */
export interface SpotHour {
  start: number;
  delta: number[];
  volume: number[];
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
  perpVolume: number;
  binanceSpotVolume: number;
  coinbaseVolume: number;
}

export interface FlowSeries {
  points: FlowPoint[];
  priceSource: 'Binance perp' | 'Binance spot' | 'Coinbase spot' | null;
  oiSources: string[];
}

export interface WindowStats {
  pricePct: number;
  perpDelta: number | null;
  binanceSpotDelta: number | null;
  coinbaseDelta: number | null;
  /** Net buying as % of everything traded in the window */
  perpShare: number | null;
  binanceSpotShare: number | null;
  coinbaseShare: number | null;
  oiChange: number | null;
  oiPct: number | null;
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
  return rows.map((k) => ({ time: Number(k[0]), close: Number(k[4]), delta: 2 * Number(k[9]) - Number(k[5]), volume: Number(k[5]) }));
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
      perpVolume: bar?.volume ?? 0,
      binanceSpotVolume: spotBar?.volume ?? 0,
      coinbaseVolume: spotOn ? sum(hour.volume) : 0,
    };
  });
  return {
    points,
    priceSource: hasPerp ? 'Binance perp' : binanceSpotBy.size ? 'Binance spot' : coinbase.length ? 'Coinbase spot' : null,
    oiSources,
  };
}

function change(points: FlowPoint[], key: 'price' | 'perpCvd' | 'binanceSpotCvd' | 'coinbaseCvd' | 'oi'): [number, number] | null {
  const first = points[0]?.[key];
  let last: number | null = null;
  for (const p of points) if (p[key] !== null) last = p[key];
  return first === null || first === undefined || last === null ? null : [first, last];
}

/** Change between two points of the chart (inclusive indexes) */
export function windowStats(points: FlowPoint[], a: number, b: number): WindowStats | null {
  const w = points.slice(Math.min(a, b), Math.max(a, b) + 1);
  const price = change(w, 'price');
  if (!price || w.length < 2) return null;
  const perp = change(w, 'perpCvd');
  const binanceSpot = change(w, 'binanceSpotCvd');
  const coinbase = change(w, 'coinbaseCvd');
  const oi = change(w, 'oi');
  const share = (moved: [number, number] | null, key: 'perpVolume' | 'binanceSpotVolume' | 'coinbaseVolume') => {
    // The first point is the starting level, so its own volume is not part of the change
    const total = w.slice(1).reduce((sum, p) => sum + p[key], 0);
    return moved && total > 0 ? ((moved[1] - moved[0]) / total) * 100 : null;
  };
  return {
    pricePct: (price[1] / price[0] - 1) * 100,
    perpDelta: perp && perp[1] - perp[0],
    binanceSpotDelta: binanceSpot && binanceSpot[1] - binanceSpot[0],
    coinbaseDelta: coinbase && coinbase[1] - coinbase[0],
    perpShare: share(perp, 'perpVolume'),
    binanceSpotShare: share(binanceSpot, 'binanceSpotVolume'),
    coinbaseShare: share(coinbase, 'coinbaseVolume'),
    oiChange: oi && oi[1] - oi[0],
    oiPct: oi && (oi[1] / oi[0] - 1) * 100,
  };
}

/** Moves smaller than this are called flat */
const FLAT_PRICE_PCT = 0.3;
const FLAT_OI_PCT = 0.5;
/** Net flow below this % of volume is too balanced to call */
const FLAT_FLOW_PCT = 2;

/** Describes what happened in the window. It explains the move, it does not predict the next one. */
export function readWindow(s: WindowStats): { title: string; lines: string[] } {
  const dir = Math.abs(s.pricePct) < FLAT_PRICE_PCT ? 'flat' : s.pricePct > 0 ? 'up' : 'down';
  const oi = s.oiPct === null ? null : Math.abs(s.oiPct) < FLAT_OI_PCT ? 'flat' : s.oiPct > 0 ? 'up' : 'down';
  const lines: string[] = [];
  let title = dir === 'flat' ? 'Price went nowhere' : `Price moved ${dir}`;

  if (oi === null) lines.push('No open interest for this window, so it is not possible to say if positions were opened or closed.');
  else if (dir === 'up' && oi === 'down') {
    title = 'Looks like short covering';
    lines.push('Price rose while open interest fell. Positions were being closed, which fits shorts buying back.');
  } else if (dir === 'up' && oi === 'up') {
    title = 'New positions on the way up';
    lines.push('Price and open interest rose together, so new positions were opened during the move.');
  } else if (dir === 'down' && oi === 'up') {
    title = 'New positions on the way down';
    lines.push('Price fell while open interest rose. New positions were opened, which fits fresh shorts or longs buying the dip.');
  } else if (dir === 'down' && oi === 'down') {
    title = 'Looks like longs closing';
    lines.push('Price and open interest fell together. Positions were being closed, which fits longs selling or being liquidated.');
  } else if (dir === 'flat' && oi === 'up') {
    title = 'Positions building, price flat';
    lines.push('Open interest rose without a price move, so both sides are adding.');
  } else if (oi === 'flat') lines.push('Open interest barely changed, so few positions were opened or closed overall.');
  else lines.push('Open interest fell without a price move, so both sides are closing.');

  const side = (share: number) => (Math.abs(share) < FLAT_FLOW_PCT ? 'balanced' : share > 0 ? 'net buying' : 'net selling');
  const spots: [string, number | null][] = [['Binance spot', s.binanceSpotShare], ['Coinbase spot', s.coinbaseShare]];
  const known = spots.filter((x): x is [string, number] => x[1] !== null);
  if (dir !== 'flat' && s.perpShare !== null && known.length) {
    const act = dir === 'up' ? 'net buying' : 'net selling';
    const perps = side(s.perpShare);
    const agree = known.filter(([, share]) => side(share) === act);
    const detail = known.map(([name, share]) => `${name} was ${side(share)}`).join(' and ');
    if (perps === act && agree.length === known.length) lines.push(`Perps were ${act}. ${detail}, so spot confirmed the move.`);
    else if (perps === act && !agree.length) lines.push(`Perps were ${act}. ${detail}, so this was a perp-led move.`);
    else if (perps === act) lines.push(`Perps were ${act}. ${detail}, so only part of spot confirmed the move.`);
    else if (agree.length) lines.push(`Perps were ${perps}. ${detail}, so ${agree.length === 1 ? agree[0][0] : 'spot'} led the move.`);
    else lines.push(`Perps were ${perps}. ${detail}, so the move did not come from aggressive orders on these venues.`);
  }
  return { title, lines };
}

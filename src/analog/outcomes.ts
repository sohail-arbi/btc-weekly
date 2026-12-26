import type { Candle } from './types.ts';

export const HOUR_MS = 3600000;
const DAY_HOURS = 24;

export type PeriodId = 'day' | 'week';

export interface Period {
  id: PeriodId;
  noun: string;
  adjective: string;
  hours: number;
  /** Candle size used for matching and drawing */
  barHours: number;
  /** Spacing of the "compare at" points */
  stepHours: number;
  /** Shift so periods start at 00:00 UTC (days) or Monday 00:00 UTC (weeks); 1970-01-05 was a Monday */
  offsetMs: number;
  minBars: number;
  /** Below this many hours there is too little to compare, so the previous period is shown */
  minHours: number;
  fallbackHours: number;
  minMatches: number;
  /** [price tolerance %, time tolerance hours, current-price tolerance %], tried in order until minMatches is met */
  widen: [number, number, number][];
}

export const PERIODS: Record<PeriodId, Period> = {
  day: {
    id: 'day',
    noun: 'day',
    adjective: 'daily',
    hours: DAY_HOURS,
    barHours: 0.25,
    stepHours: 1,
    offsetMs: 0,
    minBars: 92,
    minHours: 2,
    fallbackHours: 12,
    minMatches: 30,
    widen: [
      [0.25, 1.5, 0.4],
      [0.4, 2, 0.6],
      [0.6, 3, 0.8],
      [0.8, 4, 1.1],
      [1.1, 5, 1.5],
      [1.5, 6, 2],
      [2, 8, 3],
    ],
  },
  week: {
    id: 'week',
    noun: 'week',
    adjective: 'weekly',
    hours: DAY_HOURS * 7,
    barHours: 1,
    stepHours: 12,
    offsetMs: 4 * DAY_HOURS * HOUR_MS,
    minBars: 160,
    minHours: 12,
    fallbackHours: 84,
    minMatches: 15,
    widen: [
      [0.75, 8, 1.5],
      [1, 12, 2],
      [1.25, 16, 2.5],
      [1.5, 20, 3],
      [2, 24, 3.5],
      [2.5, 30, 4],
      [3, 36, 5],
    ],
  },
};

export type Side = 'low' | 'high';

export interface Bar {
  /** Hours since the open */
  hour: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface Session {
  startMs: number;
  open: number;
  close: number;
  bars: Bar[];
  isWeekend: boolean;
  isComplete: boolean;
}

/** Where the session stood after N hours. Percentages are measured from the open. */
export interface Snapshot {
  low: number;
  lowPct: number;
  lowHour: number;
  high: number;
  highPct: number;
  highHour: number;
  now: number;
  nowPct: number;
}

/** The search area: past days or weeks match when their low (or high) formed inside it */
export interface MatchBox {
  minPct: number;
  maxPct: number;
  fromHour: number;
  toHour: number;
}

export interface Match {
  startMs: number;
  kept: boolean;
  snap: Snapshot;
  session: Session;
  closePct: number;
  closeFromNowPct: number;
  /** Furthest move after hour N, measured from the price at hour N */
  maxUpPct: number;
  maxDownPct: number;
  madeNewHigh: boolean;
  madeNewLow: boolean;
}

export interface OutcomeOptions {
  side: Side;
  /** null = latest finished 12-hour step */
  compareHours: number | null;
  lookbackYears: number;
  /** null = build the box around this week's own low/high and widen until there are enough sessions */
  box: MatchBox | null;
  /** Also require a similar price at hour N */
  matchPrice: boolean;
  /** Daily only: compare weekdays with weekdays and weekends with weekends */
  sameDayType: boolean;
}

export interface OutcomeAnalysis {
  period: Period;
  target: Session;
  isPrevious: boolean;
  hours: number;
  latestHours: number;
  side: Side;
  snap: Snapshot;
  box: MatchBox;
  priceTolerancePct: number | null;
  matches: Match[];
  kept: Match[];
  broke: Match[];
  /** Every past session that was compared, matching or not */
  pool: Match[];
  keptPct: number | null;
  /** 95% range for the true rate, given how few sessions there are */
  keptRange: [number, number] | null;
  /** How often ANY day or week kept its low/high from this hour */
  baselineKeptPct: number | null;
  total: number;
}

export const DEFAULT_OPTIONS: OutcomeOptions = {
  side: 'high',
  compareHours: null,
  lookbackYears: 3,
  box: null,
  matchPrice: true,
  sameDayType: false,
};

export function periodStartMs(ms: number, period: Period): number {
  const len = period.hours * HOUR_MS;
  return Math.floor((ms - period.offsetMs) / len) * len + period.offsetMs;
}

export function groupCandles(candles: Candle[], period: Period): Session[] {
  const sessions: Session[] = [];
  let session: Session | null = null;
  let bar: Bar | null = null;
  for (const c of candles) {
    if (!(c.open > 0)) continue;
    const startMs = periodStartMs(c.time, period);
    const hour = Math.floor((c.time - startMs) / HOUR_MS / period.barHours) * period.barHours;
    if (!session || session.startMs !== startMs) {
      session = { startMs, open: c.open, close: c.close, bars: [], isWeekend: false, isComplete: false };
      sessions.push(session);
      bar = null;
    }
    if (!bar || bar.hour !== hour) {
      bar = { hour, open: c.open, high: c.high, low: c.low, close: c.close };
      session.bars.push(bar);
    } else {
      if (c.high > bar.high) bar.high = c.high;
      if (c.low < bar.low) bar.low = c.low;
      bar.close = c.close;
    }
    session.close = c.close;
  }
  for (const w of sessions) {
    const dow = new Date(w.startMs).getUTCDay();
    w.isWeekend = period.id === 'day' && (dow === 0 || dow === 6);
    w.isComplete =
      w.bars.length >= period.minBars &&
      w.bars[0].hour === 0 &&
      w.bars[w.bars.length - 1].hour === period.hours - period.barHours;
  }
  return sessions;
}

export function snapshotAt(session: Session, hours: number): Snapshot | null {
  let low = Infinity;
  let high = -Infinity;
  let lowHour = 0;
  let highHour = 0;
  let now = 0;
  for (const b of session.bars) {
    if (b.hour >= hours) break;
    if (b.low < low) {
      low = b.low;
      lowHour = b.hour;
    }
    if (b.high > high) {
      high = b.high;
      highHour = b.hour;
    }
    now = b.close;
  }
  if (!(now > 0)) return null;
  const pct = (p: number) => (p / session.open - 1) * 100;
  return { low, lowPct: pct(low), lowHour, high, highPct: pct(high), highHour, now, nowPct: pct(now) };
}

function buildMatch(session: Session, snap: Snapshot, hours: number, side: Side): Match {
  let postHigh = -Infinity;
  let postLow = Infinity;
  for (const b of session.bars) {
    if (b.hour < hours) continue;
    if (b.high > postHigh) postHigh = b.high;
    if (b.low < postLow) postLow = b.low;
  }
  const madeNewHigh = postHigh > snap.high;
  const madeNewLow = postLow < snap.low;
  return {
    startMs: session.startMs,
    kept: side === 'low' ? !madeNewLow : !madeNewHigh,
    snap,
    session: session,
    closePct: (session.close / session.open - 1) * 100,
    closeFromNowPct: (session.close / snap.now - 1) * 100,
    maxUpPct: Math.max(0, (postHigh / snap.now - 1) * 100),
    maxDownPct: Math.max(0, (1 - postLow / snap.now) * 100),
    madeNewHigh,
    madeNewLow,
  };
}

/** Wilson 95% interval, in percent. Honest about small samples. */
export function rateRange(hits: number, total: number): [number, number] | null {
  if (total <= 0) return null;
  const z = 1.96;
  const p = hits / total;
  const d = 1 + (z * z) / total;
  const mid = (p + (z * z) / (2 * total)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / d;
  return [Math.max(0, mid - half) * 100, Math.min(1, mid + half) * 100];
}

export function quantile(values: number[], q: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const i = q * (s.length - 1);
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

/** Latest finished "compare at" point of the period containing nowMs */
export function latestStepHours(nowMs: number, period: Period): number {
  return Math.floor((nowMs - periodStartMs(nowMs, period)) / (period.stepHours * HOUR_MS)) * period.stepHours;
}

export function analyzeTarget(
  sessions: Session[],
  target: Session,
  hours: number,
  options: OutcomeOptions,
  period: Period
): Omit<OutcomeAnalysis, 'isPrevious' | 'latestHours'> | null {
  const snap = snapshotAt(target, hours);
  if (!snap) return null;
  const { side } = options;
  const sidePct = (s: Snapshot) => (side === 'low' ? s.lowPct : s.highPct);
  const sideHour = (s: Snapshot) => (side === 'low' ? s.lowHour : s.highHour);

  const cutoff = target.startMs - options.lookbackYears * 365.25 * 24 * HOUR_MS;
  const pool: Match[] = [];
  for (const w of sessions) {
    if (!w.isComplete || w.startMs >= target.startMs || w.startMs < cutoff) continue;
    if (options.sameDayType && w.isWeekend !== target.isWeekend) continue;
    const s = snapshotAt(w, hours);
    if (s) pool.push(buildMatch(w, s, hours, side));
  }

  const find = (box: MatchBox, priceTol: number | null) =>
    pool.filter((m) => {
      const p = sidePct(m.snap);
      const h = sideHour(m.snap);
      return (
        p >= box.minPct &&
        p <= box.maxPct &&
        h >= box.fromHour &&
        h <= box.toHour &&
        (priceTol === null || Math.abs(m.snap.nowPct - snap.nowPct) <= priceTol)
      );
    });

  let box = options.box;
  let priceTolerancePct: number | null = null;
  let matches: Match[] = [];
  for (const [pTol, hTol, nowTol] of period.widen) {
    priceTolerancePct = options.matchPrice ? nowTol : null;
    if (!options.box) {
      const p = sidePct(snap);
      const h = sideHour(snap);
      box = {
        minPct: side === 'high' ? Math.max(0, p - pTol) : p - pTol,
        maxPct: side === 'low' ? Math.min(0, p + pTol) : p + pTol,
        fromHour: Math.max(0, h - hTol),
        toHour: Math.min(hours, h + hTol),
      };
    }
    matches = find(box!, priceTolerancePct);
    if (matches.length >= period.minMatches || (options.box && !options.matchPrice)) break;
  }

  const kept = matches.filter((m) => m.kept);
  return {
    period,
    target,
    hours,
    side,
    snap,
    box: box!,
    priceTolerancePct,
    matches,
    kept,
    broke: matches.filter((m) => !m.kept),
    pool,
    keptPct: matches.length ? (kept.length / matches.length) * 100 : null,
    keptRange: rateRange(kept.length, matches.length),
    baselineKeptPct: pool.length ? (pool.filter((m) => m.kept).length / pool.length) * 100 : null,
    total: pool.length,
  };
}

export function runOutcomeAnalysis(
  sessions: Session[],
  options: OutcomeOptions,
  period: Period,
  nowMs: number
): OutcomeAnalysis | null {
  if (!sessions.length) return null;
  const latestHours = latestStepHours(nowMs, period);
  let target = sessions[sessions.length - 1];
  let hours = options.compareHours ?? latestHours;
  let isPrevious = false;
  // An hour picked by hand may be earlier than the first one shown automatically
  const earliest = options.compareHours === null ? period.minHours : period.stepHours;
  // Too early in the period, or a step that has not happened yet: use the previous one
  if (hours < earliest || hours > latestHours || target.startMs !== periodStartMs(nowMs, period)) {
    const prev = [...sessions].reverse().find((w) => w.isComplete);
    if (!prev) return null;
    target = prev;
    isPrevious = true;
    if (hours < earliest) hours = period.fallbackHours;
  }
  const res = analyzeTarget(sessions, target, hours, options, period);
  return res && { ...res, isPrevious, latestHours };
}

export interface GroupStats {
  count: number;
  /** % from the current price */
  closeLowPct: number;
  closeMidPct: number;
  closeHighPct: number;
  upMidPct: number;
  upStretchPct: number;
  downMidPct: number;
  newHighs: number;
  newLows: number;
}

/** What happened after hour N. Close range is the middle 60% of sessions. */
export function groupStats(group: Match[]): GroupStats | null {
  if (!group.length) return null;
  const closes = group.map((m) => m.closeFromNowPct);
  const ups = group.map((m) => m.maxUpPct);
  return {
    count: group.length,
    closeLowPct: quantile(closes, 0.2)!,
    closeMidPct: quantile(closes, 0.5)!,
    closeHighPct: quantile(closes, 0.8)!,
    upMidPct: quantile(ups, 0.5)!,
    upStretchPct: quantile(ups, 0.8)!,
    downMidPct: quantile(group.map((m) => m.maxDownPct), 0.5)!,
    newHighs: group.filter((m) => m.madeNewHigh).length,
    newLows: group.filter((m) => m.madeNewLow).length,
  };
}

export interface TrackRecord {
  count: number;
  hitPct: number;
  baseHitPct: number;
  /** Improvement in probability score over always using the usual rate */
  edgePct: number;
  /** How often the close landed inside the middle-60% range */
  rangeHitPct: number;
}

/** Replays past sessions using only the sessions before each one. */
export function runTrackRecord(
  sessions: Session[],
  options: OutcomeOptions,
  period: Period,
  hours: number,
  sample = period.id === 'day' ? 250 : 104
): TrackRecord | null {
  let n = 0;
  let hits = 0;
  let baseHits = 0;
  let score = 0;
  let baseScore = 0;
  let inRange = 0;
  for (const session of sessions.filter((w) => w.isComplete).slice(-sample)) {
    const res = analyzeTarget(sessions, session, hours, { ...options, box: null }, period);
    if (!res || res.keptPct === null || res.baselineKeptPct === null || res.total < 30) continue;
    const actual = buildMatch(session, res.snap, hours, options.side);
    const y = actual.kept ? 1 : 0;
    const p = res.keptPct / 100;
    const q = res.baselineKeptPct / 100;
    const stats = groupStats(res.matches)!;
    n++;
    if (p >= 0.5 === actual.kept) hits++;
    if (q >= 0.5 === actual.kept) baseHits++;
    score += (p - y) ** 2;
    baseScore += (q - y) ** 2;
    if (actual.closeFromNowPct >= stats.closeLowPct && actual.closeFromNowPct <= stats.closeHighPct) inRange++;
  }
  if (!n) return null;
  return {
    count: n,
    hitPct: (hits / n) * 100,
    baseHitPct: (baseHits / n) * 100,
    edgePct: baseScore > 0 ? (1 - score / baseScore) * 100 : 0,
    rangeHitPct: (inRange / n) * 100,
  };
}

export function formatPrice(price: number): string {
  const d = price >= 1000 ? 0 : price >= 1 ? 2 : 5;
  return price.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

/** Points on a past line: % from its open at each candle close, starting with 0 at the open */
export function sessionPath(session: Session, period: Period): { hour: number; pct: number }[] {
  return [
    { hour: 0, pct: 0 },
    ...session.bars.map((b) => ({ hour: b.hour + period.barHours, pct: (b.close / session.open - 1) * 100 })),
  ];
}

export function formatHoursIn(hours: number): string {
  const d = Math.floor(hours / 24);
  const h = hours % 24;
  return [d ? `${d}d` : '', h ? `${h}h` : ''].filter(Boolean).join(' ');
}

/** Plain-English summary, also used for the copy button */
export function outcomeRead(a: OutcomeAnalysis): string[] {
  if (a.keptPct === null || !a.keptRange || a.baselineKeptPct === null) {
    return [`No past ${a.period.noun}s match. Make the box bigger or turn off price matching.`];
  }
  const name = a.side;
  const { noun, adjective } = a.period;
  const plural = `${noun}s`;
  const extreme = a.side === 'low' ? a.snap.low : a.snap.high;
  const holds = a.keptPct >= 50;
  const group = holds ? a.kept : a.broke;
  const st = groupStats(group)!;
  const at = (pct: number) => formatPrice(a.snap.now * (1 + pct / 100));
  const lines = [
    `${a.kept.length} of ${a.matches.length} similar ${plural} kept the ${name} (${a.keptPct.toFixed(0)}%). For any ${noun} at this point it is ${a.baselineKeptPct.toFixed(0)}%.`,
  ];
  if (a.keptRange[0] > a.baselineKeptPct) lines.push(`The ${name} at ${formatPrice(extreme)} is safer than usual.`);
  else if (a.keptRange[1] < a.baselineKeptPct) lines.push(`The ${name} at ${formatPrice(extreme)} is more at risk than usual.`);
  else
    lines.push(
      `With only ${a.matches.length} ${plural}, the true rate could be ${a.keptRange[0].toFixed(0)}–${a.keptRange[1].toFixed(0)}%, so treat this as a lean, not a signal.`
    );
  lines.push(
    `${noun === 'day' ? 'Days' : 'Weeks'} that ${holds ? 'kept' : 'took out'} the ${name} mostly closed between ${at(st.closeLowPct)} and ${at(st.closeHighPct)}, measured from the price at this point.`
  );
  lines.push(
    a.side === 'low'
      ? `${st.newHighs} of those ${st.count} still made a new ${adjective} high.`
      : `${st.newLows} of those ${st.count} still made a new ${adjective} low.`
  );
  return lines;
}

/** Fewer than this and a middle path means nothing */
export const MIN_SCENARIO = 5;

export interface PathPoint {
  hour: number;
  /** Prices: middle path, the middle 30% of sessions and the middle 60% */
  mid: number;
  inner: [number, number];
  outer: [number, number];
}

/** The usual path of a group on today's prices, starting from the open or from the price at hour N */
export function usualPath(group: Match[], a: OutcomeAnalysis, anchor: 'open' | 'now'): PathPoint[] {
  const byHour = new Map<number, number[]>();
  for (const m of group) {
    for (const p of sessionPath(m.session, a.period)) {
      if (anchor === 'now' && p.hour < a.hours) continue;
      const ratio = 1 + p.pct / 100;
      const price = anchor === 'open' ? a.target.open * ratio : (a.snap.now * ratio) / (1 + m.snap.nowPct / 100);
      const list = byHour.get(p.hour);
      if (list) list.push(price);
      else byHour.set(p.hour, [price]);
    }
  }
  return [...byHour]
    .filter(([, prices]) => prices.length >= group.length / 2)
    .sort((p, q) => p[0] - q[0])
    .map(([hour, prices]) => {
      const q = (v: number) => quantile(prices, v)!;
      return { hour, mid: q(0.5), inner: [q(0.35), q(0.65)], outer: [q(0.2), q(0.8)] };
    });
}

/** Up when the low held or the high broke, down when the high held or the low broke */
export function scenarioIsUp(side: Side, outcome: 'kept' | 'broke'): boolean {
  return (side === 'low') === (outcome === 'kept');
}

/** Prices that 80%, 50% and 20% of the group reached: over the whole session from the open, or after hour N from the price then */
export function reachLevels(
  group: Match[],
  a: OutcomeAnalysis,
  up: boolean,
  anchor: 'open' | 'now'
): { share: number; price: number; hit: boolean }[] {
  const fromOpen = anchor === 'open';
  const base = fromOpen ? a.target.open : a.snap.now;
  const moves = group.map((m) => {
    if (!fromOpen) return up ? m.maxUpPct : -m.maxDownPct;
    const edge = up ? Math.max(...m.session.bars.map((b) => b.high)) : Math.min(...m.session.bars.map((b) => b.low));
    return (edge / m.session.open - 1) * 100;
  });
  return [80, 50, 20].map((share) => {
    const price = base * (1 + quantile(moves, up ? 1 - share / 100 : share / 100)! / 100);
    return { share, price, hit: fromOpen && (up ? a.snap.high >= price : a.snap.low <= price) };
  });
}

/** Where and when each past session made its high (or low): of the whole session, or of the time after hour N */
export function extremePoints(group: Match[], a: OutcomeAnalysis, up: boolean, anchor: 'open' | 'now'): { hour: number; price: number }[] {
  const from = anchor === 'open' ? 0 : a.hours;
  return group.map((m) => {
    let best = up ? -Infinity : Infinity;
    let hour = from;
    for (const b of m.session.bars) {
      if (b.hour < from) continue;
      if (up ? b.high > best : b.low < best) {
        best = up ? b.high : b.low;
        hour = b.hour;
      }
    }
    return { hour, price: anchor === 'open' ? (best / m.session.open) * a.target.open : (best / m.snap.now) * a.snap.now };
  });
}

/** "Most" of the group */
const WINDOW_SHARE = 0.6;

export interface TimeWindow {
  fromHour: number;
  toHour: number;
  /** Middle 60% of the prices made inside the window */
  low: number;
  high: number;
  /** % of the group that made it inside the window, and % of all past sessions with the same outcome */
  share: number;
  usualShare: number;
  /** % of the group that had already made it by hour N */
  doneShare: number;
}

/** The shortest window in which most of the group made its high (or low). Null when the times are spread out. */
export function extremeWindow(group: Match[], a: OutcomeAnalysis, up: boolean, anchor: 'open' | 'now'): TimeWindow | null {
  if (group.length < MIN_SCENARIO) return null;
  const points = extremePoints(group, a, up, anchor);
  const start = anchor === 'open' ? 0 : a.hours;
  const total = a.period.hours;
  const grid = a.period.id === 'day' ? 1 : 6;
  const inside = (list: { hour: number }[], from: number, to: number) => list.filter((p) => p.hour >= from && p.hour < to);
  const pct = (n: number, d: number) => (d ? (n / d) * 100 : 0);
  // Even with no pattern at all, 60% of the time holds 60% of the lows, so a longer window says nothing
  for (let len = grid; len < (total - start) * WINDOW_SHARE; len += grid) {
    let best: { from: number; count: number } | null = null;
    for (let from = start; from + len <= total; from += grid) {
      const count = inside(points, from, from + len).length;
      if (count >= points.length * WINDOW_SHARE && count > (best?.count ?? 0)) best = { from, count };
    }
    if (!best) continue;
    const to = best.from + len;
    const prices = inside(points, best.from, to).map((p) => (p as { price: number }).price);
    const same = extremePoints(a.pool.filter((m) => m.kept === group[0].kept), a, up, anchor);
    return {
      fromHour: best.from,
      toHour: to,
      low: quantile(prices, 0.2)!,
      high: quantile(prices, 0.8)!,
      share: pct(best.count, points.length),
      usualShare: pct(inside(same, best.from, to).length, same.length),
      doneShare: pct(points.filter((p) => p.hour < a.hours).length, points.length),
    };
  }
  return null;
}

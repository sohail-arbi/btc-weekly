import type { Candle } from './types.ts';

export const HOUR_MS = 3600000;
export const WEEK_HOURS = 168;
export const WEEK_MS = WEEK_HOURS * HOUR_MS;
export const STEP_HOURS = 12;
/** 1970-01-05 was a Monday, so weeks run Monday 00:00 UTC to Monday 00:00 UTC */
const MONDAY_OFFSET_MS = 4 * 24 * HOUR_MS;
const MIN_BARS_PER_WEEK = 160;

export type WeekSide = 'low' | 'high';

export interface HourBar {
  /** Hours since the weekly open (0..167) */
  hour: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface Week {
  startMs: number;
  open: number;
  close: number;
  bars: HourBar[];
  isComplete: boolean;
}

/** Where the week stood after N hours. Percentages are measured from the weekly open. */
export interface WeekSnapshot {
  low: number;
  lowPct: number;
  lowHour: number;
  high: number;
  highPct: number;
  highHour: number;
  now: number;
  nowPct: number;
}

/** The search area: past weeks match when their low (or high) formed inside it */
export interface MatchBox {
  minPct: number;
  maxPct: number;
  fromHour: number;
  toHour: number;
}

export interface WeekMatch {
  startMs: number;
  kept: boolean;
  snap: WeekSnapshot;
  /** % from the weekly open for each hour-close, starting with 0 at the open */
  path: { hour: number; pct: number }[];
  closePct: number;
  closeFromNowPct: number;
  /** Furthest move after hour N, measured from the price at hour N */
  maxUpPct: number;
  maxDownPct: number;
  madeNewHigh: boolean;
  madeNewLow: boolean;
}

export interface WeeklyOptions {
  side: WeekSide;
  /** null = latest finished 12-hour step */
  compareHours: number | null;
  lookbackYears: number;
  /** null = build the box around this week's own low/high and widen until there are enough weeks */
  box: MatchBox | null;
  /** Also require a similar price at hour N */
  matchPrice: boolean;
  minWeeks: number;
}

export interface WeeklyAnalysis {
  target: Week;
  isPreviousWeek: boolean;
  hours: number;
  latestHours: number;
  side: WeekSide;
  snap: WeekSnapshot;
  box: MatchBox;
  priceTolerancePct: number | null;
  matches: WeekMatch[];
  kept: WeekMatch[];
  broke: WeekMatch[];
  keptPct: number | null;
  /** 95% range for the true rate, given how few weeks there are */
  keptRange: [number, number] | null;
  /** How often ANY week kept its low/high from this hour */
  baselineKeptPct: number | null;
  totalWeeks: number;
}

export const DEFAULT_WEEKLY_OPTIONS: WeeklyOptions = {
  side: 'low',
  compareHours: null,
  lookbackYears: 5,
  box: null,
  matchPrice: true,
  minWeeks: 15,
};

export function weekStartMs(ms: number): number {
  return Math.floor((ms - MONDAY_OFFSET_MS) / WEEK_MS) * WEEK_MS + MONDAY_OFFSET_MS;
}

export function groupCandlesIntoWeeks(candles: Candle[]): Week[] {
  const weeks: Week[] = [];
  let week: Week | null = null;
  let bar: HourBar | null = null;
  for (const c of candles) {
    if (!(c.open > 0)) continue;
    const startMs = weekStartMs(c.time);
    const hour = Math.floor((c.time - startMs) / HOUR_MS);
    if (!week || week.startMs !== startMs) {
      week = { startMs, open: c.open, close: c.close, bars: [], isComplete: false };
      weeks.push(week);
      bar = null;
    }
    if (!bar || bar.hour !== hour) {
      bar = { hour, open: c.open, high: c.high, low: c.low, close: c.close };
      week.bars.push(bar);
    } else {
      if (c.high > bar.high) bar.high = c.high;
      if (c.low < bar.low) bar.low = c.low;
      bar.close = c.close;
    }
    week.close = c.close;
  }
  for (const w of weeks) {
    w.isComplete =
      w.bars.length >= MIN_BARS_PER_WEEK && w.bars[0].hour === 0 && w.bars[w.bars.length - 1].hour === WEEK_HOURS - 1;
  }
  return weeks;
}

export function snapshotWeek(week: Week, hours: number): WeekSnapshot | null {
  let low = Infinity;
  let high = -Infinity;
  let lowHour = 0;
  let highHour = 0;
  let now = 0;
  for (const b of week.bars) {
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
  const pct = (p: number) => (p / week.open - 1) * 100;
  return { low, lowPct: pct(low), lowHour, high, highPct: pct(high), highHour, now, nowPct: pct(now) };
}

function buildMatch(week: Week, snap: WeekSnapshot, hours: number, side: WeekSide): WeekMatch {
  let postHigh = -Infinity;
  let postLow = Infinity;
  const path = [{ hour: 0, pct: 0 }];
  for (const b of week.bars) {
    path.push({ hour: b.hour + 1, pct: (b.close / week.open - 1) * 100 });
    if (b.hour < hours) continue;
    if (b.high > postHigh) postHigh = b.high;
    if (b.low < postLow) postLow = b.low;
  }
  const madeNewHigh = postHigh > snap.high;
  const madeNewLow = postLow < snap.low;
  return {
    startMs: week.startMs,
    kept: side === 'low' ? !madeNewLow : !madeNewHigh,
    snap,
    path,
    closePct: (week.close / week.open - 1) * 100,
    closeFromNowPct: (week.close / snap.now - 1) * 100,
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

/** [price tolerance %, time tolerance hours, current-price tolerance %], tried in order */
const WIDEN_STEPS: [number, number, number][] = [
  [0.75, 8, 1.5],
  [1, 12, 2],
  [1.25, 16, 2.5],
  [1.5, 20, 3],
  [2, 24, 3.5],
  [2.5, 30, 4],
  [3, 36, 5],
];

/** Latest finished 12-hour step of the week containing nowMs (0..13) times 12 */
export function latestStepHours(nowMs: number): number {
  return Math.floor((nowMs - weekStartMs(nowMs)) / (STEP_HOURS * HOUR_MS)) * STEP_HOURS;
}

export function analyzeTargetWeek(
  weeks: Week[],
  target: Week,
  hours: number,
  options: WeeklyOptions
): Omit<WeeklyAnalysis, 'isPreviousWeek' | 'latestHours'> | null {
  const snap = snapshotWeek(target, hours);
  if (!snap) return null;
  const { side } = options;
  const sidePct = (s: WeekSnapshot) => (side === 'low' ? s.lowPct : s.highPct);
  const sideHour = (s: WeekSnapshot) => (side === 'low' ? s.lowHour : s.highHour);

  const cutoff = target.startMs - options.lookbackYears * 365.25 * 24 * HOUR_MS;
  const pool: WeekMatch[] = [];
  for (const w of weeks) {
    if (!w.isComplete || w.startMs >= target.startMs || w.startMs < cutoff) continue;
    const s = snapshotWeek(w, hours);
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
  let matches: WeekMatch[] = [];
  for (const [pTol, hTol, nowTol] of WIDEN_STEPS) {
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
    if (matches.length >= options.minWeeks || (options.box && !options.matchPrice)) break;
  }

  const kept = matches.filter((m) => m.kept);
  return {
    target,
    hours,
    side,
    snap,
    box: box!,
    priceTolerancePct,
    matches,
    kept,
    broke: matches.filter((m) => !m.kept),
    keptPct: matches.length ? (kept.length / matches.length) * 100 : null,
    keptRange: rateRange(kept.length, matches.length),
    baselineKeptPct: pool.length ? (pool.filter((m) => m.kept).length / pool.length) * 100 : null,
    totalWeeks: pool.length,
  };
}

export function runWeeklyAnalysis(weeks: Week[], options: WeeklyOptions, nowMs: number): WeeklyAnalysis | null {
  if (!weeks.length) return null;
  const latestHours = latestStepHours(nowMs);
  let target = weeks[weeks.length - 1];
  let hours = options.compareHours ?? latestHours;
  let isPreviousWeek = false;
  // First 12 hours of a week, or a step that has not happened yet: use last week
  if (hours < STEP_HOURS || hours > latestHours || target.startMs !== weekStartMs(nowMs)) {
    const prev = [...weeks].reverse().find((w) => w.isComplete);
    if (!prev) return null;
    target = prev;
    isPreviousWeek = true;
    if (hours < STEP_HOURS) hours = 84;
  }
  const res = analyzeTargetWeek(weeks, target, hours, options);
  return res && { ...res, isPreviousWeek, latestHours };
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

/** What happened after hour N. Close range is the middle 60% of weeks. */
export function groupStats(group: WeekMatch[]): GroupStats | null {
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
  weeks: number;
  hitPct: number;
  baseHitPct: number;
  /** Improvement in probability score over always using the usual rate */
  edgePct: number;
  /** How often the close landed inside the middle-60% range */
  rangeHitPct: number;
}

/** Replays past weeks using only the weeks before each one. */
export function runWeeklyTrackRecord(
  weeks: Week[],
  options: WeeklyOptions,
  hours: number,
  sampleWeeks = 104
): TrackRecord | null {
  let n = 0;
  let hits = 0;
  let baseHits = 0;
  let score = 0;
  let baseScore = 0;
  let inRange = 0;
  for (const week of weeks.filter((w) => w.isComplete).slice(-sampleWeeks)) {
    const res = analyzeTargetWeek(weeks, week, hours, { ...options, box: null });
    if (!res || res.keptPct === null || res.baselineKeptPct === null || res.totalWeeks < 30) continue;
    const actual = buildMatch(week, res.snap, hours, options.side);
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
    weeks: n,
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

export function formatHoursIn(hours: number): string {
  const d = Math.floor(hours / 24);
  const h = hours % 24;
  return [d ? `${d}d` : '', h ? `${h}h` : ''].filter(Boolean).join(' ');
}

/** Plain-English summary, also used for the copy button */
export function weeklyRead(a: WeeklyAnalysis): string[] {
  if (a.keptPct === null || !a.keptRange || a.baselineKeptPct === null) {
    return ['No past weeks match. Make the box bigger or turn off price matching.'];
  }
  const name = a.side;
  const extreme = a.side === 'low' ? a.snap.low : a.snap.high;
  const holds = a.keptPct >= 50;
  const group = holds ? a.kept : a.broke;
  const st = groupStats(group)!;
  const at = (pct: number) => formatPrice(a.snap.now * (1 + pct / 100));
  const lines = [
    `${a.kept.length} of ${a.matches.length} similar weeks kept the ${name} (${a.keptPct.toFixed(0)}%). For any week at this point it is ${a.baselineKeptPct.toFixed(0)}%.`,
  ];
  if (a.keptRange[0] > a.baselineKeptPct) lines.push(`The ${name} at ${formatPrice(extreme)} is safer than usual.`);
  else if (a.keptRange[1] < a.baselineKeptPct) lines.push(`The ${name} at ${formatPrice(extreme)} is more at risk than usual.`);
  else
    lines.push(
      `With only ${a.matches.length} weeks, the true rate could be ${a.keptRange[0].toFixed(0)}–${a.keptRange[1].toFixed(0)}%, so treat this as a lean, not a signal.`
    );
  lines.push(
    `Weeks that ${holds ? 'kept' : 'took out'} the ${name} mostly closed between ${at(st.closeLowPct)} and ${at(st.closeHighPct)}, measured from the price at this point.`
  );
  lines.push(
    a.side === 'low'
      ? `${st.newHighs} of those ${st.count} still made a new weekly high.`
      : `${st.newLows} of those ${st.count} still made a new weekly low.`
  );
  return lines;
}

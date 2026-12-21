import type { AnalogConfig, MatchMode } from './config.ts';
import { parseTimingCutoffMinutes } from './config.ts';
import type { Candle, UtcSession } from './types.ts';
import { FIFTEEN_MIN_MS, ONE_DAY_MS, getCompletedUtcHours } from './dataLoader.ts';
import { formatUtcHhmmWithPkt } from './time.ts';

export type OutcomeKind = 'kept' | 'tookOut';
export type OutcomeFilter = 'all' | 'kept' | 'tookOut';

/** Snapshot of a session up to compareAtHour (00:00 UTC through hour N) */
export interface SessionSnapshot {
  date: string;
  dayOfWeek: number;
  startMs: number;
  open: number;
  anchorPrice: number;
  highSoFar: number;
  lowSoFar: number;
  /** (highSoFar - open) / open * 100 */
  highSoFarPct: number;
  /** (lowSoFar - open) / open * 100 */
  lowSoFarPct: number;
  /** (anchorPrice - highSoFar) / highSoFar * 100 (<= 0) */
  currentFromHighPct: number;
  /** (anchorPrice - lowSoFar) / lowSoFar * 100 (>= 0) */
  currentFromLowPct: number;
  /** Fractional UTC hour (0..N) when highSoFar occurred */
  hourOfHighSoFar: number;
  /** Fractional UTC hour (0..N) when lowSoFar occurred */
  hourOfLowSoFar: number;
  /** Index of last candle inside [00:00, N:00) UTC */
  anchorCandleIndex: number;
}

export interface AnalogPathPoint {
  /** Offset in minutes from hour N (0 .. (24 - N) * 60) */
  offsetMin: number;
  /** Fractional UTC hour (N .. 24) */
  utcHour: number;
  /** Rescaled price anchored to target session's hour-N close */
  price: number;
  /** Percent change vs this historical day's own hour-N price */
  pctFromAnchor: number;
}

export interface MatchedDay {
  date: string;
  displayDate: string;
  dayOfWeek: number;
  outcome: OutcomeKind;
  matchDistance: number;
  snapshot: SessionSnapshot;
  /** Full-session final high / low / close */
  finalHigh: number;
  finalLow: number;
  finalClose: number;
  /** Final session extreme UTC time in minutes past midnight (0..1439) */
  finalExtremeMinute: number;
  /** UTC hour bucket (0..23) of the final extreme */
  finalExtremeHour: number;
  /** Close change (%) relative to hour-N anchor price */
  closeFromAnchorPct: number;
  /**
   * For kept days: how far below highSoFar the post-N max traded (% >= 0, closer to 0 = tighter retest).
   * For similarLows kept days: how far above lowSoFar the post-N min traded (% >= 0).
   */
  keptRetracePct: number | null;
  /**
   * For took-out days: extension beyond highSoFar / lowSoFar (% >= 0).
   */
  breakoutExtensionPct: number | null;
  /** Post-N path rescaled onto today's anchor price */
  path: AnalogPathPoint[];
  /** End-of-day % change vs hour-N anchor */
  endPct: number;
  /** End-of-day projected price on today's anchor */
  endPrice: number;
}

export interface PercentileLevel {
  percentile: number;
  pct: number;
  price: number;
}

export interface HistogramBin {
  hour: number;
  label: string;
  count: number;
  pct: number;
}

export interface GroupSummary {
  count: number;
  pctOfMatches: number;
  meanClosePct: number | null;
  medianClosePct: number | null;
  meanClosePrice: number | null;
  medianClosePrice: number | null;
}

export interface KeyLevelResult {
  label: 'KEY HIGH' | 'KEY LOW';
  percentile: number;
  retracePct: number;
  price: number;
  sampleCount: number;
}

export interface BreakoutStats {
  count: number;
  histogram: HistogramBin[];
  afterCutoffCount: number;
  afterCutoffPct: number;
  timingCutoffUtc: string;
  extensionLevels: PercentileLevel[];
}

export interface PathBandPoint {
  offsetMin: number;
  utcHour: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p50Pct: number;
}

export interface GroupPathSummary {
  count: number;
  points: PathBandPoint[];
  endP50: number;
  endP50Pct: number;
  endP25: number;
  endP75: number;
}

export interface GroupPathRangeStats {
  count: number;
  /** Median max upside from anchor after hour N (% >= 0) */
  medMaxUpPct: number;
  medMaxUpPrice: number;
  /** 75th percentile max upside from anchor after hour N (% >= 0) */
  p75MaxUpPct: number;
  p75MaxUpPrice: number;
  /** Median max downside from anchor after hour N (% >= 0, magnitude) */
  medMaxDownPct: number;
  medMaxDownPrice: number;
  /** 75th percentile max downside from anchor after hour N (% >= 0, magnitude) */
  p75MaxDownPct: number;
  p75MaxDownPrice: number;
  /** Median post-N high-low range (% of anchor) */
  medRangePct: number;
}

export type SampleQualityTier = 'strong' | 'decent' | 'low';

export interface SampleQuality {
  tier: SampleQualityTier;
  label: string;
  detail: string;
}

export interface CalibrationDayResult {
  date: string;
  displayDate: string;
  matches: number;
  toleranceUsedPct: number;
  predKeptPct: number;
  actualOutcome: OutcomeKind;
  hit: boolean;
  stayedWithinKey: boolean | null;
}

export interface CalibrationResult {
  testedDays: number;
  compareAtHour: number;
  mode: MatchMode;
  hitCount: number;
  hitRatePct: number;
  avgPredKeptPct: number;
  actualKeptPct: number;
  actualKeptCount: number;
  actualTookOutCount: number;
  keyHoldCount: number;
  keyHoldTotal: number;
  keyHoldRatePct: number | null;
  brierScore: number;
  calibrationLabel: 'Well calibrated' | 'Moderate' | 'Noisy';
  recentDays: CalibrationDayResult[];
}

export interface ModeMetrics {
  mode: MatchMode;
  keptLabel: string;
  tookOutLabel: string;
  extremeLabel: string;
  totalEligible: number;
  toleranceUsedPct: number;
  autoWidened: boolean;
  totalMatches: number;
  samplePctOfAll: number;
  isSmallSample: boolean;
  sampleQuality: SampleQuality;
  kept: GroupSummary;
  tookOut: GroupSummary;
  keptBands: GroupPathSummary | null;
  tookOutBands: GroupPathSummary | null;
  allPathRange: GroupPathRangeStats | null;
  keptPathRange: GroupPathRangeStats | null;
  tookOutPathRange: GroupPathRangeStats | null;
  keyLevel: KeyLevelResult | null;
  breakout: BreakoutStats;
  matches: MatchedDay[];
  closestMatches: MatchedDay[];
  highExtreme: MatchedDay | null;
  lowExtreme: MatchedDay | null;
  planSentences: string[];
}

export interface AnalogAnalysisResult {
  targetSession: UtcSession;
  targetSnapshot: SessionSnapshot;
  compareAtHour: number;
  isLiveMode: boolean;
  isYesterdayFallback: boolean;
  fallbackNote: string | null;
  completedUtcHours: number;
  /** Active mode result (respects config.matchMode) */
  primary: ModeMetrics;
  /** Companion stats for HIGH and LOW expandable LIVE METRICS rows */
  highMetrics: ModeMetrics;
  lowMetrics: ModeMetrics;
  /** Available historical session count inside lookback + weekday filter */
  eligibleDayCount: number;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatShortUtcDate(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  const y = parts[0];
  const m = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  const d = parseInt(parts[2], 10);
  return `${d} ${MONTH_SHORT[m]} ${y}`;
}

/** Linear-interpolation percentile (0–100) on a numeric array. Pure. */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const clamped = Math.max(0, Math.min(100, p));
  const idx = (clamped / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

export function mean(values: number[]): number | null {
  if (!values.length) return null;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

export function median(values: number[]): number | null {
  return percentile(values, 50);
}

/** Extracts hour/minute-of-day in UTC from timestamp ms */
function utcMinuteOfDay(ms: number): number {
  const d = new Date(ms);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

/**
 * Computes intraday snapshot for a UTC session up to (but not including) hour N:00 UTC.
 * e.g. compareAtHour = 8 covers candles from 00:00 through 07:45 (8 full hours).
 */
export function computeSessionSnapshot(session: UtcSession, compareAtHour: number): SessionSnapshot | null {
  const clampedHour = Math.max(1, Math.min(23, Math.round(compareAtHour)));
  const cutoffMs = session.startMs + clampedHour * 60 * 60 * 1000;
  const candles = session.candles;
  if (!candles.length) return null;

  let anchorIdx = -1;
  let highSoFar = -Infinity;
  let lowSoFar = Infinity;
  let highTime = candles[0].time;
  let lowTime = candles[0].time;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (c.time >= cutoffMs) break;
    anchorIdx = i;
    if (c.high > highSoFar) {
      highSoFar = c.high;
      highTime = c.time;
    }
    if (c.low < lowSoFar) {
      lowSoFar = c.low;
      lowTime = c.time;
    }
  }

  if (anchorIdx < 0) return null;

  const open = session.open;
  const anchorPrice = candles[anchorIdx].close;
  if (!(open > 0) || !(anchorPrice > 0) || !(highSoFar > 0) || !(lowSoFar > 0)) return null;

  return {
    date: session.date,
    dayOfWeek: session.dayOfWeek,
    startMs: session.startMs,
    open,
    anchorPrice,
    highSoFar,
    lowSoFar,
    highSoFarPct: ((highSoFar - open) / open) * 100,
    lowSoFarPct: ((lowSoFar - open) / open) * 100,
    currentFromHighPct: ((anchorPrice - highSoFar) / highSoFar) * 100,
    currentFromLowPct: ((anchorPrice - lowSoFar) / lowSoFar) * 100,
    hourOfHighSoFar: (highTime - session.startMs) / (60 * 60 * 1000),
    hourOfLowSoFar: (lowTime - session.startMs) / (60 * 60 * 1000),
    anchorCandleIndex: anchorIdx,
  };
}

/** Filters historical sessions by lookback window and UTC weekday filter, excluding targetSession */
export function filterEligibleSessions(
  sessions: UtcSession[],
  targetSession: UtcSession,
  config: Pick<AnalogConfig, 'lookback' | 'dayFilter' | 'customWeekdays'>
): UtcSession[] {
  const daysBack =
    config.lookback === '6m'
      ? 183
      : config.lookback === '1y'
      ? 365
      : config.lookback === '2y'
      ? 731
      : config.lookback === '3y'
      ? 1096
      : 1827;
  const cutoffMs = targetSession.startMs - daysBack * ONE_DAY_MS;
  const allowedDays =
    config.dayFilter === 'all'
      ? null
      : config.dayFilter === 'weekdays'
      ? new Set([1, 2, 3, 4, 5])
      : new Set(config.customWeekdays.length ? config.customWeekdays : [1, 2, 3, 4, 5]);

  const out: UtcSession[] = [];
  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i];
    if (s.date >= targetSession.date) continue;
    if (!s.isComplete) continue;
    if (s.startMs < cutoffMs) continue;
    if (allowedDays && !allowedDays.has(s.dayOfWeek)) continue;
    out.push(s);
  }
  return out;
}

/**
 * Classifies one historical matched day for the period after hour N (hour N -> close)
 * and builds its rescaled path anchored onto targetAnchorPrice.
 */
export function classifyHistoricalDay(
  session: UtcSession,
  snapshot: SessionSnapshot,
  mode: MatchMode,
  compareAtHour: number,
  targetAnchorPrice: number,
  matchDistance: number
): MatchedDay {
  const postCandles: Candle[] = session.candles.slice(snapshot.anchorCandleIndex + 1);
  const cutoffMs = session.startMs + compareAtHour * 60 * 60 * 1000;

  let postMax = -Infinity;
  let postMin = Infinity;
  let finalHigh = snapshot.highSoFar;
  let finalLow = snapshot.lowSoFar;
  let finalHighTime = session.startMs + snapshot.hourOfHighSoFar * 3600000;
  let finalLowTime = session.startMs + snapshot.hourOfLowSoFar * 3600000;

  for (let i = 0; i < postCandles.length; i++) {
    const c = postCandles[i];
    if (c.high > postMax) postMax = c.high;
    if (c.low < postMin) postMin = c.low;
    if (c.high > finalHigh) {
      finalHigh = c.high;
      finalHighTime = c.time;
    }
    if (c.low < finalLow) {
      finalLow = c.low;
      finalLowTime = c.time;
    }
  }

  // Fallback if somehow no post candles exist
  if (!Number.isFinite(postMax)) postMax = snapshot.anchorPrice;
  if (!Number.isFinite(postMin)) postMin = snapshot.anchorPrice;

  const isHighMode = mode === 'similarHighs';
  const brokeExtreme = isHighMode ? postMax > snapshot.highSoFar : postMin < snapshot.lowSoFar;
  const outcome: OutcomeKind = brokeExtreme ? 'tookOut' : 'kept';

  const keptRetracePct =
    outcome === 'kept'
      ? isHighMode
        ? Math.max(0, ((snapshot.highSoFar - postMax) / snapshot.highSoFar) * 100)
        : Math.max(0, ((postMin - snapshot.lowSoFar) / snapshot.lowSoFar) * 100)
      : null;

  const breakoutExtensionPct =
    outcome === 'tookOut'
      ? isHighMode
        ? Math.max(0, ((finalHigh - snapshot.highSoFar) / snapshot.highSoFar) * 100)
        : Math.max(0, ((snapshot.lowSoFar - finalLow) / snapshot.lowSoFar) * 100)
      : null;

  const finalExtremeTime = isHighMode ? finalHighTime : finalLowTime;
  const finalExtremeMinute = utcMinuteOfDay(finalExtremeTime);
  const finalExtremeHour = Math.floor(finalExtremeMinute / 60);

  // Build path anchored at offsetMin = 0 (hour N) -> end of session
  const path: AnalogPathPoint[] = [
    {
      offsetMin: 0,
      utcHour: compareAtHour,
      price: targetAnchorPrice,
      pctFromAnchor: 0,
    },
  ];
  for (let i = 0; i < postCandles.length; i++) {
    const c = postCandles[i];
    const offsetMin = Math.round((c.time + FIFTEEN_MIN_MS - cutoffMs) / 60000);
    const pct = ((c.close - snapshot.anchorPrice) / snapshot.anchorPrice) * 100;
    path.push({
      offsetMin: Math.max(15, offsetMin),
      utcHour: compareAtHour + offsetMin / 60,
      price: targetAnchorPrice * (1 + pct / 100),
      pctFromAnchor: pct,
    });
  }

  const endPct = ((session.close - snapshot.anchorPrice) / snapshot.anchorPrice) * 100;
  const endPrice = targetAnchorPrice * (1 + endPct / 100);

  return {
    date: session.date,
    displayDate: formatShortUtcDate(session.date),
    dayOfWeek: session.dayOfWeek,
    outcome,
    matchDistance,
    snapshot,
    finalHigh,
    finalLow,
    finalClose: session.close,
    finalExtremeMinute,
    finalExtremeHour,
    closeFromAnchorPct: endPct,
    keptRetracePct,
    breakoutExtensionPct,
    path,
    endPct,
    endPrice,
  };
}

function buildGroupSummary(days: MatchedDay[], totalMatches: number, anchorPrice: number): GroupSummary {
  const closePcts = days.map((d) => d.closeFromAnchorPct);
  const avg = mean(closePcts);
  const med = median(closePcts);
  return {
    count: days.length,
    pctOfMatches: totalMatches > 0 ? (days.length / totalMatches) * 100 : 0,
    meanClosePct: avg,
    medianClosePct: med,
    meanClosePrice: avg !== null ? anchorPrice * (1 + avg / 100) : null,
    medianClosePrice: med !== null ? anchorPrice * (1 + med / 100) : null,
  };
}

function formatPricePlain(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function computeGroupPathBands(
  days: MatchedDay[],
  compareAtHour: number,
  anchorPrice: number
): GroupPathSummary | null {
  if (!days.length) return null;
  const maxOffset = Math.max(15, (24 - compareAtHour) * 60);
  const buckets = new Map<number, number[]>();

  for (let i = 0; i < days.length; i++) {
    const path = days[i].path;
    for (let j = 0; j < path.length; j++) {
      const pt = path[j];
      if (pt.offsetMin < 0 || pt.offsetMin > maxOffset) continue;
      const bucketKey = Math.round(pt.offsetMin / 15) * 15;
      let arr = buckets.get(bucketKey);
      if (!arr) {
        arr = [];
        buckets.set(bucketKey, arr);
      }
      arr.push(pt.pctFromAnchor);
    }
  }

  const sortedOffsets = Array.from(buckets.keys()).sort((a, b) => a - b);
  if (sortedOffsets.length < 2) return null;

  const points: PathBandPoint[] = [];
  for (const offsetMin of sortedOffsets) {
    const vals = buckets.get(offsetMin)!;
    if (vals.length === 0) continue;
    const p10Pct = percentile(vals, 10) ?? 0;
    const p25Pct = percentile(vals, 25) ?? 0;
    const p50Pct = percentile(vals, 50) ?? 0;
    const p75Pct = percentile(vals, 75) ?? 0;
    const p90Pct = percentile(vals, 90) ?? 0;
    points.push({
      offsetMin,
      utcHour: compareAtHour + offsetMin / 60,
      p10: anchorPrice * (1 + p10Pct / 100),
      p25: anchorPrice * (1 + p25Pct / 100),
      p50: anchorPrice * (1 + p50Pct / 100),
      p75: anchorPrice * (1 + p75Pct / 100),
      p90: anchorPrice * (1 + p90Pct / 100),
      p50Pct,
    });
  }

  if (points.length < 2) return null;
  const last = points[points.length - 1];
  return {
    count: days.length,
    points,
    endP50: last.p50,
    endP50Pct: last.p50Pct,
    endP25: last.p25,
    endP75: last.p75,
  };
}

function computeGroupPathRangeStats(days: MatchedDay[], anchorPrice: number): GroupPathRangeStats | null {
  if (!days.length) return null;
  const maxUps: number[] = [];
  const maxDowns: number[] = [];
  const ranges: number[] = [];

  for (let i = 0; i < days.length; i++) {
    const path = days[i].path;
    let maxPct = 0;
    let minPct = 0;
    for (let j = 0; j < path.length; j++) {
      const pct = path[j].pctFromAnchor;
      if (pct > maxPct) maxPct = pct;
      if (pct < minPct) minPct = pct;
    }
    maxUps.push(maxPct);
    maxDowns.push(Math.abs(minPct));
    ranges.push(maxPct - minPct);
  }

  const medMaxUpPct = percentile(maxUps, 50) ?? 0;
  const p75MaxUpPct = percentile(maxUps, 75) ?? 0;
  const medMaxDownPct = percentile(maxDowns, 50) ?? 0;
  const p75MaxDownPct = percentile(maxDowns, 75) ?? 0;
  const medRangePct = percentile(ranges, 50) ?? 0;

  return {
    count: days.length,
    medMaxUpPct,
    medMaxUpPrice: anchorPrice * (1 + medMaxUpPct / 100),
    p75MaxUpPct,
    p75MaxUpPrice: anchorPrice * (1 + p75MaxUpPct / 100),
    medMaxDownPct,
    medMaxDownPrice: anchorPrice * (1 - medMaxDownPct / 100),
    p75MaxDownPct,
    p75MaxDownPrice: anchorPrice * (1 - p75MaxDownPct / 100),
    medRangePct,
  };
}

function computeSampleQuality(
  totalMatches: number,
  toleranceUsedPct: number,
  keptPct: number,
  tookOutPct: number,
  minSampleSize: number
): SampleQuality {
  const skew = Math.abs(keptPct - tookOutPct);
  if (totalMatches < minSampleSize) {
    return {
      tier: 'low',
      label: 'LOW SAMPLE',
      detail: `Only ${totalMatches} matched days — wide uncertainty`,
    };
  }
  if (toleranceUsedPct <= 0.75 && skew >= 15) {
    return {
      tier: 'strong',
      label: 'STRONG SAMPLE',
      detail: `${totalMatches} days · tight ±${toleranceUsedPct.toFixed(2)}% match · clear ${Math.max(keptPct, tookOutPct).toFixed(0)}% lean`,
    };
  }
  return {
    tier: 'decent',
    label: 'DECENT SAMPLE',
    detail: `${totalMatches} days · ±${toleranceUsedPct.toFixed(2)}% tolerance · ${skew < 15 ? 'mixed split' : 'clear lean'}`,
  };
}

function buildPlanSentences(
  mode: MatchMode,
  keyLevel: KeyLevelResult | null,
  breakout: BreakoutStats,
  keptPct: number,
  tookOutPct: number,
  totalMatches: number
): string[] {
  if (totalMatches === 0) {
    return ['No historical days matched these criteria. Try widening tolerance or switching to All days.'];
  }

  const sentences: string[] = [];
  const isHigh = mode === 'similarHighs';

  if (keyLevel) {
    const pStr = formatPricePlain(keyLevel.price);
    if (isHigh) {
      sentences.push(`Below ${pStr}: today still matches kept-the-high days (${keptPct.toFixed(0)}% kept).`);
      sentences.push(`Above ${pStr}: high likely goes (${tookOutPct.toFixed(0)}% broke out).`);
    } else {
      sentences.push(`Above ${pStr}: today still matches kept-the-low days (${keptPct.toFixed(0)}% kept).`);
      sentences.push(`Below ${pStr}: low likely goes (${tookOutPct.toFixed(0)}% broke down).`);
    }
  } else {
    sentences.push(
      isHigh
        ? `${keptPct.toFixed(0)}% of matched days kept the high; ${tookOutPct.toFixed(0)}% took it out.`
        : `${keptPct.toFixed(0)}% of matched days kept the low; ${tookOutPct.toFixed(0)}% took it out.`
    );
  }

  if (breakout.count > 0) {
    const noun = isHigh ? 'high' : 'low';
    const verb = isHigh ? 'breakout' : 'breakdown';
    sentences.push(
      `${breakout.afterCutoffPct.toFixed(0)}% of ${verb} days made their ${noun} after ${formatUtcHhmmWithPkt(breakout.timingCutoffUtc)}.`
    );
    const p50 = breakout.extensionLevels.find((l) => l.percentile === 50);
    if (p50) {
      sentences.push(`Half of break days hit ${formatPricePlain(p50.price)} (${isHigh ? '+' : '-'}${p50.pct.toFixed(2)}% past the ${noun}).`);
    }
  }

  return sentences;
}

/**
 * Matches eligible historical days against targetSnapshot for one mode (similarHighs or similarLows),
 * auto-widening tolerance in `toleranceStepPct` steps up to `maxTolerancePct` when matches < `minSampleSize`.
 */
export function runModeAnalysis(
  eligibleSessions: UtcSession[],
  targetSnapshot: SessionSnapshot,
  compareAtHour: number,
  mode: MatchMode,
  config: AnalogConfig
): ModeMetrics {
  const isHigh = mode === 'similarHighs';

  // Precompute snapshots for eligible sessions once
  const candidates: Array<{ session: UtcSession; snapshot: SessionSnapshot }> = [];
  for (let i = 0; i < eligibleSessions.length; i++) {
    const snap = computeSessionSnapshot(eligibleSessions[i], compareAtHour);
    if (snap) candidates.push({ session: eligibleSessions[i], snapshot: snap });
  }

  const targetA = isHigh ? targetSnapshot.highSoFarPct : targetSnapshot.lowSoFarPct;
  const targetB = isHigh ? targetSnapshot.currentFromHighPct : targetSnapshot.currentFromLowPct;
  const targetHourOfExtreme = isHigh ? targetSnapshot.hourOfHighSoFar : targetSnapshot.hourOfLowSoFar;

  const findAtTolerance = (tol: number) => {
    const out: Array<{ session: UtcSession; snapshot: SessionSnapshot; distance: number }> = [];
    for (let i = 0; i < candidates.length; i++) {
      const { session, snapshot } = candidates[i];
      const a = isHigh ? snapshot.highSoFarPct : snapshot.lowSoFarPct;
      const b = isHigh ? snapshot.currentFromHighPct : snapshot.currentFromLowPct;
      const diffA = Math.abs(a - targetA);
      const diffB = Math.abs(b - targetB);
      if (diffA > tol || diffB > tol) continue;
      if (config.filterHourOfExtreme) {
        const hour = isHigh ? snapshot.hourOfHighSoFar : snapshot.hourOfLowSoFar;
        if (Math.abs(hour - targetHourOfExtreme) > config.hourOfExtremeWindow) continue;
      }
      out.push({ session, snapshot, distance: Math.hypot(diffA, diffB) });
    }
    return out;
  };

  let tol = config.tolerancePct;
  let matchedRaw = findAtTolerance(tol);
  const startTol = tol;
  const step = Math.max(0.05, config.toleranceStepPct);
  const maxTol = Math.max(tol, config.maxTolerancePct);

  while (matchedRaw.length < config.minSampleSize && tol + 1e-9 < maxTol) {
    tol = Math.min(maxTol, Math.round((tol + step) * 1000) / 1000);
    matchedRaw = findAtTolerance(tol);
  }

  const matches: MatchedDay[] = matchedRaw
    .map((m) =>
      classifyHistoricalDay(
        m.session,
        m.snapshot,
        mode,
        compareAtHour,
        targetSnapshot.anchorPrice,
        m.distance
      )
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  const keptDays = matches.filter((m) => m.outcome === 'kept');
  const tookOutDays = matches.filter((m) => m.outcome === 'tookOut');

  const keptSummary = buildGroupSummary(keptDays, matches.length, targetSnapshot.anchorPrice);
  const tookOutSummary = buildGroupSummary(tookOutDays, matches.length, targetSnapshot.anchorPrice);

  // 1. KEY LEVEL from "kept" group (percentile of max retrace distance from extreme)
  // Using `100 - keyLevelPercentile` gives the "rarely trade back above/below" boundary:
  // e.g. 80% of kept days stayed at least X% away from highSoFar (so only 20% got closer than X%).
  const keptRetraces = keptDays
    .map((d) => d.keptRetracePct)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  let keyLevel: KeyLevelResult | null = null;
  if (keptRetraces.length > 0) {
    const tailPct = Math.max(1, Math.min(50, 100 - config.keyLevelPercentile));
    const retracePct = percentile(keptRetraces, tailPct) ?? 0;
    const price = isHigh
      ? targetSnapshot.highSoFar * (1 - retracePct / 100)
      : targetSnapshot.lowSoFar * (1 + retracePct / 100);
    keyLevel = {
      label: isHigh ? 'KEY HIGH' : 'KEY LOW',
      percentile: config.keyLevelPercentile,
      retracePct,
      price,
      sampleCount: keptRetraces.length,
    };
  }

  // 2. Breakout timing histogram & extension percentiles from "tookOut" group
  const histogramCounts = new Array<number>(24).fill(0);
  const cutoffMinutes = parseTimingCutoffMinutes(config.timingCutoffUtc);
  let afterCutoffCount = 0;

  for (let i = 0; i < tookOutDays.length; i++) {
    const d = tookOutDays[i];
    const hr = Math.max(0, Math.min(23, d.finalExtremeHour));
    histogramCounts[hr]++;
    if (d.finalExtremeMinute >= cutoffMinutes) {
      afterCutoffCount++;
    }
  }

  const histogram: HistogramBin[] = histogramCounts.map((count, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}`,
    count,
    pct: tookOutDays.length > 0 ? (count / tookOutDays.length) * 100 : 0,
  }));

  const extensions = tookOutDays
    .map((d) => d.breakoutExtensionPct)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  const extensionLevels: PercentileLevel[] = [];
  for (const p of config.extensionPercentiles) {
    const val = percentile(extensions, p);
    if (val === null) continue;
    const price = isHigh
      ? targetSnapshot.highSoFar * (1 + val / 100)
      : targetSnapshot.lowSoFar * (1 - val / 100);
    extensionLevels.push({ percentile: p, pct: val, price });
  }

  const breakout: BreakoutStats = {
    count: tookOutDays.length,
    histogram,
    afterCutoffCount,
    afterCutoffPct: tookOutDays.length > 0 ? (afterCutoffCount / tookOutDays.length) * 100 : 0,
    timingCutoffUtc: config.timingCutoffUtc,
    extensionLevels,
  };

  let highExtreme: MatchedDay | null = null;
  let lowExtreme: MatchedDay | null = null;
  for (let i = 0; i < matches.length; i++) {
    const d = matches[i];
    if (!highExtreme || d.endPct > highExtreme.endPct) highExtreme = d;
    if (!lowExtreme || d.endPct < lowExtreme.endPct) lowExtreme = d;
  }

  const planSentences = buildPlanSentences(
    mode,
    keyLevel,
    breakout,
    keptSummary.pctOfMatches,
    tookOutSummary.pctOfMatches,
    matches.length
  );

  const keptBands = computeGroupPathBands(keptDays, compareAtHour, targetSnapshot.anchorPrice);
  const tookOutBands = computeGroupPathBands(tookOutDays, compareAtHour, targetSnapshot.anchorPrice);
  const allPathRange = computeGroupPathRangeStats(matches, targetSnapshot.anchorPrice);
  const keptPathRange = computeGroupPathRangeStats(keptDays, targetSnapshot.anchorPrice);
  const tookOutPathRange = computeGroupPathRangeStats(tookOutDays, targetSnapshot.anchorPrice);
  const closestMatches = [...matches].sort((a, b) => a.matchDistance - b.matchDistance).slice(0, 10);
  const sampleQuality = computeSampleQuality(
    matches.length,
    tol,
    keptSummary.pctOfMatches,
    tookOutSummary.pctOfMatches,
    config.minSampleSize
  );

  return {
    mode,
    keptLabel: isHigh ? 'Kept the high' : 'Kept the low',
    tookOutLabel: isHigh ? 'Took out the high' : 'Took out the low',
    extremeLabel: isHigh ? 'highSoFar' : 'lowSoFar',
    totalEligible: candidates.length,
    toleranceUsedPct: tol,
    autoWidened: tol > startTol + 1e-6,
    totalMatches: matches.length,
    samplePctOfAll: candidates.length > 0 ? (matches.length / candidates.length) * 100 : 0,
    isSmallSample: matches.length < config.minSampleSize,
    sampleQuality,
    kept: keptSummary,
    tookOut: tookOutSummary,
    keptBands,
    tookOutBands,
    allPathRange,
    keptPathRange,
    tookOutPathRange,
    keyLevel,
    breakout,
    matches,
    closestMatches,
    highExtreme,
    lowExtreme,
    planSentences,
  };
}

/**
 * Resolves the target session and compareAtHour using confirmed defaults:
 * - Live mode (config.compareAtHour === null): latest completed UTC hour of today.
 * - If fewer than 2 hours have completed today (00:00–01:59 UTC), falls back to yesterday at hour 8.
 */
export function resolveTargetSession(
  sessions: UtcSession[],
  config: Pick<AnalogConfig, 'compareAtHour' | 'youngSessionFallbackHour'>,
  nowMs: number = Date.now()
): {
  targetSession: UtcSession;
  compareAtHour: number;
  isLiveMode: boolean;
  isYesterdayFallback: boolean;
  fallbackNote: string | null;
  completedUtcHours: number;
} | null {
  if (!sessions.length) return null;

  const completedUtcHours = getCompletedUtcHours(nowMs);
  const isLiveMode = config.compareAtHour === null;
  const lastSession = sessions[sessions.length - 1];
  const prevSession = sessions.length >= 2 ? sessions[sessions.length - 2] : null;

  // Check if live session is too young (< 2 full UTC hours)
  if (isLiveMode && completedUtcHours < 2 && prevSession) {
    return {
      targetSession: prevSession,
      compareAtHour: config.youngSessionFallbackHour,
      isLiveMode: true,
      isYesterdayFallback: true,
      fallbackNote: "Today's session too young — showing yesterday.",
      completedUtcHours,
    };
  }

  let compareAtHour = isLiveMode
    ? Math.max(1, Math.min(23, completedUtcHours))
    : Math.max(1, Math.min(23, Math.round(config.compareAtHour!)));

  // If user scrubbed past what has completed today, pick yesterday if available or clamp
  let targetSession = lastSession;
  let isYesterdayFallback = false;
  let fallbackNote: string | null = null;

  const snap = computeSessionSnapshot(lastSession, compareAtHour);
  if (!snap || (lastSession.candles.length < compareAtHour * 4 && prevSession)) {
    if (prevSession && computeSessionSnapshot(prevSession, compareAtHour)) {
      targetSession = prevSession;
      isYesterdayFallback = true;
      fallbackNote = isLiveMode
        ? "Today's session too young — showing yesterday."
        : `Today has fewer than ${compareAtHour}h — showing yesterday.`;
    } else {
      compareAtHour = Math.max(1, Math.floor(lastSession.candles.length / 4));
    }
  }

  return {
    targetSession,
    compareAtHour,
    isLiveMode,
    isYesterdayFallback,
    fallbackNote,
    completedUtcHours,
  };
}

/** Main pure entry point for the UI */
export function runAnalogAnalysis(
  sessions: UtcSession[],
  config: AnalogConfig,
  nowMs: number = Date.now()
): AnalogAnalysisResult | null {
  const resolved = resolveTargetSession(sessions, config, nowMs);
  if (!resolved) return null;

  const { targetSession, compareAtHour, isLiveMode, isYesterdayFallback, fallbackNote, completedUtcHours } = resolved;
  const targetSnapshot = computeSessionSnapshot(targetSession, compareAtHour);
  if (!targetSnapshot) return null;

  const eligible = filterEligibleSessions(sessions, targetSession, config);
  const highMetrics = runModeAnalysis(eligible, targetSnapshot, compareAtHour, 'similarHighs', config);
  const lowMetrics = runModeAnalysis(eligible, targetSnapshot, compareAtHour, 'similarLows', config);
  const primary = config.matchMode === 'similarLows' ? lowMetrics : highMetrics;

  return {
    targetSession,
    targetSnapshot,
    compareAtHour,
    isLiveMode,
    isYesterdayFallback,
    fallbackNote,
    completedUtcHours,
    primary,
    highMetrics,
    lowMetrics,
    eligibleDayCount: eligible.length,
  };
}

/**
 * Pure out-of-sample walk-forward calibration check over the last N completed sessions
 * matching the current config (zero look-ahead: each test day only sees strictly earlier days).
 * No SL/TP/fee assumptions — measures pure probability accuracy & KEY level hold rate.
 */
export function runWalkForwardCalibration(
  sessions: UtcSession[],
  config: AnalogConfig,
  compareAtHour: number,
  sampleDays: number = 60
): CalibrationResult | null {
  if (!sessions.length) return null;
  const clampedHour = Math.max(1, Math.min(23, Math.round(compareAtHour)));
  const isHigh = config.matchMode === 'similarHighs';

  const allowedDays =
    config.dayFilter === 'all'
      ? null
      : config.dayFilter === 'weekdays'
      ? new Set([1, 2, 3, 4, 5])
      : new Set(config.customWeekdays.length ? config.customWeekdays : [1, 2, 3, 4, 5]);

  const completed = sessions.filter((s) => s.isComplete && (!allowedDays || allowedDays.has(s.dayOfWeek)));
  const targets = completed.slice(-Math.max(10, Math.min(180, sampleDays)));
  if (!targets.length) return null;

  let hitCount = 0;
  let predKeptSum = 0;
  let actualKeptCount = 0;
  let actualTookOutCount = 0;
  let keyHoldCount = 0;
  let keyHoldTotal = 0;
  let brierSum = 0;
  const dayResults: CalibrationDayResult[] = [];

  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    const snap = computeSessionSnapshot(target, clampedHour);
    if (!snap) continue;
    const eligible = filterEligibleSessions(sessions, target, config);
    if (eligible.length < 30) continue;

    const res = runModeAnalysis(eligible, snap, clampedHour, config.matchMode, config);
    if (res.totalMatches === 0) continue;

    const actual = classifyHistoricalDay(target, snap, config.matchMode, clampedHour, snap.anchorPrice, 0);
    const predKeptProb = res.kept.pctOfMatches / 100;
    const predCall: OutcomeKind = res.kept.pctOfMatches >= 50 ? 'kept' : 'tookOut';
    const hit = predCall === actual.outcome;
    if (hit) hitCount++;

    predKeptSum += res.kept.pctOfMatches;
    const actualKeptBin = actual.outcome === 'kept' ? 1 : 0;
    brierSum += Math.pow(predKeptProb - actualKeptBin, 2);

    if (actual.outcome === 'kept') actualKeptCount++;
    else actualTookOutCount++;

    let stayedWithinKey: boolean | null = null;
    if (actual.outcome === 'kept' && res.keyLevel) {
      keyHoldTotal++;
      const postCandles = target.candles.slice(snap.anchorCandleIndex + 1);
      if (isHigh) {
        const postMax = Math.max(...postCandles.map((c) => c.high));
        stayedWithinKey = postMax <= res.keyLevel.price;
      } else {
        const postMin = Math.min(...postCandles.map((c) => c.low));
        stayedWithinKey = postMin >= res.keyLevel.price;
      }
      if (stayedWithinKey) keyHoldCount++;
    }

    dayResults.push({
      date: target.date,
      displayDate: formatShortUtcDate(target.date),
      matches: res.totalMatches,
      toleranceUsedPct: res.toleranceUsedPct,
      predKeptPct: res.kept.pctOfMatches,
      actualOutcome: actual.outcome,
      hit,
      stayedWithinKey,
    });
  }

  const testedDays = dayResults.length;
  if (!testedDays) return null;
  const brierScore = brierSum / testedDays;
  const calibrationLabel: CalibrationResult['calibrationLabel'] =
    brierScore <= 0.2 ? 'Well calibrated' : brierScore <= 0.24 ? 'Moderate' : 'Noisy';

  return {
    testedDays,
    compareAtHour: clampedHour,
    mode: config.matchMode,
    hitCount,
    hitRatePct: (hitCount / testedDays) * 100,
    avgPredKeptPct: predKeptSum / testedDays,
    actualKeptPct: (actualKeptCount / testedDays) * 100,
    actualKeptCount,
    actualTookOutCount,
    keyHoldCount,
    keyHoldTotal,
    keyHoldRatePct: keyHoldTotal > 0 ? (keyHoldCount / keyHoldTotal) * 100 : null,
    brierScore,
    calibrationLabel,
    recentDays: dayResults.slice(-14).reverse(),
  };
}

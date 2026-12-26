import type { OutcomeAnalysis, Period, Session, Side } from './outcomes.ts';
import { DEFAULT_OPTIONS, analyzeTarget, runOutcomeAnalysis } from './outcomes.ts';

/** The bias was tested with these, so changing the chart's defaults must not change it */
const BIAS_OPTIONS = { ...DEFAULT_OPTIONS, lookbackYears: 5, sameDayType: true };

/** A side only counts when it is likely in itself AND clearly different from a normal day or week */
const MIN_RATE = 60;
const MIN_GAP = 10;

export type LevelCall = 'holds' | 'breaks' | 'unclear';
export type Bias = 'up' | 'down' | 'range' | 'both' | 'none';

export interface BiasRead {
  bias: Bias;
  hours: number;
  isPrevious: boolean;
  low: OutcomeAnalysis;
  high: OutcomeAnalysis;
  lowCall: LevelCall;
  highCall: LevelCall;
}

export interface BiasLogRow {
  startMs: number;
  bias: 'up' | 'down';
  /** null while the day or week is still running */
  result: { madeNewHigh: boolean; madeNewLow: boolean; closePct: number } | null;
}

export interface BiasRate {
  count: number;
  /** The high (up) or low (down) was taken out afterwards */
  brokePct: number;
  /** The opposite level held to the close */
  heldPct: number;
  /** Closed further in the direction of the bias than the price at the time of the call */
  closedWithPct: number;
}

export interface BiasRecord {
  hours: number;
  sample: number;
  rows: BiasLogRow[];
  up: BiasRate | null;
  down: BiasRate | null;
  /** The same questions asked of every day or week, as the plain comparison */
  anyUp: BiasRate | null;
  anyDown: BiasRate | null;
}

/** The record is always taken at one fixed point, so calls cannot be picked afterwards */
export const RECORD_HOURS = { day: 12, week: 84 } as const;
const RECORD_SAMPLE = { day: 250, week: 104 } as const;

export function callLevel(keptPct: number | null, usualPct: number | null): LevelCall {
  if (keptPct === null || usualPct === null) return 'unclear';
  const gap = keptPct - usualPct;
  if (keptPct >= MIN_RATE && gap >= MIN_GAP) return 'holds';
  if (keptPct <= 100 - MIN_RATE && gap <= -MIN_GAP) return 'breaks';
  return 'unclear';
}

export function combineCalls(low: LevelCall, high: LevelCall): Bias {
  if (low === 'holds' && high === 'breaks') return 'up';
  if (low === 'breaks' && high === 'holds') return 'down';
  if (low === 'holds' && high === 'holds') return 'range';
  if (low === 'breaks' && high === 'breaks') return 'both';
  return 'none';
}

/** Always uses the default settings, so moving the box or filters on the page cannot change the bias */
export function liveBias(sessions: Session[], period: Period, nowMs: number): BiasRead | null {
  const run = (side: Side) => runOutcomeAnalysis(sessions, { ...BIAS_OPTIONS, side }, period, nowMs);
  const low = run('low');
  const high = run('high');
  if (!low || !high) return null;
  const lowCall = callLevel(low.keptPct, low.baselineKeptPct);
  const highCall = callLevel(high.keptPct, high.baselineKeptPct);
  return {
    bias: combineCalls(lowCall, highCall),
    hours: low.hours,
    isPrevious: low.isPrevious,
    low,
    high,
    lowCall,
    highCall,
  };
}

function rate(rows: NonNullable<BiasLogRow['result']>[], dir: 'up' | 'down'): BiasRate | null {
  if (!rows.length) return null;
  const pct = (f: (r: NonNullable<BiasLogRow['result']>) => boolean) => (rows.filter(f).length / rows.length) * 100;
  return {
    count: rows.length,
    brokePct: pct((r) => (dir === 'up' ? r.madeNewHigh : r.madeNewLow)),
    heldPct: pct((r) => (dir === 'up' ? !r.madeNewLow : !r.madeNewHigh)),
    closedWithPct: pct((r) => (dir === 'up' ? r.closePct > 0 : r.closePct < 0)),
  };
}

/** Replays the bias for past days or weeks, each using only the history before it */
export function biasRecord(sessions: Session[], period: Period, nowMs: number): BiasRecord {
  const hours = RECORD_HOURS[period.id];
  const callMs = hours * 3600000;
  const past = sessions.filter((s) => s.isComplete).slice(-RECORD_SAMPLE[period.id]);
  const last = sessions[sessions.length - 1];
  const targets = last && !last.isComplete && nowMs >= last.startMs + callMs ? [...past, last] : past;

  const rows: BiasLogRow[] = [];
  const all: NonNullable<BiasLogRow['result']>[] = [];
  for (const target of targets) {
    const low = analyzeTarget(sessions, target, hours, { ...BIAS_OPTIONS, side: 'low' }, period);
    const high = analyzeTarget(sessions, target, hours, { ...BIAS_OPTIONS, side: 'high' }, period);
    if (!low || !high || low.total < 30) continue;
    let result: BiasLogRow['result'] = null;
    if (target.isComplete) {
      const after = target.bars.filter((b) => b.hour >= hours);
      result = {
        madeNewHigh: after.some((b) => b.high > low.snap.high),
        madeNewLow: after.some((b) => b.low < low.snap.low),
        closePct: (target.close / low.snap.now - 1) * 100,
      };
      all.push(result);
    }
    const bias = combineCalls(
      callLevel(low.keptPct, low.baselineKeptPct),
      callLevel(high.keptPct, high.baselineKeptPct)
    );
    if (bias === 'up' || bias === 'down') rows.push({ startMs: target.startMs, bias, result });
  }
  const done = (dir: 'up' | 'down') => rows.filter((r) => r.bias === dir && r.result).map((r) => r.result!);
  return {
    hours,
    sample: all.length,
    rows: rows.reverse(),
    up: rate(done('up'), 'up'),
    down: rate(done('down'), 'down'),
    anyUp: rate(all, 'up'),
    anyDown: rate(all, 'down'),
  };
}

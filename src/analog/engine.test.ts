import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_ANALOG_CONFIG } from './config.ts';
import { FIFTEEN_MIN_MS, ONE_DAY_MS, groupCandlesIntoUtcSessions } from './dataLoader.ts';
import {
  classifyHistoricalDay,
  computeSessionSnapshot,
  filterEligibleSessions,
  percentile,
  resolveTargetSession,
  runAnalogAnalysis,
  runWalkForwardCalibration,
} from './engine.ts';
import { formatUtcHhmmWithPkt, utcHourToPkt } from './time.ts';
import type { Candle } from './types.ts';

function makeUtcDayCandles(
  dateStr: string,
  open: number,
  options: {
    morningHighDelta?: number;
    morningLowDelta?: number;
    hour8CloseDelta?: number;
    afternoonHighDelta?: number;
    afternoonLowDelta?: number;
    closeDelta?: number;
    afternoonPeakHour?: number;
  } = {}
): Candle[] {
  const startMs = Date.parse(`${dateStr}T00:00:00.000Z`);
  const morningHigh = open + (options.morningHighDelta ?? 1000);
  const morningLow = open + (options.morningLowDelta ?? -500);
  const hour8Close = open + (options.hour8CloseDelta ?? 400);
  const afternoonHigh = open + (options.afternoonHighDelta ?? 800);
  const afternoonLow = open + (options.afternoonLowDelta ?? -300);
  const finalClose = open + (options.closeDelta ?? 200);
  const peakHour = options.afternoonPeakHour ?? 15;

  const candles: Candle[] = [];
  for (let i = 0; i < 96; i++) {
    const time = startMs + i * FIFTEEN_MIN_MS;
    const hr = Math.floor(i / 4);
    let o = open;
    let h = open + 50;
    let l = open - 50;
    let c = open;

    if (i === 0) {
      o = open;
      c = open + 10;
    } else if (hr === 3 && i % 4 === 0) {
      h = morningHigh;
      c = open + (morningHigh - open) * 0.7;
    } else if (hr === 4 && i % 4 === 0) {
      l = morningLow;
      c = open + (morningLow - open) * 0.5;
    } else if (i === 31) {
      // 07:45 candle closes right at 08:00 UTC anchor
      c = hour8Close;
      h = Math.max(hour8Close, open + 50);
      l = Math.min(hour8Close, open - 50);
    } else if (hr === peakHour && i % 4 === 0) {
      h = afternoonHigh;
      c = Math.min(afternoonHigh, open + (afternoonHigh - open) * 0.8);
    } else if (hr === 18 && i % 4 === 0) {
      l = afternoonLow;
      c = Math.max(afternoonLow, open + (afternoonLow - open) * 0.8);
    } else if (i === 95) {
      c = finalClose;
      h = Math.max(finalClose, open + 20);
      l = Math.min(finalClose, open - 20);
    }

    // Enforce OHLC consistency
    h = Math.max(h, o, c);
    l = Math.min(l, o, c);
    candles.push({ time, open: o, high: h, low: l, close: c, volume: 100 });
  }
  return candles;
}

test('groupCandlesIntoUtcSessions groups strictly by UTC day', () => {
  const day1 = makeUtcDayCandles('2026-01-05', 100000); // Mon
  const day2 = makeUtcDayCandles('2026-01-06', 101000); // Tue
  const sessions = groupCandlesIntoUtcSessions([...day2, ...day1]);

  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].date, '2026-01-05');
  assert.equal(sessions[0].dayOfWeek, 1);
  assert.equal(sessions[0].isComplete, true);
  assert.equal(sessions[1].date, '2026-01-06');
  assert.equal(sessions[1].dayOfWeek, 2);
});

test('percentile interpolates linearly and handles edge cases', () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([42], 80), 42);
  assert.equal(percentile([10, 20, 30, 40, 50], 50), 30);
  assert.equal(percentile([10, 20, 30, 40], 25), 17.5);
  assert.equal(percentile([10, 20, 30, 40], 75), 32.5);
  assert.equal(percentile([0, 100], 80), 80);
});

test('computeSessionSnapshot computes exact percentages at hour N', () => {
  const candles = makeUtcDayCandles('2026-01-05', 100000, {
    morningHighDelta: 2000, // +2%
    morningLowDelta: -1000, // -1%
    hour8CloseDelta: 1000, // close = 101000 -> -0.980392% from 102000
  });
  const [session] = groupCandlesIntoUtcSessions(candles);
  const snap = computeSessionSnapshot(session, 8);
  assert.ok(snap);
  assert.equal(snap.open, 100000);
  assert.equal(snap.highSoFar, 102000);
  assert.equal(snap.lowSoFar, 99000);
  assert.equal(snap.anchorPrice, 101000);
  assert.ok(Math.abs(snap.highSoFarPct - 2.0) < 1e-6);
  assert.ok(Math.abs(snap.lowSoFarPct - -1.0) < 1e-6);
  assert.ok(Math.abs(snap.currentFromHighPct - ((101000 - 102000) / 102000) * 100) < 1e-6);
  assert.equal(snap.hourOfHighSoFar, 3);
});

test('classifyHistoricalDay separates kept vs tookOut and rescales path to target anchor', () => {
  const keptDay = groupCandlesIntoUtcSessions(
    makeUtcDayCandles('2026-01-05', 100000, {
      morningHighDelta: 2000, // 102000
      hour8CloseDelta: 1000, // 101000
      afternoonHighDelta: 1500, // 101500 (below 102000 -> kept!)
      closeDelta: 500,
    })
  )[0];
  const keptSnap = computeSessionSnapshot(keptDay, 8)!;
  const keptResult = classifyHistoricalDay(keptDay, keptSnap, 'similarHighs', 8, 50000, 0.1);
  assert.equal(keptResult.outcome, 'kept');
  assert.equal(keptResult.breakoutExtensionPct, null);
  assert.ok(keptResult.keptRetracePct !== null);
  assert.ok(Math.abs(keptResult.keptRetracePct - ((102000 - 101500) / 102000) * 100) < 1e-6);
  assert.equal(keptResult.path[0].price, 50000);

  const breakoutDay = groupCandlesIntoUtcSessions(
    makeUtcDayCandles('2026-01-06', 100000, {
      morningHighDelta: 2000, // 102000
      hour8CloseDelta: 1000, // 101000
      afternoonHighDelta: 4040, // 104040 -> +2% above 102000
      afternoonPeakHour: 15,
      closeDelta: 3000,
    })
  )[0];
  const brkSnap = computeSessionSnapshot(breakoutDay, 8)!;
  const brkResult = classifyHistoricalDay(breakoutDay, brkSnap, 'similarHighs', 8, 50000, 0.1);
  assert.equal(brkResult.outcome, 'tookOut');
  assert.equal(brkResult.keptRetracePct, null);
  assert.equal(brkResult.finalExtremeHour, 15);
  assert.ok(Math.abs(brkResult.breakoutExtensionPct! - 2.0) < 1e-6);
});

test('filterEligibleSessions excludes weekends when dayFilter=weekdays', () => {
  const days = [
    ...makeUtcDayCandles('2026-01-02', 100000), // Fri
    ...makeUtcDayCandles('2026-01-03', 100000), // Sat
    ...makeUtcDayCandles('2026-01-04', 100000), // Sun
    ...makeUtcDayCandles('2026-01-05', 100000), // Mon (target)
  ];
  const sessions = groupCandlesIntoUtcSessions(days);
  const target = sessions[sessions.length - 1];
  const weekdaysOnly = filterEligibleSessions(sessions, target, {
    lookback: '2y',
    dayFilter: 'weekdays',
    customWeekdays: [1, 2, 3, 4, 5],
  });
  assert.equal(weekdaysOnly.length, 1);
  assert.equal(weekdaysOnly[0].date, '2026-01-02');

  const allDays = filterEligibleSessions(sessions, target, {
    lookback: '2y',
    dayFilter: 'all',
    customWeekdays: [],
  });
  assert.equal(allDays.length, 3);

  const oldDay = makeUtcDayCandles('2022-01-03', 45000); // ~4y earlier
  const sessionsWithOld = groupCandlesIntoUtcSessions([...oldDay, ...days]);
  const targetWithOld = sessionsWithOld[sessionsWithOld.length - 1];
  const twoYear = filterEligibleSessions(sessionsWithOld, targetWithOld, {
    lookback: '2y',
    dayFilter: 'all',
    customWeekdays: [],
  });
  const fiveYear = filterEligibleSessions(sessionsWithOld, targetWithOld, {
    lookback: '5y',
    dayFilter: 'all',
    customWeekdays: [],
  });
  assert.equal(twoYear.length, 3);
  assert.equal(fiveYear.length, 4);
});

test('resolveTargetSession falls back to yesterday at 8 when < 2 UTC hours completed', () => {
  const yesterday = makeUtcDayCandles('2026-01-05', 100000);
  const todayStart = Date.parse('2026-01-06T00:00:00.000Z');
  const todayPartial = yesterday.slice(0, 4).map((c, idx) => ({
    ...c,
    time: todayStart + idx * FIFTEEN_MIN_MS,
  }));
  const sessions = groupCandlesIntoUtcSessions([...yesterday, ...todayPartial]);

  const nowYoung = Date.parse('2026-01-06T01:15:00.000Z'); // 1 completed hour
  const resolved = resolveTargetSession(
    sessions,
    { compareAtHour: null, youngSessionFallbackHour: 8 },
    nowYoung
  );
  assert.ok(resolved);
  assert.equal(resolved.isYesterdayFallback, true);
  assert.equal(resolved.targetSession.date, '2026-01-05');
  assert.equal(resolved.compareAtHour, 8);
  assert.equal(resolved.fallbackNote, "Today's session too young — showing yesterday.");
});

test('runAnalogAnalysis auto-widens tolerance and computes stats + plan', () => {
  const allCandles: Candle[] = [];
  const start = Date.parse('2026-01-05T00:00:00.000Z'); // Mon
  for (let d = 0; d < 12; d++) {
    const ms = start + d * ONE_DAY_MS;
    const dateStr = new Date(ms).toISOString().slice(0, 10);
    // Offset slightly by 0.65% on half so 0.5% catches only some and auto-widening kicks in
    const isBreakout = d % 2 === 0;
    const morningDelta = d < 6 ? 2000 : 2650;
    allCandles.push(
      ...makeUtcDayCandles(dateStr, 100000, {
        morningHighDelta: morningDelta,
        hour8CloseDelta: 1000,
        afternoonHighDelta: isBreakout ? 4200 : 1200,
        afternoonPeakHour: isBreakout ? 16 : 11,
        closeDelta: isBreakout ? 3200 : 200,
      })
    );
  }
  const sessions = groupCandlesIntoUtcSessions(allCandles);
  const analysis = runAnalogAnalysis(sessions, {
    ...DEFAULT_ANALOG_CONFIG,
    compareAtHour: 8,
    dayFilter: 'all',
    tolerancePct: 0.5,
    minSampleSize: 30,
    maxTolerancePct: 1.5,
  });

  assert.ok(analysis);
  assert.equal(analysis.primary.autoWidened, true);
  assert.equal(analysis.primary.toleranceUsedPct, 1.5);
  assert.equal(analysis.primary.isSmallSample, true);
  assert.ok(analysis.primary.totalMatches > 0);
  assert.ok(analysis.primary.keyLevel !== null);
  assert.equal(analysis.primary.keyLevel.label, 'KEY HIGH');
  assert.ok(analysis.primary.breakout.histogram.length === 24);
  assert.ok(analysis.primary.breakout.afterCutoffPct === 100); // all breakouts peaked at 16:00 >= 14:30
  assert.ok(analysis.primary.planSentences.length >= 2);
  assert.ok(analysis.primary.planSentences.some((s) => s.includes('19:30 PKT')));
  assert.ok(analysis.primary.keptBands && analysis.primary.keptBands.points.length >= 2);
  assert.ok(analysis.primary.tookOutBands && analysis.primary.tookOutBands.points.length >= 2);
  const samplePt = analysis.primary.keptBands.points[analysis.primary.keptBands.points.length - 1];
  assert.ok(samplePt.p10 <= samplePt.p25 && samplePt.p25 <= samplePt.p50 && samplePt.p50 <= samplePt.p75 && samplePt.p75 <= samplePt.p90);
});

test('PKT conversion always adds +5 hours to UTC without DST', () => {
  assert.equal(utcHourToPkt(0), '05:00');
  assert.equal(utcHourToPkt(5), '10:00');
  assert.equal(utcHourToPkt(21), '02:00');
  assert.equal(formatUtcHhmmWithPkt('14:30'), '14:30 UTC (19:30 PKT)');
});

test('path range stats, sample quality, closestMatches, and walk-forward calibration work cleanly', () => {
  const allCandles: Candle[] = [];
  const start = Date.parse('2025-01-01T00:00:00.000Z');
  for (let d = 0; d < 60; d++) {
    const dateStr = new Date(start + d * ONE_DAY_MS).toISOString().slice(0, 10);
    const isBreakout = d % 3 === 0;
    allCandles.push(
      ...makeUtcDayCandles(dateStr, 100000, {
        morningHighDelta: 1500,
        morningLowDelta: -800,
        hour8CloseDelta: 500,
        afternoonHighDelta: isBreakout ? 2600 : 1100,
        afternoonLowDelta: isBreakout ? -200 : -1500,
        closeDelta: isBreakout ? 2100 : -600,
      })
    );
  }
  const sessions = groupCandlesIntoUtcSessions(allCandles);
  const cfg = { ...DEFAULT_ANALOG_CONFIG, compareAtHour: 8, dayFilter: 'all' as const, lookback: '5y' as const };
  const analysis = runAnalogAnalysis(sessions, cfg);
  assert.ok(analysis);
  assert.ok(analysis.primary.allPathRange !== null);
  assert.ok(analysis.primary.allPathRange.medMaxUpPct >= 0);
  assert.ok(analysis.primary.allPathRange.medMaxDownPct >= 0);
  assert.ok(analysis.primary.closestMatches.length === 10);
  assert.equal(analysis.primary.sampleQuality.tier, 'strong');
  assert.ok(analysis.primary.hourContext.baselineSampleSize > 0);
  assert.ok(analysis.primary.hourContext.baselineKeptPct !== null);
  assert.ok(analysis.primary.hourContext.baselineTookOutPct !== null);
  assert.ok(Math.abs(analysis.primary.hourContext.baselineKeptPct + analysis.primary.hourContext.baselineTookOutPct - 100) < 0.01);
  assert.ok(['fresh', 'aging', 'old'].includes(analysis.primary.hourContext.extremeAgeBucket));
  assert.ok(analysis.primary.hourContext.edgeSummary.length > 0);
  assert.ok(analysis.primary.crossOutcomes.high.tookOut.count + analysis.primary.crossOutcomes.high.kept.count === analysis.primary.totalMatches);
  assert.ok(analysis.primary.crossOutcomes.low.tookOut.count + analysis.primary.crossOutcomes.low.kept.count === analysis.primary.totalMatches);
  const keptLowTargets = analysis.primary.crossOutcomes.low.kept.highTargets;
  if (keptLowTargets.length === 3) {
    // 80% target <= 50% target <= 20% target for highs
    assert.ok(keptLowTargets[0].price <= keptLowTargets[1].price && keptLowTargets[1].price <= keptLowTargets[2].price);
  }

  const cal = runWalkForwardCalibration(sessions, cfg, 8, 20);
  assert.ok(cal);
  assert.ok(cal.testedDays > 0);
  assert.ok(cal.brierScore >= 0 && cal.brierScore <= 1);
  assert.ok(cal.recentDays.length > 0);
});

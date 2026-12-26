import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from './types.ts';
import { DEFAULT_OPTIONS, HOUR_MS, PERIODS, analyzeTarget, groupCandles, rateRange, runOutcomeAnalysis, periodStartMs, reachLevels, extremeWindow, usualPath } from './outcomes.ts';

const LOW_OPTIONS = { ...DEFAULT_OPTIONS, side: 'low' as const, sameDayType: true };
const WEEK = PERIODS.week;
const WEEK_MS = WEEK.hours * HOUR_MS;
const START = Date.UTC(2025, 0, 6); // a Monday

/** Low of 95 at hour 20 every week; every 4th week breaks it at hour 120 */
function makeWeek(i: number, hours = 168): Candle[] {
  return Array.from({ length: hours }, (_, h) => {
    const p = h === 20 ? 95 : h === 120 && i % 4 === 0 ? 90 : 100;
    return { time: START + i * WEEK_MS + h * HOUR_MS, open: 100, high: 101, low: p, close: 100, volume: 1 };
  });
}

test('weeks run Monday 00:00 to Monday 00:00 UTC', () => {
  assert.equal(periodStartMs(START, WEEK), START);
  assert.equal(periodStartMs(START - 1, WEEK), START - WEEK_MS);
  const weeks = groupCandles([...makeWeek(0), ...makeWeek(1, 50)], WEEK);
  assert.deepEqual(weeks.map((w) => w.isComplete), [true, false]);
});

test('counts kept and broken lows, and ignores later weeks', () => {
  const weeks = groupCandles(Array.from({ length: 40 }, (_, i) => makeWeek(i)).flat(), WEEK);
  const res = analyzeTarget(weeks, weeks[20], 84, LOW_OPTIONS, WEEK);
  assert.ok(res);
  assert.equal(res.matches.length, 20);
  assert.equal(res.broke.length, 5);
  assert.equal(res.keptPct, 75);
});

test('live week uses the last finished 12h step; a new week falls back to last week', () => {
  const past = Array.from({ length: 20 }, (_, i) => makeWeek(i)).flat();
  const weeks = groupCandles([...past, ...makeWeek(20, 86)], WEEK);
  const live = runOutcomeAnalysis(weeks, LOW_OPTIONS, WEEK, START + 20 * WEEK_MS + 85.5 * HOUR_MS);
  assert.equal(live?.hours, 84);
  assert.equal(live?.isPrevious, false);
  const early = runOutcomeAnalysis(weeks, LOW_OPTIONS, WEEK, START + 20 * WEEK_MS + 3 * HOUR_MS);
  assert.equal(early?.isPrevious, true);
});

test('16 of 19 gives a wide 95% range', () => {
  const r = rateRange(16, 19)!;
  assert.ok(Math.abs(r[0] - 62.4) < 0.1 && Math.abs(r[1] - 94.5) < 0.1);
});

test('daily: 15m candles, weekdays compared with weekdays only', () => {
  const DAY = PERIODS.day;
  const candles: Candle[] = [];
  for (let d = 0; d < 70; d++) {
    for (let i = 0; i < 96; i++) {
      // Low at 03:00; Mondays break it at 18:00
      const low = i === 12 ? 99 : i === 72 && d % 7 === 0 ? 98 : 100;
      candles.push({ time: START + (d * 96 + i) * 900000, open: 100, high: 100.5, low, close: 100, volume: 1 });
    }
  }
  const days = groupCandles(candles, DAY);
  assert.equal(days.length, 70);
  assert.equal(days.filter((d) => d.isWeekend).length, 20);
  const res = analyzeTarget(days, days[67], 8, LOW_OPTIONS, DAY);
  assert.ok(res);
  assert.equal(res.snap.lowHour, 3);
  assert.ok(res.matches.every((m) => m.session.isWeekend === days[67].isWeekend));
  assert.ok(res.matches.every((m) => m.kept === (new Date(m.startMs).getUTCDay() !== 1)));
});

test('usual path starts at the current price; targets and timing come from after hour N', () => {
  const weeks = groupCandles(Array.from({ length: 40 }, (_, i) => makeWeek(i)).flat(), WEEK);
  const res = { ...analyzeTarget(weeks, weeks[20], 84, LOW_OPTIONS, WEEK)!, isPrevious: false, latestHours: 84 };
  const path = usualPath(res.broke, res, 'now');
  assert.deepEqual([path[0].hour, path[0].mid, path[path.length - 1].hour], [84, 100, 168]);
  assert.deepEqual(reachLevels(res.broke, res, false, 'now').map((l) => Math.round(l.price)), [90, 90, 90]);
  assert.deepEqual(reachLevels(res.broke, res, false, 'open').map((l) => l.hit), [false, false, false]);
  const w = extremeWindow(res.broke, res, false, 'open')!;
  assert.ok(w.fromHour <= 120 && w.toHour > 120 && w.toHour - w.fromHour === 6);
  assert.deepEqual([w.share, w.usualShare, w.doneShare, Math.round(w.low)], [100, 100, 0, 90]);
});

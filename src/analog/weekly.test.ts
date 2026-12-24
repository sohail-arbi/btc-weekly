import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from './types.ts';
import { DEFAULT_WEEKLY_OPTIONS, HOUR_MS, WEEK_MS, analyzeTargetWeek, groupCandlesIntoWeeks, rateRange, runWeeklyAnalysis, weekStartMs } from './weekly.ts';

const START = Date.UTC(2025, 0, 6); // a Monday

/** Low of 95 at hour 20 every week; every 4th week breaks it at hour 120 */
function makeWeek(i: number, hours = 168): Candle[] {
  return Array.from({ length: hours }, (_, h) => {
    const p = h === 20 ? 95 : h === 120 && i % 4 === 0 ? 90 : 100;
    return { time: START + i * WEEK_MS + h * HOUR_MS, open: 100, high: 101, low: p, close: 100, volume: 1 };
  });
}

test('weeks run Monday 00:00 to Monday 00:00 UTC', () => {
  assert.equal(weekStartMs(START), START);
  assert.equal(weekStartMs(START - 1), START - WEEK_MS);
  const weeks = groupCandlesIntoWeeks([...makeWeek(0), ...makeWeek(1, 50)]);
  assert.deepEqual(weeks.map((w) => w.isComplete), [true, false]);
});

test('counts kept and broken lows, and ignores later weeks', () => {
  const weeks = groupCandlesIntoWeeks(Array.from({ length: 40 }, (_, i) => makeWeek(i)).flat());
  const res = analyzeTargetWeek(weeks, weeks[20], 84, DEFAULT_WEEKLY_OPTIONS);
  assert.ok(res);
  assert.equal(res.matches.length, 20);
  assert.equal(res.broke.length, 5);
  assert.equal(res.keptPct, 75);
});

test('live week uses the last finished 12h step; a new week falls back to last week', () => {
  const past = Array.from({ length: 20 }, (_, i) => makeWeek(i)).flat();
  const weeks = groupCandlesIntoWeeks([...past, ...makeWeek(20, 86)]);
  const live = runWeeklyAnalysis(weeks, DEFAULT_WEEKLY_OPTIONS, START + 20 * WEEK_MS + 85.5 * HOUR_MS);
  assert.equal(live?.hours, 84);
  assert.equal(live?.isPreviousWeek, false);
  const early = runWeeklyAnalysis(weeks, DEFAULT_WEEKLY_OPTIONS, START + 20 * WEEK_MS + 3 * HOUR_MS);
  assert.equal(early?.isPreviousWeek, true);
});

test('16 of 19 gives a wide 95% range', () => {
  const r = rateRange(16, 19)!;
  assert.ok(Math.abs(r[0] - 62.4) < 0.1 && Math.abs(r[1] - 94.5) < 0.1);
});

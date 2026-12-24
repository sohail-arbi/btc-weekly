import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from './types.ts';
import { PERIODS, groupCandles } from './outcomes.ts';
import { biasRecord, callLevel, combineCalls, liveBias } from './bias.ts';

const DAY = PERIODS.day;
const START = Date.UTC(2025, 0, 6);

/** Even days: low at 02:00, trades near the high, breaks it at 18:00. Odd days are the mirror image. */
function makeDays(count: number, lastBars = 96): Candle[] {
  const out: Candle[] = [];
  for (let d = 0; d < count; d++) {
    const up = d % 2 === 0;
    const flip = (v: number) => (up ? v : -v);
    for (let i = 0; i < (d === count - 1 ? lastBars : 96); i++) {
      const mid = i < 8 ? 0 : i < 72 ? 0.8 : 1.5;
      const p = 100 + flip(mid);
      let high = p + 0.1;
      let low = p - 0.1;
      if (i === 8) up ? (low = 99) : (high = 101);
      if (i === 20) up ? (high = 101) : (low = 99);
      out.push({ time: START + (d * 96 + i) * 900000, open: i ? p : 100, high, low, close: p, volume: 1 });
    }
  }
  return out;
}

test('a level needs a high rate and a clear gap to the usual rate', () => {
  assert.equal(callLevel(80, 50), 'holds');
  assert.equal(callLevel(80, 78), 'unclear');
  assert.equal(callLevel(20, 50), 'breaks');
  assert.equal(callLevel(55, 30), 'unclear');
  assert.equal(callLevel(null, 50), 'unclear');
  assert.equal(combineCalls('holds', 'breaks'), 'up');
  assert.equal(combineCalls('breaks', 'holds'), 'down');
  assert.equal(combineCalls('holds', 'unclear'), 'none');
});

test('live bias and record agree, and a running day has no result yet', () => {
  const candles = makeDays(141, 56); // last day is an "up" day, 14 hours in
  const days = groupCandles(candles, DAY);
  const now = START + 140 * 86400000 + 14 * 3600000;
  assert.equal(liveBias(days, DAY, now)?.bias, 'up');
  const rec = biasRecord(days, DAY, now);
  assert.equal(rec.rows[0].bias, 'up');
  assert.equal(rec.rows[0].result, null);
  assert.equal(rec.rows[1].bias, 'down');
  assert.equal(rec.up?.brokePct, 100);
  assert.equal(rec.up?.heldPct, 100);
});

test('the record never uses later days', () => {
  const candles = makeDays(140);
  const now = START + 140 * 86400000;
  const full = biasRecord(groupCandles(candles, DAY), DAY, now);
  const cut = biasRecord(groupCandles(candles.slice(0, 100 * 96), DAY), DAY, now);
  const byDay = new Map(full.rows.map((r) => [r.startMs, r.bias]));
  assert.ok(cut.rows.length > 10);
  assert.ok(cut.rows.every((r) => byDay.get(r.startMs) === r.bias));
});

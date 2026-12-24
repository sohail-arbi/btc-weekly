import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAnchoredVwap } from './confluenceEngine.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const YEAR_START = Date.UTC(2026, 0, 1);

// 300 days: first half trades at 200, second half at 100
const priceAt = (t) => (t < YEAR_START + 150 * DAY ? 200 : 100);
const bars = (step, from, to, vol) => {
  const out = [];
  for (let t = from; t < to; t += step) {
    const p = priceAt(t);
    out.push({ time: t, open: p, high: p, low: p, close: p, vol });
  }
  return out;
};
const end = YEAR_START + 300 * DAY;

test('yearly VWAP on 4H covers the whole year, not just the loaded 4H candles', () => {
  const h4 = bars(4 * HOUR, end - 83 * DAY - 8 * HOUR, end, 10);
  const d1 = bars(DAY, YEAR_START, end, 60);
  assert.ok(Math.abs(computeAnchoredVwap(YEAR_START, h4, d1) - 150) < 1e-6);
});

test('forex synthetic volume is weighted evenly between daily and 4H bars', () => {
  const h4 = bars(4 * HOUR, end - 60 * DAY, end, 4);
  const d1 = bars(DAY, YEAR_START, end, 1);
  assert.ok(Math.abs(computeAnchoredVwap(YEAR_START, h4, d1) - 150) < 1e-6);
});

test('returns null instead of a wrong value when daily candles are missing', () => {
  const h4 = bars(4 * HOUR, end - 60 * DAY, end, 4);
  assert.equal(computeAnchoredVwap(YEAR_START, h4, null), null);
});

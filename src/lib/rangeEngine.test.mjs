import test from 'node:test';
import assert from 'node:assert/strict';
import { findBreak, findRange } from './rangeEngine.js';

const bar = (c, prev, v = 10) => ({ t: 0, o: prev, h: Math.max(c, prev) + 0.3, l: Math.min(c, prev) - 0.3, c, v });
function series(closes) {
  return closes.map((c, i) => bar(c, i ? closes[i - 1] : c));
}
/** Swings between 98 and 102 */
const sideways = (n) => Array.from({ length: n }, (_, i) => 100 + 2 * Math.sin(i / 2.5));

test('finds a sideways range with both edges touched', () => {
  const bars = series(sideways(100));
  const r = findRange(bars, 100);
  assert.ok(r);
  assert.ok(r.top > 101.5 && r.top < 103 && r.bottom > 97 && r.bottom < 98.5);
  assert.ok(r.topTouches >= 2 && r.bottomTouches >= 2);
});

test('a trend is not a range', () => {
  assert.equal(findRange(series(Array.from({ length: 100 }, (_, i) => 100 + i * 0.4 + Math.sin(i))), 100), null);
});

test('break below, then back inside, then finished', () => {
  const base = sideways(100);
  const broke = findBreak(series([...base, 96.5]), 24);
  assert.equal(broke.side, 'below');
  assert.equal(broke.stage, 'broke');
  assert.equal(broke.age, 0);
  const back = findBreak(series([...base, 96.5, 96, 98.6]), 24);
  assert.equal(back.stage, 'back');
  assert.ok(back.extreme < 96);
  assert.equal(findBreak(series([...base, 96.5, 96, 98.6, 100, 102.5]), 24), null);
});

test('break above mirrors it, and a big move is marked as moved away', () => {
  const base = sideways(100);
  assert.equal(findBreak(series([...base, 103.8]), 24).side, 'above');
  const away = findBreak(series([...base, 104, 108, 112]), 24);
  assert.equal(away.side, 'above');
  assert.equal(away.stage, 'away');
});

test('a wick outside is not a break', () => {
  const bars = series([...sideways(100), 99]);
  bars[100].l = 90;
  assert.equal(findBreak(bars, 0), null);
});

test('"just broke" lasts three candles', () => {
  const base = sideways(100);
  assert.equal(findBreak(series([...base, 96.5, 96.4, 96.3]), 24).stage, 'broke');
  assert.equal(findBreak(series([...base, 96.5, 96.4, 96.3, 96.4]), 24).stage, 'outside');
});

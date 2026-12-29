import test from 'node:test';
import assert from 'node:assert/strict';
import { breakAt, findCleanMove, findTrendBreak, hasCleanCandles, isCleanSetup, isStrongCandle, levelsAround, pointOfControl } from './trendEngine.js';

/** Quiet, then a zigzag that falls 0.5 a candle and touches its line every 10 candles, then a break up */
function fallingTrend() {
  const bars = [];
  const add = (c, o = bars.at(-1)?.c ?? c) => bars.push({ t: bars.length, o, c, h: Math.max(o, c) + 0.3, l: Math.min(o, c) - 0.3, v: 10 });
  for (let i = 0; i < 70; i++) add(90 + (i % 2) * 0.5);
  for (let i = 0; i < 10; i++) add(91 + i);
  for (let i = 1; i <= 45; i++) add(100 - i * 0.5 - (i % 10 <= 5 ? i % 10 : 10 - (i % 10)) * 0.8);
  add(73); // last red candle
  add(80);
  add(84);
  return bars;
}
const flip = (b) => ({ ...b, o: 200 - b.o, c: 200 - b.c, h: 200 - b.l, l: 200 - b.h });

test('finds the break of a falling trend and plans entry, stop and target', () => {
  const bars = fallingTrend();
  const f = findTrendBreak(bars, 10);
  assert.equal(f.side, 'long');
  assert.ok(f.taps.length >= 2);
  assert.ok(f.stop < f.zone[0] && f.entry === f.zone[1] && f.entry < f.target);
  assert.equal(f.target, Math.max(...bars.slice(70).map((b) => b.h)));
  assert.equal(f.stage, 'broke');
});

test('a rising trend is the exact mirror', () => {
  const bars = fallingTrend();
  const up = findTrendBreak(bars, 10);
  const down = findTrendBreak(bars.map(flip), 10);
  assert.equal(down.side, 'short');
  assert.equal(down.at, up.at);
  assert.ok(Math.abs(200 - down.stop - up.stop) < 1e-6 && Math.abs(200 - down.entry - up.entry) < 1e-6);
});

test('a setup reaches the zone on a pullback and ends at its stop', () => {
  const bars = fallingTrend();
  const f = findTrendBreak(bars, 10);
  const next = (l) => ({ t: 999, o: 84, c: l + 0.1, h: 84.1, l, v: 10 });
  assert.equal(breakAt([...bars, next(f.entry - 0.05)], f.at, 'long').stage, 'zone');
  assert.equal(findTrendBreak([...bars, next(f.stop - 1)], 10), null);
});

test('point of control is the price with the most volume', () => {
  assert.ok(Math.abs(pointOfControl([{ h: 10, l: 0, v: 1 }, { h: 5.1, l: 4.9, v: 100 }]) - 5) < 0.15);
});

test('levels count when they are in or very close to the order block, and the same VWAP counts once', () => {
  const found = { side: 'long', zone: [103, 105] };
  const levels = [
    { name: '4h EMA 200', price: 101 }, // 2 below, a quarter of a day is 2.5
    { name: 'W', price: 104, from: 1 },
    { name: 'M', price: 104, from: 1 },
    { name: 'Q', price: 107.4, from: 2 },
    { name: 'Y', price: 108, from: 3 },
  ];
  const names = (side, price) => levelsAround(levels, { ...found, side }, 10, price).map((l) => l.name);
  assert.deepEqual(names('long', 110), ['4h EMA 200', 'W', 'Q']);
  // Only support below the current price for a long, only resistance above it for a short
  assert.deepEqual(names('long', 106), ['4h EMA 200', 'W']);
  assert.deepEqual(names('short', 106), ['Q']);
});

test('charts with dead candles, giant wicks or gaps are not clean', () => {
  const good = Array.from({ length: 60 }, (_, i) => ({ o: 100 + (i % 2), c: 101 - (i % 2), h: 101.3, l: 99.7 }));
  const change = (every, fn) => good.map((b, i) => (i % every === 0 ? { ...b, ...fn(b) } : b));
  assert.equal(hasCleanCandles(good), true);
  assert.equal(hasCleanCandles(change(5, () => ({ o: 100, c: 100, h: 100, l: 100 }))), false);
  assert.equal(hasCleanCandles(change(50, () => ({ h: 115 }))), false);
  assert.equal(hasCleanCandles(good.map((b) => ({ ...b, h: 104, l: 97 }))), false);
  assert.equal(hasCleanCandles(good.map((b, i) => ({ o: b.o + (i % 2) * 3, c: b.c + (i % 2) * 3, h: b.h + (i % 2) * 3, l: b.l + (i % 2) * 3 }))), false);
});

test('a strong break candle is mostly body and closes near its end', () => {
  assert.equal(isStrongCandle({ o: 1, c: 9, h: 10, l: 0 }, 'long'), true);
  assert.equal(isStrongCandle({ o: 1, c: 9, h: 10, l: 0 }, 'short'), false);
  assert.equal(isStrongCandle({ o: 8, c: 9, h: 10, l: 0 }, 'long'), false);
});

test('a line that price only hugs has no taps', () => {
  const bars = fallingTrend();
  const start = 80;
  for (let i = start + 1; i <= start + 44; i++) {
    const c = 100 - (i - start + 1) * 0.5;
    bars[i] = { ...bars[i], o: c + 0.5, c, h: c + 0.8, l: c - 0.3 };
  }
  assert.equal(findTrendBreak(bars, 10), null);
});

test('a clean move keeps going after the break; hanging around it is not one', () => {
  const bars = fallingTrend().slice(0, -1); // ends on the break candle
  const add = (list, closes) => closes.reduce((out, c) => {
    const o = out.at(-1).c;
    return [...out, { t: out.length, o, c, h: Math.max(o, c) + 0.3, l: Math.min(o, c) - 0.3, v: 10 }];
  }, list);
  const from = bars.at(-1).c;
  const moved = add(bars, [2, 4, 5, 8, 10].map((d) => from + d));
  assert.equal(findCleanMove(moved, 20)?.side, 'long');
  assert.equal(findCleanMove(moved.map(flip), 20)?.side, 'short');
  assert.equal(findCleanMove(add(bars, [0.3, -0.2, 0.4, 0, 0.3, -0.1, 0.2, 6].map((d) => from + d)), 20), null);
  assert.equal(findCleanMove(add(bars, [4, 8, 12, 6, 3].map((d) => from + d)), 20), null);
});

test('a clean setup breaks, moves away and comes back straight; drifting at the block is not clean', () => {
  const bars = fallingTrend();
  const add = (closes) => closes.reduce((out, c) => {
    const o = out.at(-1).c;
    return [...out, { t: out.length, o, c, h: Math.max(o, c) + 0.3, l: Math.min(o, c) - 0.3, v: 10 }];
  }, bars);
  const { entry, at } = findTrendBreak(bars, 10);
  const judge = (list) => isCleanSetup(list, breakAt(list, at, 'long'));
  assert.equal(judge(bars), true); // still moving away
  assert.equal(judge(add([entry + 5, entry - 0.1])), true);
  assert.equal(judge(add([entry + 5, entry - 0.1, ...Array(10).fill(entry + 0.1)])), false);
  assert.equal(judge(add([entry + 9, entry + 5, entry + 10, entry + 4, entry + 11, entry + 5, entry + 10, entry + 4, entry + 9, entry - 0.1])), false);
  const mirror = add([entry + 5, entry - 0.1]).map(flip);
  assert.equal(isCleanSetup(mirror, breakAt(mirror, at, 'short')), true);
});

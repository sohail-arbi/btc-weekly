import test from 'node:test';
import assert from 'node:assert/strict';
import { breakAt, findTrendBreak, levelsAround, pointOfControl } from './trendEngine.js';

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
  assert.ok(f.touches >= 3);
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

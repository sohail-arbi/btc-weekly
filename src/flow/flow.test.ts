import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR_MS, TIMEFRAMES, buildSeries, parseBinanceKlines, rangeFor, readWindow, windowStats } from './flow.ts';
import type { SpotHour } from './flow.ts';

const STEP_MS = TIMEFRAMES['5m'];
const FROM = Date.UTC(2026, 11, 15);
const TO = FROM + 3 * HOUR_MS;
const perp = Array.from({ length: 36 }, (_, i) => ({ time: FROM + i * STEP_MS, close: 100 + i, delta: 1, volume: 10 }));
const spotBars = perp.map((b) => ({ ...b, close: 70, delta: -1 }));
const spotHour = (h: number): SpotHour => ({ start: FROM + h * HOUR_MS, delta: Array(60).fill(0.1), volume: Array(60).fill(20), close: Array(60).fill(50), complete: true });
const oi = (base: number, skip = -1) =>
  Array.from({ length: 36 }, (_, i) => ({ time: FROM + i * STEP_MS, oi: base - i })).filter((_, i) => i !== skip);

test('Binance delta is bought minus sold volume', () => {
  const [bar] = parseBinanceKlines([[FROM, '1', '2', '1', '2', '10', 0, '0', 0, '7', '0', '0']]);
  assert.equal(bar.delta, 4);
});

test('cumulates flow and adds open interest across exchanges', () => {
  const s = buildSeries(FROM, TO, perp, { Binance: oi(1000), Bybit: oi(500) }, spotBars, [0, 1, 2].map(spotHour));
  assert.equal(s.points.length, 36);
  assert.equal(s.points[35].perpCvd, 36);
  assert.ok(Math.abs(s.points[35].coinbaseCvd! - 18) < 1e-9);
  assert.equal(s.points[0].oi, 1500);
});

test('a missing reading on one exchange does not look like an OI drop', () => {
  const s = buildSeries(FROM, TO, perp, { Binance: oi(1000), Bybit: oi(500, 10) }, null, []);
  assert.ok(Math.abs(s.points[10].oi! - s.points[9].oi!) < 5);
  const late = buildSeries(FROM, TO, perp, { Binance: oi(1000), Bybit: oi(500).slice(12) }, null, []);
  assert.equal(late.points[0].oi, null);
});

test('while spot loads, only the unbroken latest stretch is drawn', () => {
  const s = buildSeries(FROM, TO, perp, {}, null, [spotHour(0), spotHour(2)]);
  assert.equal(s.points[0].coinbaseCvd, null);
  assert.ok(Math.abs(s.points[24].coinbaseCvd! - 0.5) < 1e-9);
});

test('without perps the price comes from Binance spot', () => {
  const s = buildSeries(FROM, TO, null, {}, spotBars, []);
  assert.equal(s.priceSource, 'Binance spot');
  assert.equal(s.points[0].price, 70);
  assert.equal(s.points[35].binanceSpotCvd, -36);
});

test('without Binance the price comes from Coinbase', () => {
  const s = buildSeries(FROM, TO, null, { Binance: null, Bybit: null }, null, [0, 1, 2].map(spotHour));
  assert.equal(s.priceSource, 'Coinbase spot');
  assert.equal(s.points[5].price, 50);
  assert.equal(s.points[5].perpCvd, null);
});

test('price up with OI down reads as short covering', () => {
  const s = buildSeries(FROM, TO, perp, { Binance: oi(1000) }, spotBars, [0, 1, 2].map(spotHour));
  const stats = windowStats(s.points, 30, 5)!;
  assert.equal(stats.perpDelta, 25);
  assert.equal(stats.oiChange, -25);
  assert.equal(readWindow(stats).title, 'Looks like short covering');
  assert.equal(stats.perpShare, 10);
  assert.ok(Math.abs(stats.coinbaseShare! - 0.5) < 1e-9);
  assert.equal(stats.binanceSpotShare, -10);
  assert.match(readWindow(stats).lines[1], /Binance spot was net selling and Coinbase spot was balanced, so this was a perp-led move/);
});

test('last 24 hours starts on a full hour', () => {
  const r = rangeFor('last24', FROM + 90 * 60000);
  assert.equal(r.from % HOUR_MS, 0);
  assert.equal(r.to - r.from, 23.5 * HOUR_MS);
});

test('every timeframe ends at the same Coinbase total', () => {
  const hours = [0, 1, 2].map(spotHour);
  for (const [tf, step] of Object.entries(TIMEFRAMES)) {
    const s = buildSeries(FROM, TO, null, { Binance: oi(1000) }, null, hours, step);
    assert.equal(s.points.length, (3 * HOUR_MS) / step, tf);
    assert.ok(Math.abs(s.points.at(-1)!.coinbaseCvd! - 18) < 1e-9, tf);
    assert.equal(s.points[0].oi, 1000);
    assert.ok(s.points.every((p) => p.oi !== null), tf);
  }
});

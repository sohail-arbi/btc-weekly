import test from 'node:test';
import assert from 'node:assert/strict';
import { RANGE_COINS } from './rangeCoins.js';
import { SOURCES } from './candleSources.js';

test('every coin is listed once and has a known source', () => {
  assert.equal(new Set(RANGE_COINS.map((c) => c.base)).size, RANGE_COINS.length);
  for (const c of RANGE_COINS) for (const s of c.sources) assert.ok(SOURCES[s], `${c.base}: ${s}`);
});

test('every exchange is read into the same candle shape', () => {
  const want = { t: 1000000, o: 2, h: 4, l: 1, c: 3, v: 50 };
  const raw = {
    binance: [[1000000, '2', '4', '1', '3', '9', 0, '50']],
    okx: { data: [['1000000', '2', '4', '1', '3', '9', '50', '50', '1']] },
    gate: [['1000', '50', '3', '4', '1', '2', '9', 'true']],
    kucoin: { data: [['1000', '2', '3', '4', '1', '9', '50']] },
    bitget: { data: [['1000000', '2', '4', '1', '3', '9', '50', '50']] },
    whitebit: { result: [[1000, '2', '3', '4', '1', '9', '50']] },
  };
  for (const [name, hosts] of Object.entries(SOURCES)) assert.deepEqual(hosts[0].read(raw[name]), [want], name);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { RANGE_COINS } from './rangeCoins.js';
import { SOURCES } from './candleSources.js';
import { matchMarkets, splitContract } from './bybitCoins.js';
import { SNAPSHOT } from './bybitSnapshot.js';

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
    gatePerp: [{ t: 1000, o: '2', h: '4', l: '1', c: '3', v: 9, sum: '50' }],
    bitgetPerp: { data: [['1000000', '2', '4', '1', '3', '9', '50']] },
    kucoin: { data: [['1000', '2', '3', '4', '1', '9', '50']] },
    bitget: { data: [['1000000', '2', '4', '1', '3', '9', '50', '50']] },
    whitebit: { result: [[1000, '2', '3', '4', '1', '9', '50']] },
  };
  for (const [name, hosts] of Object.entries(SOURCES)) assert.deepEqual(hosts[0].read(raw[name]), [want], name);
});

test('Bybit contracts are matched by name, size and price', () => {
  assert.deepEqual(splitContract('1000PEPE'), { name: 'PEPE', units: 1000 });
  assert.deepEqual(splitContract('SHIB1000'), { name: 'SHIB', units: 1000 });
  assert.deepEqual(splitContract('1INCH'), { name: '1INCH', units: 1 });
  const at = (price, volume) => ({ price, volume });
  const markets = { binance: new Map([['PEPE', at(0.002, 5e6)]]), gatePerp: new Map([['PEPE', at(0.00201, 9e6)], ['ABC', at(50, 9e6)]]) };
  assert.deepEqual(matchMarkets('1000PEPE', 2, markets).map((m) => [m.source, m.symbol, m.scale]), [['binance', 'PEPE', 1000], ['gatePerp', 'PEPE', 1000]]);
  assert.deepEqual(matchMarkets('ABC', 1, markets), []); // same ticker, other coin
});

test('the saved Bybit list is usable', () => {
  assert.ok(SNAPSHOT.length > 400);
  for (const [base, , markets] of SNAPSHOT) for (const [source] of markets) assert.ok(SOURCES[source], `${base}: ${source}`);
});

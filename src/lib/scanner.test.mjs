import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBand, findBands } from './closeness.js';
import { isCoin, rankCoins } from './coinUniverse.js';
import { typicalRange } from './confluenceEngine.js';

const coin = (baseAsset, groups = ['SPOT', 'TRD_GRP_015']) => ({
  baseAsset, symbol: `${baseAsset}USDT`, quoteAsset: 'USDT', status: 'TRADING', permissionSets: [groups],
});

test('keeps coins, drops stables, gold, wrapped copies and tokenised stocks', () => {
  for (const c of ['BTC', 'SHIB', 'BNB', 'ARB']) assert.ok(isCoin(coin(c)), c);
  for (const c of ['USDC', 'FDUSD', 'EUR', 'PAXG', 'WBTC']) assert.ok(!isCoin(coin(c)), c);
  assert.ok(!isCoin(coin('NVDAB', ['SPOT', 'TRD_GRP_017'])));
  assert.ok(isCoin(coin('BNB', ['SPOT'])));
});

test('ranks by volume and skips halted pairs', () => {
  const symbols = [coin('AAA'), coin('BBC'), { ...coin('CCC'), status: 'BREAK' }];
  const tickers = [['AAA', 5], ['BBC', 9], ['CCC', 99]].map(([b, v]) => ({ symbol: `${b}USDT`, lastPrice: '1', quoteVolume: String(v) }));
  assert.deepEqual(rankCoins(symbols, tickers, 10).map((c) => c.base), ['BBC', 'AAA']);
});

test('the same % distance is close for a wild coin and far for a calm one', () => {
  const vwaps = { week: 98 };
  const filters = { maxPrice: 0.25, maxGap: 0.25 };
  const asset = (normalDay) => ({ price: 100, normalDay, timeframes: { '4h': { ema200: 98, vwaps } } });
  assert.equal(findBands(asset(10), filters).length, 1); // 2% away, moves 10% a day
  assert.equal(findBands(asset(2), filters).length, 0); // 2% away, moves 2% a day
});

test('a band needs EMA 200 plus at least one VWAP, and inside counts as zero distance', () => {
  assert.equal(buildBand(100, 5, 100, { week: 120, month: null }, 0.25), null);
  const band = buildBand(100, 5, 99.5, { week: 100.5, month: 130 }, 0.25);
  assert.equal(band.count, 2);
  assert.equal(band.distance, 0);
  assert.equal(band.side, 'inside');
});

test('one pump does not change the normal day', () => {
  const days = Array.from({ length: 25 }, () => ({ high: 102, low: 98, close: 100 }));
  days[20] = { high: 300, low: 98, close: 100 };
  assert.equal(typicalRange(days), 4);
});

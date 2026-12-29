/**
 * Every crypto USDT perpetual on Bybit, matched to an exchange our server can read.
 * Bybit refuses requests from the server's country, so the list comes from CoinGecko and the candles from elsewhere.
 */
import { SNAPSHOT } from './bybitSnapshot.js';

const LIST_URL = 'https://api.coingecko.com/api/v3/derivatives/exchanges/bybit?include_tickers=unexpired';
const KEEP_MS = 3600000;
const PEGGED = new Set(['USDC', 'USDE', 'USD1', 'USDEX']);
/** Bybit's own names for coins that others list differently */
const ALIAS = { RAYDIUM: 'RAY', PUMPFUN: 'PUMP', RONIN: 'RON', LUNA2: 'LUNA', SKYAI1: 'SKYAI' };
/** The same ticker can be another coin elsewhere, so its price has to agree */
const PRICE_ROOM = 0.25;
const SAME_ROOM = 0.06;
const GOOD_VOLUME = 1e6;

const usdt = (list, name, price, volume, end = 'USDT') =>
  list.filter((x) => x[name].endsWith(end)).map((x) => [x[name].slice(0, -end.length), { price: +x[price], volume: +x[volume] }]);

/** In order of preference */
const MARKETS = {
  binance: ['https://data-api.binance.vision/api/v3/ticker/24hr?type=MINI', (d) => usdt(d, 'symbol', 'lastPrice', 'quoteVolume')],
  gatePerp: ['https://api.gateio.ws/api/v4/futures/usdt/tickers', (d) => usdt(d, 'contract', 'last', 'volume_24h_quote', '_USDT')],
  bitgetPerp: ['https://api.bitget.com/api/v2/mix/market/tickers?productType=USDT-FUTURES', (d) => usdt(d.data, 'symbol', 'lastPr', 'usdtVolume')],
  gate: ['https://api.gateio.ws/api/v4/spot/tickers', (d) => usdt(d, 'currency_pair', 'last', 'quote_volume', '_USDT')],
  kucoin: ['https://api.kucoin.com/api/v1/market/allTickers', (d) => usdt(d.data.ticker, 'symbol', 'last', 'volValue', '-USDT')],
  bitget: ['https://api.bitget.com/api/v2/spot/market/tickers', (d) => usdt(d.data, 'symbol', 'lastPr', 'usdtVolume')],
};

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000), cache: 'no-store' });
  if (!res.ok) throw new Error(`${new URL(url).hostname} ${res.status}`);
  return res.json();
}

/** "1000PEPE" and "SHIB1000" are 1000 coins in one contract */
export function splitContract(base) {
  const m = base.match(/^(10+)([A-Z].*)$/);
  if (m) return { name: ALIAS[m[2]] ?? m[2], units: +m[1] };
  if (/^[A-Z]+1000$/.test(base)) return { name: base.slice(0, -4), units: 1000 };
  return { name: ALIAS[base] ?? base, units: 1 };
}

/** The two best places to read a coin, or none. `markets` is { source: Map(symbol -> { price, volume }) }. */
export function matchMarkets(base, price, markets) {
  const { name, units } = splitContract(base);
  const found = [];
  for (const [source, listed] of Object.entries(markets)) {
    for (const [symbol, scale] of new Map([[name, units], [base, 1]])) {
      const m = listed.get(symbol);
      if (m?.price > 0 && Math.abs((m.price * scale) / price - 1) < PRICE_ROOM) found.push({ source, symbol, scale, ...m });
    }
  }
  if (!found.length) return [];
  // The busiest one decides the price, and the others have to agree with it
  const busiest = found.reduce((a, b) => (b.volume > a.volume ? b : a));
  const same = found.filter((f) => Math.abs((f.price * f.scale) / (busiest.price * busiest.scale) - 1) < SAME_ROOM);
  const order = Object.keys(markets);
  const good = same.filter((f) => f.volume >= GOOD_VOLUME).sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source));
  const rest = same.filter((f) => f.volume < GOOD_VOLUME).sort((a, b) => b.volume - a.volume);
  return [...good, ...rest].slice(0, 2).map(({ source, symbol, scale }) => ({ source, symbol, scale }));
}

/** Reads the live list. Returns { coins: [{ base, volume, markets }], unmatched: [base] }, volume being dollars a day on Bybit */
export async function buildBybitCoins() {
  const entries = Object.entries(MARKETS);
  const [list, ...books] = await Promise.all([
    getJson(LIST_URL),
    ...entries.map(([, [url, read]]) => getJson(url).then((d) => new Map(read(d)), () => new Map())),
  ]);
  const markets = Object.fromEntries(entries.map(([source], i) => [source, books[i]]));
  const coins = [];
  const unmatched = [];
  for (const t of list.tickers) {
    // Stocks, funds and currencies have no coin id
    if (t.contract_type !== 'perpetual' || t.target !== 'USDT' || !t.coin_id) continue;
    if (t.rwa_id && !['PAXG', 'XAUT'].includes(t.base)) continue;
    if (PEGGED.has(t.base)) continue;
    // `last` is rounded too hard for coins below a cent, so work the price out from the volume
    const price = t.h24_volume > 0 ? t.converted_volume.usd / t.h24_volume : t.last;
    const found = matchMarkets(t.base, price, markets);
    if (found.length) coins.push({ base: t.base, volume: Math.round(t.converted_volume.usd), markets: found });
    else unmatched.push(t.base);
  }
  return { coins, unmatched };
}

let kept = null;

/** The live list, refreshed every hour, or the saved one when it cannot be read */
export async function getBybitCoins(now) {
  if (kept && now - kept.at < KEEP_MS) return kept.coins;
  try {
    const { coins } = await buildBybitCoins();
    if (coins.length < SNAPSHOT.length * 0.8) throw new Error(`only ${coins.length} coins matched`);
    kept = { at: now, coins };
    return coins;
  } catch (err) {
    console.error('[bybit coins]', err?.message);
    return kept?.coins ?? SNAPSHOT.map(([base, volume, markets]) => ({ base, volume, markets: markets.map(([source, symbol, scale]) => ({ source, symbol, scale })) }));
  }
}

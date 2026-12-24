import { ALTS_WHITELIST, MAJOR_SYMBOLS } from './altsData.js';
import { MAX_BAND_LIMIT, MAX_PRICE_LIMIT, findBands } from './closeness.js';
import { fetchTopCoins } from './coinUniverse.js';

function aggregateCandlesByMinutes(candles, targetMinutes = 45, minLeadingBars = 3) {
  if (!candles || candles.length < minLeadingBars) return [];
  const bucketMs = targetMinutes * 60 * 1000;
  const buckets = new Map();

  for (const c of candles) {
    const bucketStart = Math.floor(c.time / bucketMs) * bucketMs;
    if (!buckets.has(bucketStart)) {
      buckets.set(bucketStart, []);
    }
    buckets.get(bucketStart).push(c);
  }

  const keys = Array.from(buckets.keys()).sort((a, b) => a - b);
  const result = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const chunk = buckets.get(k).sort((a, b) => a.time - b.time);
    if (i === 0 && chunk.length < minLeadingBars) continue;

    let high = -Infinity;
    let low = Infinity;
    let vol = 0;
    for (const b of chunk) {
      if (b.high > high) high = b.high;
      if (b.low < low) low = b.low;
      vol += b.vol || 0;
    }

    result.push({
      time: k,
      open: chunk[0].open,
      high,
      low,
      close: chunk[chunk.length - 1].close,
      vol,
    });
  }
  return result;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export const CONFLUENCE_ENGINE_VERSION = 7;
export const CONFLUENCE_TIMEFRAMES = ['4h', '1d'];
export const MAX_FOREX_DISTANCE_PIPS = 300; // User cutoff: Forex setups > 300 pips from EMA200 / VWAP are disqualified
export const VWAP_ANCHORS = ['week', 'month', 'quarter', 'year'];
/** Coins by 24h volume, before watchlist extras */
export const TARGET_SCAN_COINS = 320;
/** A coin that moves less than this on a normal day is pegged to something */
const PEGGED_DAY_PCT = 0.4;
const CRYPTO_BARS = 700;
const CRYPTO_WORKERS = 20;

// 29 global FX currencies + metals backed by 28 verified Yahoo USD legs
const FX_CURRENCIES = {
  USD: { name: 'US Dollar',        yf: null,        invert: false, dec: 4, pipMult: 10000 },
  EUR: { name: 'Euro',             yf: 'EURUSD=X',  invert: false, dec: 4, pipMult: 10000 },
  GBP: { name: 'British Pound',    yf: 'GBPUSD=X',  invert: false, dec: 4, pipMult: 10000 },
  AUD: { name: 'Aussie',           yf: 'AUDUSD=X',  invert: false, dec: 4, pipMult: 10000 },
  NZD: { name: 'NZ Dollar',        yf: 'NZDUSD=X',  invert: false, dec: 4, pipMult: 10000 },
  CAD: { name: 'Canadian Dollar',  yf: 'USDCAD=X',  invert: true,  dec: 4, pipMult: 10000 },
  CHF: { name: 'Swiss Franc',      yf: 'USDCHF=X',  invert: true,  dec: 4, pipMult: 10000 },
  SGD: { name: 'Singapore Dollar', yf: 'USDSGD=X',  invert: true,  dec: 4, pipMult: 10000 },
  DKK: { name: 'Danish Krone',     yf: 'USDDKK=X',  invert: true,  dec: 4, pipMult: 10000 },
  NOK: { name: 'Norwegian Krone',  yf: 'USDNOK=X',  invert: true,  dec: 4, pipMult: 10000 },
  SEK: { name: 'Swedish Krona',    yf: 'USDSEK=X',  invert: true,  dec: 4, pipMult: 10000 },
  PLN: { name: 'Polish Zloty',     yf: 'USDPLN=X',  invert: true,  dec: 4, pipMult: 10000 },
  CZK: { name: 'Czech Koruna',     yf: 'USDCZK=X',  invert: true,  dec: 4, pipMult: 10000 },
  RON: { name: 'Romanian Leu',     yf: 'USDRON=X',  invert: true,  dec: 4, pipMult: 10000 },
  TRY: { name: 'Turkish Lira',     yf: 'USDTRY=X',  invert: true,  dec: 2, pipMult: 100 },
  BRL: { name: 'Brazilian Real',   yf: 'USDBRL=X',  invert: true,  dec: 4, pipMult: 10000 },
  ILS: { name: 'Israeli Shekel',   yf: 'USDILS=X',  invert: true,  dec: 4, pipMult: 10000 },
  SAR: { name: 'Saudi Riyal',      yf: 'USDSAR=X',  invert: true,  dec: 4, pipMult: 10000 },
  AED: { name: 'UAE Dirham',       yf: 'USDAED=X',  invert: true,  dec: 4, pipMult: 10000 },
  CNY: { name: 'Chinese Yuan',     yf: 'USDCNY=X',  invert: true,  dec: 4, pipMult: 10000 },
  HKD: { name: 'Hong Kong Dollar', yf: 'USDHKD=X',  invert: true,  dec: 4, pipMult: 10000 },
  MXN: { name: 'Mexican Peso',     yf: 'USDMXN=X',  invert: true,  dec: 4, pipMult: 10000 },
  ZAR: { name: 'South African Rand', yf: 'USDZAR=X', invert: true, dec: 4, pipMult: 10000 },
  THB: { name: 'Thai Baht',        yf: 'USDTHB=X',  invert: true,  dec: 2, pipMult: 100 },
  INR: { name: 'Indian Rupee',     yf: 'USDINR=X',  invert: true,  dec: 2, pipMult: 100 },
  JPY: { name: 'Japanese Yen',     yf: 'USDJPY=X',  invert: true,  dec: 2, pipMult: 100 },
  HUF: { name: 'Hungarian Forint', yf: 'USDHUF=X',  invert: true,  dec: 2, pipMult: 100 },
  XAU: { name: 'Gold',             yf: 'GC=F',      invert: false, dec: 2, pipMult: 10 },
  XAG: { name: 'Silver',           yf: 'SI=F',      invert: false, dec: 3, pipMult: 100 },
};

const CANONICAL_ORDER = [
  'XAU', 'XAG', 'EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF',
  'SGD', 'DKK', 'NOK', 'SEK', 'PLN', 'CZK', 'RON', 'TRY', 'BRL',
  'ILS', 'SAR', 'AED', 'CNY', 'HKD', 'MXN', 'ZAR', 'THB', 'INR',
  'JPY', 'HUF',
];

const CORE_14_FOREX = [
  { symbol: 'EURUSD', yfSymbol: 'EURUSD=X', displaySymbol: 'EUR/USD', name: 'Euro / US Dollar', base: 'EUR', quote: 'USD', pipDecimals: 4, pipMultiplier: 10000, tvSymbol: 'FX:EURUSD', directFetch: true },
  { symbol: 'NZDUSD', yfSymbol: 'NZDUSD=X', displaySymbol: 'NZD/USD', name: 'NZ Dollar / US Dollar', base: 'NZD', quote: 'USD', pipDecimals: 4, pipMultiplier: 10000, tvSymbol: 'FX:NZDUSD', directFetch: true },
  { symbol: 'EURNZD', yfSymbol: 'EURNZD=X', displaySymbol: 'EUR/NZD', name: 'Euro / NZ Dollar', base: 'EUR', quote: 'NZD', pipDecimals: 4, pipMultiplier: 10000, tvSymbol: 'FX:EURNZD', directFetch: true },
  { symbol: 'USDCAD', yfSymbol: 'USDCAD=X', displaySymbol: 'USD/CAD', name: 'US Dollar / Canadian Dollar', base: 'USD', quote: 'CAD', pipDecimals: 4, pipMultiplier: 10000, tvSymbol: 'FX:USDCAD', directFetch: true },
  { symbol: 'GBPUSD', yfSymbol: 'GBPUSD=X', displaySymbol: 'GBP/USD', name: 'British Pound / US Dollar', base: 'GBP', quote: 'USD', pipDecimals: 4, pipMultiplier: 10000, tvSymbol: 'FX:GBPUSD', directFetch: true },
  { symbol: 'USDJPY', yfSymbol: 'USDJPY=X', displaySymbol: 'USD/JPY', name: 'US Dollar / Japanese Yen', base: 'USD', quote: 'JPY', pipDecimals: 2, pipMultiplier: 100, tvSymbol: 'FX:USDJPY', directFetch: true },
  { symbol: 'AUDUSD', yfSymbol: 'AUDUSD=X', displaySymbol: 'AUD/USD', name: 'Aussie / US Dollar', base: 'AUD', quote: 'USD', pipDecimals: 4, pipMultiplier: 10000, tvSymbol: 'FX:AUDUSD', directFetch: true },
  { symbol: 'USDCHF', yfSymbol: 'USDCHF=X', displaySymbol: 'USD/CHF', name: 'US Dollar / Swiss Franc', base: 'USD', quote: 'CHF', pipDecimals: 4, pipMultiplier: 10000, tvSymbol: 'FX:USDCHF', directFetch: true },
  { symbol: 'EURGBP', yfSymbol: 'EURGBP=X', displaySymbol: 'EUR/GBP', name: 'Euro / British Pound', base: 'EUR', quote: 'GBP', pipDecimals: 4, pipMultiplier: 10000, tvSymbol: 'FX:EURGBP', directFetch: true },
  { symbol: 'EURJPY', yfSymbol: 'EURJPY=X', displaySymbol: 'EUR/JPY', name: 'Euro / Japanese Yen', base: 'EUR', quote: 'JPY', pipDecimals: 2, pipMultiplier: 100, tvSymbol: 'FX:EURJPY', directFetch: true },
  { symbol: 'GBPJPY', yfSymbol: 'GBPJPY=X', displaySymbol: 'GBP/JPY', name: 'Pound / Japanese Yen', base: 'GBP', quote: 'JPY', pipDecimals: 2, pipMultiplier: 100, tvSymbol: 'FX:GBPJPY', directFetch: true },
  { symbol: 'AUDNZD', yfSymbol: 'AUDNZD=X', displaySymbol: 'AUD/NZD', name: 'Aussie / NZ Dollar', base: 'AUD', quote: 'NZD', pipDecimals: 4, pipMultiplier: 10000, tvSymbol: 'FX:AUDNZD', directFetch: true },
  { symbol: 'AUDCAD', yfSymbol: 'AUDCAD=X', displaySymbol: 'AUD/CAD', name: 'Aussie / Canadian Dollar', base: 'AUD', quote: 'CAD', pipDecimals: 4, pipMultiplier: 10000, tvSymbol: 'FX:AUDCAD', directFetch: true },
  { symbol: 'XAUUSD', yfSymbol: 'GC=F',     displaySymbol: 'XAU/USD (Gold)', name: 'Gold / US Dollar', base: 'XAU', quote: 'USD', pipDecimals: 2, pipMultiplier: 10, tvSymbol: 'TVC:GOLD', directFetch: true },
];

function makeFxPair(a, b) {
  const [base, quote] =
    CANONICAL_ORDER.indexOf(a) < CANONICAL_ORDER.indexOf(b) ? [a, b] : [b, a];
  const sym = `${base}${quote}`;
  const bMeta = FX_CURRENCIES[base];
  const qMeta = FX_CURRENCIES[quote];
  let pipDecimals = qMeta.dec;
  let pipMultiplier = qMeta.pipMult;

  if (base === 'XAU') {
    pipDecimals = quote === 'JPY' ? 0 : 2;
    pipMultiplier = quote === 'JPY' ? 1 : 10;
  } else if (base === 'XAG') {
    pipDecimals = quote === 'JPY' ? 1 : 3;
    pipMultiplier = quote === 'JPY' ? 1 : 100;
  } else if (quote === 'JPY' && ['INR', 'THB', 'TRY', 'CZK', 'ZAR', 'MXN', 'SEK', 'NOK'].includes(base)) {
    pipDecimals = 3; // Preserve sub-pip precision on lower-value JPY crosses
  }

  return {
    symbol: sym,
    yfSymbol: sym === 'XAUUSD' ? 'GC=F' : sym === 'XAGUSD' ? 'SI=F' : `${sym}=X`,
    displaySymbol: base === 'XAU' ? `XAU/${quote} (Gold)` : base === 'XAG' ? `XAG/${quote} (Silver)` : `${base}/${quote}`,
    name: `${bMeta.name} / ${qMeta.name}`,
    base,
    quote,
    pipDecimals,
    pipMultiplier,
    tvSymbol: sym === 'XAUUSD' ? 'TVC:GOLD' : sym === 'XAGUSD' ? 'TVC:SILVER' : `FX_IDC:${sym}`,
  };
}

function buildForexUniverse(targetCount = 200) {
  const bySym = new Map();
  for (const p of CORE_14_FOREX) bySym.set(p.symbol, p);

  const add = (a, b) => {
    if (bySym.size >= targetCount || a === b) return;
    const item = makeFxPair(a, b);
    if (!bySym.has(item.symbol)) bySym.set(item.symbol, item);
  };

  const g10 = ['EUR', 'GBP', 'AUD', 'NZD', 'USD', 'CAD', 'CHF', 'JPY'];
  const europe = ['SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY'];
  const apac = ['SGD', 'HKD', 'CNY', 'INR', 'THB'];
  const emeaAmer = ['MXN', 'ZAR', 'BRL', 'ILS', 'SAR', 'AED'];
  const metals = ['XAU', 'XAG'];

  // 1. Complete 28 G10 crosses
  for (let i = 0; i < g10.length; i++) {
    for (let j = i + 1; j < g10.length; j++) add(g10[i], g10[j]);
  }
  // 2. European & Nordic vs G10 + intra-European pairs
  for (const c of europe) for (const g of g10) add(c, g);
  for (const [a, b] of [
    ['NOK', 'SEK'], ['NOK', 'DKK'], ['SEK', 'DKK'],
    ['PLN', 'CZK'], ['PLN', 'HUF'], ['CZK', 'HUF'],
    ['PLN', 'SEK'], ['PLN', 'NOK'], ['PLN', 'TRY'],
    ['SEK', 'TRY'], ['NOK', 'TRY'], ['SEK', 'HUF'],
  ]) add(a, b);
  // 3. Precious metals vs G10
  for (const m of metals) for (const g of g10) add(m, g);
  // 4. APAC vs G10 + SGD crosses
  for (const c of apac) for (const g of g10) add(c, g);
  for (const c of ['HKD', 'CNY', 'INR', 'THB', 'SEK', 'NOK', 'PLN', 'TRY', 'ZAR', 'MXN', 'BRL']) add('SGD', c);
  // 5. LatAm & EMEA vs G10 + EM crosses (filling cleanly up to 200 pairs)
  for (const c of emeaAmer) for (const g of g10) add(c, g);
  for (const [a, b] of [
    ['MXN', 'ZAR'], ['MXN', 'BRL'], ['ZAR', 'BRL'],
    ['ZAR', 'TRY'], ['MXN', 'TRY'], ['BRL', 'TRY'],
    ['ZAR', 'PLN'], ['ZAR', 'ILS'], ['ILS', 'TRY'],
    ['HKD', 'CNY'], ['CNY', 'INR'], ['THB', 'INR'],
  ]) add(a, b);

  return Array.from(bySym.values());
}

// 200 liquid Forex & Precious Metals pairs (Majors, G10 Crosses, Nordics, Europe, APAC, LatAm, EMEA)
export const FOREX_PAIRS = buildForexUniverse(200);

function inferDecimals(price, fallback = 4) {
  const n = Number(price);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  if (n >= 1000) return 1;
  if (n >= 100) return 2;
  if (n >= 1) return 3;
  if (n >= 0.05) return 4;
  if (n >= 0.005) return 5;
  return 6;
}

/**
 * What an asset moves on a typical day: the median daily range of its last 20 finished days.
 * The median is used because one pump would stretch an average for weeks.
 */
export function typicalRange(candles, days = 20) {
  if (!candles || candles.length < days + 1) return null;
  const ranges = [];
  for (let i = candles.length - days; i < candles.length; i++) {
    const { high, low } = candles[i];
    const prev = candles[i - 1].close;
    ranges.push(Math.max(high - low, Math.abs(high - prev), Math.abs(low - prev)));
  }
  ranges.sort((a, b) => a - b);
  const mid = ranges.length / 2;
  const value = (ranges[Math.ceil(mid) - 1] + ranges[Math.floor(mid)]) / 2;
  return value > 0 ? value : null;
}

/** Most traded coins, plus watchlist coins that Binance only lists as perps */
export async function buildCryptoUniverse(targetCount = TARGET_SCAN_COINS) {
  const top = await fetchTopCoins(targetCount);
  const watch = new Map(ALTS_WHITELIST.map((c) => [spotSymbol(c.symbol), c]));
  const seen = new Set(top.map((c) => c.symbol));
  const toAsset = (symbol, coin, info) => ({
    assetType: 'crypto',
    symbol,
    displaySymbol: symbol.replace(/USDT$/, '/USDT'),
    name: info?.name || symbol.replace(/USDT$/, ''),
    decimals: inferDecimals(coin?.lastPrice || info?.yo, 4),
    lastPrice: coin?.lastPrice || null,
    turnover24h: coin?.turnover24h || 0,
    volumeRank: coin?.volumeRank || null,
    isMajor: MAJOR_SYMBOLS.includes(symbol),
    isWatchlist: Boolean(info),
    onSpot: Boolean(coin),
    tvSymbol: `BINANCE:${symbol}${coin ? '' : '.P'}`,
  });
  return [
    ...top.map((c) => toAsset(c.symbol, c, watch.get(c.symbol))),
    ...[...watch].filter(([symbol]) => !seen.has(symbol)).map(([symbol, info]) => toAsset(symbol, null, info)),
  ];
}

/** The watchlist uses Bybit names for two coins */
function spotSymbol(symbol) {
  if (symbol === '1000BONKUSDT') return 'BONKUSDT';
  if (symbol === 'PUMPFUNUSDT') return 'PUMPUSDT';
  return symbol;
}

/**
 * Fetch crypto klines from Binance API with Bybit Linear fallback
 */
async function fetchCryptoKlineSeries(symbol, interval, limit, onSpot) {
  const bIntervalMap = { '60': '1h', '240': '4h', '720': '12h', D: '1d' };
  const bInterval = bIntervalMap[interval] || '1h';

  // The public data host answers everywhere, so it goes first for coins listed on spot
  const query = `symbol=${symbol}&interval=${bInterval}&limit=${limit}`;
  const binanceHosts = onSpot
    ? [`https://data-api.binance.vision/api/v3/klines?${query}`, `https://api.binance.com/api/v3/klines?${query}`]
    : [`https://fapi.binance.com/fapi/v1/klines?${query}`];

  for (const ep of binanceHosts) {
    try {
      const bRes = await fetch(ep, {
        headers: { 'User-Agent': 'WolfConfluenceScanner/3.0' },
        signal: AbortSignal.timeout(6000),
      });
      if (bRes.ok) {
        const bList = await bRes.json();
        if (Array.isArray(bList) && bList.length > 0) {
          return bList.map((k) => ({
            time: parseInt(k[0], 10),
            open: parseFloat(k[1]),
            high: parseFloat(k[2]),
            low: parseFloat(k[3]),
            close: parseFloat(k[4]),
            vol: parseFloat(k[5] || 0),
          }));
        }
      }
    } catch (e) {}
  }

  if (onSpot) return null;

  // Perp-only coins: Bybit as fallback
  try {
    const bybitIntervalMap = { '60': '60', '240': '240', '720': '720', D: 'D' };
    const byInterval = bybitIntervalMap[interval] || '60';
    const res = await fetch(
      `https://api.bybit.com/v5/market/kline?category=linear&symbol=${symbol}&interval=${byInterval}&limit=${limit}`,
      {
        headers: { 'User-Agent': 'WolfConfluenceScanner/3.0' },
        signal: AbortSignal.timeout(3000),
      }
    );
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.result?.list) && json.result.list.length > 0) {
        return json.result.list
          .slice()
          .reverse()
          .map((k) => ({
            time: parseInt(k[0], 10),
            open: parseFloat(k[1]),
            high: parseFloat(k[2]),
            low: parseFloat(k[3]),
            close: parseFloat(k[4]),
            vol: parseFloat(k[5] || 0),
          }));
      }
    }
  } catch (e) {}

  return null;
}

/**
 * Fetch Forex 1h Klines from Yahoo Finance (used to aggregate into 4h)
 * Returns clean candles with synthetic volume if volume is 0
 */
async function fetchForex1hKlineSeries(yfSymbol) {
  const hosts = ['https://query2.finance.yahoo.com', 'https://query1.finance.yahoo.com'];
  for (const host of hosts) {
    try {
      const url = `${host}/v8/finance/chart/${yfSymbol}?interval=1h&range=6mo`;
      const res = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(6500),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const result = json?.chart?.result?.[0];
      if (!result || !Array.isArray(result.timestamp) || result.timestamp.length === 0) continue;

      const timestamps = result.timestamp;
      const q = result.indicators?.quote?.[0];
      if (!q) continue;

      const candles1h = [];
      for (let i = 0; i < timestamps.length; i++) {
        const o = q.open?.[i];
        const h = q.high?.[i];
        const l = q.low?.[i];
        const c = q.close?.[i];
        const v = q.volume?.[i];
        if (o != null && h != null && l != null && c != null && !Number.isNaN(c) && c > 0) {
          candles1h.push({
            time: timestamps[i] * 1000,
            open: Number(o),
            high: Number(h),
            low: Number(l),
            close: Number(c),
            vol: Number(v && v > 0 ? v : 1), // synthetic volume 1 so VWAP weights properly
          });
        }
      }
      if (candles1h.length >= 200) {
        return candles1h;
      }
    } catch (e) {
      // try next host
    }
  }
  return null;
}

/**
 * Fetch Forex Daily Klines from Yahoo Finance with Frankfurter ECB fallback
 */
async function fetchForexDailySeries(yfSymbol, base, quote) {
  const hosts = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
  for (const host of hosts) {
    try {
      const url = `${host}/v8/finance/chart/${yfSymbol}?interval=1d&range=5y`;
      const res = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(6500),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const result = json?.chart?.result?.[0];
      if (!result || !Array.isArray(result.timestamp) || result.timestamp.length === 0) continue;

      const timestamps = result.timestamp;
      const q = result.indicators?.quote?.[0];
      if (!q) continue;

      const candles1d = [];
      for (let i = 0; i < timestamps.length; i++) {
        const o = q.open?.[i];
        const h = q.high?.[i];
        const l = q.low?.[i];
        const c = q.close?.[i];
        const v = q.volume?.[i];
        if (o != null && h != null && l != null && c != null && !Number.isNaN(c) && c > 0) {
          candles1d.push({
            time: timestamps[i] * 1000,
            open: Number(o),
            high: Number(h),
            low: Number(l),
            close: Number(c),
            vol: Number(v && v > 0 ? v : 1),
          });
        }
      }
      if (candles1d.length >= 200) {
        return candles1d;
      }
    } catch (e) {
      // try next host
    }
  }

  // Fallback to Frankfurter for supported currency pairs
  if (base && quote && base !== 'XAU') {
    try {
      const dNow = new Date();
      const endStr = dNow.toISOString().slice(0, 10);
      const startYear = dNow.getUTCFullYear() - 2;
      const startStr = `${startYear}-01-01`;
      const url = `https://api.frankfurter.app/${startStr}..${endStr}?from=${base}&to=${quote}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const json = await res.json();
        const dates = Object.keys(json.rates || {}).sort();
        if (dates.length >= 200) {
          const candles1d = [];
          for (let i = 0; i < dates.length; i++) {
            const dt = dates[i];
            const rate = json.rates[dt]?.[quote];
            if (rate && Number.isFinite(rate)) {
              const time = new Date(dt + 'T00:00:00Z').getTime();
              candles1d.push({
                time,
                open: rate,
                high: rate,
                low: rate,
                close: rate,
                vol: 1,
              });
            }
          }
          if (candles1d.length >= 200) {
            return candles1d;
          }
        }
      }
    } catch (e) {}
  }

  return null;
}

/**
 * Exact TradingView SMA-seeded Exponential Moving Average
 */
export function calculateEMASeries(closes, period = 200) {
  if (!closes || closes.length < period) return null;
  const out = new Array(closes.length).fill(null);

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += closes[i];
  }
  let ema = sum / period;
  out[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/**
 * Compute EMA 200 and 200-MAR lead ribbon bias (ma05 vs ma200 + slope)
 */
export function calculateEMA200AndRibbon(candles) {
  if (!candles || candles.length < 200) return null;
  const closes = candles.map((c) => c.close);
  const ema200Series = calculateEMASeries(closes, 200);
  const ema05Series = calculateEMASeries(closes, 5);
  if (!ema200Series || !ema05Series) return null;

  const lastIdx = candles.length - 1;
  const ema200 = ema200Series[lastIdx];
  const prevEma200 = ema200Series[lastIdx - 1];
  const ema05 = ema05Series[lastIdx];
  const prevEma05 = ema05Series[lastIdx - 1];
  if (!Number.isFinite(ema200) || ema200 <= 0) return null;

  // Match TradingView leadMAColor from user's 200-EMA Ribbon Pine Script
  const ma05Change = prevEma05 !== null ? ema05 - prevEma05 : 0;
  let ribbonColor = 'gray';
  let ribbonLabel = 'Neutral';
  if (ma05Change >= 0 && ema05 > ema200) {
    ribbonColor = 'lime';
    ribbonLabel = 'Bull Expansion (Lime)';
  } else if (ma05Change < 0 && ema05 > ema200) {
    ribbonColor = 'maroon';
    ribbonLabel = 'Bull Pullback (Maroon)';
  } else if (ma05Change <= 0 && ema05 < ema200) {
    ribbonColor = 'red';
    ribbonLabel = 'Bear Expansion (Red)';
  } else if (ma05Change >= 0 && ema05 < ema200) {
    ribbonColor = 'green';
    ribbonLabel = 'Bear Bounce (Green)';
  }

  return {
    ema200,
    prevEma200,
    ema05,
    ribbonColor,
    ribbonLabel,
    emaSlopePct:
      prevEma200 > 0 ? Number((((ema200 - prevEma200) / prevEma200) * 100).toFixed(3)) : 0,
  };
}

/**
 * Compute UTC calendar anchor boundaries (Week, Month, Quarter, Year) matching TradingView VWAP
 */
export function getVwapAnchorTimestamps(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();
  const utcDow = d.getUTCDay();
  const daysSinceMon = utcDow === 0 ? 6 : utcDow - 1;

  return {
    week: Date.UTC(y, m, day - daysSinceMon, 0, 0, 0, 0),
    month: Date.UTC(y, m, 1, 0, 0, 0, 0),
    quarter: Date.UTC(y, Math.floor(m / 3) * 3, 1, 0, 0, 0, 0),
    year: Date.UTC(y, 0, 1, 0, 0, 0, 0),
  };
}

/**
 * Calculate Anchored VWAP (src = hlc3).
 * When the timeframe's candles start after the anchor (e.g. Yearly VWAP on 4H), the missing
 * days are filled from daily candles. Returns null if the anchor period cannot be covered.
 */
export function computeAnchoredVwap(anchorStart, candlesTf, candles1d) {
  if (!candlesTf || candlesTf.length === 0) return null;

  let cumPV = 0;
  let cumVol = 0;
  const add = (b, scale = 1) => {
    if (!(b.vol > 0)) return;
    cumPV += ((b.high + b.low + b.close) / 3) * b.vol * scale;
    cumVol += b.vol * scale;
  };

  let tfFrom = anchorStart;
  if (anchorStart < candlesTf[0].time && candlesTf !== candles1d) {
    if (!candles1d || candles1d.length === 0) return null;

    // Switch from daily to timeframe candles at the first full UTC day.
    // Rounding handles forex daily bars stamped slightly off UTC midnight.
    const dayIdx = (t) => Math.round(t / ONE_DAY_MS);
    const switchDay = Math.ceil(candlesTf[0].time / ONE_DAY_MS);
    tfFrom = switchDay * ONE_DAY_MS;

    // Forex uses synthetic volume (1 per bar), so weight daily bars to match timeframe bars.
    const tfVolByDay = new Map();
    for (const b of candlesTf) {
      const d = Math.floor(b.time / ONE_DAY_MS);
      tfVolByDay.set(d, (tfVolByDay.get(d) || 0) + (b.vol || 0));
    }
    let tfVol = 0;
    let dailyVol = 0;
    for (const b of candles1d) {
      const d = dayIdx(b.time);
      if (d >= switchDay && tfVolByDay.has(d) && b.vol > 0) {
        tfVol += tfVolByDay.get(d);
        dailyVol += b.vol;
      }
    }
    if (!(tfVol > 0) || !(dailyVol > 0)) return null;
    const scale = tfVol / dailyVol;

    const anchorDay = dayIdx(anchorStart);
    for (const b of candles1d) {
      const d = dayIdx(b.time);
      if (d >= anchorDay && d < switchDay) add(b, scale);
    }
  }

  for (const b of candlesTf) {
    if (b.time >= tfFrom) add(b);
  }

  return cumVol > 0 ? cumPV / cumVol : null;
}

/**
 * EMA 200 and anchored VWAPs on 4H and 1D for one asset, with its normal daily move.
 * Which levels count as close is decided in closeness.js, in the same way for every asset.
 */
export function analyzeAssetConfluence(asset, candles4h, candles1d, nowMs = Date.now()) {
  if (!candles4h || candles4h.length < 200) return null;
  const spot = candles4h[candles4h.length - 1]?.close;
  if (!Number.isFinite(spot) || spot <= 0) return null;

  // Finished days only: today's half-built candle would make the coin look calmer than it is
  const normalDay = typicalRange(candles1d?.slice(0, -1));
  if (!(normalDay > 0)) return null;
  const normalDayPct = (normalDay / spot) * 100;
  if (asset.assetType === 'crypto' && normalDayPct < PEGGED_DAY_PCT) return null;

  const anchors = getVwapAnchorTimestamps(nowMs);
  const timeframes = {};
  for (const [tf, candles] of [['4h', candles4h], ['1d', candles1d]]) {
    if (!candles || candles.length < 200) continue;
    const ema = calculateEMA200AndRibbon(candles);
    if (!ema) continue;
    const vwaps = {};
    for (const anchor of VWAP_ANCHORS) vwaps[anchor] = computeAnchoredVwap(anchors[anchor], candles, candles1d);
    timeframes[tf] = { ema200: ema.ema200, ribbonColor: ema.ribbonColor, vwaps };
  }

  const result = {
    assetType: asset.assetType || 'crypto',
    symbol: asset.symbol,
    displaySymbol: asset.displaySymbol || asset.symbol,
    name: asset.name,
    decimals: asset.decimals ?? inferDecimals(spot, 4),
    pipMultiplier: asset.pipMultiplier || null,
    isMajor: Boolean(asset.isMajor),
    isWatchlist: Boolean(asset.isWatchlist),
    volumeRank: asset.volumeRank || null,
    price: spot,
    normalDay,
    normalDayPct,
    tvSymbol: asset.tvSymbol || `BINANCE:${asset.symbol}`,
    timeframes,
  };

  let bands = findBands(result, { maxPrice: MAX_PRICE_LIMIT, maxGap: MAX_BAND_LIMIT });
  if (asset.assetType === 'forex') {
    // Forex setups more than 300 pips away are never shown
    bands = bands.filter((b) => b.away * (asset.pipMultiplier || 0) <= MAX_FOREX_DISTANCE_PIPS);
    for (const tf of Object.keys(timeframes)) {
      if (!bands.some((b) => b.timeframe === tf)) delete timeframes[tf];
    }
  }
  return { ...result, hasConfluence: bands.length > 0 };
}

/**
 * Invert OHLC series when converting USD/CUR -> CUR/USD
 */
function invertForexCandles(candles) {
  if (!candles) return null;
  const out = [];
  for (const b of candles) {
    if (b.open > 0 && b.high > 0 && b.low > 0 && b.close > 0) {
      out.push({
        time: b.time,
        open: 1 / b.open,
        high: 1 / b.low,
        low: 1 / b.high,
        close: 1 / b.close,
        vol: b.vol,
      });
    }
  }
  return out;
}

/**
 * Synthesize cross OHLC series BASE/QUOTE from USD-denominated legs (USD per 1 BASE & USD per 1 QUOTE)
 */
function synthesizeCrossCandles(baseUsdCandles, quoteUsdCandles, isDaily = false) {
  if (!baseUsdCandles || !quoteUsdCandles || baseUsdCandles.length < 200 || quoteUsdCandles.length < 200) {
    return null;
  }
  const keyFn = isDaily
    ? (t) => new Date(t).toISOString().slice(0, 10)
    : (t) => Math.floor(t / 3600000) * 3600000;

  const qMap = new Map();
  for (const q of quoteUsdCandles) {
    if (q.close > 0) qMap.set(keyFn(q.time), q);
  }

  const out = [];
  for (const a of baseUsdCandles) {
    const b = qMap.get(keyFn(a.time));
    if (!b || b.open <= 0 || b.high <= 0 || b.low <= 0 || b.close <= 0) continue;
    const o = a.open / b.open;
    const c = a.close / b.close;
    const h = Math.max(o, c, (a.high / b.close + a.close / b.low) / 2);
    const l = Math.min(o, c, (a.low / b.close + a.close / b.high) / 2);
    out.push({
      time: a.time,
      open: o,
      high: h,
      low: l,
      close: c,
      vol: 1,
    });
  }
  return out;
}

/**
 * Fetch Crypto + 200 Forex pairs in parallel (using 28 Yahoo USD legs + core direct crosses)
 * Strict cutoff: Forex pairs > 300 pips from EMA200 / VWAP confluence are disqualified
 */
export async function scanAllEmaVwapConfluence() {
  const scanTime = Date.now();
  const allAssets = [];

  const scanCrypto = async () => {
    const cryptoUniverse = await buildCryptoUniverse(TARGET_SCAN_COINS);
    const out = [];
    const queue = [...cryptoUniverse];
    const worker = async () => {
      while (queue.length) {
        const coin = queue.shift();
        const [candles4h, candles1d] = await Promise.all([
          fetchCryptoKlineSeries(coin.symbol, '240', CRYPTO_BARS, coin.onSpot),
          fetchCryptoKlineSeries(coin.symbol, 'D', CRYPTO_BARS, coin.onSpot),
        ]);
        const analyzed = analyzeAssetConfluence(coin, candles4h, candles1d, scanTime);
        if (analyzed) out.push(analyzed);
      }
    };
    await Promise.all(Array.from({ length: CRYPTO_WORKERS }, worker));
    return { cryptoUniverse, out };
  };

  const scanForex = async () => {
    // Warm up Yahoo DNS/TLS once to avoid initial-batch timeouts
    await fetch('https://query2.finance.yahoo.com/v8/finance/chart/EURUSD=X?interval=1h&range=5d', {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(4000),
    }).catch(() => {});

    // 1. Fetch the 28 USD base legs + 6 non-USD core G10 crosses in parallel batches
    const legKeys = Object.keys(FX_CURRENCIES).filter((c) => FX_CURRENCIES[c].yf);
    const directNonUsdPairs = CORE_14_FOREX.filter(
      (p) => p.base !== 'USD' && p.quote !== 'USD'
    );

    const rawUsd1h = new Map();
    const rawUsd1d = new Map();
    const usdPerCur1h = new Map();
    const usdPerCur1d = new Map();

    const LEG_BATCH = 7;
    for (let i = 0; i < legKeys.length; i += LEG_BATCH) {
      const batch = legKeys.slice(i, i + LEG_BATCH);
      await Promise.allSettled(
        batch.map(async (cur) => {
          const meta = FX_CURRENCIES[cur];
          const baseCode = meta.invert ? 'USD' : cur;
          const quoteCode = meta.invert ? cur : 'USD';
          const [c1h, c1d] = await Promise.all([
            fetchForex1hKlineSeries(meta.yf),
            fetchForexDailySeries(meta.yf, baseCode, quoteCode),
          ]);
          if (c1h) {
            rawUsd1h.set(meta.yf, c1h);
            usdPerCur1h.set(cur, meta.invert ? invertForexCandles(c1h) : c1h);
          }
          if (c1d) {
            rawUsd1d.set(meta.yf, c1d);
            usdPerCur1d.set(cur, meta.invert ? invertForexCandles(c1d) : c1d);
          }
        })
      );
    }

    // Retry any missed leg once cleanly so full 200-pair coverage stays consistent
    const missedLegs = legKeys.filter((cur) => !usdPerCur1h.has(cur) || !usdPerCur1d.has(cur));
    if (missedLegs.length > 0 && missedLegs.length <= 10) {
      await Promise.allSettled(
        missedLegs.map(async (cur) => {
          const meta = FX_CURRENCIES[cur];
          const baseCode = meta.invert ? 'USD' : cur;
          const quoteCode = meta.invert ? cur : 'USD';
          if (!usdPerCur1h.has(cur)) {
            const c1h = await fetchForex1hKlineSeries(meta.yf);
            if (c1h) {
              rawUsd1h.set(meta.yf, c1h);
              usdPerCur1h.set(cur, meta.invert ? invertForexCandles(c1h) : c1h);
            }
          }
          if (!usdPerCur1d.has(cur)) {
            const c1d = await fetchForexDailySeries(meta.yf, baseCode, quoteCode);
            if (c1d) {
              rawUsd1d.set(meta.yf, c1d);
              usdPerCur1d.set(cur, meta.invert ? invertForexCandles(c1d) : c1d);
            }
          }
        })
      );
    }

    // Fetch non-USD core G10 pairs directly so original benchmarks stay identical
    const directMap = new Map();
    await Promise.allSettled(
      directNonUsdPairs.map(async (fx) => {
        const [c1h, c1d] = await Promise.all([
          fetchForex1hKlineSeries(fx.yfSymbol),
          fetchForexDailySeries(fx.yfSymbol, fx.base, fx.quote),
        ]);
        directMap.set(fx.symbol, { c1h, c1d });
      })
    );

    // 2. Analyze all 200 Forex pairs cleanly
    const out = [];
    for (const fx of FOREX_PAIRS) {
      let candles1h = null;
      let candles1d = null;

      if (directMap.has(fx.symbol)) {
        const d = directMap.get(fx.symbol);
        candles1h = d.c1h;
        candles1d = d.c1d;
      } else if (fx.quote === 'USD' || fx.base === 'USD') {
        candles1h = rawUsd1h.get(fx.yfSymbol) || null;
        candles1d = rawUsd1d.get(fx.yfSymbol) || null;
      }

      // Fallback or cross synthesis from USD-per-unit series
      if (!candles1h) {
        if (fx.base === 'USD' && usdPerCur1h.has(fx.quote)) {
          candles1h = invertForexCandles(usdPerCur1h.get(fx.quote));
        } else if (fx.quote === 'USD' && usdPerCur1h.has(fx.base)) {
          candles1h = usdPerCur1h.get(fx.base);
        } else {
          candles1h = synthesizeCrossCandles(
            usdPerCur1h.get(fx.base),
            usdPerCur1h.get(fx.quote),
            false
          );
        }
      }
      if (!candles1d) {
        if (fx.base === 'USD' && usdPerCur1d.has(fx.quote)) {
          candles1d = invertForexCandles(usdPerCur1d.get(fx.quote));
        } else if (fx.quote === 'USD' && usdPerCur1d.has(fx.base)) {
          candles1d = usdPerCur1d.get(fx.base);
        } else {
          candles1d = synthesizeCrossCandles(
            usdPerCur1d.get(fx.base),
            usdPerCur1d.get(fx.quote),
            true
          );
        }
      }

      if (!candles1h || candles1h.length < 200) continue;
      const candles4h = aggregateCandlesByMinutes(candles1h, 240, 4);
      const analyzed = analyzeAssetConfluence(
        {
          ...fx,
          assetType: 'forex',
          decimals: fx.pipDecimals ?? 4,
          isMajor: fx.symbol === 'EURUSD' || fx.symbol === 'GBPUSD' || fx.symbol === 'USDJPY',
          isWatchlist: true,
        },
        candles4h,
        candles1d,
        scanTime
      );
      if (analyzed) out.push(analyzed);
    }

    return out;
  };

  const [{ cryptoUniverse, out: cryptoResults }, forexResults] = await Promise.all([
    scanCrypto(),
    scanForex(),
  ]);

  allAssets.push(...cryptoResults, ...forexResults);

  const alignedCoins = allAssets.filter((c) => c.hasConfluence);
  const cryptoAligned = alignedCoins.filter((c) => c.assetType === 'crypto');
  const forexAligned = alignedCoins.filter((c) => c.assetType === 'forex');

  const majorsContext = MAJOR_SYMBOLS.map((sym) =>
    allAssets.find((c) => c.symbol === sym)
  ).filter(Boolean);

  return {
    engineVersion: CONFLUENCE_ENGINE_VERSION,
    scanTime,
    totalUniverse: cryptoUniverse.length + FOREX_PAIRS.length,
    totalScanned: allAssets.length,
    cryptoCount: cryptoResults.length,
    forexCount: forexResults.length,
    alignedCount: alignedCoins.length,
    alignedCryptoCount: cryptoAligned.length,
    alignedForexCount: forexAligned.length,
    monitoredTimeframes: CONFLUENCE_TIMEFRAMES,
    vwapAnchors: VWAP_ANCHORS,
    majorsContext,
    alignedCoins,
    allCoinsCount: allAssets.length,
  };
}

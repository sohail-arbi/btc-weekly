/**
 * Picks the most traded Binance coins against USDT, without stablecoins, fiat, gold,
 * wrapped copies of other coins, or tokenised stocks.
 */
const HOSTS = ['https://data-api.binance.vision', 'https://api.binance.com'];

const NOT_COINS = new Set([
  // Stablecoins (a volatility check in the scanner also catches new ones)
  'USDC', 'FDUSD', 'BFUSD', 'TUSD', 'USDE', 'USD1', 'BUSD', 'DAI', 'PYUSD', 'USDD', 'RLUSD', 'RWUSD', 'XUSD', 'U',
  'USDS', 'USDP', 'USTC', 'EURC', 'EURI', 'AEUR',
  // Fiat and gold
  'EUR', 'GBP', 'TRY', 'BRL', 'KGST', 'PAXG', 'XAUT',
  // Wrapped or staked copies
  'WBTC', 'WBETH', 'BNSOL', 'STETH', 'WSTETH',
]);
/** Real coins that end in B, so they are never mistaken for stocks */
const COINS_ENDING_IN_B = new Set(['BNB', 'ARB', 'SHIB', 'TRB', 'CKB', 'DGB', 'BB', 'YB']);
/** Binance leaves tokenised stocks (NVDAB, TSLAB...) out of this trading group; coins are in it */
const COIN_GROUP = 'TRD_GRP_015';

export function isCoin(info) {
  const base = info.baseAsset;
  if (NOT_COINS.has(base)) return false;
  if (!base.endsWith('B') || COINS_ENDING_IN_B.has(base)) return true;
  return (info.permissionSets ?? []).some((set) => set.includes(COIN_GROUP));
}

/** Most traded first */
export function rankCoins(symbols, tickers, count) {
  const bySymbol = new Map(tickers.map((t) => [t.symbol, t]));
  return symbols
    .filter((s) => s.quoteAsset === 'USDT' && s.status === 'TRADING' && isCoin(s))
    .map((s) => {
      const t = bySymbol.get(s.symbol);
      return {
        symbol: s.symbol,
        base: s.baseAsset,
        lastPrice: Number(t?.lastPrice) || 0,
        turnover24h: Number(t?.quoteVolume) || 0,
      };
    })
    .filter((c) => c.lastPrice > 0 && c.turnover24h > 0)
    .sort((a, b) => b.turnover24h - a.turnover24h)
    .slice(0, count)
    .map((c, i) => ({ ...c, volumeRank: i + 1 }));
}

/** The list of tradable coins changes rarely, so it is kept for six hours */
let listed = { at: 0, symbols: null };

async function getJson(path, timeoutMs) {
  let lastError;
  for (const host of HOSTS) {
    try {
      const res = await fetch(host + path, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
      if (res.ok) return await res.json();
      lastError = new Error(`Binance answered ${res.status}`);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

export async function fetchTopCoins(count) {
  const [tickers, info] = await Promise.all([
    getJson('/api/v3/ticker/24hr', 12000),
    listed.symbols && Date.now() - listed.at < 6 * 3600000 ? null : getJson('/api/v3/exchangeInfo?permissions=SPOT', 20000),
  ]);
  if (info) listed = { at: Date.now(), symbols: info.symbols };
  return rankCoins(listed.symbols, tickers, count);
}

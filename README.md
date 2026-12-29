# Wolf Terminal

Four crypto analysis tools built with Next.js.

- **Daily & Weekly Predictor** (`/`): finds past days or weeks whose low or high formed at a similar price and time, and shows how often it held and how they finished. Drag the box on the chart to change the match.
- **Order Flow** (`/flow`): price, perp and spot CVD, and open interest. Perps come from Binance (called from the browser), open interest from Binance, and separate spot CVD lines from Binance and Coinbase, on 1m to 1h candles.
- **Trend Breaks** (`/breakouts`): every crypto USDT perpetual on Bybit, plus the Range Breaks list, on 1h and 4h that closed through the trendline of a steep trend. Only shown when at least 2 of the weekly, monthly, quarterly and yearly VWAP and the 4h and 1D EMA 200 sit around the entry order block, below the current price for longs and above it for shorts. The trendline needs 2 separate taps after its start. Charts with dead candles, giant wicks or gaps are left out. By default only setups with a clean break, move away and pullback are listed. Its second section, Clean breakouts, needs only the trendline break and a clean move away from it. Bybit blocks the server, so the coin list comes from CoinGecko and candles from other exchanges (`src/lib/bybitCoins.js`).
- **Range Breaks** (`/ranges`): a fixed list of coins (`src/lib/rangeCoins.js`, read from Binance or, when not listed there, OKX, Gate, KuCoin, Bitget or WhiteBIT) on 15m and 1h that moved sideways and then closed below or above the range.
- **EMA × VWAP Coin Finder** (`/ema-vwap`): scans the 300+ most traded Binance coins (no stables or tokenised stocks) and 200 forex/metal pairs on 4H and 1D for the EMA 200 lining up with weekly, monthly, quarterly or yearly VWAP.

## Run it

```bash
npm install
npm run dev     # http://localhost:3000
npm test
npm run lint
```

The first load downloads 5 years of candles and caches them in `.analog-cache/` (not committed).

## Where things are

| Path | What |
| --- | --- |
| `src/analog/outcomes.ts` | Daily and weekly matching, written read, accuracy test |
| `src/analog/bias.ts` | Bias rules and past record |
| `src/analog/dataLoader.ts` | Browser cache and live refresh |
| `src/lib/rangeEngine.js` | What counts as a range and a break |
| `src/flow/` | Order flow maths and exchange requests |
| `src/lib/closeness.js` | How close price and levels must be, in normal days |
| `src/lib/confluenceEngine.js` | EMA/VWAP maths and scanner |
| `src/app/api/` | Candle and scanner endpoints |
| `src/components/` | Screens and chart |

Historical and technical data only. Not financial advice.

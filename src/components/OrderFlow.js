'use client';

import { useEffect, useMemo, useState } from 'react';
import { TIMEFRAMES, buildSeries, hoursIn, rangeFor } from '@/flow/flow';
import { fetchBinanceOi, fetchBybitOi, fetchBinanceSpotBars, fetchPerpBars, fetchSpotHour, readSpotCache } from '@/flow/sources';
import FlowChart, { fmtFlowPrice } from '@/components/FlowChart';
import SiteHeader from '@/components/SiteHeader';

const COINS = [
  { symbol: 'BTCUSDT', product: 'BTC-USD', name: 'Bitcoin', unit: 'BTC' },
  { symbol: 'ETHUSDT', product: 'ETH-USD', name: 'Ethereum', unit: 'ETH' },
  { symbol: 'SOLUSDT', product: 'SOL-USD', name: 'Solana', unit: 'SOL' },
];
const RANGES = [['last24', 'Last 24h'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['days3', '3 days']];
const REFRESH_MS = 60000;
const EMPTY = { perp: null, binanceSpot: null, binanceOi: null, bybitOi: null, spot: {}, errors: {}, settled: {} };

function Toggle({ label, options, value, onChange }) {
  return (
    <div className="wk-toggle" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" className={`analog-btn-toggle${v === value ? ' active' : ''}`} aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

function useFlowData(coin, rangeId, tf) {
  const [state, setState] = useState({ key: null, range: null, ...EMPTY });
  const [attempt, setAttempt] = useState(0);
  const key = `${coin.symbol}|${rangeId}|${tf}|${attempt}`;

  useEffect(() => {
    const ctrl = new AbortController();
    const { signal } = ctrl;
    let timer = null;
    const patch = (fn) => {
      if (!signal.aborted) setState((s) => (s.key === key ? { ...s, ...fn(s) } : s));
    };
    const load = (name, promise) =>
      promise.then(
        (data) => patch((s) => ({ [name]: data, errors: { ...s.errors, [name]: null }, settled: { ...s.settled, [name]: true } })),
        // Keep the last good data if a refresh fails
        (err) => patch((s) => ({ errors: { ...s.errors, [name]: err?.message || 'failed' }, settled: { ...s.settled, [name]: true } }))
      );
    const spotDone = new Set();

    const cycle = async (first) => {
      const range = rangeFor(rangeId, Date.now());
      const hours = hoursIn(range.from, range.to);
      if (first) {
        const cached = {};
        for (const h of hours) {
          const c = readSpotCache(coin.product, h);
          if (c?.complete) {
            cached[h] = c;
            spotDone.add(h);
          }
        }
        if (signal.aborted) return;
        setState({ key, range, ...EMPTY, spot: cached });
      } else patch(() => ({ range }));

      // Newest first, a few hours at a time
      const queue = hours.filter((h) => !spotDone.has(h)).reverse();
      let spotError = null;
      let failedInRow = 0;
      const worker = async () => {
        while (queue.length && !signal.aborted && failedInRow < 3) {
          const h = queue.shift();
          try {
            const hour = await fetchSpotHour(coin.product, h, signal);
            failedInRow = 0;
            if (hour.complete) spotDone.add(h);
            patch((s) => ({ spot: { ...s.spot, [h]: hour } }));
          } catch (err) {
            failedInRow++;
            spotError = err?.message || 'failed';
          }
        }
      };
      await Promise.all([
        load('perp', fetchPerpBars(coin.symbol, tf, range.from, range.to, signal)),
        load('binanceSpot', fetchBinanceSpotBars(coin.symbol, tf, range.from, range.to, signal)),
        load('binanceOi', fetchBinanceOi(coin.symbol, tf, range.from, range.to, signal)),
        load('bybitOi', fetchBybitOi(coin.symbol, tf, range.from, range.to, signal)),
        Promise.all([worker(), worker()]).then(() =>
          patch((s) => ({ errors: { ...s.errors, spot: spotError }, settled: { ...s.settled, spot: true } }))
        ),
      ]);
    };

    const loop = async (first) => {
      if (first || document.visibilityState === 'visible') await cycle(first);
      if (!signal.aborted) timer = setTimeout(() => loop(false), REFRESH_MS);
    };
    void loop(true);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [coin, rangeId, tf, key]);

  return { data: state.key === key ? state : null, retry: () => setAttempt((n) => n + 1) };
}

export default function OrderFlow() {
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [rangeId, setRangeId] = useState('last24');
  const [tf, setTf] = useState('5m');
  const [picked, setPicked] = useState(null); // [fromMs, toMs]
  const coin = COINS.find((c) => c.symbol === symbol);
  const { data, retry } = useFlowData(coin, rangeId, tf);

  const series = useMemo(
    () =>
      data?.range
        ? buildSeries(data.range.from, data.range.to, data.perp, { Binance: data.binanceOi, Bybit: data.bybitOi }, data.binanceSpot, Object.values(data.spot), TIMEFRAMES[tf])
        : null,
    [data, tf]
  );
  const points = series?.points ?? [];
  const hasPrice = points.some((p) => p.price !== null);

  // The highlight is kept as times, so it stays put when new candles arrive
  let highlight = null;
  if (picked) {
    const a = points.findIndex((p) => p.time >= picked[0]);
    const b = points.findLastIndex((p) => p.time <= picked[1]);
    if (a >= 0 && b > a) highlight = [a, b];
  }

  const change = (fn) => (v) => {
    fn(v);
    setPicked(null);
  };
  // Three days of 1-minute candles is too much to draw, so those two are not combined
  const changeTf = (t) => {
    setTf(t);
    if (t === '1m' && rangeId === 'days3') setRangeId('last24');
  };
  const changeRange = (r) => {
    setRangeId(r);
    if (r === 'days3' && tf === '1m') setTf('5m');
  };
  const totalHours = data?.range ? hoursIn(data.range.from, data.range.to).length : 0;
  const spotHours = data ? Object.keys(data.spot).length : 0;
  const status = (name) => (!data || (!data.settled[name] && !data.errors[name]) ? 'loading' : data.errors[name] ? 'error' : 'ok');
  const failed = [
    ['Binance perps', 'perp'],
    ['Binance open interest', 'binanceOi'],
    ['Bybit open interest', 'bybitOi'],
    ['Binance spot', 'binanceSpot'],
    ['Coinbase spot', 'spot'],
  ].filter(([, name]) => status(name) === 'error').map(([label]) => label);
  const last = points[points.length - 1];

  return (
    <div className="app-shell">
      <SiteHeader active="/flow">
        {last?.price != null && <div className="btc-price-header">${fmtFlowPrice(last.price)}</div>}
      </SiteHeader>
      <main className="main" style={{ flex: 1, padding: '20px 0 36px' }}>
        <div className="container">
          <section className="wk-card analog-chart-col">
            <div className="wk-bar">
              <Toggle label="Coin" options={COINS.map((c) => [c.symbol, c.name])} value={symbol} onChange={change(setSymbol)} />
              <Toggle label="Period" options={RANGES} value={rangeId} onChange={change(changeRange)} />
              <Toggle label="Timeframe" options={Object.keys(TIMEFRAMES).map((t) => [t, t])} value={tf} onChange={changeTf} />
            </div>
            {hasPrice ? (
              <FlowChart
                points={points}
                highlight={highlight}
                onHighlight={(range) => setPicked(range && [points[range[0]].time, points[range[1]].time])}
              />
            ) : (
              <div className="wk-state">
                {data && ['perp', 'spot', 'binanceSpot'].every((k) => status(k) === 'error') ? (
                  <p>No exchange answered. Check your connection and try again.</p>
                ) : (
                  <>
                    <div className="loading-spinner" />
                    <p>Loading prices and flow...</p>
                  </>
                )}
              </div>
            )}
            {data && spotHours < totalHours && status('spot') !== 'error' && (
              <p className="wk-note" role="status">
                Loading Coinbase spot, {spotHours} of {totalHours} hours. It is counted from every trade, so the first load takes a few minutes.
              </p>
            )}
            {failed.length > 0 && (
              <p className="wk-note" role="alert">
                No answer from {failed.join(', ')}. It is tried again every minute.{' '}
                <button type="button" className="wk-link" onClick={retry}>Try now</button>
              </p>
            )}
            <p className="wk-note">
              Times are UTC, amounts in {coin.unit}. Drag to highlight part of the chart, click to clear.
              {tf === '1m' ? ' Exchanges publish open interest every 5 minutes, so that line moves in steps.' : ''}
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}

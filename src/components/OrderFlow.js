'use client';

import { useEffect, useMemo, useState } from 'react';
import { TIMEFRAMES, buildSeries, hoursIn, rangeFor, readWindow, windowStats } from '@/flow/flow';
import { fetchBinanceOi, fetchBybitOi, fetchBinanceSpotBars, fetchPerpBars, fetchSpotHour, readSpotCache } from '@/flow/sources';
import FlowChart, { fmtFlowPrice, fmtPkt, fmtSigned, fmtTime } from '@/components/FlowChart';
import SiteHeader from '@/components/SiteHeader';

const COINS = [
  { symbol: 'BTCUSDT', product: 'BTC-USD', name: 'Bitcoin', unit: 'BTC' },
  { symbol: 'ETHUSDT', product: 'ETH-USD', name: 'Ethereum', unit: 'ETH' },
  { symbol: 'SOLUSDT', product: 'SOL-USD', name: 'Solana', unit: 'SOL' },
];
const RANGES = [['last24', 'Last 24h'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['days3', '3 days']];
const DEFAULT_WINDOW_MS = 6 * 3600000;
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
      const worker = async () => {
        while (queue.length && !signal.aborted && !spotError) {
          const h = queue.shift();
          try {
            const hour = await fetchSpotHour(coin.product, h, signal);
            if (hour.complete) spotDone.add(h);
            patch((s) => ({ spot: { ...s.spot, [h]: hour } }));
          } catch (err) {
            spotError = err?.message || 'failed';
          }
        }
      };
      await Promise.all([
        load('perp', fetchPerpBars(coin.symbol, tf, range.from, range.to, signal)),
        load('binanceSpot', fetchBinanceSpotBars(coin.symbol, tf, range.from, range.to, signal)),
        load('binanceOi', fetchBinanceOi(coin.symbol, tf, range.from, range.to, signal)),
        load('bybitOi', fetchBybitOi(coin.symbol, tf, range.from, range.to, signal)),
        Promise.all([worker(), worker(), worker()]).then(() =>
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

  // Selection is kept as times, so it stays put when new candles arrive
  let sel = [Math.max(0, points.length - 1 - DEFAULT_WINDOW_MS / TIMEFRAMES[tf]), points.length - 1];
  if (picked) {
    const a = points.findIndex((p) => p.time >= picked[0]);
    let b = -1;
    points.forEach((p, i) => {
      if (p.time <= picked[1]) b = i;
    });
    if (a >= 0 && b > a) sel = [a, b];
  }
  const stats = hasPrice ? windowStats(points, sel[0], sel[1]) : null;
  const read = stats && readWindow(stats);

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
  const spotStatus = data?.errors.spot ? 'error' : spotHours >= totalHours && totalHours > 0 ? 'ok' : 'loading';
  const sources = [
    ['Binance perps, price and CVD', status('perp')],
    ['Binance open interest', status('binanceOi')],
    ['Bybit open interest', status('bybitOi')],
    ['Binance spot CVD', status('binanceSpot')],
    ['Coinbase spot CVD', spotStatus, `${spotHours} of ${totalHours} hours`],
  ];
  const anyError = sources.some((s) => s[1] === 'error');
  const last = points[points.length - 1];
  const amount = (v, share) =>
    v === null ? 'No data' : `${fmtSigned(v)} ${coin.unit}${share === null ? '' : ` (${share >= 0 ? '+' : ''}${share.toFixed(1)}%)`}`;

  return (
    <div className="app-shell">
      <SiteHeader active="/flow">
        {last?.price != null && <div className="btc-price-header">${fmtFlowPrice(last.price)}</div>}
      </SiteHeader>
      <main className="main" style={{ flex: 1, padding: '20px 0 36px' }}>
        <div className="container analog-workspace">
          <section className="wk-card analog-chart-col">
            <div className="wk-bar">
              <Toggle label="Coin" options={COINS.map((c) => [c.symbol, c.name])} value={symbol} onChange={change(setSymbol)} />
              <Toggle label="Period" options={RANGES} value={rangeId} onChange={change(changeRange)} />
              <Toggle label="Timeframe" options={Object.keys(TIMEFRAMES).map((t) => [t, t])} value={tf} onChange={changeTf} />
            </div>
            {hasPrice ? (
              <FlowChart
                points={points}
                selection={sel}
                onSelect={([a, b]) => setPicked([points[a].time, points[b].time])}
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
            <p className="wk-note">
              Drag across the chart to study a different window. Times are UTC. CVD and open interest are in {coin.unit}.
              {tf === '1m' ? ' Exchanges publish open interest every 5 minutes, so that line moves in steps.' : ''}
            </p>
          </section>

          <aside className="analog-panel-col">
            <div>
              <h2 className="wk-head">{read ? read.title : `${coin.name} order flow`}</h2>
              {stats && (
                <p className="wk-sub">
                  {fmtTime(points[sel[0]].time)} to {fmtTime(points[sel[1]].time)} UTC ({fmtPkt(points[sel[0]].time)} to {fmtPkt(points[sel[1]].time)} PKT)
                </p>
              )}
              {picked && <button type="button" className="wk-link" onClick={() => setPicked(null)}>Back to last 6 hours</button>}
            </div>
            {stats && (
              <>
                <dl className="wk-record">
                  <div><dt>Price</dt><dd>{stats.pricePct >= 0 ? '+' : ''}{stats.pricePct.toFixed(2)}%</dd></div>
                  <div><dt>Perps CVD</dt><dd>{amount(stats.perpDelta, stats.perpShare)}</dd></div>
                  <div><dt>Binance spot CVD</dt><dd>{amount(stats.binanceSpotDelta, stats.binanceSpotShare)}</dd></div>
                  <div><dt>Coinbase spot CVD</dt><dd>{amount(stats.coinbaseDelta, stats.coinbaseShare)}</dd></div>
                  <div>
                    <dt>Open interest</dt>
                    <dd>{stats.oiChange === null ? 'No data' : `${fmtSigned(stats.oiChange)} ${coin.unit} (${stats.oiPct >= 0 ? '+' : ''}${stats.oiPct.toFixed(1)}%)`}</dd>
                  </div>
                </dl>
                <div className="wk-read">
                  {read.lines.map((l) => <p key={l}>{l}</p>)}
                </div>
                <p className="wk-sub">CVD % is net buying as a share of all volume in the window. This describes what happened, and does not predict what comes next. Not financial advice.</p>
              </>
            )}
            <div>
              <h3 className="wk-title">Data</h3>
              <ul className="flow-sources">
                {sources.map(([label, s, extra]) => (
                  <li key={label}>
                    <span>{label}</span>
                    <span className={s}>{s === 'ok' ? 'Live' : s === 'error' ? 'No answer' : extra || 'Loading'}</span>
                  </li>
                ))}
              </ul>
              {spotStatus === 'loading' && data && (
                <p className="wk-sub">Coinbase spot is counted from every single trade, so the first load of a day takes a few minutes. Finished hours are saved.</p>
              )}
              {anyError && (
                <>
                  <p className="wk-sub">Binance and Bybit do not serve every country, and some networks block them. The rest of the page still works without them.</p>
                  <button type="button" className="wk-btn" onClick={retry}>Try again</button>
                </>
              )}
              {series?.oiSources.length === 1 && <p className="wk-sub">Open interest shows {series.oiSources[0]} only.</p>}
              {series?.priceSource && series.priceSource !== 'Binance perp' && <p className="wk-sub">Price is from {series.priceSource}, because Binance perps have not answered.</p>}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}

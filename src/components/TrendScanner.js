'use client';

import { useMemo, useState } from 'react';
import { Choice, EXCHANGES, fmtAgo, fmtPrice, fmtVolume, useScan } from '@/components/scanShared';
import SiteHeader from '@/components/SiteHeader';

const DEFAULTS = { tf: 'all', side: 'all', stage: 'all', score: 1 };
const W = 320;
const H = 170;

function MiniChart({ item }) {
  const { bars, startIndex, breakIndex, blockIndex, startPrice, slope, zone, stop, target } = item;
  let lo = Math.min(stop, target);
  let hi = Math.max(stop, target);
  for (const [, h, l] of bars) {
    if (h > hi) hi = h;
    if (l < lo) lo = l;
  }
  const y = (v) => 6 + ((hi - v) / (hi - lo)) * (H - 12);
  const step = W / Math.max(bars.length + 6, 50);
  const x = (i) => i * step;
  const mid = (i) => x(i) + step / 2;
  const bw = Math.max(0.8, step * 0.65);
  // The line runs a little past the break so the cross is easy to see
  const lineEnd = Math.min(bars.length - 1, breakIndex + 4);
  return (
    <svg className="range-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Trendline broken, entry zone ${fmtPrice(zone[0])} to ${fmtPrice(zone[1])}`}>
      <line x1={mid(startIndex)} x2={W} y1={y(target)} y2={y(target)} className="tb-target" />
      <line x1={x(blockIndex)} x2={W} y1={y(stop)} y2={y(stop)} className="tb-stop" />
      <rect x={x(blockIndex)} y={y(zone[1])} width={W - x(blockIndex)} height={Math.max(1.5, y(zone[0]) - y(zone[1]))} className="tb-zone" />
      {bars.map(([o, h, l, c], i) => (
        <g key={i} className={i === breakIndex ? 'range-break' : c >= o ? 'range-up' : 'range-down'}>
          <rect x={mid(i) - 0.35} y={y(h)} width={0.7} height={Math.max(0.7, y(l) - y(h))} />
          <rect x={mid(i) - bw / 2} y={y(Math.max(o, c))} width={bw} height={Math.max(0.8, Math.abs(y(o) - y(c)))} />
        </g>
      ))}
      <line x1={mid(startIndex)} y1={y(startPrice)} x2={mid(lineEnd)} y2={y(startPrice + slope * (lineEnd - startIndex))} className="tb-line" />
    </svg>
  );
}

function Check({ on, children }) {
  return (
    <li className={on ? 'on' : ''}>
      <span aria-hidden="true">{on ? '✓' : '–'}</span>
      <span>{children}</span>
    </li>
  );
}

function TrendCard({ item, now }) {
  const long = item.side === 'long';
  const [exchange, tvName] = EXCHANGES[item.source];
  const chart = `https://www.tradingview.com/chart/?symbol=${tvName}:${encodeURIComponent(item.base)}USDT&interval=${item.tf === '1h' ? 60 : 240}`;
  const away = Math.abs(item.price / item.entry - 1) * 100;
  return (
    <article className="scan-card">
      <header>
        <div>
          <strong>{item.base}/USDT</strong>
          <small> {item.tf}, {exchange}, {fmtVolume(item.dayVolume)} a day</small>
        </div>
        <a href={chart} target="_blank" rel="noopener noreferrer">Chart</a>
      </header>
      <p>
        <span style={{ color: long ? 'var(--bullish)' : 'var(--bearish)' }}>{long ? 'Long: broke a falling trend' : 'Short: broke a rising trend'}</span>
        <br />
        <span style={{ color: item.stage === 'zone' ? 'var(--gold)' : 'var(--text-secondary)' }}>
          {item.stage === 'zone' ? 'Has reached the entry zone' : `Waiting for a pullback, ${away.toFixed(1)}% away`}
        </span>
      </p>
      <MiniChart item={item} />
      <dl className="wk-record">
        <div><dt>Price now</dt><dd>{fmtPrice(item.price)}</dd></div>
        <div><dt>Order block</dt><dd>{fmtPrice(item.zone[0])} – {fmtPrice(item.zone[1])}</dd></div>
        <div><dt>Stop, past last {long ? 'low' : 'high'}</dt><dd>{fmtPrice(item.stop)} <small>({(Math.abs(item.stop / item.entry - 1) * 100).toFixed(1)}%)</small></dd></div>
        <div><dt>Target, trend start</dt><dd>{fmtPrice(item.target)} <small>({item.rr.toFixed(1)}R)</small></dd></div>
      </dl>
      <ul className="tb-checks" style={{ marginTop: 10 }}>
        <Check on={item.pocHits >= 2}>POC in the zone on {item.pocHits} of 4 ranges</Check>
        <Check on={item.ema.length > 0}>{item.ema.length ? item.ema.join(', ') : 'No EMA 200 in the zone'}</Check>
        <Check on={item.vwap.length > 0}>{item.vwap.length ? item.vwap.join(', ') : 'No VWAP in the zone'}</Check>
      </ul>
      <small className="scan-foot">
        Broke {fmtAgo(now - item.brokeAt)}. Trendline touched {item.touches} times.
        {item.fibs.length > 0 && ` Fib ${item.fibs.join(', ')} in the zone.`}
      </small>
    </article>
  );
}

export default function TrendScanner() {
  const { data, error, now, load } = useScan('/api/breakouts');
  const [filters, setFilters] = useState(DEFAULTS);
  const [query, setQuery] = useState('');
  const set = (key) => (value) => setFilters((f) => ({ ...f, [key]: value }));

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.items ?? []).filter(
      (i) =>
        (filters.tf === 'all' || i.tf === filters.tf) &&
        (filters.side === 'all' || i.side === filters.side) &&
        (filters.stage === 'all' || i.stage === filters.stage) &&
        i.score >= filters.score &&
        (!q || `${i.base}usdt ${i.former ?? ''}`.toLowerCase().includes(q))
    );
  }, [data, filters, query]);

  return (
    <div className="app-shell">
      <SiteHeader active="/breakouts" />
      <main className="main" style={{ flex: 1, padding: '20px 0 36px' }}>
        <div className="container">
          <div className="scan">
            <section className="wk-card">
              <h1 className="wk-head">Trend breaks</h1>
              <p className="wk-sub">
                Coins from your list that closed through the trendline of a steep trend. The gold zone is the order block: the last opposite candle before the break.
              </p>
              <div className="scan-filters">
                <Choice label="Timeframe" options={[['all', 'Both'], ['1h', '1h'], ['4h', '4h']]} value={filters.tf} onChange={set('tf')} />
                <Choice label="Direction" options={[['all', 'Both'], ['long', 'Long'], ['short', 'Short']]} value={filters.side} onChange={set('side')} />
                <Choice label="Stage" options={[['all', 'All'], ['broke', 'Waiting for pullback'], ['zone', 'Reached zone']]} value={filters.stage} onChange={set('stage')} />
                <Choice label="In the zone (POC, EMA 200, VWAP)" options={[[0, 'Any'], [1, '1+'], [2, '2+'], [3, 'All 3']]} value={filters.score} onChange={set('score')} />
                <label className="scan-choice">
                  <span>Search</span>
                  <input type="search" value={query} placeholder="BTC, BNB, LINK" onChange={(e) => setQuery(e.target.value)} />
                </label>
              </div>
            </section>

            {error && <p className="scan-error" role="alert">{data ? 'The last refresh failed. Showing the previous scan.' : error}</p>}
            {!data && (
              <div className="wk-card wk-state">
                {error ? (
                  <button type="button" className="wk-btn" onClick={load}>Try again</button>
                ) : (
                  <>
                    <div className="loading-spinner" />
                    <p>Scanning your coins on 1h and 4h...</p>
                  </>
                )}
              </div>
            )}
            {data && (
              <>
                <p className="wk-sub scan-count">
                  <strong>{items.length} of {data.items.length} setups</strong>, most levels in the zone first. Scanned {data.coins} coins at{' '}
                  {new Date(data.scannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, updates every minute.
                </p>
                {items.length ? (
                  <div className="scan-grid">
                    {items.map((i) => <TrendCard key={`${i.base}${i.tf}`} item={i} now={now} />)}
                  </div>
                ) : (
                  <div className="wk-card wk-state">
                    <p>No coin matches right now.</p>
                    <button type="button" className="wk-btn" onClick={() => { setFilters(DEFAULTS); setQuery(''); }}>Reset filters</button>
                  </div>
                )}
                <p className="wk-sub">
                  This finds setups, it does not rate them. Tested on 60 coins over 3 years, taking every one of these lost money on longs and was not clearly profitable on shorts. Not financial advice.
                </p>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

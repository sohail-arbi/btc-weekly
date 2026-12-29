'use client';

import { useMemo, useState } from 'react';
import { Choice, EXCHANGES, fmtAgo, fmtPrice, fmtVolume, useScan } from '@/components/scanShared';
import SiteHeader from '@/components/SiteHeader';

const DEFAULTS = { tf: 'all', side: 'all', stage: 'all', levels: 'all', score: 0, volume: 0 };
const REFRESH_MS = 180000;
const W = 320;
const H = 170;

function MiniChart({ item }) {
  const { bars, startIndex, breakIndex, blockIndex, startPrice, slope, zone, stop, target, levelZones } = item;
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
  const box = (cx, w, from, to) => `M${(cx - w / 2).toFixed(1)} ${from.toFixed(1)}h${w.toFixed(2)}V${Math.max(to, from + 0.8).toFixed(1)}h${(-w).toFixed(2)}z`;
  const candles = (kind) =>
    bars
      .map(([o, h, l, c], i) => {
        if ((i === breakIndex ? 'break' : c >= o ? 'up' : 'down') !== kind) return '';
        return box(mid(i), 0.7, y(h), y(l)) + box(mid(i), bw, y(Math.max(o, c)), y(Math.min(o, c)));
      })
      .join('');
  // The line runs a little past the break so the cross is easy to see
  const lineEnd = Math.min(bars.length - 1, breakIndex + 4);
  return (
    <svg className="range-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Trendline broken, entry zone ${fmtPrice(zone[0])} to ${fmtPrice(zone[1])}`}>
      {levelZones.map((z) => {
        const top = y(Math.min(z.high, hi));
        return <rect key={z.low} x={0} y={top} width={W} height={Math.max(2.5, y(Math.max(z.low, lo)) - top)} className="tb-levels" />;
      })}
      <line x1={mid(startIndex)} x2={W} y1={y(target)} y2={y(target)} className="tb-target" />
      <line x1={x(blockIndex)} x2={W} y1={y(stop)} y2={y(stop)} className="tb-stop" />
      <rect x={x(blockIndex)} y={y(zone[1])} width={W - x(blockIndex)} height={Math.max(1.5, y(zone[0]) - y(zone[1]))} className="tb-zone" />
      {/* One path per colour: hundreds of cards would be slow with an element per candle */}
      <path d={candles('down')} className="range-down" />
      <path d={candles('up')} className="range-up" />
      <path d={candles('break')} className="range-break" />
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
  const symbol = `${item.bybit ? 'BYBIT' : tvName}:${encodeURIComponent(item.base)}USDT${item.bybit ? '.P' : ''}`;
  const chart = `https://www.tradingview.com/chart/?symbol=${symbol}&interval=${item.tf === '1h' ? 60 : 240}`;
  const away = Math.abs(item.price / item.entry - 1) * 100;
  return (
    <article className="scan-card">
      <header>
        <div>
          <strong>{item.base}/USDT</strong>
          <small> {item.tf}, {fmtVolume(item.dayVolume)} a day on {exchange}</small>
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
        {item.levelZones.map((z) => (
          <div key={z.low} className="tb-level-row">
            <dt>{z.names.join(' + ')}{z.atEntry && <b> at your entry</b>}</dt>
            <dd>{fmtPrice(z.low)} – {fmtPrice(z.high)}</dd>
          </div>
        ))}
        <div><dt>Stop, past last {long ? 'low' : 'high'}</dt><dd>{fmtPrice(item.stop)} <small>({(Math.abs(item.stop / item.entry - 1) * 100).toFixed(1)}%)</small></dd></div>
        <div><dt>Target, trend start</dt><dd>{fmtPrice(item.target)} <small>({item.rr.toFixed(1)}R)</small></dd></div>
      </dl>
      <ul className="tb-checks" style={{ marginTop: 10 }}>
        <Check on={item.pocHits >= 2}>POC in the order block on {item.pocHits} of 4 ranges</Check>
        <Check on={item.ema.length > 0}>{item.ema.length ? item.ema.join(', ') : 'No EMA 200 in the order block'}</Check>
        <Check on={item.vwap.length > 0}>{item.vwap.length ? item.vwap.join(', ') : 'No VWAP in the order block'}</Check>
      </ul>
      <small className="scan-foot">
        Broke {fmtAgo(now - item.brokeAt)}. Trendline touched {item.touches} times.
        {item.fibs.length > 0 && ` Fib ${item.fibs.join(', ')} in the zone.`}
      </small>
    </article>
  );
}

export default function TrendScanner() {
  const { data, error, now, load } = useScan('/api/breakouts', REFRESH_MS);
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
        (filters.levels === 'all' || (filters.levels === 'entry' ? i.levelZones.some((z) => z.atEntry) : i.levelZones.length > 0)) &&
        i.score >= filters.score &&
        i.dayVolume >= filters.volume &&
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
                All Bybit coins, plus the ones on your list, that closed through the trendline of a steep trend. Gold is the order block, the last opposite candle before the break. Blue is an EMA × VWAP zone, where at least two of the 4h and 1D EMA 200 and the weekly to yearly VWAPs sit together.
              </p>
              <div className="scan-filters">
                <Choice label="Timeframe" options={[['all', 'Both'], ['1h', '1h'], ['4h', '4h']]} value={filters.tf} onChange={set('tf')} />
                <Choice label="Direction" options={[['all', 'Both'], ['long', 'Long'], ['short', 'Short']]} value={filters.side} onChange={set('side')} />
                <Choice label="Stage" options={[['all', 'All'], ['broke', 'Waiting for pullback'], ['zone', 'Reached zone']]} value={filters.stage} onChange={set('stage')} />
                <Choice label="EMA × VWAP zone" options={[['all', 'Any'], ['chart', 'On the chart'], ['entry', 'At the entry']]} value={filters.levels} onChange={set('levels')} />
                <Choice label="In the order block (POC, EMA 200, VWAP)" options={[[0, 'Any'], [1, '1+'], [2, '2+'], [3, 'All 3']]} value={filters.score} onChange={set('score')} />
                <Choice label="Daily volume" options={[[0, 'Any'], [1e6, '$1M+'], [1e7, '$10M+']]} value={filters.volume} onChange={set('volume')} />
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
                    <p>Scanning every Bybit coin on 1h and 4h. This can take 20 seconds...</p>
                  </>
                )}
              </div>
            )}
            {data && (
              <>
                <p className="wk-sub scan-count">
                  <strong>{items.length} of {data.items.length} setups</strong>, EMA × VWAP zones at the entry first. Scanned {data.coins} coins at{' '}
                  {new Date(data.scannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, updates every 3 minutes.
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
                  Bybit cannot be read from this server, so candles come from the exchange named on each card. Prices can differ slightly from Bybit.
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

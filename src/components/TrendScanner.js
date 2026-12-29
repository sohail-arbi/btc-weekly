'use client';

import { useMemo, useState } from 'react';
import { Choice, EXCHANGES, fmtAgo, fmtPrice, fmtVolume, useScan } from '@/components/scanShared';
import SiteHeader from '@/components/SiteHeader';

const DEFAULTS = { tf: 'all', side: 'all', stage: 'all', action: 'clean', levels: 2, candle: 'all', volume: 0 };
const REFRESH_MS = 180000;
const W = 320;
const H = 170;

function MiniChart({ item }) {
  const { bars, startIndex, breakIndex, blockIndex, startPrice, slope, zone, stop, target, levels = [], taps, breakPrice } = item;
  // Clean moves have no order block, stop or target
  const prices = zone ? [stop, target, ...levels.map((l) => l.price)] : [breakPrice];
  let lo = Math.min(...prices);
  let hi = Math.max(...prices);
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
    <svg className="range-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={zone ? `Trendline broken, entry zone ${fmtPrice(zone[0])} to ${fmtPrice(zone[1])}` : `Trendline broken at ${fmtPrice(breakPrice)}`}>
      {levels.map((l) => <line key={l.name} x1={0} x2={W} y1={y(l.price)} y2={y(l.price)} className="tb-level" />)}
      {zone ? (
        <>
          <line x1={mid(startIndex)} x2={W} y1={y(target)} y2={y(target)} className="tb-target" />
          <line x1={x(blockIndex)} x2={W} y1={y(stop)} y2={y(stop)} className="tb-stop" />
          <rect x={x(blockIndex)} y={y(zone[1])} width={W - x(blockIndex)} height={Math.max(1.5, y(zone[0]) - y(zone[1]))} className="tb-zone" />
        </>
      ) : (
        <line x1={mid(breakIndex)} x2={W} y1={y(breakPrice)} y2={y(breakPrice)} className="range-edge" />
      )}
      {/* One path per colour: hundreds of cards would be slow with an element per candle */}
      <path d={candles('down')} className="range-down" />
      <path d={candles('up')} className="range-up" />
      <path d={candles('break')} className="range-break" />
      <line x1={mid(startIndex)} y1={y(startPrice)} x2={mid(lineEnd)} y2={y(startPrice + slope * (lineEnd - startIndex))} className="tb-line" />
      {taps.map((t) => <circle key={t} cx={mid(t)} cy={y(startPrice + slope * (t - startIndex))} r={3.2} className="tb-tap" />)}
    </svg>
  );
}

function CardHeader({ item }) {
  const [, tvName] = EXCHANGES[item.source];
  const symbol = `${item.bybit ? 'BYBIT' : tvName}:${encodeURIComponent(item.base)}USDT${item.bybit ? '.P' : ''}`;
  return (
    <header>
      <div>
        <strong>{item.base}/USDT</strong>
        <small> {item.tf}, {fmtVolume(item.dayVolume)} a day{item.bybit ? ' on Bybit' : ''}</small>
      </div>
      <a href={`https://www.tradingview.com/chart/?symbol=${symbol}&interval=${item.tf === '1h' ? 60 : 240}`} target="_blank" rel="noopener noreferrer">Chart</a>
    </header>
  );
}

/** What every card says about the break itself */
function breakNote(item, now) {
  return `Broke ${fmtAgo(now - item.brokeAt)} with a ${item.strongBreak ? 'strong' : 'weak'} candle. Candles from ${EXCHANGES[item.source][0]}. Trendline tapped ${item.taps.length} times.`;
}

function MoveCard({ item, now }) {
  const long = item.side === 'long';
  const moved = (item.price / item.breakPrice - 1) * 100;
  const color = long ? 'var(--bullish)' : 'var(--bearish)';
  return (
    <article className="scan-card">
      <CardHeader item={item} />
      <p style={{ color }}>{long ? 'Breakout of a falling trend' : 'Breakdown of a rising trend'}</p>
      <MiniChart item={item} />
      <dl className="wk-record">
        <div><dt>Moved since the break</dt><dd style={{ color }}>{moved > 0 ? '+' : ''}{moved.toFixed(1)}%</dd></div>
        <div><dt>Price now</dt><dd>{fmtPrice(item.price)}</dd></div>
        <div><dt>Break candle closed at</dt><dd>{fmtPrice(item.breakPrice)}</dd></div>
      </dl>
      <small className="scan-foot">{breakNote(item, now)}</small>
    </article>
  );
}

function TrendCard({ item, now }) {
  const long = item.side === 'long';
  const away = Math.abs(item.price / item.entry - 1) * 100;
  return (
    <article className="scan-card">
      <CardHeader item={item} />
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
        <div><dt>{long ? 'Demand' : 'Supply'} order block</dt><dd>{fmtPrice(item.zone[0])} – {fmtPrice(item.zone[1])}</dd></div>
        {item.levels.map((l) => <div key={l.name} className="tb-level-row"><dt>{l.name}</dt><dd>{fmtPrice(l.price)}</dd></div>)}
        <div><dt>Stop, past last {long ? 'low' : 'high'}</dt><dd>{fmtPrice(item.stop)} <small>({(Math.abs(item.stop / item.entry - 1) * 100).toFixed(1)}%)</small></dd></div>
        <div><dt>Target, trend start</dt><dd>{fmtPrice(item.target)} <small>({item.rr.toFixed(1)}R)</small></dd></div>
      </dl>
      <small className="scan-foot">
        {breakNote(item, now)}
        {item.pocHits > 0 && ` POC in the order block on ${item.pocHits} of 4 ranges.`}
        {item.fibs.length > 0 && ` Fib ${item.fibs.join(', ')} too.`}
      </small>
    </article>
  );
}

export default function TrendScanner() {
  const { data, error, now, load } = useScan('/api/breakouts', REFRESH_MS);
  const [filters, setFilters] = useState(DEFAULTS);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('levels');
  const clean = section === 'clean';
  const set = (key) => (value) => setFilters((f) => ({ ...f, [key]: value }));

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ((clean ? data?.moves : data?.items) ?? []).filter(
      (i) =>
        (filters.tf === 'all' || i.tf === filters.tf) &&
        (filters.side === 'all' || i.side === filters.side) &&
        (clean || ((filters.stage === 'all' || i.stage === filters.stage) && i.levels.length >= filters.levels && (filters.action === 'all' || i.clean))) &&
        i.dayVolume >= filters.volume &&
        (filters.candle === 'all' || i.strongBreak) &&
        (!q || `${i.base}usdt ${i.former ?? ''}`.toLowerCase().includes(q))
    );
  }, [data, filters, query, clean]);

  return (
    <div className="app-shell">
      <SiteHeader active="/breakouts" />
      <main className="main" style={{ flex: 1, padding: '20px 0 36px' }}>
        <div className="container">
          <div className="scan">
            <section className="wk-card">
              <h1 className="wk-head">Trend breaks</h1>
              <div className="wk-toggle" role="group" aria-label="Section" style={{ margin: '4px 0 12px' }}>
                {[['levels', 'Order block + levels'], ['clean', 'Clean breakouts']].map(([id, text]) => (
                  <button key={id} type="button" className={`analog-btn-toggle${id === section ? ' active' : ''}`} aria-pressed={id === section} onClick={() => setSection(id)}>
                    {text}{data ? ` (${(id === 'clean' ? data.moves : data.items.filter((i) => i.clean)).length})` : ''}
                  </button>
                ))}
              </div>
              {clean ? (
                <p className="wk-sub">
                  Only a trendline break and a clean move away from it: price left quickly, kept going and did not hang around the break. No levels, order block or volume needed. Circles mark the taps on the trendline.
                </p>
              ) : (
                <p className="wk-sub">
                  Bybit coins, plus the ones on your list, that broke the trendline of a steep trend and have at least 2 levels stacked around the entry order block.
                  Gold is the order block. Blue lines are the levels: weekly, monthly, quarterly or yearly VWAP, or the 4h or 1D 200 EMA. They are below the current price for longs and above it for shorts. Circles mark the taps on the trendline, at least 2 after its start. Clean means a solid break candle, a straight move away and a straight pullback, without drifting around the block. Charts with dead candles, giant wicks or gaps are left out.
                </p>
              )}
              <div className="scan-filters">
                <Choice label="Timeframe" options={[['all', 'Both'], ['1h', '1h'], ['4h', '4h']]} value={filters.tf} onChange={set('tf')} />
                <Choice label="Direction" options={[['all', 'Both'], ['long', 'Long'], ['short', 'Short']]} value={filters.side} onChange={set('side')} />
                {!clean && <Choice label="Stage" options={[['all', 'All'], ['broke', 'Waiting for pullback'], ['zone', 'Reached zone']]} value={filters.stage} onChange={set('stage')} />}
                {!clean && <Choice label="Price action" options={[['clean', 'Clean only'], ['all', 'All']]} value={filters.action} onChange={set('action')} />}
                {!clean && <Choice label="Levels at the order block" options={[[2, '2 or more'], [3, '3 or more']]} value={filters.levels} onChange={set('levels')} />}
                <Choice label="Break candle" options={[['all', 'Any'], ['strong', 'Strong']]} value={filters.candle} onChange={set('candle')} />
                <Choice label="Daily volume" options={[[0, 'Any'], [1e6, '$1M+'], [5e6, '$5M+'], [1e7, '$10M+']]} value={filters.volume} onChange={set('volume')} />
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
                    <p>Scanning every Bybit coin on 1h and 4h. This can take 10 seconds...</p>
                  </>
                )}
              </div>
            )}
            {data && (
              <>
                <p className="wk-sub scan-count">
                  <strong>{items.length} {items.length === 1 ? 'setup' : 'setups'}</strong>, {clean ? 'newest break first' : 'most levels first'}. Scanned {data.coins} coins at{' '}
                  {new Date(data.scannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, updates every 3 minutes.
                </p>
                {items.length ? (
                  <div className="scan-grid">
                    {items.map((i) => (clean ? <MoveCard key={`${i.base}${i.tf}`} item={i} now={now} /> : <TrendCard key={`${i.base}${i.tf}`} item={i} now={now} />))}
                  </div>
                ) : (
                  <div className="wk-card wk-state">
                    <p>No coin passes every rule right now. New ones appear as candles close.</p>
                    <button type="button" className="wk-btn" onClick={() => { setFilters(DEFAULTS); setQuery(''); }}>Reset filters</button>
                  </div>
                )}
                <p className="wk-sub">
                  Bybit cannot be read from this server, so candles come from the exchange named on each card. Prices can differ slightly from Bybit.
{' '}
                  {clean
                    ? 'These moves have already started. Tested on 60 coins over 3 years, joining them late was close to break-even, and lost money on 1h longs.'
                    : 'This finds setups, it does not rate them. Tested on 60 coins over 3 years, this rule lost money on 1h longs and did best on 4h, but it is not proven. Showing clean price action only did not improve the results.'}{' '}
                  Not financial advice.
                </p>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

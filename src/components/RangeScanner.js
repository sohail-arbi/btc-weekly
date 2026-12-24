'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import SiteHeader from '@/components/SiteHeader';

const REFRESH_MS = 60000;
const STAGES = {
  broke: { below: 'Just broke below', above: 'Just broke above', color: 'var(--gold)' },
  outside: { below: 'Still below the range', above: 'Still above the range', color: 'var(--text-secondary)' },
  back: { below: 'Back inside after breaking below', above: 'Back inside after breaking above', color: 'var(--text-primary)' },
  away: { below: 'Moved away below', above: 'Moved away above', color: 'var(--text-secondary)' },
};
const EXCHANGES = {
  binance: ['Binance', 'BINANCE'],
  okx: ['OKX', 'OKX'],
  gate: ['Gate', 'GATE'],
  kucoin: ['KuCoin', 'KUCOIN'],
  bitget: ['Bitget', 'BITGET'],
  whitebit: ['WhiteBIT', 'WHITEBIT'],
};
const DEFAULTS = { tf: 'all', side: 'all', stage: 'all' };

function fmtPrice(n) {
  if (n >= 10000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return Number(n.toPrecision(5)).toLocaleString('en-US', { maximumFractionDigits: 12 });
}

function fmtVolume(n) {
  return `$${n.toLocaleString('en-US', { notation: 'compact', maximumSignificantDigits: 2 })}`;
}

function fmtAgo(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return `${h}h ${min % 60 ? `${min % 60}m ` : ''}ago`;
}

function Choice({ label, options, value, onChange }) {
  return (
    <div className="scan-choice" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="wk-toggle">
        {options.map(([v, text]) => (
          <button key={v} type="button" className={`analog-btn-toggle${v === value ? ' active' : ''}`} aria-pressed={v === value} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

const W = 320;
const H = 150;

function MiniChart({ item }) {
  const { bars, top, bottom, rangeFrom, breakIndex, price } = item;
  let lo = bottom;
  let hi = top;
  for (const [, h, l] of bars) {
    if (h > hi) hi = h;
    if (l < lo) lo = l;
  }
  const y = (v) => 6 + ((hi - v) / (hi - lo)) * (H - 12);
  const slots = Math.max(bars.length + 4, 50);
  const step = W / slots;
  const x = (i) => i * step;
  const bw = Math.max(0.8, step * 0.65);
  return (
    <svg className="range-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Range from ${fmtPrice(bottom)} to ${fmtPrice(top)}, now at ${fmtPrice(price)}`}>
      <rect x={x(rangeFrom)} y={y(top)} width={x(breakIndex) - x(rangeFrom)} height={y(bottom) - y(top)} className="range-box" />
      <line x1={x(breakIndex)} x2={W} y1={y(top)} y2={y(top)} className="range-edge" />
      <line x1={x(breakIndex)} x2={W} y1={y(bottom)} y2={y(bottom)} className="range-edge" />
      {bars.map(([o, h, l, c], i) => (
        <g key={i} className={i === breakIndex ? 'range-break' : c >= o ? 'range-up' : 'range-down'}>
          <rect x={x(i) + step / 2 - 0.35} y={y(h)} width={0.7} height={Math.max(0.7, y(l) - y(h))} />
          <rect x={x(i) + step / 2 - bw / 2} y={y(Math.max(o, c))} width={bw} height={Math.max(0.8, Math.abs(y(o) - y(c)))} />
        </g>
      ))}
    </svg>
  );
}

function RangeCard({ item, now }) {
  const stage = STAGES[item.stage];
  const below = item.side === 'below';
  const [exchange, tvName] = EXCHANGES[item.source];
  const chart = `https://www.tradingview.com/chart/?symbol=${tvName}:${encodeURIComponent(item.base)}USDT&interval=${item.tf === '1h' ? 60 : 15}`;
  const hours = (item.length * (item.tf === '1h' ? 60 : 15)) / 60;
  return (
    <article className="scan-card">
      <header>
        <div>
          <strong>{item.base}/USDT</strong>
          <small> {item.tf}, {exchange}, {fmtVolume(item.dayVolume)} a day</small>
        </div>
        <a href={chart} target="_blank" rel="noopener noreferrer">Chart</a>
      </header>
      <p style={{ color: stage.color }}>{stage[item.side]}</p>
      <MiniChart item={item} />
      <dl className="wk-record">
        <div><dt>Price now</dt><dd>{fmtPrice(item.price)}</dd></div>
        <div>
          <dt>Range</dt>
          <dd>{fmtPrice(item.bottom)} – {fmtPrice(item.top)} <small>({((item.top / item.bottom - 1) * 100).toFixed(1)}%)</small></dd>
        </div>
        <div><dt>{below ? 'Lowest since break' : 'Highest since break'}</dt><dd>{fmtPrice(item.extreme)}</dd></div>
        <div>
          <dt>Broke {item.side}</dt>
          <dd>{fmtAgo(now - item.brokeAt)}</dd>
        </div>
        {item.stage === 'back' && <div><dt>Back inside</dt><dd>{fmtAgo(now - item.stageAt)}</dd></div>}
      </dl>
      <small className="scan-foot">
        Range lasted {hours >= 48 ? `${Number((hours / 24).toFixed(1))} days` : `${hours} hours`}. Edges touched {item.topTouches} times at the top, {item.bottomTouches} at the bottom.
        {item.volumeRatio !== null && ` Break volume was ${item.volumeRatio.toFixed(1)}x normal.`}
      </small>
    </article>
  );
}

export default function RangeScanner() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [filters, setFilters] = useState(DEFAULTS);
  const [query, setQuery] = useState('');
  const [now, setNow] = useState(0);
  const set = (key) => (value) => setFilters((f) => ({ ...f, [key]: value }));

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/ranges');
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'The scan failed.');
      setData(json);
      setError(null);
    } catch (err) {
      setError(err?.message || 'The scan failed.');
    }
    setNow(Date.now());
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const id = setInterval(() => document.visibilityState === 'visible' && void load(), REFRESH_MS);
    const onShow = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [load]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.items ?? []).filter(
      (i) =>
        (filters.tf === 'all' || i.tf === filters.tf) &&
        (filters.side === 'all' || i.side === filters.side) &&
        (filters.stage === 'all' || i.stage === filters.stage) &&
        (!q || `${i.base}usdt ${i.former ?? ''}`.toLowerCase().includes(q))
    );
  }, [data, filters, query]);

  return (
    <div className="app-shell">
      <SiteHeader active="/ranges" />
      <main className="main" style={{ flex: 1, padding: '20px 0 36px' }}>
        <div className="container">
          <div className="scan">
            <section className="wk-card">
              <h1 className="wk-head">Range breaks</h1>
              <p className="wk-sub">
                Coins from your list that moved sideways and then closed a candle outside the range. A coin is listed as soon as that candle closes, and stays for 24 candles.
              </p>
              <div className="scan-filters">
                <Choice label="Timeframe" options={[['all', 'Both'], ['15m', '15m'], ['1h', '1h']]} value={filters.tf} onChange={set('tf')} />
                <Choice label="Broke" options={[['all', 'Both'], ['below', 'Below'], ['above', 'Above']]} value={filters.side} onChange={set('side')} />
                <Choice label="Stage" options={[['all', 'All'], ['broke', 'Just broke'], ['outside', 'Still outside'], ['back', 'Back inside'], ['away', 'Moved away']]} value={filters.stage} onChange={set('stage')} />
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
                    <p>Scanning your coins on 15m and 1h...</p>
                  </>
                )}
              </div>
            )}
            {data && (
              <>
                <p className="wk-sub scan-count">
                  <strong>{items.length} {items.length === 1 ? 'setup' : 'setups'}</strong>, newest break first. Scanned {data.coins} coins at{' '}
                  {new Date(data.scannedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, updates every minute.
                </p>
                {items.length ? (
                  <div className="scan-grid">
                    {items.map((i) => <RangeCard key={`${i.base}${i.tf}`} item={i} now={now} />)}
                  </div>
                ) : (
                  <div className="wk-card wk-state">
                    <p>No coin matches right now.</p>
                    <button type="button" className="wk-btn" onClick={() => { setFilters(DEFAULTS); setQuery(''); }}>Reset filters</button>
                  </div>
                )}
                <p className="wk-sub">This finds setups, it does not rate them. Not financial advice.</p>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

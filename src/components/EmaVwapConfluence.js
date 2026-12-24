'use client';

import { useEffect, useMemo, useState } from 'react';
import { BAND_LIMITS, DEFAULT_BAND_LIMIT, DEFAULT_PRICE_LIMIT, PRICE_LIMITS, findBands } from '@/lib/closeness';
import { IconRefresh } from '@/components/Icons';

const VWAPS = [['week', 'Weekly'], ['month', 'Monthly'], ['quarter', 'Quarterly'], ['year', 'Yearly']];
const VWAP_NAME = Object.fromEntries(VWAPS);
const DEFAULTS = {
  market: 'crypto',
  maxPrice: DEFAULT_PRICE_LIMIT,
  maxGap: DEFAULT_BAND_LIMIT,
  minLevels: 2,
  timeframe: 'all',
  anchor: 'all',
  side: 'all',
};
const SIDES = {
  inside: { text: 'Price is inside the band', color: 'var(--gold)' },
  support: { text: 'Band is just below, possible support', color: 'var(--bullish)' },
  resistance: { text: 'Band is just above, possible resistance', color: 'var(--bearish)' },
};

function fmtPrice(n) {
  if (!(n > 0)) return '--';
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: n >= 10000 ? 0 : 1 });
  // Five significant digits works for a $400 coin and a $0.00001 coin alike
  return Number(n.toPrecision(5)).toLocaleString('en-US', { maximumFractionDigits: 12 });
}

function fmtDays(n) {
  if (n === 0) return 'inside';
  return n < 0.01 ? 'under 1% of a normal day' : `${(n * 100).toFixed(0)}% of a normal day`;
}

function Choice({ label, hint, options, value, onChange }) {
  return (
    <div className="scan-choice" role="group" aria-label={label}>
      <span>{label}{hint && <small> {hint}</small>}</span>
      <div className="wk-toggle">
        {options.map(([v, text]) => (
          <button key={String(v)} type="button" className={`analog-btn-toggle${v === value ? ' active' : ''}`} aria-pressed={v === value} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

const chartUrl = (a) => `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(a.tvSymbol)}`;

/** Shows price against the band on a scale of one normal day either way */
function DistanceBar({ price, band, normalDay }) {
  const at = (v) => Math.max(0, Math.min(100, 50 + ((v - price) / normalDay) * 50));
  const left = at(band.low);
  return (
    <div className="scan-bar" aria-hidden="true">
      <i style={{ left: `${left}%`, width: `${Math.max(1.5, at(band.high) - left)}%`, background: SIDES[band.side].color }} />
      <b />
    </div>
  );
}

function BandCard({ asset, bands }) {
  const [tf, setTf] = useState(null);
  const band = bands.find((b) => b.timeframe === tf) ?? bands[0];
  const side = SIDES[band.side];
  const pips = asset.assetType === 'forex' && asset.pipMultiplier ? `, ${(band.away * asset.pipMultiplier).toFixed(0)} pips` : '';
  return (
    <article className="scan-card">
      <header>
        <div>
          <strong>{asset.displaySymbol}</strong>
          {asset.volumeRank && <small> #{asset.volumeRank} by volume</small>}
        </div>
        <a href={chartUrl(asset)} target="_blank" rel="noopener noreferrer">Chart</a>
      </header>
      <div className="scan-price">
        <span>{fmtPrice(asset.price)}</span>
        <div className="wk-toggle">
          {bands.map((b) => (
            <button key={b.timeframe} type="button" className={`analog-btn-toggle${b === band ? ' active' : ''}`} aria-pressed={b === band} onClick={() => setTf(b.timeframe)}>
              {b.timeframe.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      <p style={{ color: side.color }}>{side.text}</p>
      <DistanceBar price={asset.price} band={band} normalDay={asset.normalDay} />
      <dl className="wk-record">
        <div>
          <dt>Distance to band</dt>
          <dd>{band.distance === 0 ? 'Inside' : fmtDays(band.distance)}{band.distance > 0 && <small> ({band.distancePct.toFixed(2)}%{pips})</small>}</dd>
        </div>
        <div><dt>EMA 200</dt><dd>{fmtPrice(band.ema200)}</dd></div>
        {band.levels.map((l) => (
          <div key={l.anchor}><dt>{VWAP_NAME[l.anchor]} VWAP</dt><dd>{fmtPrice(l.price)}</dd></div>
        ))}
      </dl>
      <small className="scan-foot">Moves about {asset.normalDayPct.toFixed(1)}% on a normal day</small>
    </article>
  );
}

function MajorCard({ asset, maxPrice, maxGap }) {
  // The closest pair of levels even when it does not pass the filters
  const band = findBands(asset, { maxPrice: Infinity, maxGap })[0];
  const passes = band && band.distance <= maxPrice;
  return (
    <a className="scan-major" href={chartUrl(asset)} target="_blank" rel="noopener noreferrer">
      <strong>{asset.displaySymbol}</strong>
      <span>{fmtPrice(asset.price)}</span>
      <small style={{ color: passes ? SIDES[band.side].color : undefined }}>
        {!band
          ? 'No EMA and VWAP close together'
          : band.distance === 0
            ? `Inside its ${band.timeframe.toUpperCase()} band`
            : `${band.distance.toFixed(1)} normal days from its ${band.timeframe.toUpperCase()} band`}
      </small>
    </a>
  );
}

export default function EmaVwapConfluence() {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [filters, setFilters] = useState(DEFAULTS);
  const [query, setQuery] = useState('');
  const set = (key) => (value) => setFilters((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch('/api/ema-vwap-confluence');
        const json = await res.json();
        if (!alive) return;
        if (!res.ok || !json.success) throw new Error(json.error || 'Scan failed');
        setStatus(json.status);
        setError(null);
      } catch (err) {
        if (alive) setError(err?.message || 'Scan failed');
      }
    };
    void poll();
    const id = setInterval(() => document.visibilityState === 'visible' && void poll(), 60000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const scanNow = async () => {
    setScanning(true);
    try {
      const res = await fetch('/api/ema-vwap-confluence?action=scan');
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Scan failed');
      setStatus(json.status);
      setError(null);
    } catch (err) {
      setError(err?.message || 'Scan failed');
    } finally {
      setScanning(false);
    }
  };

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (status?.alignedCoins ?? [])
      .filter((a) => filters.market === 'all' || a.assetType === filters.market)
      .filter((a) => !q || `${a.symbol} ${a.displaySymbol} ${a.name}`.toLowerCase().includes(q))
      .map((asset) => ({ asset, bands: findBands(asset, filters) }))
      .filter((x) => x.bands.length > 0)
      .sort((a, b) => a.bands[0].distance - b.bands[0].distance || a.bands[0].width - b.bands[0].width);
  }, [status, filters, query]);

  const priceLabel = PRICE_LIMITS.find((l) => l.value === filters.maxPrice);

  return (
    <div className="scan">
      <section className="wk-card">
        <div className="scan-top">
          <div>
            <h2 className="wk-head">EMA 200 and VWAP bands near price</h2>
            <p className="wk-sub">
              A band is where EMA 200 and at least one VWAP sit together. Distance is measured in normal days, meaning how much that coin usually moves in a day, so a calm coin and a wild one are judged fairly.
            </p>
          </div>
          <button type="button" className="wk-btn" onClick={scanNow} disabled={scanning || !status}>
            <IconRefresh size={12} className={scanning ? 'spin-icon' : ''} /> {scanning ? 'Scanning...' : 'Scan now'}
          </button>
        </div>
        <div className="scan-filters">
          <Choice label="Price to band" hint={`up to ${(filters.maxPrice * 100).toFixed(0)}% of a normal day`} options={PRICE_LIMITS.map((l) => [l.value, l.label])} value={filters.maxPrice} onChange={set('maxPrice')} />
          <Choice label="EMA to VWAP" hint={`up to ${(filters.maxGap * 100).toFixed(0)}% of a normal day apart`} options={BAND_LIMITS.map((l) => [l.value, l.label])} value={filters.maxGap} onChange={set('maxGap')} />
          <Choice label="Levels in the band" options={[[2, '2 or more'], [3, '3 or more'], [4, '4 or more']]} value={filters.minLevels} onChange={set('minLevels')} />
          <Choice label="Market" options={[['crypto', 'Coins'], ['forex', 'Forex'], ['all', 'Both']]} value={filters.market} onChange={set('market')} />
          <Choice label="Timeframe" options={[['all', 'Both'], ['4h', '4H'], ['1d', '1D']]} value={filters.timeframe} onChange={set('timeframe')} />
          <Choice label="Position" options={[['all', 'All'], ['inside', 'Inside'], ['support', 'Support'], ['resistance', 'Resistance']]} value={filters.side} onChange={set('side')} />
          <Choice label="Must include" options={[['all', 'Any VWAP'], ...VWAPS]} value={filters.anchor} onChange={set('anchor')} />
          <label className="scan-choice">
            <span>Search</span>
            <input type="search" value={query} placeholder="BTC, INJ, EUR" onChange={(e) => setQuery(e.target.value)} />
          </label>
        </div>
      </section>

      {status?.majorsContext?.length > 0 && (
        <div className="scan-majors">
          {status.majorsContext.map((m) => <MajorCard key={m.symbol} asset={m} maxPrice={filters.maxPrice} maxGap={filters.maxGap} />)}
        </div>
      )}

      {error && <p className="scan-error" role="alert">{status ? 'The last refresh failed. Showing the previous scan.' : `The scan failed: ${error}`}</p>}

      {!status && !error && (
        <div className="wk-card wk-state">
          <div className="loading-spinner" />
          <p>Scanning over 300 coins and 200 forex pairs...</p>
        </div>
      )}

      {status && (
        <>
          <p className="wk-sub scan-count">
            <strong>{items.length} {items.length === 1 ? 'match' : 'matches'}</strong>, closest first. Scanned {status.cryptoCount} coins and {status.forexCount} forex pairs at{' '}
            {new Date(status.lastScanTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
          </p>
          {items.length === 0 ? (
            <div className="wk-card wk-state">
              <p>Nothing is this close right now{priceLabel ? ` on "${priceLabel.label}"` : ''}. That is normal with strict settings.</p>
              <button type="button" className="wk-btn" onClick={() => { setFilters({ ...DEFAULTS, market: filters.market }); setQuery(''); }}>Reset filters</button>
            </div>
          ) : (
            <div className="scan-grid">
              {items.map(({ asset, bands }) => <BandCard key={asset.symbol} asset={asset} bands={bands} />)}
            </div>
          )}
        </>
      )}
    </div>
  );
}

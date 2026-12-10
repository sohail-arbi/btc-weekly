'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import '../app/macro-whales.css';
import { IconRefresh, IconRadar, IconBarChart, IconDatabase, IconZap, IconShield, IconBlackFlag } from './Icons';

export default function MacroWhalesEtf() {
  const [macroData, setMacroData] = useState(null);
  const [etfData, setEtfData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [etfFilter, setEtfFilter] = useState('30'); // '7', '30', '90', 'all'
  const [searchQuery, setSearchQuery] = useState('');
  const [lastUpdated, setLastUpdated] = useState(null);

  const fetchData = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const [mRes, eRes] = await Promise.all([
        fetch('/api/macro-metrics', { cache: 'no-store' }),
        fetch('/api/etf-flows', { cache: 'no-store' })
      ]);

      if (mRes.ok) {
        const mJson = await mRes.json();
        if (mJson.success) setMacroData(mJson);
      }

      if (eRes.ok) {
        const eJson = await eRes.json();
        if (eJson.success) setEtfData(eJson);
      }

      setLastUpdated(new Date());
    } catch (err) {
      console.error('Failed to load macro & ETF data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    const pollMacro = async (force = false) => {
      if (!force && typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      try {
        const [mRes, eRes] = await Promise.all([
          fetch('/api/macro-metrics', { cache: 'no-store' }),
          fetch('/api/etf-flows', { cache: 'no-store' })
        ]);

        if (!isMounted) return;
        if (mRes.ok) {
          const mJson = await mRes.json();
          if (mJson.success) setMacroData(mJson);
        }
        if (eRes.ok) {
          const eJson = await eRes.json();
          if (eJson.success) setEtfData(eJson);
        }
        setLastUpdated(new Date());
      } catch (err) {
        console.error('Failed to load macro & ETF data:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    pollMacro(true);
    const interval = setInterval(() => pollMacro(false), 60000);
    const onVisChange = () => {
      if (document.visibilityState === 'visible') pollMacro(true);
    };
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      isMounted = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, []);

  // Format monetary amount in Millions ($M): Green for +, Red for -
  const formatFlow = (val) => {
    if (val === undefined || val === null || val === 0) {
      return <span className="val-dim">--</span>;
    }
    const isPos = val > 0;
    const sign = isPos ? '+' : '';
    const formatted = `${sign}${Number(val).toFixed(1)}M`;
    return (
      <span className={isPos ? 'val-green' : 'val-red'}>
        {formatted}
      </span>
    );
  };

  // Format Large Cumulative ($B or $M): Green for +, Red for -
  const formatCumulative = (val) => {
    if (!val && val !== 0) return '--';
    const isPos = val > 0;
    const sign = isPos ? '+' : '';
    const inBillions = (val / 1000).toFixed(2);
    return (
      <span className={isPos ? 'val-green' : 'val-red'}>
        {sign}${inBillions}B
      </span>
    );
  };

  // Filtered ETF rows
  const filteredDaily = useMemo(() => {
    if (!etfData?.daily) return [];
    let rows = etfData.daily;

    if (etfFilter === '7') {
      rows = rows.slice(0, 7);
    } else if (etfFilter === '30') {
      rows = rows.slice(0, 30);
    } else if (etfFilter === '90') {
      rows = rows.slice(0, 90);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      rows = rows.filter(r => r.date.toLowerCase().includes(q));
    }

    return rows;
  }, [etfData, etfFilter, searchQuery]);

  // Export CSV handler
  const exportCsv = () => {
    if (!filteredDaily.length || !etfData?.issuerKeys) return;
    const headers = ['Date', 'Total ($M)', ...etfData.issuerKeys];
    const lines = [headers.join(',')];
    filteredDaily.forEach(r => {
      const rowVals = [
        `"${r.date}"`,
        r.total,
        ...etfData.issuerKeys.map(k => r.issuers[k] || 0)
      ];
      lines.push(rowVals.join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `btc_etf_flows_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading && !macroData && !etfData) {
    return (
      <div className="macro-container">
        <div className="loading-indicator">
          INITIALIZING WOLF TAPE INSTITUTIONAL FEEDS (WHALES • MVRV • SPOT ETF)...
        </div>
      </div>
    );
  }

  const whales = macroData?.whales;
  const mvrv = macroData?.mvrv;
  const stats = etfData?.stats;

  return (
    <div className="macro-container">
      {/* Header Bar */}
      <div className="macro-header-bar">
        <div className="macro-title-group">
          <h2>
            Whales &middot; MVRV &middot; Spot ETFs
          </h2>
          <div className="macro-subtitle">
            Top Trader L/S &middot; CoinMetrics MVRV &middot; Spot BTC ETF Flows ($M)
          </div>
        </div>
        <div className="macro-controls">
          {lastUpdated && (
            <span style={{ fontSize: '0.72rem', color: '#777777', fontFamily: 'monospace' }}>
              Synced {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            className="macro-btn"
            onClick={() => fetchData(true)}
            disabled={refreshing}
            title="Refresh All Feeds"
          >
            <IconRefresh size={14} className={refreshing ? 'spin-icon' : ''} />
            <span>{refreshing ? 'Syncing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Summary Ribbon */}
      <div className="macro-ribbon">
        <div className="ribbon-card">
          <span className="ribbon-label">Whales Position L/S Ratio</span>
          <span className={`ribbon-value ${whales?.position?.longPct >= 50 ? 'val-green' : 'val-red'}`}>
            {whales?.position?.ratio ? `${whales.position.ratio.toFixed(2)}x` : '--'}
          </span>
          <span className="ribbon-sub">
            <span className="val-green">{whales?.position?.longPct}% Long</span> • <span className="val-red">{whales?.position?.shortPct}% Short</span>
          </span>
        </div>

        <div className="ribbon-card">
          <span className="ribbon-label">Live MVRV Valuation</span>
          <span className="ribbon-value val-blue">
            {mvrv?.liveMVRV > 0 ? `${mvrv.liveMVRV.toFixed(2)}x` : '--'}
          </span>
          <span className="ribbon-sub">
            {mvrv?.liveMVRV > 0 ? (mvrv?.regime || 'Fair Value') : 'Unavailable'}
          </span>
        </div>

        <div className="ribbon-card">
          <span className="ribbon-label">BTC Realized Price</span>
          <span className="ribbon-value val-white">
            {mvrv?.realizedPrice > 0 ? `$${mvrv.realizedPrice.toLocaleString()}` : '--'}
          </span>
          <span className="ribbon-sub">
            Spot: <span className="val-blue">${macroData?.spotPrice ? Number(macroData.spotPrice).toLocaleString() : '--'}</span>
          </span>
        </div>

        <div className="ribbon-card">
          <span className="ribbon-label">Latest ETF Net Flow</span>
          <span className="ribbon-value">
            {stats ? formatFlow(stats.latestDayTotal) : '--'}
          </span>
          <span className="ribbon-sub">
            {stats?.latestDate || 'Completed Trading Day'}
          </span>
        </div>

        <div className="ribbon-card">
          <span className="ribbon-label">ETF All-Time Net Inflow</span>
          <span className="ribbon-value">
            {stats ? formatCumulative(stats.allTimeNetTotal) : '--'}
          </span>
          <span className="ribbon-sub">
            {stats?.totalDays || 700}+ Active Trading Days
          </span>
        </div>
      </div>

      {/* Dual Grid: Whales Long/Short & MVRV */}
      <div className="macro-grid-dual">
        {/* Panel 1: Whales Long / Short Ratio */}
        <div className="macro-panel">
          <div className="panel-title-bar">
            <h3 className="panel-title">
              <IconRadar size={16} />
              WHALES LONG / SHORT RATIO (BINANCE TOP TRADERS)
            </h3>
            <span className="panel-badge">LIVE 1H</span>
          </div>

          <div style={{ fontSize: '0.8rem', color: '#aaaaaa', marginBottom: '14px' }}>
            Top 20% institutional & high-capital accounts weighted by position size (not retail headcounts).
          </div>

          {/* Visual Position Ratio Bar (Green for Long, Red for Short) */}
          <div className="ratio-bar-wrapper">
            <div className="ratio-bar-header">
              <span className="val-green">LONGS: {whales?.position?.longPct}%</span>
              <span className="val-red">SHORTS: {whales?.position?.shortPct}%</span>
            </div>
            <div className="ratio-bar-track" title="Green = Longs, Red = Shorts">
              <div
                className="ratio-bar-fill-long"
                style={{ width: `${whales?.position?.longPct || 50}%` }}
              />
            </div>
          </div>

          {/* Institutional vs Retail Comparison Table */}
          <div style={{ overflowX: 'auto' }}>
            <table className="whale-comparison-table">
              <thead>
                <tr>
                  <th>Tier / Metric</th>
                  <th style={{ textAlign: 'right' }}>Long %</th>
                  <th style={{ textAlign: 'right' }}>Short %</th>
                  <th style={{ textAlign: 'right' }}>L/S Ratio</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ fontWeight: 700 }}>
                    <span className="val-green">●</span> Top Trader Positions (Size)
                  </td>
                  <td style={{ textAlign: 'right' }} className="val-green">
                    {whales?.position?.longPct}%
                  </td>
                  <td style={{ textAlign: 'right' }} className="val-red">
                    {whales?.position?.shortPct}%
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: 800 }} className="val-blue">
                    {whales?.position?.ratio}x
                  </td>
                </tr>
                <tr>
                  <td style={{ fontWeight: 700 }}>
                    <span className="val-green">●</span> Top Trader Accounts
                  </td>
                  <td style={{ textAlign: 'right' }} className="val-green">
                    {whales?.accounts?.longPct}%
                  </td>
                  <td style={{ textAlign: 'right' }} className="val-red">
                    {whales?.accounts?.shortPct}%
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: 800 }} className="val-blue">
                    {whales?.accounts?.ratio}x
                  </td>
                </tr>
                <tr>
                  <td style={{ fontWeight: 700, color: '#888888' }}>
                    <span className="val-white">○</span> Retail / Global Crowd
                  </td>
                  <td style={{ textAlign: 'right' }} className="val-white">
                    {whales?.retail?.longPct}%
                  </td>
                  <td style={{ textAlign: 'right' }} className="val-white">
                    {whales?.retail?.shortPct}%
                  </td>
                  <td style={{ textAlign: 'right', fontWeight: 800 }} className="val-white">
                    {whales?.retail?.ratio}x
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 24-Hour Whale Hourly Trajectory */}
          {whales?.position?.history24h?.length > 0 && (
            <div style={{ marginTop: '20px' }}>
              <div style={{ fontSize: '0.72rem', color: '#777777', textTransform: 'uppercase', fontWeight: 700, marginBottom: '8px' }}>
                Past 24-Hour Whale Position Shift (Hourly)
              </div>
              <div style={{ maxHeight: '140px', overflowY: 'auto', border: '1px solid #1a1a1a', borderRadius: '4px' }}>
                <table className="whale-comparison-table" style={{ margin: 0 }}>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th style={{ textAlign: 'right' }}>Whale Long %</th>
                      <th style={{ textAlign: 'right' }}>Whale Short %</th>
                      <th style={{ textAlign: 'right' }}>L/S Ratio</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...whales.position.history24h].reverse().map((h, idx) => (
                      <tr key={idx}>
                        <td style={{ color: '#888888' }}>
                          {new Date(h.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </td>
                        <td style={{ textAlign: 'right' }} className="val-green">{h.longPct}%</td>
                        <td style={{ textAlign: 'right' }} className="val-red">{h.shortPct}%</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }} className="val-blue">{h.ratio}x</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Panel 2: Bitcoin MVRV (Market Value to Realized Value) */}
        <div className="macro-panel">
          <div className="panel-title-bar">
            <h3 className="panel-title">
              <IconDatabase size={16} />
              BITCOIN MVRV (MARKET VALUE TO REALIZED VALUE)
            </h3>
            <span className="panel-badge">ON-CHAIN COINMETRICS</span>
          </div>

          <div className="mvrv-hero-box">
            <div className="mvrv-big-number">{mvrv?.liveMVRV > 0 ? mvrv.liveMVRV.toFixed(2) : '--'}</div>
            <div className="mvrv-hero-info">
              <span className="mvrv-regime-pill">{mvrv?.liveMVRV > 0 ? (mvrv?.regime || 'Fair Value') : 'Unavailable'}</span>
              <span className="mvrv-regime-desc">
                {mvrv?.liveMVRV > 0
                  ? `Market Cap is ${mvrv.liveMVRV.toFixed(2)}x aggregate realized cost basis.`
                  : 'CoinMetrics on-chain feed unavailable.'}
              </span>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '16px' }}>
            <div style={{ background: '#0a0a0a', border: '1px solid #222222', padding: '10px 12px', borderRadius: '4px' }}>
              <div style={{ fontSize: '0.7rem', color: '#777777', textTransform: 'uppercase' }}>Bitcoin Spot Price</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#38bdf8', fontFamily: 'monospace' }}>
                ${macroData?.spotPrice ? Number(macroData.spotPrice).toLocaleString() : '--'}
              </div>
            </div>
            <div style={{ background: '#0a0a0a', border: '1px solid #222222', padding: '10px 12px', borderRadius: '4px' }}>
              <div style={{ fontSize: '0.7rem', color: '#777777', textTransform: 'uppercase' }}>Aggregate Realized Price</div>
              <div style={{ fontSize: '1.1rem', fontWeight: 800, color: '#ffffff', fontFamily: 'monospace' }}>
                {mvrv?.realizedPrice > 0 ? `$${mvrv.realizedPrice.toLocaleString()}` : '--'}
              </div>
            </div>
          </div>

          {/* MVRV Macro Cycle Bands */}
          <div className="mvrv-bands">
            <div style={{ fontSize: '0.72rem', color: '#888888', textTransform: 'uppercase', fontWeight: 700, marginBottom: '8px' }}>
              MVRV Cycle Regime Reference
            </div>

            {(() => {
              const cur = mvrv?.liveMVRV || 0;
              const bands = [
                { match: cur >= 3.5, label: '> 3.5x — Extreme Cycle Top', tag: 'Euphoria Risk', color: '#ef4444' },
                { match: cur >= 2.4 && cur < 3.5, label: '2.4x - 3.5x — Late-Bull Overheating', tag: 'Distribution', color: '#ef4444' },
                { match: cur >= 1.5 && cur < 2.4, label: '1.5x - 2.4x — Fair Value / Mid-Bull', tag: 'Expansion', color: '#38bdf8' },
                { match: cur >= 1.0 && cur < 1.5, label: '1.0x - 1.5x — Early Bull / Accumulation', tag: 'Accumulation', color: '#22c55e' },
                { match: cur > 0 && cur < 1.0, label: '< 1.0x — Deep Value / Cycle Bottom', tag: 'Max Value', color: '#22c55e' },
              ];
              return bands.map((b) => (
                <div key={b.label} className={`band-row ${b.match ? 'active' : ''}`}>
                  <span style={{ color: b.color }}>
                    {b.label}{b.match ? ' (CURRENT)' : ''}
                  </span>
                  <span style={{ fontFamily: 'monospace', color: b.color }}>{b.tag}</span>
                </div>
              ));
            })()}
          </div>

          {/* 30-Day On-Chain History Table */}
          {mvrv?.history?.length > 0 && (
            <div>
              <div style={{ fontSize: '0.72rem', color: '#777777', textTransform: 'uppercase', fontWeight: 700, marginBottom: '8px' }}>
                Recent Daily On-Chain History (CoinMetrics)
              </div>
              <div style={{ maxHeight: '110px', overflowY: 'auto', border: '1px solid #1a1a1a', borderRadius: '4px' }}>
                <table className="whale-comparison-table" style={{ margin: 0 }}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th style={{ textAlign: 'right' }}>MVRV</th>
                      <th style={{ textAlign: 'right' }}>Price (USD)</th>
                      <th style={{ textAlign: 'right' }}>Realized Price</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...mvrv.history].reverse().slice(0, 10).map((h, idx) => (
                      <tr key={idx}>
                        <td style={{ color: '#888888' }}>{h.date}</td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }} className="val-blue">{h.mvrv.toFixed(3)}</td>
                        <td style={{ textAlign: 'right' }} className="val-white">${h.price.toLocaleString()}</td>
                        <td style={{ textAlign: 'right' }} className="val-white">${h.realizedPrice.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Complete Daily BTC ETF Inflows/Outflows Section */}
      <div className="etf-section">
        <div className="etf-header-row">
          <div>
            <h3 className="panel-title" style={{ fontSize: '1.05rem' }}>
              <IconBarChart size={17} />
              COMPLETE DAILY BTC SPOT ETF INFLOW / OUTFLOW BY ISSUER ($ MILLIONS)
            </h3>
            <div style={{ fontSize: '0.78rem', color: '#888888', marginTop: '4px' }}>
              Official SEC/Farside institutional ledger • Green indicates net positive inflows (+), Red indicates net outflows (-).
            </div>
          </div>

          <div className="etf-filter-row">
            <input
              type="text"
              placeholder="Search date (e.g. Oct 2026)..."
              className="etf-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <button
              className={`macro-btn ${etfFilter === '7' ? 'active' : ''}`}
              onClick={() => setEtfFilter('7')}
            >
              7D
            </button>
            <button
              className={`macro-btn ${etfFilter === '30' ? 'active' : ''}`}
              onClick={() => setEtfFilter('30')}
            >
              30D
            </button>
            <button
              className={`macro-btn ${etfFilter === '90' ? 'active' : ''}`}
              onClick={() => setEtfFilter('90')}
            >
              90D
            </button>
            <button
              className={`macro-btn ${etfFilter === 'all' ? 'active' : ''}`}
              onClick={() => setEtfFilter('all')}
            >
              ALL ({etfData?.daily?.length || 0}D)
            </button>
            <button className="macro-btn" onClick={exportCsv} title="Export CSV Ledger">
              EXPORT CSV
            </button>
          </div>
        </div>

        {/* Issuer Cumulative Breakdown Chips */}
        {stats?.cumulativeByIssuer && (
          <div className="etf-issuer-pills">
            {Object.entries(stats.cumulativeByIssuer).map(([ticker, val]) => (
              <div key={ticker} className="issuer-pill">
                <span className="issuer-pill-name">{ticker}:</span>
                <span className={`issuer-pill-val ${val >= 0 ? 'val-green' : 'val-red'}`}>
                  {val >= 0 ? '+' : ''}{Number(val).toLocaleString()}M
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Full Interactive Daily Table */}
        <div className="etf-table-container">
          <table className="etf-table">
            <thead>
              <tr>
                <th style={{ width: '130px' }}>Date</th>
                <th style={{ width: '120px' }}>Total Net Flow</th>
                <th>IBIT (BlackRock)</th>
                <th>FBTC (Fidelity)</th>
                <th>BITB (Bitwise)</th>
                <th>ARKB (ARK 21S)</th>
                <th>GBTC (Grayscale)</th>
                <th>BTC (Grayscale Mini)</th>
                <th>BTCO (Invesco)</th>
                <th>EZBC (Franklin)</th>
                <th>HODL (VanEck)</th>
                <th>BRRR (Valkyrie)</th>
                <th>BTCW (WisdomTree)</th>
                <th>MSBT (Mini)</th>
              </tr>
            </thead>
            <tbody>
              {filteredDaily.map((row, idx) => (
                <tr key={idx}>
                  <td style={{ color: '#aaaaaa', fontWeight: 600 }}>{row.date}</td>
                  <td>{formatFlow(row.total)}</td>
                  <td>{formatFlow(row.issuers?.IBIT)}</td>
                  <td>{formatFlow(row.issuers?.FBTC)}</td>
                  <td>{formatFlow(row.issuers?.BITB)}</td>
                  <td>{formatFlow(row.issuers?.ARKB)}</td>
                  <td>{formatFlow(row.issuers?.GBTC)}</td>
                  <td>{formatFlow(row.issuers?.BTC)}</td>
                  <td>{formatFlow(row.issuers?.BTCO)}</td>
                  <td>{formatFlow(row.issuers?.EZBC)}</td>
                  <td>{formatFlow(row.issuers?.HODL)}</td>
                  <td>{formatFlow(row.issuers?.BRRR)}</td>
                  <td>{formatFlow(row.issuers?.BTCW)}</td>
                  <td>{formatFlow(row.issuers?.MSBT)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

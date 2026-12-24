'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
  DEFAULT_ANALOG_CONFIG,
  loadAnalogConfig,
  saveAnalogConfig,
  sanitizeSymbol,
  parseTimingCutoffMinutes,
} from '@/analog/config';
import {
  loadAnalogDataset,
  refreshLatestCandles,
  clearAnalogIdbCache,
  getCompletedUtcHours,
} from '@/analog/dataLoader';
import {
  formatUtcHour,
  utcHourToPkt,
  formatUtcHhmmWithPkt,
  formatTimestampUtcPkt,
  formatFractionalUtcHourWithPkt,
  utcHhmmToPkt,
} from '@/analog/time';
import { runAnalogAnalysis, runWalkForwardCalibration } from '@/analog/engine';
import AnalogChart from '@/components/AnalogChart';
import {
  IconBlackFlag,
  IconRefresh,
  IconAlertTriangle,
  IconShield,
  IconClock,
  IconLayers,
} from '@/components/Icons';

const PRESET_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
const DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LIVE_REFRESH_MS = 60 * 1000;

function formatPrice(n) {
  if (!Number.isFinite(n)) return '--';
  return '$' + Math.round(n).toLocaleString('en-US');
}

function formatPricePlain(n) {
  if (!Number.isFinite(n)) return '--';
  return Math.round(n).toLocaleString('en-US');
}

function formatPct(n, decimals = 2) {
  if (!Number.isFinite(n)) return '--';
  return `${n >= 0 ? '+' : ''}${n.toFixed(decimals)}%`;
}

function formatAssetTitle(symbol) {
  if (symbol === 'BTCUSDT') return 'Bitcoin';
  if (symbol === 'ETHUSDT') return 'Ethereum';
  if (symbol === 'SOLUSDT') return 'Solana';
  return symbol.replace(/USDT$/, '');
}

function TimingHistogram({ histogram, cutoffUtc, accentColor }) {
  const maxCount = Math.max(1, ...histogram.map((b) => b.count));
  const cutoffHour = Math.floor(parseTimingCutoffMinutes(cutoffUtc) / 60);

  return (
    <div>
      <div className="analog-histogram">
        {histogram.map((b) => {
          const isAfter = b.hour >= cutoffHour;
          const heightPct = b.count > 0 ? Math.max(10, (b.count / maxCount) * 100) : 4;
          return (
            <div
              key={b.hour}
              title={`${formatUtcHour(b.hour)} UTC (${utcHourToPkt(b.hour)} PKT) — ${b.count} day${b.count === 1 ? '' : 's'} (${b.pct.toFixed(0)}%)`}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end' }}
            >
              <div
                className="analog-hist-bar"
                style={{
                  height: `${heightPct}%`,
                  background: b.count === 0 ? 'var(--border)' : isAfter ? accentColor : 'rgba(148,163,184,0.38)',
                }}
              />
            </div>
          );
        })}
      </div>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          fontFamily: 'var(--font-mono)',
          fontSize: '0.58rem',
          color: 'var(--text-muted)',
          marginTop: 4,
        }}
      >
        <span>00h / 05 PKT</span>
        <span>06h</span>
        <span>12h</span>
        <span style={{ color: accentColor }}>{cutoffUtc} / {utcHhmmToPkt(cutoffUtc)}</span>
        <span>23h</span>
      </div>
    </div>
  );
}

function MetricAccordion({ title, metrics, cutoffUtc, expanded, onToggle, isDetailed }) {
  const isHigh = metrics.mode === 'similarHighs';
  const accent = isHigh ? '#22c55e' : '#ef4444';

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 8, background: '#0b0b0f', overflow: 'hidden' }}>
      <button
        type="button"
        onClick={onToggle}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 12px',
          background: 'transparent',
          border: 'none',
          cursor: 'pointer',
          fontFamily: 'var(--font-mono)',
          fontSize: '0.72rem',
          color: '#fff',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ color: accent, fontWeight: 800 }}>{title}</span>
          <span style={{ color: 'var(--text-muted)', fontSize: '0.66rem' }}>
            {metrics.totalMatches}d · {metrics.tookOut.pctOfMatches.toFixed(0)}% broke
          </span>
        </div>
        <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>
          {metrics.keyLevel ? `${metrics.keyLevel.label} ${formatPricePlain(metrics.keyLevel.price)}` : '--'} {expanded ? '▲' : '▼'}
        </span>
      </button>

      {expanded && (
        <div style={{ padding: '0 12px 12px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Timing */}
          <div style={{ paddingTop: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--font-mono)', fontSize: '0.68rem', marginBottom: 4 }}>
              <span style={{ color: 'var(--text-secondary)' }}>
                Final {isHigh ? 'high' : 'low'} timing (breakout days)
              </span>
              <span style={{ color: accent, fontWeight: 700 }}>
                {metrics.breakout.afterCutoffPct.toFixed(0)}% after {cutoffUtc} ({utcHhmmToPkt(cutoffUtc)} PKT)
              </span>
            </div>
            <TimingHistogram histogram={metrics.breakout.histogram} cutoffUtc={cutoffUtc} accentColor={accent} />
          </div>

          {/* Extra move targets */}
          {metrics.breakout.extensionLevels.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.65rem', color: 'var(--text-muted)', letterSpacing: '0.05em' }}>
                TARGETS IF IT BREAKS
              </div>
              {metrics.breakout.extensionLevels.map((lvl) => (
                <div
                  key={lvl.percentile}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.72rem',
                    padding: '4px 8px',
                    background: 'var(--bg-secondary)',
                    borderRadius: 5,
                  }}
                >
                  <span style={{ color: 'var(--text-secondary)' }}>{100 - lvl.percentile}% of break days hit</span>
                  <span style={{ color: '#fff', fontWeight: 700 }}>
                    {formatPricePlain(lvl.price)}{' '}
                    <span style={{ color: accent, fontSize: '0.66rem' }}>
                      ({isHigh ? '+' : '-'}{lvl.pct.toFixed(2)}%)
                    </span>
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Typical close price */}
          {isDetailed && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, fontFamily: 'var(--font-mono)', fontSize: '0.68rem' }}>
              <div style={{ background: 'var(--bg-secondary)', border: '1px solid rgba(34,197,94,0.2)', borderRadius: 6, padding: '7px 8px' }}>
                <div style={{ color: '#4ade80', fontWeight: 700, marginBottom: 3 }}>IF IT BREAKS</div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  Usual close: <span style={{ color: '#fff' }}>{formatPct(metrics.tookOut.medianClosePct)}</span>
                </div>
              </div>
              <div style={{ background: 'var(--bg-secondary)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 6, padding: '7px 8px' }}>
                <div style={{ color: '#f87171', fontWeight: 700, marginBottom: 3 }}>IF IT HOLDS</div>
                <div style={{ color: 'var(--text-secondary)' }}>
                  Usual close: <span style={{ color: '#fff' }}>{formatPct(metrics.kept.medianClosePct)}</span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function AnalogExplorer() {
  const [config, setConfig] = useState(DEFAULT_ANALOG_CONFIG);
  const [configReady, setConfigReady] = useState(false);
  const [symbolInput, setSymbolInput] = useState(DEFAULT_ANALOG_CONFIG.symbol);

  const [dataset, setDataset] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState({ stage: 'checking-cache', message: 'Initializing...' });
  const [utcNowMs, setUtcNowMs] = useState(null);
  const [nextRefreshSec, setNextRefreshSec] = useState(60);

  const [outcomeSideOverride, setOutcomeSideOverride] = useState(null); // null | 'high' | 'low'
  const [outcomeFilter, setOutcomeFilter] = useState('all'); // 'all' | 'tookOut' | 'kept'
  const [targetSideOverride, setTargetSideOverride] = useState(null); // null | 'high' | 'low'
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [expandedHigh, setExpandedHigh] = useState(true);
  const [expandedLow, setExpandedLow] = useState(false);
  const [highlightedDate, setHighlightedDate] = useState(null);
  const [calibration, setCalibration] = useState(null);
  const calibrationKey = JSON.stringify(config);
  const [calibrating, setCalibrating] = useState(false);

  const datasetRef = useRef(null);
  const abortRef = useRef(null);
  const lastUtcHourKeyRef = useRef(null);

  useEffect(() => {
    datasetRef.current = dataset;
  }, [dataset]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const loaded = loadAnalogConfig();
      setConfig(loaded);
      setSymbolInput(loaded.symbol);
      setExpandedHigh(loaded.matchMode === 'similarHighs');
      setExpandedLow(loaded.matchMode === 'similarLows');
      setConfigReady(true);
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const updateConfig = useCallback((patch) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      saveAnalogConfig(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const tick = () => {
      setUtcNowMs(Date.now());
      setNextRefreshSec((s) => (s <= 1 ? 60 : s - 1));
    };
    const raf = requestAnimationFrame(tick);
    const id = setInterval(tick, 1000);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(id);
    };
  }, []);

  const runFullLoad = useCallback(async (exchange, symbol, forceRefresh = false) => {
    if (abortRef.current) abortRef.current.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setLoading(true);
    setError(null);
    try {
      const data = await loadAnalogDataset(exchange, symbol, {
        forceRefresh,
        signal: ctrl.signal,
        onProgress: (p) => setProgress(p),
      });
      if (!ctrl.signal.aborted) {
        setDataset(data);
        setNextRefreshSec(60);
      }
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setError(err?.message || 'Failed to load candle data.');
      }
    } finally {
      if (!ctrl.signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!configReady) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let cancelled = false;

    (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await loadAnalogDataset(config.exchange, config.symbol, {
          forceRefresh: false,
          signal: ctrl.signal,
          onProgress: (p) => {
            if (!cancelled) setProgress(p);
          },
        });
        if (!cancelled && !ctrl.signal.aborted) {
          setDataset(data);
          setNextRefreshSec(60);
        }
      } catch (err) {
        if (!cancelled && !ctrl.signal.aborted) {
          setError(err?.message || 'Failed to load candle data.');
        }
      } finally {
        if (!cancelled && !ctrl.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [configReady, config.exchange, config.symbol]);

  const runLiveRefresh = useCallback(async () => {
    const current = datasetRef.current;
    if (!current || refreshing) return;
    setRefreshing(true);
    try {
      const updated = await refreshLatestCandles(current);
      setDataset(updated);
      setNextRefreshSec(60);
      setError(null);
    } catch (err) {
      console.warn('[AnalogExplorer] Live refresh error:', err);
    } finally {
      setRefreshing(false);
    }
  }, [refreshing]);

  useEffect(() => {
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (datasetRef.current) void runLiveRefresh();
    }, LIVE_REFRESH_MS);

    const onVis = () => {
      if (document.visibilityState === 'visible' && datasetRef.current) {
        void runLiveRefresh();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [runLiveRefresh]);

  // Derive UTC hour key (YYYY-MM-DDTHH) so analysis updates immediately on UTC hour rollover without recomputing every second
  const completedUtcHours = utcNowMs !== null ? getCompletedUtcHours(utcNowMs) : null;
  const utcHourKey = useMemo(() => {
    if (utcNowMs === null) return null;
    const d = new Date(utcNowMs);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    const h = String(d.getUTCHours()).padStart(2, '0');
    return `${y}-${m}-${day}T${h}`;
  }, [utcNowMs]);

  // Immediately fetch fresh candles whenever the UTC hour rolls over
  useEffect(() => {
    if (!utcHourKey) return;
    if (lastUtcHourKeyRef.current !== null && lastUtcHourKeyRef.current !== utcHourKey) {
      if (datasetRef.current) void runLiveRefresh();
    }
    lastUtcHourKeyRef.current = utcHourKey;
  }, [utcHourKey, runLiveRefresh]);

  // Run pure matching engine whenever sessions, config, or the UTC hour changes
  const analysis = useMemo(() => {
    if (!dataset?.sessions?.length || !utcHourKey) return null;
    const [datePart, hourPart] = utcHourKey.split('T');
    const [y, m, d] = datePart.split('-').map(Number);
    const hourNowMs = Date.UTC(y, m - 1, d, Number(hourPart), 0, 0);
    return runAnalogAnalysis(dataset.sessions, config, hourNowMs);
  }, [dataset, config, utcHourKey]);

  const latestPrice = dataset?.candles?.length ? dataset.candles[dataset.candles.length - 1].close : null;

  const handleToggleOutcome = (target) => {
    setOutcomeFilter((prev) => (prev === target ? 'all' : target));
  };

  const handleSwitchOutcome = () => {
    setOutcomeFilter((prev) => (prev === 'tookOut' ? 'kept' : 'tookOut'));
  };

  const handleReset = () => {
    setOutcomeSideOverride(null);
    setOutcomeFilter('all');
    updateConfig({
      matchMode: DEFAULT_ANALOG_CONFIG.matchMode,
      compareAtHour: DEFAULT_ANALOG_CONFIG.compareAtHour,
      lookback: DEFAULT_ANALOG_CONFIG.lookback,
      dayFilter: DEFAULT_ANALOG_CONFIG.dayFilter,
      customWeekdays: DEFAULT_ANALOG_CONFIG.customWeekdays,
      tolerancePct: DEFAULT_ANALOG_CONFIG.tolerancePct,
      keyLevelPercentile: DEFAULT_ANALOG_CONFIG.keyLevelPercentile,
      timingCutoffUtc: DEFAULT_ANALOG_CONFIG.timingCutoffUtc,
      filterHourOfExtreme: DEFAULT_ANALOG_CONFIG.filterHourOfExtreme,
    });
  };

  const handleSymbolSubmit = (e) => {
    e.preventDefault();
    const clean = sanitizeSymbol(symbolInput);
    setSymbolInput(clean);
    if (clean !== config.symbol) updateConfig({ symbol: clean });
  };

  const handleToggleWeekday = (dow) => {
    const set = new Set(config.customWeekdays);
    if (set.has(dow)) {
      if (set.size > 1) set.delete(dow);
    } else {
      set.add(dow);
    }
    updateConfig({ dayFilter: 'custom', customWeekdays: Array.from(set).sort() });
  };

  const handleClearCache = async () => {
    await clearAnalogIdbCache(config.exchange, config.symbol);
    void runFullLoad(config.exchange, config.symbol, true);
  };

  const primary = analysis?.primary;
  // Hide results that were measured with different settings, coin or hour
  const shownCalibration =
    calibration?.key === calibrationKey && calibration.compareAtHour === analysis?.compareAtHour ? calibration : null;
  const isDetailed = config.viewMode === 'detailed';
  const dayFilterChip =
    config.dayFilter === 'all'
      ? 'All days'
      : config.dayFilter === 'weekdays'
      ? 'Weekdays'
      : config.customWeekdays.map((d) => DOW_SHORT[d]).join('/');

  return (
    <div className="app-shell">
      {/* Header matching Wolf Terminal */}
      <header className="header">
        <div className="container">
          <div className="header-inner">
            <Link href="/" className="logo" style={{ textDecoration: 'none' }}>
              <div className="logo-icon"><IconBlackFlag size={20} /></div>
              <div className="logo-text"><h1>Wolf Terminal</h1></div>
            </Link>

            <nav className="header-nav">
              <Link href="/" className="header-nav-link active" style={{ textDecoration: 'none' }}>
                <IconClock size={13} color="var(--accent)" />
                <span>Analog Day Explorer</span>
              </Link>
              <Link href="/ema-vwap" className="header-nav-link" style={{ textDecoration: 'none' }}>
                <IconLayers size={13} color="var(--text-muted)" />
                <span>EMA × VWAP Coin Finder</span>
              </Link>
            </nav>

            <div className="header-right">
              {latestPrice !== null && (
                <div className="btc-price-header">{formatPrice(latestPrice)}</div>
              )}
              <button
                className="live-badge-btn"
                onClick={() => void runLiveRefresh()}
                disabled={loading || refreshing}
                title="Refresh today's live 15m candles"
              >
                <span className="live-dot" />
                <span>{nextRefreshSec}s</span>
                <IconRefresh size={12} className={refreshing ? 'spin-icon' : ''} />
              </button>
            </div>
          </div>

          <nav className="mobile-tool-nav" aria-label="Tools">
            <Link href="/" className="mobile-tool-link active">
              <IconClock size={13} color="var(--accent)" />
              <span>Analog Explorer</span>
            </Link>
            <Link href="/ema-vwap" className="mobile-tool-link">
              <IconLayers size={13} color="var(--text-muted)" />
              <span>EMA × VWAP</span>
            </Link>
          </nav>
        </div>
      </header>

      <main className="main" style={{ flex: 1, padding: '20px 0 36px' }}>
        <div className="container">
          {/* Loading state */}
          {(loading || !analysis) && !error && (
            <div
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                borderRadius: 12,
                padding: '60px 24px',
                textAlign: 'center',
              }}
            >
              <div className="loading-spinner" style={{ margin: '0 auto 14px' }} />
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.84rem', color: 'var(--text-primary)', marginBottom: 6 }}>
                {progress.message}
              </div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                Loading up to 5 years of {config.symbol} 15m candles ({config.exchange.toUpperCase()})...
              </div>
            </div>
          )}

          {/* Error state */}
          {error && !dataset && (
            <div
              style={{
                background: 'var(--bg-secondary)',
                border: '1px solid rgba(244, 63, 94, 0.35)',
                borderRadius: 12,
                padding: '40px 24px',
                textAlign: 'center',
              }}
            >
              <IconAlertTriangle size={32} color="var(--bearish)" />
              <div style={{ fontWeight: 700, color: '#fff', margin: '10px 0 6px' }}>
                Failed to Load 15m Historical Candles
              </div>
              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: 16 }}>
                {error}
              </div>
              <button type="button" className="retry-btn" onClick={() => void runFullLoad(config.exchange, config.symbol, true)}>
                <IconRefresh size={14} />
                <span>Retry Load</span>
              </button>
            </div>
          )}

          {/* Main Workspace: Chart Left + Control Panel Right */}
          {analysis && primary && (
            <>
              {analysis.fallbackNote && (
                <div
                  style={{
                    marginBottom: 12,
                    padding: '8px 14px',
                    borderRadius: 8,
                    background: 'rgba(245, 158, 11, 0.08)',
                    border: '1px solid rgba(245, 158, 11, 0.3)',
                    color: '#fbbf24',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.74rem',
                  }}
                >
                  {analysis.fallbackNote}
                </div>
              )}

              <div className="analog-workspace">
                {/* LEFT: Interactive Chart + Scrubber */}
                <div className="analog-chart-col">
                  <AnalogChart
                    sessions={dataset.sessions}
                    analysis={analysis}
                    outcomeSide={outcomeSideOverride}
                    outcomeFilter={outcomeFilter}
                    targetSide={targetSideOverride}
                    isLiveMode={analysis.isLiveMode}
                    completedUtcHours={completedUtcHours}
                    highlightedDate={highlightedDate}
                    onSelectHour={(hr) => {
                      setHighlightedDate(null);
                      if (completedUtcHours !== null && hr === completedUtcHours) {
                        updateConfig({ compareAtHour: null });
                      } else {
                        updateConfig({ compareAtHour: hr });
                      }
                    }}
                    onSnapLatest={() => {
                      setHighlightedDate(null);
                      updateConfig({ compareAtHour: null });
                    }}
                  />

                  {/* Compact Snapshot Strip below chart */}
                  <div className="analog-snapshot-grid">
                    {[
                      { label: 'OPEN (00:00 UTC / 05:00 PKT)', value: formatPrice(analysis.targetSnapshot.open), color: '#fff' },
                      {
                        label: `HIGH SO FAR (${analysis.targetSnapshot.hourOfHighSoFar.toFixed(1)}h UTC)`,
                        value: `${formatPrice(analysis.targetSnapshot.highSoFar)} (${formatPct(analysis.targetSnapshot.highSoFarPct)})`,
                        color: '#4ade80',
                      },
                      {
                        label: `LOW SO FAR (${analysis.targetSnapshot.hourOfLowSoFar.toFixed(1)}h UTC)`,
                        value: `${formatPrice(analysis.targetSnapshot.lowSoFar)} (${formatPct(analysis.targetSnapshot.lowSoFarPct)})`,
                        color: '#f87171',
                      },
                      {
                        label: `ANCHOR (${formatUtcHour(analysis.compareAtHour)} / ${utcHourToPkt(analysis.compareAtHour)} PKT)`,
                        value: `${formatPrice(analysis.targetSnapshot.anchorPrice)}`,
                        color: '#38bdf8',
                      },
                      {
                        label: 'DATASET',
                        value: `${dataset.meta.candleCount.toLocaleString()} bars · ${dataset.meta.cacheLayer}`,
                        color: 'var(--text-secondary)',
                      },
                    ].map((item) => (
                      <div
                        key={item.label}
                        style={{
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border)',
                          borderRadius: 7,
                          padding: '8px 10px',
                        }}
                      >
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6rem', color: 'var(--text-muted)', marginBottom: 3 }}>
                          {item.label}
                        </div>
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.74rem', fontWeight: 700, color: item.color }}>
                          {item.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Expected Path Reach Map (Pure historical excursion stats, zero SL/fees) */}
                  {(() => {
                    const activeRange =
                      outcomeFilter === 'kept'
                        ? primary.keptPathRange
                        : outcomeFilter === 'tookOut'
                        ? primary.tookOutPathRange
                        : primary.allPathRange;
                    if (!activeRange) return null;
                    const groupLabel =
                      outcomeFilter === 'kept'
                        ? primary.keptLabel
                        : outcomeFilter === 'tookOut'
                        ? primary.tookOutLabel
                        : 'All matched days';
                    return (
                      <div
                        style={{
                          background: 'var(--bg-secondary)',
                          border: '1px solid var(--border)',
                          borderRadius: 9,
                          padding: '12px 14px',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            marginBottom: 8,
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.66rem',
                          }}
                        >
                          <span style={{ color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
                            POSSIBLE RANGE TODAY · {groupLabel.toUpperCase()} ({activeRange.count}d)
                          </span>
                          <span style={{ color: '#38bdf8' }}>
                            Normal swing left: {activeRange.medRangePct.toFixed(1)}%
                          </span>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 8 }}>
                          {[
                            { label: 'COMMON UP MOVE', price: activeRange.medMaxUpPrice, pct: `+${activeRange.medMaxUpPct.toFixed(2)}%`, color: '#4ade80' },
                            { label: 'BIGGER UP MOVE', price: activeRange.p75MaxUpPrice, pct: `+${activeRange.p75MaxUpPct.toFixed(2)}%`, color: '#22c55e' },
                            { label: 'COMMON DOWN MOVE', price: activeRange.medMaxDownPrice, pct: `-${activeRange.medMaxDownPct.toFixed(2)}%`, color: '#f87171' },
                            { label: 'BIGGER DOWN MOVE', price: activeRange.p75MaxDownPrice, pct: `-${activeRange.p75MaxDownPct.toFixed(2)}%`, color: '#ef4444' },
                          ].map((r) => (
                            <div
                              key={r.label}
                              style={{
                                background: '#0c0c12',
                                border: '1px solid #181822',
                                borderRadius: 6,
                                padding: '8px 10px',
                                fontFamily: 'var(--font-mono)',
                              }}
                            >
                              <div style={{ fontSize: '0.58rem', color: 'var(--text-muted)', marginBottom: 2 }}>{r.label}</div>
                              <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#fff' }}>{formatPrice(r.price)}</div>
                              <div style={{ fontSize: '0.68rem', color: r.color, fontWeight: 600 }}>{r.pct}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Top 10 Closest Analog Days Table (click to pin/highlight path on chart) */}
                  {primary.closestMatches.length > 0 && (
                    <div
                      style={{
                        background: 'var(--bg-secondary)',
                        border: '1px solid var(--border)',
                        borderRadius: 9,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          padding: '10px 14px',
                          borderBottom: '1px solid var(--border)',
                          display: 'flex',
                          flexWrap: 'wrap',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.66rem',
                        }}
                      >
                        <span style={{ color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
                          CLOSEST 10 ANALOG DAYS (CLICK ROW TO HIGHLIGHT PATH)
                        </span>
                        {highlightedDate && (
                          <button
                            type="button"
                            onClick={() => setHighlightedDate(null)}
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: '#38bdf8',
                              fontFamily: 'var(--font-mono)',
                              fontSize: '0.64rem',
                              cursor: 'pointer',
                              textDecoration: 'underline',
                            }}
                          >
                            Clear highlight ({highlightedDate})
                          </button>
                        )}
                      </div>
                      <div className="analog-table-scroll">
                        <table style={{ width: '100%', minWidth: 540, borderCollapse: 'collapse', fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>
                          <thead>
                            <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)', textAlign: 'left' }}>
                              <th style={{ padding: '7px 12px' }}>Date</th>
                              <th style={{ padding: '7px 8px' }}>Day</th>
                              <th style={{ padding: '7px 8px' }}>Outcome</th>
                              <th style={{ padding: '7px 8px', textAlign: 'right' }}>To {analysis.compareAtHour}h</th>
                              <th style={{ padding: '7px 8px', textAlign: 'right' }}>Close vs {analysis.compareAtHour}h</th>
                              <th style={{ padding: '7px 12px', textAlign: 'right' }}>Peak Time (UTC / PKT)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {primary.closestMatches.map((m) => {
                              const isHighlighted = highlightedDate === m.date;
                              const isTookOut = m.outcome === 'tookOut';
                              const peakUtcH = Math.floor(m.finalExtremeMinute / 60);
                              const peakMin = m.finalExtremeMinute % 60;
                              const peakUtc = `${String(peakUtcH).padStart(2, '0')}:${String(peakMin).padStart(2, '0')}`;
                              const peakPkt = `${utcHourToPkt(peakUtcH).slice(0, 2)}:${String(peakMin).padStart(2, '0')}`;
                              const moveSoFar =
                                config.matchMode === 'similarHighs'
                                  ? m.snapshot.highSoFarPct
                                  : m.snapshot.lowSoFarPct;
                              return (
                                <tr
                                  key={m.date}
                                  onClick={() => setHighlightedDate((prev) => (prev === m.date ? null : m.date))}
                                  style={{
                                    cursor: 'pointer',
                                    borderBottom: '1px solid var(--border)',
                                    background: isHighlighted ? 'rgba(56,189,248,0.12)' : 'transparent',
                                  }}
                                >
                                  <td style={{ padding: '7px 12px', color: isHighlighted ? '#38bdf8' : '#fff', fontWeight: isHighlighted ? 700 : 500 }}>
                                    {isHighlighted ? '★ ' : ''}{m.displayDate}
                                  </td>
                                  <td style={{ padding: '7px 8px', color: 'var(--text-secondary)' }}>{DOW_SHORT[m.dayOfWeek]}</td>
                                  <td style={{ padding: '7px 8px' }}>
                                    <span
                                      style={{
                                        fontSize: '0.62rem',
                                        fontWeight: 700,
                                        padding: '2px 6px',
                                        borderRadius: 4,
                                        color: isTookOut ? '#4ade80' : '#f87171',
                                        background: isTookOut ? 'rgba(34,197,94,0.12)' : 'rgba(239,68,68,0.12)',
                                      }}
                                    >
                                      {isTookOut ? 'BROKE' : 'KEPT'}
                                    </span>
                                  </td>
                                  <td style={{ padding: '7px 8px', textAlign: 'right', color: 'var(--text-secondary)' }}>
                                    {formatPct(moveSoFar)}
                                  </td>
                                  <td style={{ padding: '7px 8px', textAlign: 'right', color: m.endPct >= 0 ? '#4ade80' : '#f87171', fontWeight: 600 }}>
                                    {formatPct(m.endPct)}
                                  </td>
                                  <td style={{ padding: '7px 12px', textAlign: 'right', color: 'var(--text-secondary)' }}>
                                    {peakUtc} / {peakPkt} PKT
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* On-demand 60-Day Out-of-Sample Calibration Check (no SL/fees) */}
                  <div
                    style={{
                      background: 'var(--bg-secondary)',
                      border: '1px solid var(--border)',
                      borderRadius: 9,
                      padding: '12px 14px',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <div>
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', fontWeight: 700, color: '#fff' }}>
                          Did This Work Over the Past 60 Days?
                        </div>
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: 'var(--text-muted)', marginTop: 2 }}>
                          Checks the last 60 days at {formatUtcHour(analysis.compareAtHour)} / {utcHourToPkt(analysis.compareAtHour)} PKT using only earlier history.
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={calibrating}
                        onClick={() => {
                          setCalibrating(true);
                          setTimeout(() => {
                            try {
                              const res = runWalkForwardCalibration(dataset.sessions, config, analysis.compareAtHour, 60);
                              setCalibration(res && { ...res, key: calibrationKey });
                            } finally {
                              setCalibrating(false);
                            }
                          }, 20);
                        }}
                        style={{
                          padding: '6px 12px',
                          borderRadius: 6,
                          border: '1px solid #38bdf8',
                          background: 'rgba(56,189,248,0.12)',
                          color: '#38bdf8',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {calibrating ? 'Checking...' : shownCalibration ? 'Re-check 60 Days' : 'Check Past 60 Days'}
                      </button>
                    </div>

                    {shownCalibration && (
                      <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: 8 }}>
                          {[
                            {
                              label: 'GOT IT RIGHT',
                              value: `${calibration.hitRatePct.toFixed(0)}%`,
                              sub: `Plain guess: ${calibration.baselineHitRatePct.toFixed(0)}% · ${calibration.testedDays} days`,
                              color: calibration.hitRatePct > calibration.baselineHitRatePct ? '#4ade80' : '#fbbf24',
                            },
                            {
                              label: 'SAID vs HAPPENED',
                              value: `${calibration.avgPredKeptPct.toFixed(0)}% / ${calibration.actualKeptPct.toFixed(0)}%`,
                              sub: `${calibration.actualKeptCount} held · ${calibration.actualTookOutCount} broke`,
                              color: '#fff',
                            },
                            {
                              label: 'KEY LINE HELD',
                              value: calibration.keyHoldRatePct !== null ? `${calibration.keyHoldRatePct.toFixed(0)}%` : '--',
                              sub: `${calibration.keyHoldCount}/${calibration.keyHoldTotal} hold days`,
                              color: '#f59e0b',
                            },
                            {
                              label: 'EDGE OVER PLAIN GUESS',
                              value: `${calibration.skillPct >= 0 ? '+' : ''}${calibration.skillPct.toFixed(0)}%`,
                              sub: calibration.calibrationLabel,
                              color: calibration.skillPct >= 10 ? '#4ade80' : calibration.skillPct >= 3 ? '#fbbf24' : '#f87171',
                            },
                          ].map((s) => (
                            <div key={s.label} style={{ background: '#0c0c12', border: '1px solid #181822', borderRadius: 6, padding: '8px 10px', fontFamily: 'var(--font-mono)' }}>
                              <div style={{ fontSize: '0.58rem', color: 'var(--text-muted)', marginBottom: 2 }}>{s.label}</div>
                              <div style={{ fontSize: '0.88rem', fontWeight: 700, color: s.color }}>{s.value}</div>
                              <div style={{ fontSize: '0.62rem', color: 'var(--text-secondary)' }}>{s.sub}</div>
                            </div>
                          ))}
                        </div>

                        <div>
                          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6rem', color: 'var(--text-muted)', marginBottom: 5 }}>
                            MOST RECENT 14 TESTED DAYS ({formatUtcHour(calibration.compareAtHour)} UTC / {utcHourToPkt(calibration.compareAtHour)} PKT)
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                            {calibration.recentDays.map((d) => (
                              <div
                                key={d.date}
                                title={`${d.displayDate}: Pred Kept ${d.predKeptPct.toFixed(0)}% · Actual ${d.actualOutcome === 'kept' ? 'KEPT' : 'BROKE'} · ${d.matches} matches`}
                                style={{
                                  fontFamily: 'var(--font-mono)',
                                  fontSize: '0.62rem',
                                  padding: '3px 7px',
                                  borderRadius: 4,
                                  border: `1px solid ${d.hit ? 'rgba(34,197,94,0.4)' : 'rgba(239,68,68,0.4)'}`,
                                  background: d.hit ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)',
                                  color: d.hit ? '#4ade80' : '#f87171',
                                }}
                              >
                                {d.date.slice(5)} {d.hit ? '✓' : '✕'}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* RIGHT: Control Panel */}
                <aside className="analog-panel-col">
                  {/* Panel Header */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
                    <div>
                      <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.05rem', fontWeight: 700, color: '#fff' }}>
                        {formatAssetTitle(config.symbol)} · Daily Candle
                      </div>
                      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: 'var(--text-muted)', marginTop: 2 }}>
                        {config.exchange.toUpperCase()} · {formatTimestampUtcPkt(dataset.meta.fetchedAtMs)}
                      </div>
                    </div>

                    <div style={{ display: 'inline-flex', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 6, overflow: 'hidden' }}>
                      {['simple', 'detailed'].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => updateConfig({ viewMode: m })}
                          style={{
                            padding: '4px 8px',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.62rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            border: 'none',
                            cursor: 'pointer',
                            background: config.viewMode === m ? '#38bdf8' : 'transparent',
                            color: config.viewMode === m ? '#000' : 'var(--text-muted)',
                          }}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* MATCH SIMILAR + Reset */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
                        MATCH SIMILAR
                      </span>
                      <button
                        type="button"
                        onClick={handleReset}
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.64rem',
                          color: 'var(--text-secondary)',
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                          textDecoration: 'underline',
                        }}
                      >
                        Reset
                      </button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <button
                        type="button"
                        className={`analog-btn-toggle ${config.matchMode === 'similarHighs' ? 'active' : ''}`}
                        onClick={() => {
                          updateConfig({ matchMode: 'similarHighs' });
                          setOutcomeSideOverride(null);
                          setOutcomeFilter('all');
                          setExpandedHigh(true);
                          setExpandedLow(false);
                        }}
                      >
                        Similar highs
                      </button>
                      <button
                        type="button"
                        className={`analog-btn-toggle ${config.matchMode === 'similarLows' ? 'active' : ''}`}
                        onClick={() => {
                          updateConfig({ matchMode: 'similarLows' });
                          setOutcomeSideOverride(null);
                          setOutcomeFilter('all');
                          setExpandedHigh(false);
                          setExpandedLow(true);
                        }}
                      >
                        Similar lows
                      </button>
                    </div>
                  </div>

                  {/* COMPARE AT Dropdown + Auto UTC toggle */}
                  <div className="analog-compare-row">
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
                      COMPARE AT
                    </span>
                    <div className="analog-compare-controls">
                      <select
                        value={analysis.isLiveMode ? 'auto' : String(analysis.compareAtHour)}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateConfig({ compareAtHour: val === 'auto' ? null : Number(val) });
                        }}
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.72rem',
                          color: 'var(--text-primary)',
                          background: 'var(--bg-card)',
                          border: analysis.isLiveMode ? '1px solid rgba(16,185,129,0.5)' : '1px solid var(--border)',
                          borderRadius: 7,
                          padding: '6px 8px',
                          cursor: 'pointer',
                        }}
                      >
                        <option value="auto">
                          Auto UTC ({completedUtcHours !== null && completedUtcHours >= 2
                            ? `${formatUtcHour(Math.min(23, completedUtcHours))} / ${utcHourToPkt(Math.min(23, completedUtcHours))} PKT`
                            : 'Live'})
                        </option>
                        {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
                          <option key={h} value={String(h)}>
                            {formatUtcHour(h)} UTC / {utcHourToPkt(h)} PKT ({h}h)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => updateConfig({ compareAtHour: null })}
                        className={`analog-btn-toggle ${analysis.isLiveMode ? 'active' : ''}`}
                        title="Automatically follow the current UTC hour"
                        style={{ padding: '5px 8px', fontSize: '0.64rem', whiteSpace: 'nowrap' }}
                      >
                        {analysis.isLiveMode ? 'Auto UTC' : 'Back to UTC'}
                      </button>
                    </div>
                  </div>

                  {/* Fixed Daily Checkpoints (stops probability from jumping randomly) */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: -4 }}>
                    {[
                      { label: 'Auto UTC', hour: null, active: analysis.isLiveMode },
                      { label: 'London 08:00 / 13:00 PKT', hour: 8, active: !analysis.isLiveMode && analysis.compareAtHour === 8 },
                      { label: 'Pre-NY 13:00 / 18:00 PKT', hour: 13, active: !analysis.isLiveMode && analysis.compareAtHour === 13 },
                    ].map((cp) => (
                      <button
                        key={cp.label}
                        type="button"
                        onClick={() => {
                          setHighlightedDate(null);
                          updateConfig({ compareAtHour: cp.hour });
                        }}
                        style={{
                          padding: '3px 7px',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.58rem',
                          fontWeight: cp.active ? 700 : 500,
                          borderRadius: 4,
                          cursor: 'pointer',
                          border: cp.active ? '1px solid #38bdf8' : '1px solid var(--border)',
                          background: cp.active ? 'rgba(56,189,248,0.16)' : 'var(--bg-card)',
                          color: cp.active ? '#38bdf8' : 'var(--text-secondary)',
                        }}
                      >
                        {cp.label}
                      </button>
                    ))}
                  </div>

                  {/* FILTER BY OUTCOME Cards + Cross-Side Check (High / Low) + Split Bar */}
                  {(() => {
                    const primarySide = primary.mode === 'similarHighs' ? 'high' : 'low';
                    const activeSide = outcomeSideOverride || primarySide;
                    const isSameSide = activeSide === primarySide;
                    const sideData = primary.crossOutcomes?.[activeSide];
                    const tookOutCount = sideData?.tookOut?.count ?? primary.tookOut.count;
                    const keptCount = sideData?.kept?.count ?? primary.kept.count;
                    const tookOutPct = sideData?.tookOut?.pctOfMatches ?? primary.tookOut.pctOfMatches;
                    const keptPct = sideData?.kept?.pctOfMatches ?? primary.kept.pctOfMatches;
                    const tookOutLbl = sideData?.tookOutLabel ?? primary.tookOutLabel;
                    const keptLbl = sideData?.keptLabel ?? primary.keptLabel;
                    const activeCond =
                      outcomeFilter === 'tookOut'
                        ? sideData?.tookOut
                        : outcomeFilter === 'kept'
                          ? sideData?.kept
                          : null;
                    const defaultTargetIsHigh =
                      (activeSide === 'low' && outcomeFilter === 'kept') ||
                      (activeSide === 'high' && outcomeFilter === 'tookOut');
                    const condTargetIsHigh =
                      targetSideOverride === 'high'
                        ? true
                        : targetSideOverride === 'low'
                          ? false
                          : defaultTargetIsHigh;
                    const condTargets = activeCond
                      ? condTargetIsHigh
                        ? activeCond.highTargets
                        : activeCond.lowTargets
                      : [];
                    const isPullbackLadder =
                      activeCond &&
                      ((outcomeFilter === 'tookOut' && activeSide === 'high' && !condTargetIsHigh) ||
                        (outcomeFilter === 'tookOut' && activeSide === 'low' && condTargetIsHigh));
                    const condTargetLabel = isPullbackLadder
                      ? condTargetIsHigh
                        ? 'PULLBACK HIGH (MUST HOLD BELOW)'
                        : 'DIP LOW TARGETS (MUST HOLD ABOVE)'
                      : condTargetIsHigh
                        ? 'HIGH TARGETS'
                        : 'LOW TARGETS';
                    const condPctOfAll =
                      activeCond && primary.totalEligible > 0
                        ? (activeCond.count / primary.totalEligible) * 100
                        : null;

                    return (
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
                            CHECK OUTCOME
                          </span>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <div style={{ display: 'inline-flex', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 5, overflow: 'hidden' }}>
                              {[
                                { id: 'high', label: 'High' },
                                { id: 'low', label: 'Low' },
                              ].map((opt) => {
                                const sel = activeSide === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => {
                                      setOutcomeSideOverride(opt.id);
                                      setHighlightedDate(null);
                                    }}
                                    style={{
                                      padding: '2px 8px',
                                      fontFamily: 'var(--font-mono)',
                                      fontSize: '0.58rem',
                                      fontWeight: sel ? 700 : 500,
                                      border: 'none',
                                      cursor: 'pointer',
                                      background: sel ? '#38bdf8' : 'transparent',
                                      color: sel ? '#000' : 'var(--text-muted)',
                                    }}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                            <button
                              type="button"
                              onClick={handleSwitchOutcome}
                              style={{
                                fontFamily: 'var(--font-mono)',
                                fontSize: '0.62rem',
                                color: '#38bdf8',
                                background: 'transparent',
                                border: 'none',
                                cursor: 'pointer',
                              }}
                            >
                              Switch ⇄
                            </button>
                          </div>
                        </div>

                        <div className="analog-outcome-grid">
                          <button
                            type="button"
                            onClick={() => handleToggleOutcome('tookOut')}
                            style={{
                              textAlign: 'left',
                              padding: '10px',
                              borderRadius: 8,
                              cursor: 'pointer',
                              background: outcomeFilter === 'tookOut' ? 'rgba(34,197,94,0.16)' : 'var(--bg-card)',
                              border: `1px solid ${outcomeFilter === 'tookOut' ? '#22c55e' : 'rgba(34,197,94,0.28)'}`,
                              opacity: outcomeFilter === 'kept' ? 0.45 : 1,
                            }}
                          >
                            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.62rem', color: '#4ade80', marginBottom: 4 }}>
                              {tookOutLbl}
                            </div>
                            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '1.15rem', fontWeight: 800, color: '#fff' }}>
                              {tookOutPct.toFixed(0)}%
                            </div>
                            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.66rem', color: 'var(--text-secondary)' }}>
                              {tookOutCount} days
                            </div>
                            {isSameSide && primary.hourContext?.baselineTookOutPct !== null && primary.hourContext?.tookOutEdgePts !== null && (
                              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.58rem', color: primary.hourContext.tookOutEdgePts >= 5 ? '#4ade80' : primary.hourContext.tookOutEdgePts <= -5 ? '#f87171' : 'var(--text-muted)', marginTop: 3 }}>
                                vs {primary.hourContext.baselineTookOutPct.toFixed(0)}% usual (
                                {primary.hourContext.tookOutEdgePts >= 0 ? '+' : ''}
                                {primary.hourContext.tookOutEdgePts.toFixed(0)}%)
                              </div>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleOutcome('kept')}
                            style={{
                              textAlign: 'left',
                              padding: '10px',
                              borderRadius: 8,
                              cursor: 'pointer',
                              background: outcomeFilter === 'kept' ? 'rgba(239,68,68,0.16)' : 'var(--bg-card)',
                              border: `1px solid ${outcomeFilter === 'kept' ? '#ef4444' : 'rgba(239,68,68,0.28)'}`,
                              opacity: outcomeFilter === 'tookOut' ? 0.45 : 1,
                            }}
                          >
                            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.62rem', color: '#f87171', marginBottom: 4 }}>
                              {keptLbl}
                            </div>
                            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '1.15rem', fontWeight: 800, color: '#fff' }}>
                              {keptPct.toFixed(0)}%
                            </div>
                            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.66rem', color: 'var(--text-secondary)' }}>
                              {keptCount} days
                            </div>
                            {isSameSide && primary.hourContext?.baselineKeptPct !== null && primary.hourContext?.keptEdgePts !== null && (
                              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.58rem', color: primary.hourContext.keptEdgePts >= 5 ? '#f87171' : primary.hourContext.keptEdgePts <= -5 ? '#4ade80' : 'var(--text-muted)', marginTop: 3 }}>
                                vs {primary.hourContext.baselineKeptPct.toFixed(0)}% usual (
                                {primary.hourContext.keptEdgePts >= 0 ? '+' : ''}
                                {primary.hourContext.keptEdgePts.toFixed(0)}%)
                              </div>
                            )}
                          </button>
                        </div>

                        {/* Green / Red Split Bar */}
                        <div style={{ display: 'flex', height: 6, borderRadius: 3, overflow: 'hidden', marginTop: 8, background: 'var(--border)' }}>
                          <div style={{ width: `${tookOutPct}%`, background: '#22c55e', transition: 'width 0.25s ease' }} />
                          <div style={{ width: `${keptPct}%`, background: '#ef4444', transition: 'width 0.25s ease' }} />
                        </div>

                        {/* Condition & 80/50/20 Target Ladder for the selected outcome group */}
                        {activeCond && activeCond.count > 0 ? (
                          <div
                            style={{
                              marginTop: 10,
                              padding: '10px',
                              background: outcomeFilter === 'tookOut' ? 'rgba(34,197,94,0.06)' : 'rgba(239,68,68,0.06)',
                              border: `1px solid ${outcomeFilter === 'tookOut' ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'}`,
                              borderRadius: 7,
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 7,
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6rem', color: outcomeFilter === 'tookOut' ? '#4ade80' : '#f87171', fontWeight: 700, letterSpacing: '0.05em' }}>
                                KEY CONDITION ({activeCond.count} DAYS{condPctOfAll !== null ? ` · ${condPctOfAll.toFixed(0)}% OF ALL` : ''})
                              </span>
                              <button
                                type="button"
                                onClick={() => setOutcomeFilter('all')}
                                style={{ fontFamily: 'var(--font-mono)', fontSize: '0.58rem', color: 'var(--text-muted)', background: 'transparent', border: 'none', cursor: 'pointer' }}
                              >
                                Show both ×
                              </button>
                            </div>
                            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#fff', lineHeight: 1.35 }}>
                              {activeCond.headline}
                            </div>
                            {activeCond.detail && (
                              <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                                {activeCond.detail}
                              </div>
                            )}

                            {activeCond.count < 25 && (
                              <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6rem', color: '#f87171' }}>
                                Only {activeCond.count} days — very few events (treat as a lean, not a guarantee).
                              </div>
                            )}

                            {condTargets.length > 0 && (
                              <div style={{ marginTop: 2 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, gap: 6, flexWrap: 'wrap' }}>
                                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.56rem', color: 'var(--text-muted)', letterSpacing: '0.05em' }}>
                                    {condTargetLabel} ({activeCond.count} DAYS)
                                  </span>
                                  <div style={{ display: 'inline-flex', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 4, overflow: 'hidden' }}>
                                    {[
                                      { id: 'high', label: 'Highs' },
                                      { id: 'low', label: 'Lows' },
                                    ].map((opt) => {
                                      const sel = condTargetIsHigh ? opt.id === 'high' : opt.id === 'low';
                                      return (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          onClick={() => setTargetSideOverride(opt.id)}
                                          style={{
                                            padding: '1px 6px',
                                            fontFamily: 'var(--font-mono)',
                                            fontSize: '0.54rem',
                                            fontWeight: sel ? 700 : 500,
                                            border: 'none',
                                            cursor: 'pointer',
                                            background: sel ? '#38bdf8' : 'transparent',
                                            color: sel ? '#000' : 'var(--text-muted)',
                                          }}
                                        >
                                          {opt.label}
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 5 }}>
                                  {condTargets.map((t) => (
                                    <div
                                      key={t.hitPct}
                                      style={{
                                        background: 'var(--bg-primary)',
                                        border: t.hitPct === 50 ? '1px solid #38bdf8' : '1px solid var(--border)',
                                        borderRadius: 5,
                                        padding: '5px 6px',
                                        textAlign: 'center',
                                      }}
                                    >
                                      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.55rem', color: 'var(--text-muted)' }}>
                                        {isPullbackLadder
                                          ? t.hitPct === 80 ? '80% normal' : t.hitPct === 50 ? '50% key line' : '20% rare (1/5)'
                                          : `${t.hitPct}% ${t.hitPct === 80 ? 'easy' : t.hitPct === 50 ? 'realistic' : 'stretch'}`}
                                      </div>
                                      <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.72rem', fontWeight: 700, color: condTargetIsHigh ? '#4ade80' : '#f87171' }}>
                                        {formatPrice(t.price)}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.58rem', color: 'var(--text-muted)', marginTop: 6 }}>
                            Click either card above to see its condition & 80% / 50% / 20% targets.
                          </div>
                        )}
                      </div>
                    );
                  })()}

                    {/* Level Timing, Age & Normal-for-Hour Context Card */}
                    {primary.hourContext && (
                      <div
                        style={{
                          marginTop: 10,
                          padding: '9px 10px',
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border)',
                          borderRadius: 7,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        <div style={{ fontSize: '0.7rem', color: '#e5e7eb', lineHeight: 1.35 }}>
                          {primary.hourContext.edgeSummary}
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span
                              style={{
                                fontFamily: 'var(--font-mono)',
                                fontSize: '0.58rem',
                                fontWeight: 700,
                                padding: '2px 6px',
                                borderRadius: 4,
                                background:
                                  primary.hourContext.extremeAgeBucket === 'fresh'
                                    ? 'rgba(245,158,11,0.16)'
                                    : primary.hourContext.extremeAgeBucket === 'old'
                                      ? 'rgba(34,197,94,0.16)'
                                      : 'rgba(148,163,184,0.16)',
                                color:
                                  primary.hourContext.extremeAgeBucket === 'fresh'
                                    ? '#fbbf24'
                                    : primary.hourContext.extremeAgeBucket === 'old'
                                      ? '#4ade80'
                                      : '#cbd5e1',
                              }}
                            >
                              {primary.hourContext.extremeAgeLabel} {primary.mode === 'similarHighs' ? 'HIGH' : 'LOW'}
                            </span>
                            <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.6rem', color: 'var(--text-secondary)' }}>
                              {formatFractionalUtcHourWithPkt(primary.hourContext.extremeFormedHourUtc)} · {primary.hourContext.extremeAgeHours.toFixed(1)}h ago
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => updateConfig({ filterHourOfExtreme: !config.filterHourOfExtreme })}
                            title="Only compare against past days whose high/low formed around the same time of day (±2h)"
                            style={{
                              fontFamily: 'var(--font-mono)',
                              fontSize: '0.58rem',
                              fontWeight: config.filterHourOfExtreme ? 700 : 500,
                              padding: '2px 6px',
                              borderRadius: 4,
                              cursor: 'pointer',
                              border: config.filterHourOfExtreme ? '1px solid #38bdf8' : '1px solid var(--border)',
                              background: config.filterHourOfExtreme ? 'rgba(56,189,248,0.16)' : 'var(--bg-elevated)',
                              color: config.filterHourOfExtreme ? '#38bdf8' : 'var(--text-muted)',
                            }}
                          >
                            Match timing: {config.filterHourOfExtreme ? 'ON' : 'OFF'}
                          </button>
                        </div>

                        {primary.hourContext.sameAgeKeptPct !== null && (
                          <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.58rem', color: 'var(--text-muted)' }}>
                            Past {primary.hourContext.extremeAgeLabel.toLowerCase()} {primary.mode === 'similarHighs' ? 'highs' : 'lows'} at this hour held{' '}
                            <span style={{ color: '#e5e7eb', fontWeight: 700 }}>
                              {primary.hourContext.sameAgeKeptPct.toFixed(0)}%
                            </span>{' '}
                            ({primary.hourContext.sameAgeSampleSize} days)
                          </div>
                        )}
                      </div>
                    )}

                  {/* Sample Size Warning (< 30 days) */}
                  {primary.isSmallSample && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '8px 10px',
                        borderRadius: 7,
                        background: 'rgba(245, 158, 11, 0.08)',
                        border: '1px solid rgba(245, 158, 11, 0.35)',
                        fontFamily: 'var(--font-mono)',
                        fontSize: '0.68rem',
                        color: '#fbbf24',
                      }}
                    >
                      <IconAlertTriangle size={14} color="#fbbf24" />
                      <span>
                        Only {primary.totalMatches} days — very few events · {primary.samplePctOfAll.toFixed(1)}% of all days
                      </span>
                    </div>
                  )}

                  {/* FILTERS Chips + Edit Filters Drawer */}
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
                        FILTERS ({primary.totalMatches}/{primary.totalEligible} days)
                      </span>
                      <button
                        type="button"
                        onClick={() => setFiltersOpen((v) => !v)}
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.64rem',
                          color: '#38bdf8',
                          background: 'transparent',
                          border: 'none',
                          cursor: 'pointer',
                        }}
                      >
                        {filtersOpen ? 'Close' : 'Edit filters'}
                      </button>
                    </div>

                    <div className="analog-chip-row">
                      <span className="analog-chip">Last {config.lookback}</span>
                      <span className="analog-chip">{dayFilterChip}</span>
                      <span className="analog-chip">
                        {config.matchMode === 'similarHighs' ? 'Similar high' : 'Similar low'}
                      </span>
                      <span
                        className="analog-chip"
                        style={{
                          color: primary.autoWidened ? '#fbbf24' : '#38bdf8',
                          borderColor: primary.autoWidened ? 'rgba(251,191,36,0.35)' : 'rgba(56,189,248,0.3)',
                        }}
                      >
                        Tol ±{primary.toleranceUsedPct.toFixed(2)}%{primary.autoWidened ? ' (auto)' : ''}
                      </span>
                      {config.filterHourOfExtreme && <span className="analog-chip">Extreme ±2h</span>}
                    </div>

                    {filtersOpen && (
                      <div
                        style={{
                          marginTop: 10,
                          padding: 12,
                          borderRadius: 8,
                          background: '#0c0c12',
                          border: '1px solid var(--border-bright)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.7rem',
                        }}
                      >
                        {/* Exchange & Symbol */}
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {['binance', 'bybit'].map((ex) => (
                            <button
                              key={ex}
                              type="button"
                              className={`analog-btn-toggle ${config.exchange === ex ? 'active' : ''}`}
                              style={{ padding: '4px 8px', fontSize: '0.66rem', textTransform: 'uppercase' }}
                              onClick={() => updateConfig({ exchange: ex })}
                            >
                              {ex}
                            </button>
                          ))}
                          {PRESET_SYMBOLS.map((sym) => (
                            <button
                              key={sym}
                              type="button"
                              className={`analog-btn-toggle ${config.symbol === sym ? 'active' : ''}`}
                              style={{ padding: '4px 8px', fontSize: '0.66rem' }}
                              onClick={() => {
                                setSymbolInput(sym);
                                updateConfig({ symbol: sym });
                              }}
                            >
                              {sym.replace('USDT', '')}
                            </button>
                          ))}
                        </div>
                        <form onSubmit={handleSymbolSubmit} style={{ display: 'flex', gap: 6 }}>
                          <input
                            type="text"
                            value={symbolInput}
                            onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
                            placeholder="Custom symbol e.g. BTCUSDT"
                            style={{
                              flex: 1,
                              padding: '5px 8px',
                              borderRadius: 5,
                              border: '1px solid var(--border)',
                              background: '#060609',
                              color: '#fff',
                              fontFamily: 'var(--font-mono)',
                              fontSize: '0.7rem',
                            }}
                          />
                          <button type="submit" className="analog-btn-toggle" style={{ padding: '4px 10px' }}>
                            Set
                          </button>
                        </form>

                        {/* Lookback */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Lookback</span>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {['6m', '1y', '2y', '3y', '5y'].map((lb) => (
                              <button
                                key={lb}
                                type="button"
                                className={`analog-btn-toggle ${config.lookback === lb ? 'active' : ''}`}
                                style={{ padding: '3px 7px', fontSize: '0.64rem' }}
                                onClick={() => updateConfig({ lookback: lb })}
                              >
                                {lb}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Day Filter */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ color: 'var(--text-secondary)' }}>Days (UTC)</span>
                          <div style={{ display: 'flex', gap: 4 }}>
                            {[
                              { id: 'weekdays', label: 'Weekdays' },
                              { id: 'all', label: 'All' },
                              { id: 'custom', label: 'Custom' },
                            ].map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                className={`analog-btn-toggle ${config.dayFilter === opt.id ? 'active' : ''}`}
                                style={{ padding: '3px 7px', fontSize: '0.64rem' }}
                                onClick={() => updateConfig({ dayFilter: opt.id })}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {config.dayFilter === 'custom' && (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {DOW_SHORT.map((name, dow) => {
                              const active = config.customWeekdays.includes(dow);
                              return (
                                <button
                                  key={name}
                                  type="button"
                                  className={`analog-btn-toggle ${active ? 'active' : ''}`}
                                  style={{ padding: '3px 6px', fontSize: '0.62rem' }}
                                  onClick={() => handleToggleWeekday(dow)}
                                >
                                  {name}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Starting Tolerance */}
                        <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-secondary)' }}>
                          <span>Start Tolerance (±%)</span>
                          <input
                            type="number"
                            min={0.1}
                            max={3}
                            step={0.05}
                            value={config.tolerancePct}
                            onChange={(e) => updateConfig({ tolerancePct: Math.max(0.1, Math.min(3, Number(e.target.value) || 0.5)) })}
                            style={{ width: 64, padding: '4px 6px', borderRadius: 5, border: '1px solid var(--border)', background: '#060609', color: '#fff', textAlign: 'right' }}
                          />
                        </label>

                        {/* Key Level Percentile */}
                        <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-secondary)' }}>
                          <span>Key Line Strength (%)</span>
                          <input
                            type="number"
                            min={50}
                            max={99}
                            step={5}
                            value={config.keyLevelPercentile}
                            onChange={(e) => updateConfig({ keyLevelPercentile: Math.max(50, Math.min(99, Number(e.target.value) || 80)) })}
                            style={{ width: 64, padding: '4px 6px', borderRadius: 5, border: '1px solid var(--border)', background: '#060609', color: '#fff', textAlign: 'right' }}
                          />
                        </label>

                        {/* Timing Cutoff UTC / PKT */}
                        <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'var(--text-secondary)' }}>
                          <span>Cutoff ({utcHhmmToPkt(config.timingCutoffUtc)} PKT)</span>
                          <input
                            type="text"
                            value={config.timingCutoffUtc}
                            title={formatUtcHhmmWithPkt(config.timingCutoffUtc)}
                            onChange={(e) => {
                              const v = e.target.value;
                              if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v) || v.length <= 5) {
                                updateConfig({ timingCutoffUtc: v });
                              }
                            }}
                            onBlur={(e) => {
                              if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(e.target.value)) {
                                updateConfig({ timingCutoffUtc: '14:30' });
                              }
                            }}
                            style={{ width: 64, padding: '4px 6px', borderRadius: 5, border: '1px solid var(--border)', background: '#060609', color: '#fff', textAlign: 'right' }}
                          />
                        </label>

                        {/* ±2h Hour of Extreme Toggle */}
                        <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer', color: 'var(--text-secondary)' }}>
                          <span>Match extreme hour (±2h)</span>
                          <input
                            type="checkbox"
                            checked={config.filterHourOfExtreme}
                            onChange={(e) => updateConfig({ filterHourOfExtreme: e.target.checked })}
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => void handleClearCache()}
                          style={{
                            padding: '5px 8px',
                            borderRadius: 5,
                            border: '1px solid rgba(239,68,68,0.3)',
                            background: 'rgba(239,68,68,0.08)',
                            color: '#f87171',
                            fontSize: '0.66rem',
                            cursor: 'pointer',
                          }}
                        >
                          Clear Cache &amp; Refetch 5y
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Plain-English History Strength Badge */}
                  {(() => {
                    const q = primary.sampleQuality;
                    const label =
                      q.tier === 'strong'
                        ? 'GOOD HISTORY'
                        : q.tier === 'decent'
                        ? 'OKAY HISTORY'
                        : 'TOO FEW DAYS';
                    const c =
                      q.tier === 'strong'
                        ? { color: '#4ade80', bg: 'rgba(34,197,94,0.09)', border: 'rgba(34,197,94,0.35)' }
                        : q.tier === 'decent'
                        ? { color: '#38bdf8', bg: 'rgba(56,189,248,0.09)', border: 'rgba(56,189,248,0.35)' }
                        : { color: '#fbbf24', bg: 'rgba(245,158,11,0.09)', border: 'rgba(245,158,11,0.35)' };
                    return (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '7px 10px',
                          borderRadius: 7,
                          background: c.bg,
                          border: `1px solid ${c.border}`,
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.65rem',
                        }}
                      >
                        <span style={{ color: c.color, fontWeight: 800, whiteSpace: 'nowrap' }}>{label}</span>
                        <span style={{ color: 'var(--text-secondary)', textAlign: 'right' }}>
                          {primary.totalMatches} similar days (±{primary.toleranceUsedPct.toFixed(2)}%)
                        </span>
                      </div>
                    );
                  })()}

                  {/* Plain-English PLAN Box */}
                  <div
                    style={{
                      background: 'rgba(56, 189, 248, 0.06)',
                      border: '1px solid rgba(56, 189, 248, 0.25)',
                      borderRadius: 8,
                      padding: '12px',
                    }}
                  >
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: '#38bdf8', fontWeight: 700, letterSpacing: '0.06em', marginBottom: 6 }}>
                      PLAN
                    </div>
                    <div style={{ fontSize: '0.78rem', lineHeight: 1.5, color: '#e5e7eb', display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {primary.planSentences.map((line, i) => (
                        <p key={i} style={{ margin: 0 }}>{line}</p>
                      ))}
                    </div>
                  </div>

                  {/* LIVE METRICS Expandable HIGH / LOW Rows */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: '0.64rem', color: 'var(--text-muted)', letterSpacing: '0.06em' }}>
                      LIVE METRICS
                    </div>
                    <MetricAccordion
                      title="HIGH"
                      metrics={analysis.highMetrics}
                      cutoffUtc={config.timingCutoffUtc}
                      expanded={expandedHigh}
                      onToggle={() => setExpandedHigh((v) => !v)}
                      isDetailed={isDetailed}
                    />
                    <MetricAccordion
                      title="LOW"
                      metrics={analysis.lowMetrics}
                      cutoffUtc={config.timingCutoffUtc}
                      expanded={expandedLow}
                      onToggle={() => setExpandedLow((v) => !v)}
                      isDetailed={isDetailed}
                    />
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>
      </main>

      <footer className="footer">
        <div className="container">
          <div className="footer-content">
            <div className="footer-left">
              <IconBlackFlag size={16} />
              <span>Wolf Terminal · Analog Day Explorer</span>
            </div>
            <p className="disclaimer">
              <IconShield size={12} style={{ display: 'inline', marginRight: 4, verticalAlign: -2 }} />
              Historical sample, not a prediction, not financial advice.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

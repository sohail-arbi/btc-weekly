'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { IconRadar, IconRefresh } from '@/components/Icons';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmt(n, dec = 1) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '--';
  const sign = n > 0 ? '+' : '';
  return `${sign}${Number(n).toFixed(dec)}%`;
}

function fmtPrice(n) {
  if (!n) return '--';
  return '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function fmtAge(hours) {
  if (hours === null || hours === undefined) return '--';
  if (hours < 24) return `${Math.round(hours)}h ago`;
  const days = (hours / 24).toFixed(1).replace(/\.0$/, '');
  return `${days}d (${Math.round(hours)}h) ago`;
}

function timeAgo(ms) {
  if (!ms) return '';
  const diff = Date.now() - ms;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

function getVerdictMeta(verdict, isHigh) {
  if (verdict === 'WEAK') {
    return {
      badge: isHigh ? 'WEAK HIGH · LIKELY SWEPT' : 'WEAK LOW · LIKELY SWEPT',
      shortBadge: 'LIKELY SWEPT',
      color: '#ef4444',
      bg: '#1c0b0e',
    };
  }
  if (verdict === 'STRONG') {
    return {
      badge: isHigh ? 'STRONG HIGH · LIKELY HOLDS' : 'STRONG LOW · LIKELY HOLDS',
      shortBadge: 'LIKELY HOLDS',
      color: '#22c55e',
      bg: '#091c12',
    };
  }
  return {
    badge: '50 / 50 · WAIT FOR CONFIRMATION',
    shortBadge: '50 / 50',
    color: '#facc15',
    bg: '#1c1808',
  };
}

function buildPlainVerdict({ isHigh, pivot, summary, simStats, currentPrice }) {
  if (!summary || summary.sweepChance === null) {
    return 'Not enough historical pivots yet to score this level.';
  }

  const { verdict, sweepChance, holdChance, standingSample, standingSwept, standingHeld, survivedEarly30h, hoursLeftIn30h } = summary;
  const pivotName = isHigh ? 'high' : 'low';
  const lvl = fmtPrice(pivot?.price);
  const cmpGap = pivot?.price && currentPrice
    ? Math.abs(((pivot.price - currentPrice) / currentPrice) * 100).toFixed(1)
    : null;

  if (verdict === 'WEAK') {
    const action = isHigh
      ? `Avoid blind shorting before ${lvl} gets swept (or wait for a clear rejection).`
      : `Be careful buying blind right above ${lvl} — wait for a sweep below or strong reclaim first.`;
    return `Out of ${standingSample} similar BTC ${pivotName}s still standing at this age, ${standingSwept} got swept (${sweepChance}%) and only ${standingHeld} held. ${action}`;
  }

  if (verdict === 'STRONG') {
    const timingNote =
      !survivedEarly30h && simStats?.earlySweptCount > 0
        ? ` Note: it is still inside the first 30h danger zone (${hoursLeftIn30h}h left).`
        : survivedEarly30h
          ? ' It already survived the early 30h danger window.'
          : '';
    const action = isHigh
      ? `Hold odds are ${holdChance}% (${standingHeld} of ${standingSample} held). Bias favors downside targets while below ${lvl}${cmpGap ? ` (${cmpGap}% above BTC)` : ''}.`
      : `Hold odds are ${holdChance}% (${standingHeld} of ${standingSample} held). Higher chance this floor stays intact above ${lvl}.`;
    return `${action}${timingNote}`;
  }

  return `Mixed odds right now: ${standingSwept} swept vs ${standingHeld} held (${sweepChance}% sweep / ${holdChance}% hold out of ${standingSample} similar ${pivotName}s). Wait for confirmation before sizing in.`;
}

// ─── Overview Selector Strip (High vs Low at a Glance) ────────────────────────

function OverviewCard({ type, data, active, onClick }) {
  const isHigh = type === 'high';
  const pivot = data?.pivot;
  const summary = data?.summary;
  const meta = getVerdictMeta(summary?.verdict, isHigh);
  const sweepPct = summary?.sweepChance;
  const holdPct = summary?.holdChance;
  const mainPct = summary?.verdict === 'STRONG' ? holdPct : sweepPct;

  return (
    <button
      onClick={onClick}
      style={{
        flex: '1 1 240px',
        textAlign: 'left',
        background: active ? '#0d101b' : '#080810',
        border: `1px solid ${active ? meta.color + '80' : '#1e1e2e'}`,
        borderRadius: 8,
        padding: '11px 14px',
        cursor: 'pointer',
        transition: 'border-color 0.15s',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 6 }}>
        <span style={{ color: isHigh ? '#f87171' : '#4ade80', fontSize: '0.7rem', fontFamily: 'var(--font-mono)', fontWeight: 700, letterSpacing: '0.06em' }}>
          {isHigh ? '▼ NEAREST SWING HIGH' : '▲ NEAREST SWING LOW'}
        </span>
        <span style={{
          background: meta.bg,
          border: `1px solid ${meta.color}40`,
          color: meta.color,
          borderRadius: 4,
          padding: '2px 7px',
          fontSize: '0.64rem',
          fontFamily: 'var(--font-mono)',
          fontWeight: 800,
        }}>
          {meta.shortBadge} {mainPct !== null && mainPct !== undefined ? `(${mainPct}%)` : ''}
        </span>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <span style={{ color: '#ffffff', fontSize: '1.12rem', fontWeight: 800, fontFamily: 'var(--font-mono)' }}>
          {fmtPrice(pivot?.price)}
        </span>
        <span style={{ color: '#9ca3af', fontSize: '0.7rem', fontFamily: 'var(--font-mono)' }}>
          {pivot?.distancePct !== undefined ? `${fmt(pivot.distancePct, 1)} vs BTC` : ''} · {fmtAge(pivot?.ageHours)}
        </span>
      </div>
    </button>
  );
}

// ─── Simplified Main Pivot Card ──────────────────────────────────────────────

function SimplePivotDetail({ type, data, currentPrice }) {
  const [showExamples, setShowExamples] = useState(false);

  if (!data || !data.pivot) {
    return (
      <div style={{ background: '#080810', border: '1px solid #1e1e2e', borderRadius: 8, padding: 20, color: '#6b7280', fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>
        No active pivot found for this timeframe.
      </div>
    );
  }

  const { pivot, summary, allStats, simStats, lowTargets, highTargets } = data;
  const isHigh = type === 'high';
  const meta = getVerdictMeta(summary?.verdict, isHigh);
  const sweepPct = summary?.sweepChance ?? 50;
  const holdPct = summary?.holdChance ?? 50;
  const plainText = buildPlainVerdict({ isHigh, pivot, summary, simStats, currentPrice });

  // Targets mapped cleanly for traders
  const rawTargets = isHigh ? lowTargets : highTargets;
  const targetItems = rawTargets
    ? [
        {
          tier: 'CONSERVATIVE (80% HIT)',
          price: rawTargets.target80pct,
          fromPivot: isHigh ? -rawTargets.decline80 : rawTargets.gain80,
          color: '#38bdf8',
        },
        {
          tier: 'TYPICAL MEDIAN (50% HIT)',
          price: rawTargets.target50pct,
          fromPivot: isHigh ? -rawTargets.decline50 : rawTargets.gain50,
          color: isHigh ? '#fb923c' : '#4ade80',
        },
        {
          tier: 'EXTENDED (20% HIT)',
          price: rawTargets.target20pct,
          fromPivot: isHigh ? -rawTargets.decline20 : rawTargets.gain20,
          color: isHigh ? '#ef4444' : '#22c55e',
        },
      ]
    : [];

  return (
    <div style={{
      background: '#080812',
      border: `1px solid ${meta.color}35`,
      borderRadius: 9,
      padding: '16px 18px',
      marginBottom: 12,
    }}>
      {/* 1. Hero Verdict */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ color: '#ffffff', fontSize: '1.35rem', fontWeight: 800, fontFamily: 'var(--font-mono)' }}>
              {fmtPrice(pivot.price)}
            </span>
            <span style={{ color: '#9ca3af', fontSize: '0.74rem', fontFamily: 'var(--font-mono)' }}>
              ({fmt(pivot.distancePct, 1)} from BTC)
            </span>
            {pivot.isForming && (
              <span style={{
                background: '#1e1b2e', border: '1px solid #a855f750', color: '#c084fc',
                borderRadius: 4, padding: '1px 7px', fontSize: '0.62rem', fontFamily: 'var(--font-mono)', fontWeight: 700,
              }}>
                FORMING PEAK
              </span>
            )}
          </div>
          <div style={{ color: '#6b7280', fontSize: '0.7rem', fontFamily: 'var(--font-mono)', marginTop: 3 }}>
            Formed {pivot.date} ({fmtAge(pivot.ageHours)}) · Bounced {fmt(pivot.reactionPct, 1)} so far
          </div>
        </div>

        <div style={{
          background: meta.bg,
          border: `1px solid ${meta.color}55`,
          color: meta.color,
          borderRadius: 6,
          padding: '6px 12px',
          fontSize: '0.76rem',
          fontFamily: 'var(--font-mono)',
          fontWeight: 800,
          letterSpacing: '0.04em',
        }}>
          {meta.badge}
        </div>
      </div>

      {/* Plain-English Takeaway Box */}
      <div style={{
        background: '#0c0e1a',
        borderLeft: `3px solid ${meta.color}`,
        borderRadius: '0 6px 6px 0',
        padding: '10px 12px',
        color: '#e5e7eb',
        fontSize: '0.82rem',
        lineHeight: 1.5,
        marginBottom: 14,
      }}>
        {plainText}
      </div>

      {/* 2. Single Hold vs Swept Probability Bar */}
      <div style={{
        background: '#0b0c16',
        border: '1px solid #1e1e2e',
        borderRadius: 7,
        padding: '11px 13px',
        marginBottom: 12,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontFamily: 'var(--font-mono)', fontSize: '0.78rem', marginBottom: 6 }}>
          <span style={{ color: '#4ade80', fontWeight: 800 }}>
            {holdPct}% HOLDS ({summary?.standingHeld ?? 0})
          </span>
          <span style={{ color: '#6b7280', fontSize: '0.66rem' }}>
            {summary?.standingSample ?? 0} similar setups intact at {Math.round(pivot.ageHours)}h
          </span>
          <span style={{ color: '#f87171', fontWeight: 800 }}>
            {sweepPct}% SWEPT ({summary?.standingSwept ?? 0})
          </span>
        </div>

        <div style={{ height: 10, background: '#1a1a28', borderRadius: 5, overflow: 'hidden', display: 'flex' }}>
          <div style={{ width: `${holdPct}%`, background: '#22c55e', transition: 'width 0.4s' }} />
          <div style={{ flex: 1, background: '#ef4444' }} />
        </div>

        {allStats?.sweepPct !== null && (
          <div style={{ color: '#6b7280', fontSize: '0.66rem', fontFamily: 'var(--font-mono)', marginTop: 6 }}>
            Overall base rate across all {allStats.total} historical {isHigh ? 'highs' : 'lows'}: {allStats.holdPct}% held / {allStats.sweepPct}% swept.
          </div>
        )}
      </div>

      {/* 3. Simple 30-Hour Timing Window */}
      {simStats && simStats.swept > 0 && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: 8,
          marginBottom: 12,
        }}>
          <div style={{
            background: '#0b0c16',
            border: `1px solid ${summary?.survivedEarly30h ? '#22c55e35' : '#facc1540'}`,
            borderRadius: 7,
            padding: '10px 12px',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <span style={{ color: '#9ca3af', fontSize: '0.66rem', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                FIRST 30H DANGER WINDOW
              </span>
              <span style={{
                color: summary?.survivedEarly30h ? '#4ade80' : '#facc15',
                fontSize: '0.64rem', fontFamily: 'var(--font-mono)', fontWeight: 800,
              }}>
                {summary?.survivedEarly30h ? 'SURVIVED ✓' : `${summary?.hoursLeftIn30h}H LEFT`}
              </span>
            </div>
            <div style={{ color: '#e5e7eb', fontSize: '0.86rem', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
              {simStats.earlySweptCount} of {simStats.swept} sweeps happened in &lt; 30h
            </div>
          </div>

          {simStats.post30hSweepPct !== null && (
            <div style={{
              background: '#0b0c16',
              border: '1px solid #1e1e2e',
              borderRadius: 7,
              padding: '10px 12px',
            }}>
              <div style={{ color: '#9ca3af', fontSize: '0.66rem', fontFamily: 'var(--font-mono)', fontWeight: 700, marginBottom: 4 }}>
                IF IT SURVIVES PAST 30H
              </div>
              <div style={{ color: '#e5e7eb', fontSize: '0.86rem', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                Hold odds become <span style={{ color: '#4ade80' }}>{100 - simStats.post30hSweepPct}%</span>
                <span style={{ color: '#6b7280', fontSize: '0.72rem', fontWeight: 500 }}> ({simStats.post30hSweepPct}% swept later)</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. Clear Targets If Pivot Holds */}
      {targetItems.length > 0 && (
        <div style={{
          background: '#0b0c16',
          border: '1px solid #1e1e2e',
          borderRadius: 7,
          padding: '11px 13px',
          marginBottom: 10,
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
            <span style={{ color: '#9ca3af', fontSize: '0.66rem', fontFamily: 'var(--font-mono)', fontWeight: 700, letterSpacing: '0.06em' }}>
              IF THIS {isHigh ? 'HIGH' : 'LOW'} HOLDS — LIKELY {isHigh ? 'DOWNSIDE' : 'UPSIDE'} TARGETS
            </span>
            <span style={{ color: '#6b7280', fontSize: '0.64rem', fontFamily: 'var(--font-mono)' }}>
              From {rawTargets.sampleSize} held {isHigh ? 'highs' : 'lows'}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
            {targetItems.map(({ tier, price, fromPivot, color }) => {
              const fromCmp = currentPrice ? ((price - currentPrice) / currentPrice) * 100 : null;
              const alreadyHit = isHigh ? currentPrice <= price : currentPrice >= price;
              return (
                <div key={tier} style={{
                  background: '#080810',
                  border: '1px solid #1e1e2e',
                  borderRadius: 6,
                  padding: '8px 10px',
                }}>
                  <div style={{ color: '#6b7280', fontSize: '0.6rem', fontFamily: 'var(--font-mono)', marginBottom: 3 }}>
                    {tier}
                  </div>
                  <div style={{ color, fontSize: '0.98rem', fontWeight: 800, fontFamily: 'var(--font-mono)' }}>
                    {fmtPrice(price)}
                  </div>
                  <div style={{ color: '#9ca3af', fontSize: '0.66rem', fontFamily: 'var(--font-mono)', marginTop: 2 }}>
                    {alreadyHit ? 'Already reached ✓' : `${fmt(fromCmp, 1)} from BTC`}
                    <span style={{ color: '#4b5563' }}> · {fmt(fromPivot, 1)} vs pivot</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5. Collapsible Recent Examples */}
      {simStats?.cases?.length > 0 && (
        <div>
          <button
            onClick={() => setShowExamples((v) => !v)}
            style={{
              background: 'transparent',
              border: '1px solid #1e1e2e',
              borderRadius: 5,
              color: '#9ca3af',
              fontSize: '0.7rem',
              fontFamily: 'var(--font-mono)',
              padding: '5px 10px',
              cursor: 'pointer',
            }}
          >
            {showExamples ? '▾ Hide past similar examples' : `▸ See ${simStats.cases.length} similar past ${isHigh ? 'highs' : 'lows'}`}
          </button>

          {showExamples && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {simStats.cases.map((c, idx) => {
                const sweptCase = c.outcome === 'swept';
                return (
                  <div key={`${c.date}-${idx}`} style={{
                    background: '#0b0c16',
                    border: `1px solid ${sweptCase ? '#ef444428' : '#22c55e30'}`,
                    borderRadius: 5,
                    padding: '5px 9px',
                    fontSize: '0.68rem',
                    fontFamily: 'var(--font-mono)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}>
                    <span style={{ color: '#6b7280' }}>{c.date}</span>
                    <span style={{ color: '#e5e7eb', fontWeight: 700 }}>{fmtPrice(c.price)}</span>
                    <span style={{ color: sweptCase ? '#f87171' : '#4ade80', fontWeight: 700 }}>
                      {sweptCase ? `Swept in ${c.sweepHours}h` : `Held (+${c.maxFavorablePct}%)`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function PivotFinder() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('high');
  const [interval, setInterval] = useState('4h');

  const fetchPivots = useCallback(async (force = false, tf = '4h', signal) => {
    const url = `/api/pivot-finder?symbol=BTCUSDT&interval=${tf}${force ? '&force=1' : ''}`;
    const res = await fetch(url, { signal });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Unknown error');
    return json.data;
  }, []);

  const handleLoad = useCallback(async (force = false, tf = interval) => {
    setLoading(true);
    setError(null);
    try {
      const nextData = await fetchPivots(force, tf);
      setData(nextData);
    } catch (e) {
      if (e?.name !== 'AbortError') setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [fetchPivots, interval]);

  useEffect(() => {
    const controller = new AbortController();
    fetchPivots(false, '4h', controller.signal)
      .then((nextData) => setData(nextData))
      .catch((e) => {
        if (e?.name !== 'AbortError') setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [fetchPivots]);

  const handleIntervalChange = (tf) => {
    setInterval(tf);
    handleLoad(false, tf);
  };

  return (
    <div style={{ color: '#e5e7eb', fontFamily: 'var(--font-main)' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <IconRadar size={18} color="#38bdf8" />
          <div>
            <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#e5e7eb', fontFamily: 'var(--font-mono)', letterSpacing: '0.04em' }}>
              PIVOT FINDER
            </div>
            <div style={{ color: '#6b7280', fontSize: '0.7rem', fontFamily: 'var(--font-mono)', marginTop: 1 }}>
              {data ? `BTC ${data.interval.toUpperCase()} · CMP ${fmtPrice(data.currentPrice)} · ${data.horizonDays}d look-ahead · ${timeAgo(data.lastUpdated)}` : 'Loading…'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {['15m', '1h', '4h', '1d'].map((tf) => (
            <button
              key={tf}
              onClick={() => handleIntervalChange(tf)}
              style={{
                background: interval === tf ? '#152030' : '#0a0a12',
                border: `1px solid ${interval === tf ? '#38bdf8' : '#1e1e2e'}`,
                borderRadius: 5, padding: '4px 10px',
                color: interval === tf ? '#38bdf8' : '#6b7280',
                fontSize: '0.72rem', fontFamily: 'var(--font-mono)', fontWeight: 700, cursor: 'pointer',
              }}
            >
              {tf}
            </button>
          ))}
          <button
            onClick={() => handleLoad(true, interval)}
            disabled={loading}
            style={{
              display: 'flex', alignItems: 'center', gap: 5,
              background: loading ? '#1e1e2e' : '#0a0a12',
              border: '1px solid #2d2d3e', borderRadius: 5,
              color: loading ? '#6b7280' : '#9ca3af',
              padding: '4px 10px', fontSize: '0.72rem',
              cursor: loading ? 'not-allowed' : 'pointer',
              fontFamily: 'var(--font-mono)',
            }}
          >
            <IconRefresh size={12} className={loading ? 'spin' : ''} />
            <span>{loading ? 'Scanning' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div style={{ background: '#1a0a0a', border: '1px solid #ef444430', borderRadius: 6, padding: '10px 14px', color: '#f87171', fontSize: '0.8rem', marginBottom: 12 }}>
          {error}
        </div>
      )}

      {loading && !data && (
        <div style={{ textAlign: 'center', color: '#4b5563', padding: '40px 0', fontSize: '0.82rem', fontFamily: 'var(--font-mono)' }}>
          Scanning BTC swing highs &amp; lows…
        </div>
      )}

      {data && (
        <>
          {/* Both High & Low at a glance */}
          <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
            <OverviewCard
              type="high"
              data={data.high}
              active={activeTab === 'high'}
              onClick={() => setActiveTab('high')}
            />
            <OverviewCard
              type="low"
              data={data.low}
              active={activeTab === 'low'}
              onClick={() => setActiveTab('low')}
            />
          </div>

          {/* Focused Plain-English Analysis */}
          <SimplePivotDetail
            type={activeTab}
            data={data[activeTab]}
            currentPrice={data.currentPrice}
          />

          <div style={{ color: '#4b5563', fontSize: '0.65rem', fontFamily: 'var(--font-mono)', marginTop: 8, lineHeight: 1.4 }}>
            Checks how often similar BTC {data.interval} swing highs/lows held vs got swept over the next {data.horizonDays} days. Click High or Low above to switch.
          </div>
        </>
      )}
    </div>
  );
}

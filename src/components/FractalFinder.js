'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { IconLevels, IconRefresh } from '@/components/Icons';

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

function timeAgo(ms) {
  if (!ms) return '';
  const diff = Date.now() - ms;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

// ─── Overlay Chart (SVG) ─────────────────────────────────────────────────────

function FractalOverlayChart({
  matchSeries,
  forwardSeries,
  currentSeries,
  fwdColor = '#4ade80',
  width = 480,
  height = 88,
}) {
  if (!matchSeries || matchSeries.length === 0) return null;

  const fwd = forwardSeries || [];
  const totalPoints = matchSeries.length + fwd.length;
  const allVals = [...matchSeries, ...fwd, ...(currentSeries || [])];
  const minV = Math.min(...allVals);
  const maxV = Math.max(...allVals);
  const range = maxV - minV || 1;
  const padY = 6;
  const innerH = height - padY * 2;

  const toX = (i) => (i / Math.max(1, totalPoints - 1)) * width;
  const toY = (v) => padY + innerH - ((v - minV) / range) * innerH;

  const buildPath = (arr, startIdx = 0) => {
    if (!arr || arr.length < 2) return '';
    return arr
      .map((v, idx) => `${idx === 0 ? 'M' : 'L'}${toX(startIdx + idx).toFixed(1)},${toY(v).toFixed(1)}`)
      .join(' ');
  };

  const fwdWithBridge =
    fwd.length > 0 && matchSeries.length > 0
      ? [matchSeries[matchSeries.length - 1], ...fwd]
      : [];

  const splitX = toX(matchSeries.length - 1);
  const zeroY = toY(0);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: '100%', height, display: 'block', overflow: 'visible' }}
    >
      <line x1={0} y1={zeroY} x2={width} y2={zeroY} stroke="#1e2230" strokeWidth={1} strokeDasharray="3,3" />
      {fwd.length > 0 && (
        <line x1={splitX} y1={0} x2={splitX} y2={height} stroke="#374151" strokeWidth={1} strokeDasharray="4,2" />
      )}
      <path d={buildPath(matchSeries, 0)} fill="none" stroke="#94a3b8" strokeWidth={1.6} opacity={0.85} />
      {fwdWithBridge.length > 1 && (
        <path
          d={buildPath(fwdWithBridge, matchSeries.length - 1)}
          fill="none"
          stroke={fwdColor}
          strokeWidth={1.75}
          strokeDasharray="4,3"
        />
      )}
      {currentSeries && currentSeries.length > 1 && (
        <path d={buildPath(currentSeries, 0)} fill="none" stroke="#38bdf8" strokeWidth={2} />
      )}
    </svg>
  );
}

// ─── Consensus 30D Forward Composite Path SVG ─────────────────────────────────

function CompositeForwardChart({ compositePath, meanDrawdown, medianUpside, accentColor }) {
  if (!compositePath || compositePath.length < 2) return null;

  const width = 520;
  const height = 84;
  const padX = 6;
  const padY = 8;
  const pcts = compositePath.map((p) => p.pct);
  const minV = Math.min(0, ...pcts, meanDrawdown ?? 0);
  const maxV = Math.max(0, ...pcts, medianUpside ?? 0);
  const range = maxV - minV || 1;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const toX = (i) => padX + (i / Math.max(1, compositePath.length - 1)) * innerW;
  const toY = (v) => padY + innerH - ((v - minV) / range) * innerH;

  const zeroY = toY(0);
  const pathD = compositePath
    .map((pt, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(pt.pct).toFixed(1)}`)
    .join(' ');
  const endPt = compositePath[compositePath.length - 1];
  const endX = toX(compositePath.length - 1);
  const endY = toY(endPt.pct);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height, display: 'block', overflow: 'visible' }}>
      {/* CMP 0% reference line */}
      <line x1={padX} y1={zeroY} x2={width - padX} y2={zeroY} stroke="#2d3345" strokeWidth={1} strokeDasharray="3,3" />
      {/* Intramonth low/high guide band */}
      {meanDrawdown !== null && meanDrawdown !== undefined && (
        <line
          x1={padX}
          y1={toY(meanDrawdown)}
          x2={width - padX}
          y2={toY(meanDrawdown)}
          stroke="#ef444435"
          strokeWidth={1}
          strokeDasharray="2,3"
        />
      )}
      {medianUpside !== null && medianUpside !== undefined && (
        <line
          x1={padX}
          y1={toY(medianUpside)}
          x2={width - padX}
          y2={toY(medianUpside)}
          stroke="#22c55e35"
          strokeWidth={1}
          strokeDasharray="2,3"
        />
      )}
      {/* Composite path from Day 0 (CMP) to Day 30 */}
      <path d={pathD} fill="none" stroke={accentColor} strokeWidth={2.2} />
      <circle cx={toX(0)} cy={zeroY} r={3} fill="#38bdf8" />
      <circle cx={endX} cy={endY} r={3.5} fill={accentColor} />
    </svg>
  );
}

// ─── Match Card ───────────────────────────────────────────────────────────────

function MatchCard({ match, rank, currentNormed }) {
  const isBullish = match.fwdClosePct > 0;
  const fwdColor = isBullish ? '#4ade80' : '#f87171';

  return (
    <div style={{
      background: '#080810', border: '1px solid #1e1e2e',
      borderRadius: 8, padding: '12px 14px', marginBottom: 10,
    }}>
      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{
            width: 22, height: 22, background: '#1e1e2e', borderRadius: '50%',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: '0.68rem', color: '#9ca3af', fontFamily: 'var(--font-mono)', fontWeight: 700,
          }}>#{rank}</span>
          <div>
            <div style={{ color: '#e5e7eb', fontSize: '0.82rem', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
              {match.startDate} → {match.endDate}
            </div>
            <div style={{ color: '#6b7280', fontSize: '0.68rem', fontFamily: 'var(--font-mono)' }}>
              Open: {fmtPrice(match.openPrice)} · Close: {fmtPrice(match.closePrice)}
            </div>
          </div>
        </div>
        <div style={{
          background: '#0a2010', border: '1px solid #22c55e30',
          borderRadius: 5, padding: '3px 10px',
          color: '#4ade80', fontSize: '0.82rem', fontFamily: 'var(--font-mono)', fontWeight: 800,
        }}>
          {match.matchPct}% match
        </div>
      </div>

      {/* Overlaid Fractal vs Current + Forward Path */}
      <div style={{
        background: '#05050a', border: '1px solid #151522',
        borderRadius: 6, padding: '8px 10px', marginBottom: 10,
      }}>
        <div style={{ display: 'flex', gap: 12, marginBottom: 4, fontSize: '0.62rem', fontFamily: 'var(--font-mono)', color: '#6b7280', flexWrap: 'wrap' }}>
          <span><span style={{ color: '#38bdf8' }}>━</span> Current window</span>
          <span><span style={{ color: '#94a3b8' }}>━</span> Historical match</span>
          <span><span style={{ color: fwdColor }}>┅</span> What happened next ({fmt(match.fwdClosePct, 1)})</span>
        </div>
        <FractalOverlayChart
          matchSeries={match.normed}
          forwardSeries={match.fwdNormed}
          currentSeries={currentNormed}
          fwdColor={fwdColor}
        />
      </div>

      {/* Stats row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
        {[
          { label: 'Window DD', value: fmt(match.drawdownPct, 1), color: '#f87171' },
          { label: 'Fwd Close', value: fmt(match.fwdClosePct, 1), color: fwdColor },
          { label: 'Fwd High', value: fmt(match.fwdHighPct, 1), color: '#38bdf8' },
        ].map(({ label, value, color }) => (
          <div key={label} style={{
            background: '#0d0d1a', border: '1px solid #1e1e2e',
            borderRadius: 5, padding: '6px 8px', textAlign: 'center',
          }}>
            <div style={{ color: '#4b5563', fontSize: '0.62rem', fontFamily: 'var(--font-mono)', marginBottom: 1 }}>{label}</div>
            <div style={{ color, fontSize: '0.86rem', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>{value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Consensus Bar ───────────────────────────────────────────────────────────

function ConsensusBar({ forwardStats, forwardLen, unit = 'D', isCohort = false }) {
  if (!forwardStats) return null;
  const { bullishPct, bearishPct, medianForwardClose, meanDrawdown, maxUpside, n } = forwardStats;

  return (
    <div style={{
      background: '#080814', border: '1px solid #1e1e2e',
      borderRadius: 8, padding: '12px 14px', marginBottom: 14,
    }}>
      <div style={{ color: '#6b7280', fontSize: '0.65rem', fontFamily: 'var(--font-mono)', fontWeight: 700, marginBottom: 8, letterSpacing: '0.08em' }}>
        {isCohort
          ? `NEXT 7 DAYS FROM TODAY — ALL ${n} SIMILAR WEEKS`
          : `FORWARD CONSENSUS (NEXT ${forwardLen}${unit}) — TOP ${n} DISTINCT MATCHES`}
      </div>

      <div style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', fontFamily: 'var(--font-mono)', marginBottom: 4 }}>
          <span style={{ color: '#22c55e', fontWeight: 700 }}>↑ {bullishPct}% bullish</span>
          <span style={{ color: '#ef4444', fontWeight: 700 }}>{bearishPct}% bearish ↓</span>
        </div>
        <div style={{ height: 8, background: '#1a1a24', borderRadius: 4, overflow: 'hidden', display: 'flex' }}>
          <div style={{ width: `${bullishPct}%`, background: '#22c55e', transition: 'width 0.5s' }} />
          <div style={{ flex: 1, background: '#ef4444' }} />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {[
          { label: 'Median Fwd', value: fmt(medianForwardClose), color: medianForwardClose >= 0 ? '#4ade80' : '#f87171' },
          { label: 'Mean Fwd Low', value: fmt(meanDrawdown), color: '#f87171' },
          { label: 'Max Fwd High', value: fmt(maxUpside), color: '#38bdf8' },
        ].map(({ label, value, color }) => (
          <div key={label} style={{
            background: '#0a0a12', border: '1px solid #1e1e2e',
            borderRadius: 5, padding: '4px 10px',
            fontSize: '0.74rem', fontFamily: 'var(--font-mono)',
          }}>
            <span style={{ color: '#4b5563' }}>{label}: </span>
            <span style={{ color, fontWeight: 700 }}>{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Bottom Consensus Summary & Potential Target Card ────────────────────────

function ProjectionSummaryCard({ forwardStats, forwardLen, unit = 'D' }) {
  if (!forwardStats?.targets?.cmp) return null;

  const {
    n,
    bullishCount,
    bearishCount,
    dominantBias,
    medianForwardClose,
    meanForwardClose,
    weightedForwardClose,
    majorityMeanClose,
    meanDrawdown,
    medianUpside,
    compositePath,
    targets,
  } = forwardStats;

  const isWeekly = unit === 'W';
  const unitUpper = isWeekly ? 'WEEK' : 'DAY';
  const unitPlural = isWeekly ? 'weeks' : 'days';

  const isBearish = dominantBias === 'BEARISH';
  const isBullish = dominantBias === 'BULLISH';
  const biasColor = isBearish ? '#ef4444' : isBullish ? '#22c55e' : '#38bdf8';
  const dominantCount = isBearish ? bearishCount : isBullish ? bullishCount : n;
  const majorityLabel = isBearish
    ? `${bearishCount}/${n} Bearish Avg`
    : isBullish
      ? `${bullishCount}/${n} Bullish Avg`
      : 'All Matches Avg';

  const summarySentence =
    dominantBias === 'NEUTRAL'
      ? `Across all ${n} matching historical patterns, outcomes are split (${bullishCount} bullish / ${bearishCount} bearish) over the next ${forwardLen} ${unitPlural}. Weighted projection from CMP (${fmtPrice(targets.cmp)}) points to ${fmtPrice(targets.weightedClosePrice)} (${fmt(weightedForwardClose)}).`
      : `Out of ${n} matching historical fractals, ${dominantCount} closed ${dominantBias.toLowerCase()} over the next ${forwardLen} ${unitPlural}. From CMP (${fmtPrice(targets.cmp)}), the similarity-weighted ${forwardLen}${unit} close projects to ${fmtPrice(targets.weightedClosePrice)} (${fmt(weightedForwardClose)}), while the ${dominantCount} ${dominantBias.toLowerCase()} patterns alone average ${fmt(majorityMeanClose)} (${fmtPrice(targets.majorityClosePrice)}).`;

  const targetCards = [
    {
      title: `WEIGHTED ${forwardLen}${unit} TARGET`,
      price: targets.weightedClosePrice,
      pct: weightedForwardClose,
      color: weightedForwardClose >= 0 ? '#4ade80' : '#f87171',
      note: 'Match-weighted projection',
    },
    {
      title: `MEDIAN ${forwardLen}${unit} CLOSE`,
      price: targets.medianClosePrice,
      pct: medianForwardClose,
      color: medianForwardClose >= 0 ? '#4ade80' : '#f87171',
      note: '50th percentile close',
    },
    {
      title: majorityLabel.toUpperCase(),
      price: targets.majorityClosePrice,
      pct: majorityMeanClose,
      color: biasColor,
      note: `Mean (${fmt(meanForwardClose)} all ${n})`,
    },
    {
      title: isBearish ? 'DOWNSIDE SWEEP EST.' : 'UPSIDE REACH EST.',
      price: isBearish ? targets.meanLowPrice : targets.medianHighPrice,
      pct: isBearish ? meanDrawdown : medianUpside,
      color: isBearish ? '#ef4444' : '#22c55e',
      note: isBearish ? `Bounce high: ${fmtPrice(targets.medianHighPrice)}` : `Dip low: ${fmtPrice(targets.meanLowPrice)}`,
    },
  ];

  return (
    <div style={{
      background: '#090912',
      border: `1px solid ${biasColor}45`,
      borderRadius: 9,
      padding: '14px 16px',
      marginTop: 14,
      marginBottom: 8,
    }}>
      {/* Card Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{
            width: 8, height: 8, borderRadius: '50%', background: biasColor,
            boxShadow: `0 0 8px ${biasColor}`,
          }} />
          <span style={{ color: '#f3f4f6', fontSize: '0.84rem', fontWeight: 800, fontFamily: 'var(--font-mono)', letterSpacing: '0.04em' }}>
            {forwardLen}-{unitUpper} CONSENSUS PROJECTION &amp; TARGET
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{
            background: '#0e111b', border: '1px solid #2d2d3e', borderRadius: 4,
            padding: '2px 8px', color: '#9ca3af', fontSize: '0.72rem', fontFamily: 'var(--font-mono)',
          }}>
            CMP: <strong style={{ color: '#ffffff' }}>{fmtPrice(targets.cmp)}</strong>
          </span>
          <span style={{
            background: `${biasColor}18`, border: `1px solid ${biasColor}50`, borderRadius: 4,
            padding: '2px 9px', color: biasColor, fontSize: '0.72rem', fontFamily: 'var(--font-mono)', fontWeight: 800,
          }}>
            {dominantBias} · {dominantCount}/{n}
          </span>
        </div>
      </div>

      {/* Narrative summary */}
      <p style={{
        color: '#d1d5db',
        fontSize: '0.78rem',
        lineHeight: 1.55,
        fontFamily: 'var(--font-main)',
        marginBottom: 12,
      }}>
        {summarySentence}
      </p>

      {/* Composite Forward Path */}
      <div style={{
        background: '#05050a',
        border: '1px solid #161624',
        borderRadius: 6,
        padding: '8px 10px',
        marginBottom: 12,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4, fontSize: '0.64rem', fontFamily: 'var(--font-mono)', color: '#6b7280', flexWrap: 'wrap', gap: 6 }}>
          <span>COMPOSITE {forwardLen}-{unitUpper} PATH FROM CMP ({fmtPrice(targets.cmp)})</span>
          <span>
            <span style={{ color: biasColor }}>━</span> Weighted Avg ({fmtPrice(targets.weightedClosePrice)}) ·{' '}
            <span style={{ color: '#22c55e' }}>┈</span> Med High ({fmtPrice(targets.medianHighPrice)}) ·{' '}
            <span style={{ color: '#ef4444' }}>┈</span> Avg Low ({fmtPrice(targets.meanLowPrice)})
          </span>
        </div>
        <CompositeForwardChart
          compositePath={compositePath}
          meanDrawdown={meanDrawdown}
          medianUpside={medianUpside}
          accentColor={biasColor}
        />
      </div>

      {/* Price Target Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: 8 }}>
        {targetCards.map(({ title, price, pct, color, note }) => (
          <div key={title} style={{
            background: '#0c0c18',
            border: '1px solid #1e1e30',
            borderRadius: 6,
            padding: '9px 10px',
          }}>
            <div style={{ color: '#6b7280', fontSize: '0.6rem', fontFamily: 'var(--font-mono)', marginBottom: 3, letterSpacing: '0.05em' }}>
              {title}
            </div>
            <div style={{ color: '#ffffff', fontSize: '1.04rem', fontWeight: 800, fontFamily: 'var(--font-mono)' }}>
              {fmtPrice(price)}
            </div>
            <div style={{ color, fontSize: '0.72rem', fontWeight: 700, fontFamily: 'var(--font-mono)', marginTop: 1 }}>
              {fmt(pct, 1)} from CMP
            </div>
            <div style={{ color: '#4b5563', fontSize: '0.61rem', fontFamily: 'var(--font-mono)', marginTop: 2 }}>
              {note}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── 7D Weekly Open → Weekly Close 3-Year Cohort Card ────────────────────────

function HoldSweepMiniBar({ holdPct, holdCount, total, holdLabel, sweepLabel }) {
  const sweepPct = 100 - holdPct;
  const sweepCount = Math.max(0, total - holdCount);
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', fontFamily: 'var(--font-mono)', marginBottom: 4, gap: 6 }}>
        <span style={{ color: '#4ade80', fontWeight: 800 }}>
          {holdPct}% {holdLabel} ({holdCount})
        </span>
        <span style={{ color: '#f87171', fontWeight: 800 }}>
          {sweepPct}% {sweepLabel} ({sweepCount})
        </span>
      </div>
      <div style={{ height: 8, background: '#1a1a28', borderRadius: 4, overflow: 'hidden', display: 'flex' }}>
        <div style={{ width: `${holdPct}%`, background: '#22c55e', transition: 'width 0.4s' }} />
        <div style={{ flex: 1, background: '#ef4444' }} />
      </div>
    </div>
  );
}

function WeeklyOpen7dSummary({ data }) {
  const [showAllWeeks, setShowAllWeeks] = useState(false);

  if (!data?.cohortStats) return null;
  const { current, cohortStats, matchingWeeks } = data;
  const { matchedCount, totalWeeksScanned, criteriaLabel, restOfWeek, nextWeek, combos } = cohortStats;

  return (
    <div style={{ marginBottom: 14 }}>
      {/* Header banner explaining the 3Y cohort */}
      <div style={{
        background: '#090b16', border: '1px solid #38bdf840',
        borderRadius: 8, padding: '12px 14px', marginBottom: 12,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
          <span style={{ color: '#38bdf8', fontSize: '0.74rem', fontFamily: 'var(--font-mono)', fontWeight: 800, letterSpacing: '0.06em' }}>
            LAST 3 YEARS WEEKLY SCAN · {matchedCount} OF {totalWeeksScanned} WEEKS MATCHED
          </span>
          <span style={{ color: '#9ca3af', fontSize: '0.7rem', fontFamily: 'var(--font-mono)' }}>
            Active: Mon {current.startDate} → {current.weekdayLabel} (Day {current.daysElapsed}/7)
          </span>
        </div>

        <div style={{ color: '#d1d5db', fontSize: '0.78rem', lineHeight: 1.5, marginBottom: 8 }}>
          {criteriaLabel}. Weekly Open: <strong style={{ color: '#ffffff' }}>{fmtPrice(current.openPrice)}</strong> ·{' '}
          Week High: <strong style={{ color: '#4ade80' }}>{fmtPrice(current.highPrice)}</strong> ({fmt(current.upsidePct, 1)}) ·{' '}
          Week Low: <strong style={{ color: '#f87171' }}>{fmtPrice(current.lowPrice)}</strong> ({fmt(current.drawdownPct, 1)})
        </div>

        {/* Two side-by-side outcome cards: Rest of This Week + Following Week */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
          {/* Card 1: Rest of This Week (until Sunday Close) */}
          <div style={{
            background: '#060710', border: '1px solid #1e2236',
            borderRadius: 7, padding: '11px 13px',
          }}>
            <div style={{ color: '#9ca3af', fontSize: '0.66rem', fontFamily: 'var(--font-mono)', fontWeight: 800, marginBottom: 8, letterSpacing: '0.06em' }}>
              {restOfWeek.active
                ? `REST OF THIS WEEK (NEXT ${restOfWeek.daysRemaining}D → SUN CLOSE)`
                : 'BY SUNDAY WEEKLY CLOSE (FULL WEEK)'}
            </div>

            {restOfWeek.active && (
              <>
                <HoldSweepMiniBar
                  holdPct={restOfWeek.lowHeldPct}
                  holdCount={restOfWeek.lowHeldCount}
                  total={matchedCount}
                  holdLabel="Wk Low HELD"
                  sweepLabel="Broke Lower"
                />
                <HoldSweepMiniBar
                  holdPct={restOfWeek.highHeldPct}
                  holdCount={restOfWeek.highHeldCount}
                  total={matchedCount}
                  holdLabel="Wk High HELD"
                  sweepLabel="Swept Higher"
                />
              </>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 4, borderTop: '1px solid #161829', fontSize: '0.72rem', fontFamily: 'var(--font-mono)', flexWrap: 'wrap' }}>
              <span style={{ color: '#9ca3af' }}>
                Sun Close: <strong style={{ color: restOfWeek.sunGreenPct >= 50 ? '#4ade80' : '#f87171' }}>
                  {restOfWeek.sunGreenPct >= 50 ? `${restOfWeek.sunGreenPct}% Green` : `${restOfWeek.sunRedPct}% Red`}
                </strong>
              </span>
              <span style={{ color: '#e5e7eb' }}>
                Med Wk: <strong style={{ color: restOfWeek.medianFullWeekRet >= 0 ? '#4ade80' : '#f87171' }}>
                  {fmt(restOfWeek.medianFullWeekRet, 1)} ({fmtPrice(restOfWeek.projectedSunCloseFromOpen)})
                </strong>
              </span>
            </div>
          </div>

          {/* Card 2: Next Mon-Sun Week (Follow-Through) */}
          <div style={{
            background: '#060710', border: '1px solid #1e2236',
            borderRadius: 7, padding: '11px 13px',
          }}>
            <div style={{ color: '#38bdf8', fontSize: '0.66rem', fontFamily: 'var(--font-mono)', fontWeight: 800, marginBottom: 8, letterSpacing: '0.06em' }}>
              FOLLOWING WEEK (NEXT MON–SUN)
            </div>

            <HoldSweepMiniBar
              holdPct={nextWeek.lowHeldPct}
              holdCount={nextWeek.lowHeldCount}
              total={matchedCount}
              holdLabel="Prior Low HELD"
              sweepLabel="Low Swept"
            />
            <HoldSweepMiniBar
              holdPct={nextWeek.highHeldPct}
              holdCount={nextWeek.highHeldCount}
              total={matchedCount}
              holdLabel="High HELD"
              sweepLabel="High Swept"
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 4, borderTop: '1px solid #161829', fontSize: '0.72rem', fontFamily: 'var(--font-mono)', flexWrap: 'wrap' }}>
              <span style={{ color: '#9ca3af' }}>
                Next Wk: <strong style={{ color: nextWeek.bullPct >= 50 ? '#4ade80' : '#f87171' }}>
                  {nextWeek.bullPct}% Green / {nextWeek.bearPct}% Red
                </strong>
              </span>
              <span style={{ color: '#e5e7eb' }}>
                Med: <strong style={{ color: nextWeek.medianRet >= 0 ? '#4ade80' : '#f87171' }}>
                  {fmt(nextWeek.medianRet, 1)} ({fmtPrice(nextWeek.projectedCloseFromCmp)})
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* Playbook Combinations strip */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
          {[
            { label: 'Low Held + High Swept (Reversal Up)', val: combos.bullReversalPct, color: '#4ade80' },
            { label: 'High Held + Low Swept (Dump Cont.)', val: combos.bearBreakPct, color: '#f87171' },
            { label: 'Inside Week (Both Held)', val: combos.insideWeekPct, color: '#38bdf8' },
            { label: 'Outside Week (Both Swept)', val: combos.outsideSweepPct, color: '#facc15' },
          ].map(({ label, val, color }) => (
            <div key={label} style={{
              background: '#05060c', border: '1px solid #1a1c2d',
              borderRadius: 5, padding: '4px 9px',
              fontSize: '0.67rem', fontFamily: 'var(--font-mono)',
            }}>
              <span style={{ color: '#9ca3af' }}>{label}: </span>
              <strong style={{ color }}>{val}%</strong>
            </div>
          ))}
        </div>
      </div>

      {/* Expandable Full 3-Year Cohort Table */}
      {matchingWeeks?.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <button
            onClick={() => setShowAllWeeks((v) => !v)}
            style={{
              background: '#0a0a14', border: '1px solid #1e2236', borderRadius: 5,
              color: '#9ca3af', fontSize: '0.72rem', fontFamily: 'var(--font-mono)',
              padding: '6px 11px', cursor: 'pointer', fontWeight: 700,
            }}
          >
            {showAllWeeks
              ? `▾ Hide all ${matchingWeeks.length} matching weeks`
              : `▸ View all ${matchingWeeks.length} matching weeks from last 3 years`}
          </button>

          {showAllWeeks && (
            <div style={{
              marginTop: 8, overflowX: 'auto',
              background: '#070710', border: '1px solid #1e1e2e', borderRadius: 7, padding: 8,
            }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.7rem', fontFamily: 'var(--font-mono)' }}>
                <thead>
                  <tr style={{ color: '#6b7280', borderBottom: '1px solid #1e1e2e', textAlign: 'left' }}>
                    <th style={{ padding: '5px 8px' }}>Week (Mon → Sun)</th>
                    <th style={{ padding: '5px 8px' }}>Match</th>
                    <th style={{ padding: '5px 8px' }}>By {current.weekdayLabel}</th>
                    <th style={{ padding: '5px 8px' }}>Sun Close</th>
                    <th style={{ padding: '5px 8px' }}>Next Wk Low</th>
                    <th style={{ padding: '5px 8px' }}>Next Wk High</th>
                    <th style={{ padding: '5px 8px' }}>Next Wk %</th>
                  </tr>
                </thead>
                <tbody>
                  {matchingWeeks.map((w) => (
                    <tr key={w.startDate} style={{ borderBottom: '1px solid #131320' }}>
                      <td style={{ padding: '5px 8px', color: '#e5e7eb' }}>{w.startDate} → {w.endDate}</td>
                      <td style={{ padding: '5px 8px', color: '#38bdf8', fontWeight: 700 }}>{w.matchPct}%</td>
                      <td style={{ padding: '5px 8px', color: w.retAtK >= 0 ? '#4ade80' : '#f87171' }}>{fmt(w.retAtK, 1)}</td>
                      <td style={{ padding: '5px 8px', color: w.fullWeekRet >= 0 ? '#4ade80' : '#f87171', fontWeight: 700 }}>{fmt(w.fullWeekRet, 1)}</td>
                      <td style={{ padding: '5px 8px', color: w.nextLowHeld ? '#4ade80' : '#f87171', fontWeight: 700 }}>
                        {w.nextLowHeld ? 'HELD' : 'SWEPT'}
                      </td>
                      <td style={{ padding: '5px 8px', color: w.nextHighHeld ? '#9ca3af' : '#38bdf8', fontWeight: 700 }}>
                        {w.nextHighHeld ? 'HELD' : 'SWEPT ↑'}
                      </td>
                      <td style={{ padding: '5px 8px', color: w.nextWeekRet >= 0 ? '#4ade80' : '#f87171', fontWeight: 700 }}>
                        {fmt(w.nextWeekRet, 1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

const DAILY_WINDOWS = [7, 14, 21, 30, 45, 60];
const DAILY_FORWARDS = [14, 30];
const WEEKLY_WINDOWS = [4, 8, 12, 20, 26];
const WEEKLY_FORWARDS = [4, 8, 12, 20];

export default function FractalFinder() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [interval, setInterval] = useState('1d');
  const [windowLen, setWindowLen] = useState(30);
  const [forwardLen, setForwardLen] = useState(30);

  const fetchFractals = useCallback(async (force = false, tf = '1d', wLen = 30, fLen = 30, signal) => {
    const limit = tf === '1w' ? 1000 : 2000;
    const url = `/api/fractal-finder?symbol=BTCUSDT&interval=${tf}&limit=${limit}&window=${wLen}&forward=${fLen}&k=5${force ? '&force=1' : ''}`;
    const res = await fetch(url, { signal });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Unknown error');
    return json.data;
  }, []);

  const handleLoad = useCallback(async (force = false, tf = interval, wLen = windowLen, fLen = forwardLen) => {
    setLoading(true);
    setError(null);
    try {
      const nextData = await fetchFractals(force, tf, wLen, fLen);
      setData(nextData);
    } catch (e) {
      if (e?.name !== 'AbortError') setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [fetchFractals, interval, windowLen, forwardLen]);

  useEffect(() => {
    const controller = new AbortController();
    fetchFractals(false, '1d', 30, 30, controller.signal)
      .then((nextData) => setData(nextData))
      .catch((e) => {
        if (e?.name !== 'AbortError') setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [fetchFractals]);

  const handleTimeframeChange = (tf) => {
    if (tf === interval) return;
    const nextW = tf === '1w' ? 12 : 30;
    const nextF = tf === '1w' ? 12 : 30;
    setInterval(tf);
    setWindowLen(nextW);
    setForwardLen(nextF);
    handleLoad(false, tf, nextW, nextF);
  };

  const handleWindowChange = (w) => {
    const nextF = !isWeekly && w === 7 ? 7 : (!isWeekly && forwardLen === 7 ? 30 : forwardLen);
    setWindowLen(w);
    if (nextF !== forwardLen) setForwardLen(nextF);
    handleLoad(false, interval, w, nextF);
  };

  const handleForwardChange = (f) => {
    setForwardLen(f);
    handleLoad(false, interval, windowLen, f);
  };

  const activeUnit = data?.unit || (interval === '1w' ? 'W' : 'D');
  const activeUnitLower = activeUnit.toLowerCase();
  const isWeekly = interval === '1w';
  const windowChoices = isWeekly ? WEEKLY_WINDOWS : DAILY_WINDOWS;
  const forwardChoices = isWeekly ? WEEKLY_FORWARDS : DAILY_FORWARDS;

  return (
    <div style={{ color: '#e5e7eb', fontFamily: 'var(--font-main)' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <IconLevels size={18} color="#38bdf8" />
          <div>
            <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#e5e7eb', fontFamily: 'var(--font-mono)', letterSpacing: '0.04em' }}>
              FRACTAL FINDER
            </div>
            <div style={{ color: '#6b7280', fontSize: '0.7rem', fontFamily: 'var(--font-mono)', marginTop: 1 }}>
              {data
                ? data.mode === '7d_weekly_open'
                  ? `BTC Weekly Open→Close · Day ${data.current?.daysElapsed}/7 across ${data.totalWeeksScanned} weeks (3Y since ${data.historyStart}) · ${timeAgo(data.lastUpdated)}`
                  : `BTC ${data.interval === '1w' ? 'Weekly' : 'Daily'} · ${data.windowLen}${activeUnitLower} shape across ${data.historyBars || data.historyDays}${activeUnitLower} history (since ${data.historyStart}) · ${timeAgo(data.lastUpdated)}`
                : 'Loading…'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {/* Daily / Weekly toggle */}
          <div style={{ display: 'flex', background: '#07070e', border: '1px solid #1e1e2e', borderRadius: 5, padding: 2 }}>
            {[
              { id: '1d', label: 'Daily' },
              { id: '1w', label: 'Weekly' },
            ].map(({ id, label }) => (
              <button
                key={id}
                onClick={() => handleTimeframeChange(id)}
                style={{
                  background: interval === id ? '#152030' : 'transparent',
                  border: interval === id ? '1px solid #38bdf850' : '1px solid transparent',
                  borderRadius: 4,
                  padding: '3px 10px',
                  color: interval === id ? '#38bdf8' : '#6b7280',
                  fontSize: '0.72rem',
                  fontFamily: 'var(--font-mono)',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            onClick={() => handleLoad(true, interval, windowLen, forwardLen)}
            disabled={loading}
            style={{
              display: 'flex', alignItems: 'center', gap: 5,
              background: loading ? '#1e1e2e' : '#0a0a12',
              border: '1px solid #2d2d3e', borderRadius: 5,
              color: loading ? '#6b7280' : '#9ca3af',
              padding: '5px 12px', fontSize: '0.74rem',
              cursor: loading ? 'not-allowed' : 'pointer',
              fontFamily: 'var(--font-mono)',
            }}
          >
            <IconRefresh size={12} className={loading ? 'spin' : ''} />
            <span>{loading ? 'Scanning' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Window & Forward size controls */}
      <div style={{ display: 'flex', gap: 14, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ color: '#6b7280', fontSize: '0.72rem', fontFamily: 'var(--font-mono)' }}>Shape:</span>
          {windowChoices.map((w) => (
            <button
              key={w}
              onClick={() => handleWindowChange(w)}
              style={{
                background: windowLen === w ? '#152030' : '#0a0a12',
                border: `1px solid ${windowLen === w ? '#38bdf8' : '#1e1e2e'}`,
                borderRadius: 4, padding: '3px 10px',
                color: windowLen === w ? '#38bdf8' : '#6b7280',
                fontSize: '0.72rem', fontFamily: 'var(--font-mono)', fontWeight: 700, cursor: 'pointer',
              }}
            >
              {w}{isWeekly ? 'w' : 'd'}
            </button>
          ))}
        </div>

        {isWeekly || windowLen !== 7 ? (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ color: '#6b7280', fontSize: '0.72rem', fontFamily: 'var(--font-mono)' }}>Next:</span>
            {forwardChoices.map((f) => (
              <button
                key={f}
                onClick={() => handleForwardChange(f)}
                style={{
                  background: forwardLen === f ? '#152030' : '#0a0a12',
                  border: `1px solid ${forwardLen === f ? '#22c55e' : '#1e1e2e'}`,
                  borderRadius: 4, padding: '3px 10px',
                  color: forwardLen === f ? '#4ade80' : '#6b7280',
                  fontSize: '0.72rem', fontFamily: 'var(--font-mono)', fontWeight: 700, cursor: 'pointer',
                }}
              >
                {f}{isWeekly ? 'w' : 'd'}
              </button>
            ))}
          </div>
        ) : (
          <span style={{ color: '#38bdf8', fontSize: '0.7rem', fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
            Mon Open → Sun Close · 3Y Scan
          </span>
        )}
      </div>

      {/* Error */}
      {error && (
        <div style={{ background: '#1a0a0a', border: '1px solid #ef444430', borderRadius: 6, padding: '10px 14px', color: '#f87171', fontSize: '0.8rem', marginBottom: 12 }}>
          {error}
        </div>
      )}

      {loading && !data && (
        <div style={{ textAlign: 'center', color: '#4b5563', padding: '40px 0', fontSize: '0.82rem', fontFamily: 'var(--font-mono)' }}>
          Running {isWeekly ? 'weekly' : 'daily'} fractal match…
        </div>
      )}

      {data && (
        <>
          {/* Current period info */}
          <div style={{
            background: '#0a0a14', border: '1px solid #2d2d3e',
            borderRadius: 7, padding: '10px 14px', marginBottom: 12,
          }}>
            <div style={{ color: '#6b7280', fontSize: '0.65rem', fontFamily: 'var(--font-mono)', marginBottom: 6, letterSpacing: '0.08em' }}>
              {data.mode === '7d_weekly_open'
                ? `ACTIVE WEEK BEING MATCHED (MON OPEN → ${data.current?.weekdayLabel?.toUpperCase()} · DAY ${data.current?.daysElapsed}/7)`
                : `CURRENT PERIOD BEING MATCHED (${data.windowLen}${activeUnit})`}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ color: '#e5e7eb', fontFamily: 'var(--font-mono)', fontSize: '0.84rem', fontWeight: 700 }}>
                {data.current?.startDate} → {data.current?.endDate}
              </div>
              <div style={{ color: '#9ca3af', fontFamily: 'var(--font-mono)', fontSize: '0.74rem' }}>
                Return:{' '}
                <span style={{ color: (data.current?.returnPct ?? 0) >= 0 ? '#4ade80' : '#f87171', fontWeight: 700 }}>
                  {fmt(data.current?.returnPct)}
                </span>
                <span style={{ color: '#374151', margin: '0 8px' }}>·</span>
                Max DD: <span style={{ color: '#f87171', fontWeight: 700 }}>{fmt(data.current?.drawdownPct)}</span>
                <span style={{ color: '#374151', margin: '0 8px' }}>·</span>
                CMP: <span style={{ color: '#e5e7eb', fontWeight: 700 }}>{fmtPrice(data.current?.closePrice)}</span>
              </div>
            </div>
          </div>

          {/* 3-Year Weekly Open -> Close Study Card when in 7d mode */}
          {data.mode === '7d_weekly_open' && <WeeklyOpen7dSummary data={data} />}

          {/* Consensus summary */}
          <ConsensusBar
            forwardStats={data.forwardStats}
            forwardLen={data.forwardLen}
            unit={activeUnit}
            isCohort={data.mode === '7d_weekly_open'}
          />

          {/* Top matches */}
          <div style={{ color: '#6b7280', fontSize: '0.65rem', fontFamily: 'var(--font-mono)', fontWeight: 700, marginBottom: 8, letterSpacing: '0.08em' }}>
            TOP {data.topMatches?.length} DISTINCT HISTORICAL MATCHES
          </div>
          {data.topMatches?.map((match, i) => (
            <MatchCard
              key={match.startDate}
              match={match}
              rank={i + 1}
              currentNormed={data.current?.normed}
            />
          ))}

          {/* Bottom Summary & Potential Next Target Card */}
          <ProjectionSummaryCard forwardStats={data.forwardStats} forwardLen={data.forwardLen} unit={activeUnit} />

          {/* Disclaimer */}
          <div style={{ color: '#4b5563', fontSize: '0.65rem', fontFamily: 'var(--font-mono)', marginTop: 8, lineHeight: 1.4 }}>
            Fractal matching uses RMS distance on normalised % returns over {data.windowLen} {data.interval === '1w' ? 'weekly' : 'daily'} candles with non-overlapping window deduplication. Past shapes do not predict future price action.
          </div>
        </>
      )}
    </div>
  );
}

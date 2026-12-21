'use client';

import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  LineStyle,
  ColorType,
  CrosshairMode,
} from 'lightweight-charts';

const FIFTEEN_MIN_SEC = 15 * 60;
const MAX_OVERLAY_LINES = 140;

function formatPriceShort(n) {
  if (!Number.isFinite(n)) return '--';
  return Math.round(n).toLocaleString('en-US');
}

function formatUtcTick(sec) {
  const d = new Date(sec * 1000);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  if (hh === '00' && mm === '00') {
    const mon = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    return `${d.getUTCDate()} ${mon}`;
  }
  return `${hh}:${mm}`;
}

export default function AnalogChart({
  sessions,
  analysis,
  outcomeFilter,
  isLiveMode,
  completedUtcHours,
  onSelectHour,
  onSnapLatest,
}) {
  const wrapperRef = useRef(null);
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const overlayRef = useRef({ markers: [], labels: [] });

  const [overlay, setOverlay] = useState({ markers: [], labels: [], width: 0, height: 0 });
  const [hoveredMatch, setHoveredMatch] = useState(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });

  // Prepare candles (prior 1-2 sessions for context + target session)
  const { candleData, visibleMatches, openSec, anchorSec, closeSec, markerLabel } = useMemo(() => {
    if (!analysis || !sessions?.length) {
      return {
        candleData: [],
        visibleMatches: [],
        openSec: 0,
        anchorSec: 0,
        closeSec: 0,
        markerLabel: '',
      };
    }

    const { targetSession, compareAtHour, primary } = analysis;
    const targetIdx = sessions.findIndex((s) => s.date === targetSession.date);
    const contextSessions = targetIdx >= 0 ? sessions.slice(Math.max(0, targetIdx - 1), targetIdx + 1) : [targetSession];

    const cMap = new Map();
    for (const s of contextSessions) {
      for (const c of s.candles) {
        const sec = Math.floor(c.time / 1000);
        cMap.set(sec, { time: sec, open: c.open, high: c.high, low: c.low, close: c.close });
      }
    }
    const cList = Array.from(cMap.values()).sort((a, b) => a.time - b.time);

    const openS = Math.floor(targetSession.startMs / 1000);
    const anchorS = openS + compareAtHour * 3600;
    const closeS = openS + 24 * 3600;

    // Filter matches by outcome card selection
    const filtered = primary.matches.filter((m) =>
      outcomeFilter === 'all' ? true : m.outcome === outcomeFilter
    );

    // Ensure extremes are always rendered even if > MAX_OVERLAY_LINES
    let selected = filtered;
    if (filtered.length > MAX_OVERLAY_LINES) {
      const sorted = [...filtered].sort((a, b) => a.matchDistance - b.matchDistance);
      const top = sorted.slice(0, MAX_OVERLAY_LINES - 2);
      const topSet = new Set(top.map((m) => m.date));
      const extremes = [...filtered].sort((a, b) => a.endPct - b.endPct);
      if (extremes[0] && !topSet.has(extremes[0].date)) top.push(extremes[0]);
      if (extremes[extremes.length - 1] && !topSet.has(extremes[extremes.length - 1].date)) {
        top.push(extremes[extremes.length - 1]);
      }
      selected = top;
    }

    const mLabel = analysis.isLiveMode
      ? `Latest – ${compareAtHour}h in`
      : `${String(compareAtHour).padStart(2, '0')}:00 UTC`;

    return {
      candleData: cList,
      visibleMatches: selected,
      openSec: openS,
      anchorSec: anchorS,
      closeSec: closeS,
      markerLabel: mLabel,
    };
  }, [analysis, sessions, outcomeFilter]);

  const recomputeOverlay = useCallback(() => {
    const chart = chartRef.current;
    const series = overlayRef.current.candleSeries;
    const wrap = wrapperRef.current;
    if (!chart || !series || !wrap || !openSec) return;

    const ts = chart.timeScale();
    const width = wrap.clientWidth;
    const height = wrap.clientHeight;

    const markerDefs = [
      { key: 'open', time: openSec, text: 'Daily Open', sub: '00:00', color: 'rgba(148,163,184,0.45)', textColor: '#94a3b8' },
      { key: 'anchor', time: anchorSec, text: markerLabel, sub: '', color: 'rgba(56,189,248,0.85)', textColor: '#38bdf8' },
      { key: 'close', time: closeSec, text: 'Daily Close', sub: '24:00', color: 'rgba(148,163,184,0.45)', textColor: '#94a3b8' },
    ];

    const markers = markerDefs
      .map((m) => {
        const x = ts.timeToCoordinate(m.time);
        if (x === null || x < -20 || x > width + 20) return null;
        return { ...m, x };
      })
      .filter(Boolean);

    const labels = [];
    const extList = overlayRef.current.extremeItems || [];
    for (const item of extList) {
      const x = ts.timeToCoordinate(item.endSec);
      const y = series.priceToCoordinate(item.endPrice);
      if (x === null || y === null) continue;
      if (y < 14 || y > height - 30) continue;
      labels.push({
        key: item.key,
        date: item.date,
        text: item.text,
        color: item.color,
        x: Math.min(Math.max(40, x + 6), Math.max(40, width - 165)),
        y,
      });
    }

    // Avoid overlapping extreme labels vertically
    if (labels.length === 2 && Math.abs(labels[0].y - labels[1].y) < 18) {
      labels[0].y -= 10;
      labels[1].y += 10;
    }

    setOverlay({ markers, labels, width, height });
  }, [openSec, anchorSec, closeSec, markerLabel]);

  // Create & rebuild chart when dataset / analysis / outcomeFilter changes
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !analysis || !candleData.length) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight || 460,
      layout: {
        background: { type: ColorType.Solid, color: '#050505' },
        textColor: '#9ca3af',
        fontFamily: 'JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#111116' },
        horzLines: { color: '#111116' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: 'rgba(56,189,248,0.4)', width: 1, style: LineStyle.Dashed },
        horzLine: { color: 'rgba(56,189,248,0.4)', width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: '#1e1e24',
        scaleMargins: { top: 0.12, bottom: 0.12 },
      },
      timeScale: {
        borderColor: '#1e1e24',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 10,
        barSpacing: 7,
        tickMarkFormatter: (time) => formatUtcTick(Number(time)),
      },
      localization: {
        timeFormatter: (time) => {
          const d = new Date(Number(time) * 1000);
          const mon = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
          const hh = String(d.getUTCHours()).padStart(2, '0');
          const mm = String(d.getUTCMinutes()).padStart(2, '0');
          return `${d.getUTCDate()} ${mon} ${hh}:${mm} UTC`;
        },
      },
      handleScroll: { vertTouchDrag: false },
    });

    chartRef.current = chart;

    // 1. Main 15m Candlestick series
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#22c55e',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#22c55e',
      wickDownColor: '#ef4444',
      priceLineVisible: true,
      priceLineColor: '#38bdf8',
      lastValueVisible: true,
    });
    candleSeries.setData(candleData);

    // 2. Invisible future anchor line so Daily Close (24:00) is always on the time scale
    const futurePoints = [];
    for (let t = anchorSec; t <= closeSec; t += FIFTEEN_MIN_SEC) {
      futurePoints.push({ time: t });
    }
    if (futurePoints.length > 0) {
      const spacer = chart.addSeries(LineSeries, {
        color: 'rgba(0,0,0,0)',
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      spacer.setData(futurePoints);
    }

    // 3. Horizontal Key Lines (highSoFar/lowSoFar, KEY HIGH/LOW, extension percentiles)
    const { primary, targetSnapshot } = analysis;
    const isHigh = primary.mode === 'similarHighs';
    const extremePrice = isHigh ? targetSnapshot.highSoFar : targetSnapshot.lowSoFar;

    candleSeries.createPriceLine({
      price: extremePrice,
      color: '#38bdf8',
      lineWidth: 1,
      lineStyle: LineStyle.Dotted,
      axisLabelVisible: true,
      title: isHigh ? 'High So Far' : 'Low So Far',
    });

    if (primary.keyLevel) {
      candleSeries.createPriceLine({
        price: primary.keyLevel.price,
        color: '#f59e0b',
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: `${primary.keyLevel.label} ${formatPriceShort(primary.keyLevel.price)}`,
      });
    }

    // Extension percentile dashed lines
    const extColors = ['#4ade80', '#22c55e', '#16a34a'];
    primary.breakout.extensionLevels.forEach((lvl, idx) => {
      candleSeries.createPriceLine({
        price: lvl.price,
        color: isHigh ? extColors[idx % extColors.length] : '#f87171',
        lineWidth: lvl.percentile === 50 ? 2 : 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: `${lvl.percentile}% reached`,
      });
    });

    // 4. Analog overlay lines (one thin semi-transparent line per matched day)
    const seriesToMatch = new Map();
    const isHighMode = isHigh;

    const keptAlpha = outcomeFilter === 'kept' ? 0.55 : 0.30;
    const tookAlpha = outcomeFilter === 'tookOut' ? 0.55 : 0.30;

    for (const match of visibleMatches) {
      const isKept = match.outcome === 'kept';
      const color = isKept
        ? `rgba(239, 68, 68, ${keptAlpha})`
        : `rgba(34, 197, 94, ${tookAlpha})`;

      const ls = chart.addSeries(LineSeries, {
        color,
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        autoscaleInfoProvider: () => null, // Keep candles + key levels driving primary scale unless zoomed
      });

      const pts = [];
      const seen = new Set();
      for (const p of match.path) {
        const t = anchorSec + p.offsetMin * 60;
        if (t > closeSec || seen.has(t)) continue;
        seen.add(t);
        pts.push({ time: t, value: p.price });
      }
      if (pts.length >= 2) {
        ls.setData(pts);
        seriesToMatch.set(ls, match);
      }
    }

    // Track extreme endpoints for right-side labels
    const extremes = [];
    if (visibleMatches.length > 0) {
      const sorted = [...visibleMatches].sort((a, b) => a.endPct - b.endPct);
      const lowEx = sorted[0];
      const highEx = sorted[sorted.length - 1];
      if (highEx) {
        const sign = highEx.endPct >= 0 ? '+' : '';
        extremes.push({
          key: 'high-ex',
          date: highEx.date,
          endSec: closeSec,
          endPrice: highEx.endPrice,
          text: `${sign}${highEx.endPct.toFixed(1)}% ${highEx.displayDate}`,
          color: highEx.outcome === 'tookOut' ? '#4ade80' : '#f87171',
        });
      }
      if (lowEx && lowEx.date !== highEx?.date) {
        const sign = lowEx.endPct >= 0 ? '+' : '';
        extremes.push({
          key: 'low-ex',
          date: lowEx.date,
          endSec: closeSec,
          endPrice: lowEx.endPrice,
          text: `${sign}${lowEx.endPct.toFixed(1)}% ${lowEx.displayDate}`,
          color: lowEx.outcome === 'tookOut' ? '#4ade80' : '#f87171',
        });
      }
    }

    overlayRef.current = { candleSeries, extremeItems: extremes };

    // Frame view from ~6h before Daily Open through Daily Close + right padding
    const visibleFrom = Math.max(candleData[0].time, openSec - 8 * 3600);
    const visibleTo = closeSec + 3 * 3600;
    chart.timeScale().setVisibleRange({ from: visibleFrom, to: visibleTo });

    // Tooltip on hover: find closest analog path price at hovered timestamp
    chart.subscribeCrosshairMove((param) => {
      if (!param.point || !param.time || param.point.x < 0 || param.point.y < 0) {
        setHoveredMatch(null);
        return;
      }
      const hoverSec = Number(param.time);
      if (hoverSec < anchorSec || hoverSec > closeSec) {
        setHoveredMatch(null);
        return;
      }
      let bestMatch = null;
      let bestDistPx = 14;
      let bestVal = null;
      let bestPct = null;

      seriesToMatch.forEach((match, ls) => {
        const sd = param.seriesData.get(ls);
        if (!sd || sd.value === undefined) return;
        const yCoord = candleSeries.priceToCoordinate(sd.value);
        if (yCoord === null) return;
        const dist = Math.abs(yCoord - param.point.y);
        if (dist < bestDistPx) {
          bestDistPx = dist;
          bestMatch = match;
          bestVal = sd.value;
          const offsetMin = Math.round((hoverSec - anchorSec) / 60);
          const matchPt = match.path.reduce((prev, cur) =>
            Math.abs(cur.offsetMin - offsetMin) < Math.abs(prev.offsetMin - offsetMin) ? cur : prev
          );
          bestPct = matchPt?.pctFromAnchor ?? match.endPct;
        }
      });

      if (bestMatch) {
        setHoveredMatch({
          match: bestMatch,
          value: bestVal,
          pct: bestPct,
          isHighMode,
        });
        setTooltipPos({ x: param.point.x, y: param.point.y });
      } else {
        setHoveredMatch(null);
      }
    });

    // Keep overlay synced during pan/zoom/resize
    const handleRange = () => recomputeOverlay();
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleRange);
    chart.timeScale().subscribeVisibleTimeRangeChange(handleRange);

    const ro = new ResizeObserver(() => {
      if (!el) return;
      chart.applyOptions({ width: el.clientWidth, height: el.clientHeight });
      recomputeOverlay();
    });
    ro.observe(el);

    const raf = requestAnimationFrame(recomputeOverlay);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [analysis, candleData, visibleMatches, openSec, anchorSec, closeSec, outcomeFilter, recomputeOverlay]);

  const hours = Array.from({ length: 23 }, (_, i) => i + 1);
  const activeHour = analysis?.compareAtHour ?? 8;

  return (
    <div
      style={{
        background: '#050505',
        border: '1px solid var(--border)',
        borderRadius: 10,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Chart top mini-legend */}
      <div
        style={{
          padding: '8px 14px',
          borderBottom: '1px solid #141418',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          fontFamily: 'var(--font-mono)',
          fontSize: '0.7rem',
          color: 'var(--text-secondary)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 10, height: 2, background: '#22c55e', display: 'inline-block' }} />
            Took out ({analysis?.primary?.tookOut?.count ?? 0})
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 10, height: 2, background: '#ef4444', display: 'inline-block' }} />
            Kept ({analysis?.primary?.kept?.count ?? 0})
          </span>
          {analysis?.primary?.keyLevel && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#f59e0b' }}>
              <span style={{ width: 10, height: 2, background: '#f59e0b', display: 'inline-block' }} />
              {analysis.primary.keyLevel.label} {formatPriceShort(analysis.primary.keyLevel.price)}
            </span>
          )}
          <span style={{ color: 'var(--text-muted)' }}>
            Showing {visibleMatches.length} path{visibleMatches.length === 1 ? '' : 's'}
          </span>
        </div>
        <span style={{ color: '#38bdf8' }}>
          {analysis?.targetSession?.date} · {markerLabel}
        </span>
      </div>

      {/* Main Chart Canvas + SVG Overlay */}
      <div ref={wrapperRef} style={{ position: 'relative', width: '100%', height: 470 }}>
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

        {/* Vertical session markers */}
        {overlay.markers.map((m) => (
          <div
            key={m.key}
            style={{
              position: 'absolute',
              top: 0,
              bottom: 26,
              left: m.x,
              width: 1,
              borderLeft: `1px dashed ${m.color}`,
              pointerEvents: 'none',
              zIndex: 3,
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 6,
                left: m.key === 'close' ? undefined : 4,
                right: m.key === 'close' ? 4 : undefined,
                whiteSpace: 'nowrap',
                fontFamily: 'var(--font-mono)',
                fontSize: '0.64rem',
                fontWeight: 700,
                color: m.textColor,
                background: 'rgba(5,5,5,0.86)',
                border: `1px solid ${m.color}`,
                borderRadius: 3,
                padding: '1px 5px',
              }}
            >
              {m.text}{m.sub ? ` ${m.sub}` : ''}
            </div>
          </div>
        ))}

        {/* Extreme-end path labels */}
        {overlay.labels.map((lbl) => (
          <div
            key={lbl.key}
            style={{
              position: 'absolute',
              left: lbl.x,
              top: lbl.y - 9,
              pointerEvents: 'none',
              zIndex: 4,
              whiteSpace: 'nowrap',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.64rem',
              fontWeight: 700,
              color: lbl.color,
              background: 'rgba(5,5,5,0.9)',
              border: `1px solid ${lbl.color}55`,
              borderRadius: 3,
              padding: '1px 5px',
            }}
          >
            {lbl.text}
          </div>
        ))}

        {/* Hover tooltip for matched analog day */}
        {hoveredMatch && (
          <div
            style={{
              position: 'absolute',
              left: Math.min(tooltipPos.x + 14, Math.max(12, overlay.width - 210)),
              top: Math.max(12, tooltipPos.y - 54),
              pointerEvents: 'none',
              zIndex: 10,
              background: 'rgba(10,10,14,0.96)',
              border: `1px solid ${hoveredMatch.match.outcome === 'tookOut' ? '#22c55e' : '#ef4444'}`,
              borderRadius: 6,
              padding: '7px 10px',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.7rem',
              boxShadow: '0 8px 24px rgba(0,0,0,0.65)',
              minWidth: 180,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 3 }}>
              <span style={{ color: '#fff', fontWeight: 700 }}>{hoveredMatch.match.displayDate}</span>
              <span
                style={{
                  color: hoveredMatch.match.outcome === 'tookOut' ? '#4ade80' : '#f87171',
                  fontWeight: 700,
                }}
              >
                {hoveredMatch.match.outcome === 'tookOut' ? 'TOOK OUT' : 'KEPT'}
              </span>
            </div>
            <div style={{ color: 'var(--text-secondary)' }}>
              At cursor: <span style={{ color: '#fff' }}>{formatPriceShort(hoveredMatch.value)}</span>{' '}
              ({hoveredMatch.pct >= 0 ? '+' : ''}{hoveredMatch.pct.toFixed(2)}%)
            </div>
            <div style={{ color: 'var(--text-muted)', fontSize: '0.65rem', marginTop: 2 }}>
              Final close: {hoveredMatch.match.endPct >= 0 ? '+' : ''}{hoveredMatch.match.endPct.toFixed(2)}% vs {activeHour}h
            </div>
          </div>
        )}
      </div>

      {/* Hourly Scrubber Dots (1..23 UTC) */}
      <div
        style={{
          padding: '10px 14px 12px',
          borderTop: '1px solid #141418',
          background: '#08080b',
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontFamily: 'var(--font-mono)',
            fontSize: '0.66rem',
            color: 'var(--text-muted)',
          }}
        >
          <span>COMPARE AT HOUR SCRUBBER (UTC)</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ color: '#fff', fontWeight: 600 }}>
              {String(activeHour).padStart(2, '0')}:00 UTC {isLiveMode ? '(Live)' : '(Manual)'}
            </span>
            {!isLiveMode && (
              <button
                type="button"
                onClick={onSnapLatest}
                style={{
                  padding: '2px 8px',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.64rem',
                  fontWeight: 700,
                  color: '#000',
                  background: '#38bdf8',
                  border: 'none',
                  borderRadius: 4,
                  cursor: 'pointer',
                }}
              >
                Latest
              </button>
            )}
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(23, minmax(0, 1fr))',
            gap: 2,
            alignItems: 'center',
          }}
        >
          {hours.map((h) => {
            const isActive = h === activeHour;
            const isLiveDot = completedUtcHours !== null && h === completedUtcHours;
            return (
              <button
                key={h}
                type="button"
                onClick={() => onSelectHour(h)}
                title={`Compare at ${String(h).padStart(2, '0')}:00 UTC`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                  background: 'transparent',
                  border: 'none',
                  padding: '4px 0',
                  cursor: 'pointer',
                }}
              >
                <span
                  style={{
                    width: isActive ? 11 : 6,
                    height: isActive ? 11 : 6,
                    borderRadius: '50%',
                    background: isActive ? '#38bdf8' : isLiveDot ? '#22c55e' : '#2d2d38',
                    boxShadow: isActive ? '0 0 8px rgba(56,189,248,0.65)' : 'none',
                    transition: 'all 0.12s ease',
                  }}
                />
                <span
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.58rem',
                    color: isActive ? '#38bdf8' : h % 4 === 0 ? '#9ca3af' : 'transparent',
                    fontWeight: isActive ? 700 : 400,
                  }}
                >
                  {h}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

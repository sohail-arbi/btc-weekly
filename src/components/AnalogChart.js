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
import {
  formatUtcHour,
  utcHourToPkt,
  formatUtcHourWithPkt,
  PKT_OFFSET_MS,
} from '@/analog/time';

const FIFTEEN_MIN_SEC = 15 * 60;
const MAX_ALL_OVERLAY_LINES = 120;
const TOP_N_CLOSEST = 10;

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

function formatUtcPktCrosshair(sec) {
  const d = new Date(sec * 1000);
  const mon = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  const uh = String(d.getUTCHours()).padStart(2, '0');
  const um = String(d.getUTCMinutes()).padStart(2, '0');
  const p = new Date(sec * 1000 + PKT_OFFSET_MS);
  const ph = String(p.getUTCHours()).padStart(2, '0');
  const pm = String(p.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${mon} · ${uh}:${um} UTC (${ph}:${pm} PKT)`;
}

function buildBandPolygon(points, upperKey, lowerKey, ts, series, anchorSec) {
  const upper = [];
  const lower = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const t = anchorSec + pt.offsetMin * 60;
    const x = ts.timeToCoordinate(t);
    const yUp = series.priceToCoordinate(pt[upperKey]);
    const yLo = series.priceToCoordinate(pt[lowerKey]);
    if (x === null || yUp === null || yLo === null) continue;
    upper.push(`${x.toFixed(1)},${yUp.toFixed(1)}`);
    lower.unshift(`${x.toFixed(1)},${yLo.toFixed(1)}`);
  }
  if (upper.length < 2) return '';
  return [...upper, ...lower].join(' ');
}

function buildMedianPolyline(points, ts, series, anchorSec) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    const t = anchorSec + pt.offsetMin * 60;
    const x = ts.timeToCoordinate(t);
    const y = series.priceToCoordinate(pt.p50);
    if (x === null || y === null) continue;
    out.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return out.length >= 2 ? out.join(' ') : '';
}

export default function AnalogChart({
  sessions,
  analysis,
  outcomeSide = null,
  outcomeFilter,
  targetSide = null,
  isLiveMode,
  completedUtcHours,
  highlightedDate = null,
  onSelectHour,
  onSnapLatest,
}) {
  const wrapperRef = useRef(null);
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const overlayRef = useRef({});

  // Default to ultra-clean shaded path view ('bands' | 'top10' | 'all')
  const [pathViewMode, setPathViewMode] = useState('bands');
  // Default to plotting ONLY the highest-probability path ('likely' | 'both')
  const [bandScope, setBandScope] = useState('likely');
  const [fitVersion, setFitVersion] = useState(0);
  const [overlay, setOverlay] = useState({
    markers: [],
    labels: [],
    bandShapes: [],
    highlightLine: null,
    width: 0,
    height: 0,
  });
  const [hoveredMatch, setHoveredMatch] = useState(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });

  const { candleData, visibleMatches, openSec, anchorSec, closeSec, markerLabel, markerSub } = useMemo(() => {
    if (!analysis || !sessions?.length) {
      return {
        candleData: [],
        visibleMatches: [],
        openSec: 0,
        anchorSec: 0,
        closeSec: 0,
        markerLabel: '',
        markerSub: '',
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

    const activeSide = outcomeSide || (primary.mode === 'similarHighs' ? 'high' : 'low');
    const sideBreakdown = primary.crossOutcomes?.[activeSide];
    const tPct = sideBreakdown?.tookOut?.pctOfMatches ?? primary.tookOut.pctOfMatches;
    const kPct = sideBreakdown?.kept?.pctOfMatches ?? primary.kept.pctOfMatches;
    const dominantOutcome = tPct >= kPct ? 'tookOut' : 'kept';
    const effectiveOutcome =
      outcomeFilter !== 'all' ? outcomeFilter : bandScope === 'likely' ? dominantOutcome : 'all';

    const isMatchSide = (m) => {
      if (effectiveOutcome === 'all') return true;
      const broke = activeSide === 'high' ? m.didTakeOutHigh : m.didTakeOutLow;
      return effectiveOutcome === 'tookOut' ? broke : !broke;
    };
    const filtered = primary.matches.filter(isMatchSide);

    let selected = [];
    if (pathViewMode === 'top10') {
      selected = [...filtered].sort((a, b) => a.matchDistance - b.matchDistance).slice(0, TOP_N_CLOSEST);
    } else if (pathViewMode === 'all') {
      if (filtered.length > MAX_ALL_OVERLAY_LINES) {
        const sorted = [...filtered].sort((a, b) => a.matchDistance - b.matchDistance);
        const top = sorted.slice(0, MAX_ALL_OVERLAY_LINES - 2);
        const topSet = new Set(top.map((m) => m.date));
        const extremes = [...filtered].sort((a, b) => a.endPct - b.endPct);
        if (extremes[0] && !topSet.has(extremes[0].date)) top.push(extremes[0]);
        if (extremes[extremes.length - 1] && !topSet.has(extremes[extremes.length - 1].date)) {
          top.push(extremes[extremes.length - 1]);
        }
        selected = top;
      } else {
        selected = filtered;
      }
    }

    const utcStr = formatUtcHour(compareAtHour);
    const pktStr = utcHourToPkt(compareAtHour);
    const mLabel = analysis.isLiveMode
      ? `Latest – ${compareAtHour}h in`
      : `${utcStr} UTC`;
    const mSub = `${utcStr} UTC / ${pktStr} PKT`;

    return {
      candleData: cList,
      visibleMatches: selected,
      openSec: openS,
      anchorSec: anchorS,
      closeSec: closeS,
      markerLabel: mLabel,
      markerSub: mSub,
    };
  }, [analysis, sessions, outcomeSide, outcomeFilter, bandScope, pathViewMode]);

  const recomputeOverlay = useCallback(() => {
    const chart = chartRef.current;
    const series = overlayRef.current.candleSeries;
    const wrap = wrapperRef.current;
    if (!chart || !series || !wrap || !openSec || !analysis) return;

    const ts = chart.timeScale();
    const width = wrap.clientWidth;
    const height = wrap.clientHeight;

    const markerDefs = [
      {
        key: 'open',
        time: openSec,
        text: 'Daily Open',
        sub: '00:00 UTC / 05:00 PKT',
        color: 'rgba(148,163,184,0.45)',
        textColor: '#94a3b8',
      },
      {
        key: 'anchor',
        time: anchorSec,
        text: markerLabel,
        sub: markerSub,
        color: 'rgba(56,189,248,0.85)',
        textColor: '#38bdf8',
      },
      {
        key: 'close',
        time: closeSec,
        text: 'Daily Close',
        sub: '24:00 UTC / 05:00 PKT',
        color: 'rgba(148,163,184,0.45)',
        textColor: '#94a3b8',
      },
    ];

    const markers = markerDefs
      .map((m) => {
        const x = ts.timeToCoordinate(m.time);
        if (x === null || x < -40 || x > width + 40) return null;
        return { ...m, x };
      })
      .filter(Boolean);

    // Compute SVG Fan Bands (10–90 outer, 25–75 inner) + bold Median line
    const bandShapes = [];
    const labels = [];
    const showBands = pathViewMode === 'bands';
    const { primary } = analysis;

    const activeSide = outcomeSide || (primary.mode === 'similarHighs' ? 'high' : 'low');
    const sideBreakdown = primary.crossOutcomes?.[activeSide];
    const tookOutBands = sideBreakdown?.tookOut?.bands || primary.tookOutBands;
    const keptBands = sideBreakdown?.kept?.bands || primary.keptBands;
    const tPct = sideBreakdown?.tookOut?.pctOfMatches ?? primary.tookOut.pctOfMatches;
    const kPct = sideBreakdown?.kept?.pctOfMatches ?? primary.kept.pctOfMatches;
    const dominantOutcome = tPct >= kPct ? 'tookOut' : 'kept';
    const effectiveOutcome =
      outcomeFilter !== 'all' ? outcomeFilter : bandScope === 'likely' ? dominantOutcome : 'all';

    const isTookOutBull = activeSide === 'high'; // Broke high = bullish, Broke low = bearish
    const isKeptBull = activeSide === 'low';     // Kept low = bullish, Kept high = bearish

    const groups = [];
    if ((effectiveOutcome === 'all' || effectiveOutcome === 'tookOut') && tookOutBands) {
      groups.push({
        key: 'tookOut',
        label: activeSide === 'high' ? 'Broke high' : 'Broke low',
        bands: tookOutBands,
        stroke: isTookOutBull ? '#4ade80' : '#f87171',
        fillOuter: isTookOutBull ? 'rgba(34, 197, 94, 0.08)' : 'rgba(239, 68, 68, 0.08)',
        fillInner: isTookOutBull ? 'rgba(34, 197, 94, 0.22)' : 'rgba(239, 68, 68, 0.22)',
      });
    }
    if ((effectiveOutcome === 'all' || effectiveOutcome === 'kept') && keptBands) {
      groups.push({
        key: 'kept',
        label: activeSide === 'high' ? 'Kept high' : 'Kept low',
        bands: keptBands,
        stroke: isKeptBull ? '#4ade80' : '#f87171',
        fillOuter: isKeptBull ? 'rgba(34, 197, 94, 0.08)' : 'rgba(239, 68, 68, 0.08)',
        fillInner: isKeptBull ? 'rgba(34, 197, 94, 0.22)' : 'rgba(239, 68, 68, 0.22)',
      });
    }

    for (const g of groups) {
      const polyOuter = showBands
        ? buildBandPolygon(g.bands.points, 'p90', 'p10', ts, series, anchorSec)
        : '';
      const polyInner = showBands
        ? buildBandPolygon(g.bands.points, 'p75', 'p25', ts, series, anchorSec)
        : '';
      const medLine = buildMedianPolyline(g.bands.points, ts, series, anchorSec);
      if (medLine) {
        bandShapes.push({
          key: g.key,
          polyOuter,
          polyInner,
          medLine,
          stroke: g.stroke,
          fillOuter: g.fillOuter,
          fillInner: g.fillInner,
        });
      }

      if (showBands) {
        const endX = ts.timeToCoordinate(closeSec);
        const endY = series.priceToCoordinate(g.bands.endP50);
        if (endX !== null && endY !== null && endY >= 24 && endY <= height - 34) {
          const sign = g.bands.endP50Pct >= 0 ? '+' : '';
          labels.push({
            key: `med-${g.key}`,
            text: `${g.label} ${sign}${g.bands.endP50Pct.toFixed(1)}% (${formatPriceShort(g.bands.endP50)})`,
            color: g.stroke,
            x: Math.min(Math.max(40, endX - 188), Math.max(40, width - 270)),
            y: endY,
          });
        }
      }
    }

    // In Top 10 or All mode, show clean extreme endpoint badges
    if (!showBands) {
      const extList = overlayRef.current.extremeItems || [];
      for (const item of extList) {
        const x = ts.timeToCoordinate(item.endSec);
        const y = series.priceToCoordinate(item.endPrice);
        if (x === null || y === null || y < 24 || y > height - 34) continue;
        labels.push({
          key: item.key,
          text: item.text,
          color: item.color,
          x: Math.min(Math.max(40, x - 150), Math.max(40, width - 240)),
          y,
        });
      }
    }

    // Keep end labels from colliding vertically
    if (labels.length === 2 && Math.abs(labels[0].y - labels[1].y) < 22) {
      const sorted = [...labels].sort((a, b) => a.y - b.y);
      sorted[0].y -= 12;
      sorted[1].y += 12;
    }

    // Highlighted single analog path (pinned from the Closest Analogs table)
    let highlightLine = null;
    if (highlightedDate) {
      const match = primary.matches.find((m) => m.date === highlightedDate);
      if (match && match.path.length >= 2) {
        const pts = [];
        for (let i = 0; i < match.path.length; i++) {
          const pt = match.path[i];
          const x = ts.timeToCoordinate(anchorSec + pt.offsetMin * 60);
          const y = series.priceToCoordinate(pt.price);
          if (x === null || y === null) continue;
          pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
        }
        if (pts.length >= 2) {
          highlightLine = {
            points: pts.join(' '),
            color: '#38bdf8',
          };
          const endX = ts.timeToCoordinate(closeSec);
          const endY = series.priceToCoordinate(match.endPrice);
          if (endX !== null && endY !== null && endY >= 20 && endY <= height - 30) {
            const sign = match.endPct >= 0 ? '+' : '';
            labels.push({
              key: `hl-${match.date}`,
              text: `★ ${match.displayDate} (${sign}${match.endPct.toFixed(1)}%)`,
              color: '#38bdf8',
              x: Math.min(Math.max(40, endX - 180), Math.max(40, width - 250)),
              y: endY,
            });
          }
        }
      }
    }

    setOverlay({ markers, labels, bandShapes, highlightLine, width, height });
  }, [analysis, openSec, anchorSec, closeSec, markerLabel, markerSub, outcomeSide, outcomeFilter, bandScope, pathViewMode, highlightedDate]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !analysis || !candleData.length) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight || 480,
      layout: {
        background: { type: ColorType.Solid, color: '#050505' },
        textColor: '#9ca3af',
        fontFamily: 'JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#101015' },
        horzLines: { color: '#101015' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: 'rgba(56,189,248,0.45)', width: 1, style: LineStyle.Dashed },
        horzLine: { color: 'rgba(56,189,248,0.45)', width: 1, style: LineStyle.Dashed },
      },
      rightPriceScale: {
        borderColor: '#1e1e24',
        autoScale: true,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderColor: '#1e1e24',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        barSpacing: 7,
        tickMarkFormatter: (time) => formatUtcTick(Number(time)),
      },
      localization: {
        timeFormatter: (time) => formatUtcPktCrosshair(Number(time)),
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        mouseWheel: true,
        pinch: true,
      },
    });

    chartRef.current = chart;

    const { primary, targetSnapshot } = analysis;
    const isHigh = primary.mode === 'similarHighs';
    const activeSide = outcomeSide || (isHigh ? 'high' : 'low');
    const sideBreakdown = primary.crossOutcomes?.[activeSide];
    const isCrossView = activeSide !== (isHigh ? 'high' : 'low');
    const activeCondGroup =
      outcomeFilter === 'tookOut'
        ? sideBreakdown?.tookOut
        : outcomeFilter === 'kept'
          ? sideBreakdown?.kept
          : null;

    // Choose Jip-style 80/50/20 target ladder when a specific outcome group is selected
    let ladderTargets = [];
    let ladderLabelPrefix = '';
    let ladderIsBull = true;
    if (activeCondGroup && activeCondGroup.count > 0) {
      const defaultUseHigh =
        (activeSide === 'low' && outcomeFilter === 'kept') ||
        (activeSide === 'high' && outcomeFilter === 'tookOut');
      const useHigh = targetSide === 'high' ? true : targetSide === 'low' ? false : defaultUseHigh;
      ladderTargets = useHigh ? activeCondGroup.highTargets || [] : activeCondGroup.lowTargets || [];
      ladderLabelPrefix = useHigh ? 'High Target' : 'Low Target';
      ladderIsBull = useHigh;
    }

    const extremePrice = isHigh ? targetSnapshot.highSoFar : targetSnapshot.lowSoFar;

    // Collect every key target price so vertical auto-scale ALWAYS includes active targets & KEY level
    const targetPrices = [extremePrice];
    if (primary.keyLevel?.price) targetPrices.push(primary.keyLevel.price);
    if (ladderTargets.length > 0) {
      for (const t of ladderTargets) {
        if (Number.isFinite(t.price)) targetPrices.push(t.price);
      }
    } else {
      for (const lvl of primary.breakout.extensionLevels) {
        if (Number.isFinite(lvl.price)) targetPrices.push(lvl.price);
      }
    }
    const minTargetPrice = Math.min(...targetPrices);
    const maxTargetPrice = Math.max(...targetPrices);

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#22c55e',
      downColor: '#ef4444',
      borderVisible: false,
      wickUpColor: '#22c55e',
      wickDownColor: '#ef4444',
      priceLineVisible: true,
      priceLineColor: '#38bdf8',
      lastValueVisible: true,
      autoscaleInfoProvider: (original) => {
        const res = original();
        if (!res || !res.priceRange) return res;
        return {
          priceRange: {
            minValue: Math.min(res.priceRange.minValue, minTargetPrice),
            maxValue: Math.max(res.priceRange.maxValue, maxTargetPrice),
          },
          margins: res.margins,
        };
      },
    });
    candleSeries.setData(candleData);

    // Spacer line so 24:00 UTC is always on the time axis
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

    // Horizontal Key Lines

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

    // Show 80/50/20 Target Ladder when a specific group is selected, otherwise default breakout 25/50/75% targets
    if (ladderTargets.length > 0) {
      ladderTargets.forEach((t) => {
        const strongColor = ladderIsBull ? '#22c55e' : '#ef4444';
        const softColor = ladderIsBull ? 'rgba(34,197,94,0.58)' : 'rgba(239,68,68,0.58)';
        candleSeries.createPriceLine({
          price: t.price,
          color: t.hitPct === 50 ? strongColor : softColor,
          lineWidth: t.hitPct === 50 ? 2 : 1,
          lineStyle: t.hitPct === 50 ? LineStyle.Dashed : LineStyle.Dotted,
          axisLabelVisible: true,
          title: `${t.hitPct}% ${ladderLabelPrefix}`,
        });
      });
    } else if (!isCrossView) {
      primary.breakout.extensionLevels.forEach((lvl) => {
        candleSeries.createPriceLine({
          price: lvl.price,
          color: isHigh
            ? lvl.percentile === 50 ? '#22c55e' : 'rgba(34,197,94,0.6)'
            : lvl.percentile === 50 ? '#ef4444' : 'rgba(239,68,68,0.6)',
          lineWidth: lvl.percentile === 50 ? 2 : 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `${lvl.percentile}% hit`,
        });
      });
    }

    // Individual analog lines ONLY in 'top10' or 'all' mode (keeps 'bands' ultra-clean!)
    const seriesToMatch = new Map();
    if (pathViewMode !== 'bands') {
      const alpha = pathViewMode === 'top10' ? 0.62 : 0.12;
      const lineW = pathViewMode === 'top10' ? 1.5 : 1;

      for (const match of visibleMatches) {
        const brokeOnActive = activeSide === 'high' ? match.didTakeOutHigh : match.didTakeOutLow;
        const isBullLine = activeSide === 'high' ? brokeOnActive : !brokeOnActive;
        const color = isBullLine
          ? `rgba(34, 197, 94, ${alpha})`
          : `rgba(239, 68, 68, ${alpha})`;

        const ls = chart.addSeries(LineSeries, {
          color,
          lineWidth: lineW,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
          autoscaleInfoProvider: () => null,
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
    }

    const extremes = [];
    if (pathViewMode !== 'bands' && visibleMatches.length > 0) {
      const sorted = [...visibleMatches].sort((a, b) => a.endPct - b.endPct);
      const lowEx = sorted[0];
      const highEx = sorted[sorted.length - 1];
      if (highEx) {
        const sign = highEx.endPct >= 0 ? '+' : '';
        extremes.push({
          key: 'high-ex',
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
          endSec: closeSec,
          endPrice: lowEx.endPrice,
          text: `${sign}${lowEx.endPct.toFixed(1)}% ${lowEx.displayDate}`,
          color: lowEx.outcome === 'tookOut' ? '#4ade80' : '#f87171',
        });
      }
    }

    overlayRef.current = { candleSeries, extremeItems: extremes };

    const visibleFrom = Math.max(candleData[0].time, openSec - 6 * 3600);
    const visibleTo = closeSec + 2 * 3600;
    chart.timeScale().setVisibleRange({ from: visibleFrom, to: visibleTo });

    chart.subscribeCrosshairMove((param) => {
      if (pathViewMode === 'bands' || !param.point || !param.time || param.point.x < 0 || param.point.y < 0) {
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
        setHoveredMatch({ match: bestMatch, value: bestVal, pct: bestPct });
        setTooltipPos({ x: param.point.x, y: param.point.y });
      } else {
        setHoveredMatch(null);
      }
    });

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
  }, [analysis, candleData, visibleMatches, openSec, anchorSec, closeSec, outcomeSide, outcomeFilter, bandScope, targetSide, pathViewMode, fitVersion, recomputeOverlay]);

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
      {/* Top Bar: Legend + Clean Path Mode Switcher */}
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
          fontSize: '0.68rem',
          color: 'var(--text-secondary)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          {(() => {
            const p = analysis?.primary;
            const side = outcomeSide || (p?.mode === 'similarHighs' ? 'high' : 'low');
            const bd = p?.crossOutcomes?.[side];
            const tCount = bd?.tookOut?.count ?? p?.tookOut?.count ?? 0;
            const kCount = bd?.kept?.count ?? p?.kept?.count ?? 0;
            const tPct = bd?.tookOut?.pctOfMatches ?? p?.tookOut?.pctOfMatches ?? 0;
            const kPct = bd?.kept?.pctOfMatches ?? p?.kept?.pctOfMatches ?? 0;
            const dom = tPct >= kPct ? 'tookOut' : 'kept';
            const eff = outcomeFilter !== 'all' ? outcomeFilter : bandScope === 'likely' ? dom : 'all';
            const tookIsBull = side === 'high';
            const keptIsBull = side === 'low';
            const showTook = eff === 'all' || eff === 'tookOut';
            const showKept = eff === 'all' || eff === 'kept';
            const tookLabel = bd?.tookOutLabel || (side === 'high' ? 'Took out high' : 'Took out low');
            const keptLabel = bd?.keptLabel || (side === 'high' ? 'Kept high' : 'Kept low');
            return (
              <>
                {showTook && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: tookIsBull ? '#4ade80' : '#f87171', fontWeight: eff !== 'all' ? 700 : 500 }}>
                    <span style={{ width: 10, height: 3, background: tookIsBull ? '#22c55e' : '#ef4444', borderRadius: 1, display: 'inline-block' }} />
                    {eff === 'tookOut' && outcomeFilter === 'all' ? (tookIsBull ? 'Most likely bullish: ' : 'Most likely bearish: ') : ''}
                    {tookLabel} ({tCount} · {tPct.toFixed(0)}%)
                  </span>
                )}
                {showKept && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: keptIsBull ? '#4ade80' : '#f87171', fontWeight: eff !== 'all' ? 700 : 500 }}>
                    <span style={{ width: 10, height: 3, background: keptIsBull ? '#22c55e' : '#ef4444', borderRadius: 1, display: 'inline-block' }} />
                    {eff === 'kept' && outcomeFilter === 'all' ? (keptIsBull ? 'Most likely bullish: ' : 'Most likely bearish: ') : ''}
                    {keptLabel} ({kCount} · {kPct.toFixed(0)}%)
                  </span>
                )}
              </>
            );
          })()}
          {analysis?.primary?.keyLevel && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: '#f59e0b' }}>
              <span style={{ width: 10, height: 2, background: '#f59e0b', display: 'inline-block' }} />
              {analysis.primary.keyLevel.label} {formatPriceShort(analysis.primary.keyLevel.price)}
            </span>
          )}
        </div>

        {/* Clean view switcher + Likely/Both + Fit All Targets button */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          {outcomeFilter === 'all' && (
            <div style={{ display: 'inline-flex', background: '#0d0d12', border: '1px solid var(--border)', borderRadius: 5, overflow: 'hidden' }}>
              {[
                { id: 'likely', label: 'Likely' },
                { id: 'both', label: 'Both' },
              ].map((s) => {
                const active = bandScope === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setBandScope(s.id)}
                    title={s.id === 'likely' ? 'Plot only the highest-probability path' : 'Show both bullish and bearish bands'}
                    style={{
                      padding: '3px 8px',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.62rem',
                      fontWeight: active ? 700 : 500,
                      border: 'none',
                      cursor: 'pointer',
                      background: active ? '#f59e0b' : 'transparent',
                      color: active ? '#000' : 'var(--text-muted)',
                    }}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          )}
          <div style={{ display: 'inline-flex', background: '#0d0d12', border: '1px solid var(--border)', borderRadius: 5, overflow: 'hidden' }}>
            {[
              { id: 'bands', label: 'Simple' },
              { id: 'top10', label: 'Top 10' },
              { id: 'all', label: 'All' },
            ].map((m) => {
              const active = pathViewMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPathViewMode(m.id)}
                  style={{
                    padding: '3px 8px',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.62rem',
                    fontWeight: active ? 700 : 500,
                    border: 'none',
                    cursor: 'pointer',
                    background: active ? '#38bdf8' : 'transparent',
                    color: active ? '#000' : 'var(--text-muted)',
                  }}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setFitVersion((v) => v + 1)}
            title="Fit candles and all 25% / 50% / 75% targets into view"
            style={{
              padding: '3px 8px',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.62rem',
              fontWeight: 600,
              color: '#e5e7eb',
              background: '#12121a',
              border: '1px solid var(--border-bright)',
              borderRadius: 5,
              cursor: 'pointer',
            }}
          >
            Fit Targets
          </button>
          <span style={{ color: '#38bdf8', whiteSpace: 'nowrap' }}>
            {analysis?.targetSession?.date} · {markerSub}
          </span>
        </div>
      </div>

      {/* Main Chart Canvas + Crisp SVG Fan Band Overlay */}
      <div ref={wrapperRef} style={{ position: 'relative', width: '100%', height: 480 }}>
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

        {/* Resolution-independent SVG overlay for Percentile Fan Bands + Bold Median Lines */}
        {overlay.width > 0 && (overlay.bandShapes.length > 0 || overlay.highlightLine) && (
          <svg
            width={overlay.width}
            height={overlay.height}
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 2 }}
          >
            {overlay.bandShapes.map((shape) => (
              <g key={shape.key}>
                {shape.polyOuter && (
                  <polygon points={shape.polyOuter} fill={shape.fillOuter} />
                )}
                {shape.polyInner && (
                  <polygon points={shape.polyInner} fill={shape.fillInner} />
                )}
                <polyline
                  points={shape.medLine}
                  fill="none"
                  stroke={shape.stroke}
                  strokeWidth={pathViewMode === 'bands' ? 2.5 : 2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </g>
            ))}
            {overlay.highlightLine && (
              <polyline
                points={overlay.highlightLine.points}
                fill="none"
                stroke={overlay.highlightLine.color}
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
          </svg>
        )}

        {/* Vertical session markers with UTC + PKT */}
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
                fontSize: '0.62rem',
                fontWeight: 700,
                color: m.textColor,
                background: 'rgba(5,5,5,0.9)',
                border: `1px solid ${m.color}`,
                borderRadius: 4,
                padding: '2px 6px',
                lineHeight: 1.25,
              }}
            >
              <div>{m.text}</div>
              <div style={{ fontSize: '0.56rem', fontWeight: 500, opacity: 0.85 }}>{m.sub}</div>
            </div>
          </div>
        ))}

        {/* End-of-path badges (Median close in Fan mode, Extremes in Top 10 / All) */}
        {overlay.labels.map((lbl) => (
          <div
            key={lbl.key}
            style={{
              position: 'absolute',
              left: lbl.x,
              top: lbl.y - 10,
              pointerEvents: 'none',
              zIndex: 4,
              whiteSpace: 'nowrap',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.64rem',
              fontWeight: 700,
              color: lbl.color,
              background: 'rgba(5,5,5,0.92)',
              border: `1px solid ${lbl.color}77`,
              borderRadius: 4,
              padding: '2px 6px',
            }}
          >
            {lbl.text}
          </div>
        ))}

        {/* Simple plain-English hint in bottom-left */}
        {pathViewMode === 'bands' && (
          <div
            style={{
              position: 'absolute',
              left: 10,
              bottom: 34,
              pointerEvents: 'none',
              zIndex: 4,
              fontFamily: 'var(--font-mono)',
              fontSize: '0.6rem',
              color: 'var(--text-muted)',
              background: 'rgba(5,5,5,0.82)',
              border: '1px solid #1e1e24',
              borderRadius: 4,
              padding: '2px 7px',
            }}
          >
            Bold line = typical path · Shaded area = normal range · Drag price axis to scroll
          </div>
        )}

        {/* Hover tooltip for Top 10 / All modes */}
        {hoveredMatch && (
          <div
            style={{
              position: 'absolute',
              left: Math.min(tooltipPos.x + 14, Math.max(12, overlay.width - 220)),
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
              minWidth: 190,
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
              Final close: {hoveredMatch.match.endPct >= 0 ? '+' : ''}{hoveredMatch.match.endPct.toFixed(2)}% vs {formatUtcHour(activeHour)}
            </div>
          </div>
        )}
      </div>

      {/* Hourly Scrubber Dots (1..23 UTC with PKT companion) */}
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
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            fontFamily: 'var(--font-mono)',
            fontSize: '0.66rem',
            color: 'var(--text-muted)',
          }}
        >
          <span>COMPARE AT HOUR SCRUBBER (UTC / PKT)</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ color: isLiveMode ? '#4ade80' : '#fff', fontWeight: 600 }}>
              {formatUtcHourWithPkt(activeHour)} {isLiveMode ? '(Auto UTC)' : '(Manual)'}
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
                Auto UTC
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
                onClick={() => (isLiveDot ? onSnapLatest() : onSelectHour(h))}
                title={isLiveDot ? `Auto UTC (${formatUtcHourWithPkt(h)})` : `Compare at ${formatUtcHourWithPkt(h)} (Manual)`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 3,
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
                    fontSize: '0.56rem',
                    color: isActive ? '#38bdf8' : h % 4 === 0 ? '#9ca3af' : 'transparent',
                    fontWeight: isActive ? 700 : 400,
                    lineHeight: 1.1,
                  }}
                >
                  {h}h
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

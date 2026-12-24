'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { STEP_HOURS, WEEK_HOURS, formatHoursIn, formatPrice } from '@/analog/weekly';

const HISTORY_HOURS = 72;
const M = { top: 14, right: 64, bottom: 62 };
const HEIGHT = 520;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function weekLabel(ms) {
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export default function WeeklyChart({ analysis, prevWeek, visible, anchor, highlighted, boxIsManual, onBoxChange, onHoursChange }) {
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const dragRef = useRef(null);
  const [width, setWidth] = useState(900);
  const { target, snap, hours, box, side, latestHours, isPreviousWeek } = analysis;
  const narrow = width < 560;
  const history = narrow ? 24 : HISTORY_HOURS;

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  const bars = useMemo(() => {
    const before = prevWeek
      ? prevWeek.bars.filter((b) => b.hour >= WEEK_HOURS - history).map((b) => ({ ...b, hour: b.hour - WEEK_HOURS }))
      : [];
    return [...before, ...target.bars];
  }, [prevWeek, target, history]);

  // Each line is redrawn on this week's prices, starting from the weekly open or from the price at hour N
  const lines = useMemo(
    () =>
      visible.map((m) => {
        const pts =
          anchor === 'open'
            ? m.path.map((p) => [p.hour, target.open * (1 + p.pct / 100)])
            : m.path
                .filter((p) => p.hour >= hours)
                .map((p) => [p.hour, snap.now * ((1 + p.pct / 100) / (1 + m.snap.nowPct / 100))]);
        return { m, pts, end: pts[pts.length - 1][1] };
      }),
    [visible, anchor, hours, snap.now, target.open]
  );

  const boxLo = target.open * (1 + box.minPct / 100);
  const boxHi = target.open * (1 + box.maxPct / 100);
  let lo = boxLo;
  let hi = boxHi;
  for (const b of bars) {
    if (b.low < lo) lo = b.low;
    if (b.high > hi) hi = b.high;
  }
  for (const l of lines) for (const [, p] of l.pts) {
    if (p < lo) lo = p;
    if (p > hi) hi = p;
  }
  const pad = (hi - lo) * 0.04;
  lo -= pad;
  hi += pad;

  const plotW = width - M.right;
  const plotH = HEIGHT - M.top - M.bottom;
  const x = (h) => ((h + history) / (WEEK_HOURS + history)) * plotW;
  const y = (p) => M.top + ((hi - p) / (hi - lo)) * plotH;
  const hourAt = (px) => (px / plotW) * (WEEK_HOURS + history) - history;
  const pctAt = (py) => ((hi - ((py - M.top) / plotH) * (hi - lo)) / target.open - 1) * 100;

  const rawStep = (hi - lo) / 7;
  const mag = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= rawStep);
  const ticks = [];
  for (let t = Math.ceil(lo / step) * step; t < hi; t += step) ticks.push(t);

  const point = (e) => {
    const r = svgRef.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const startDrag = (mode, e) => {
    e.preventDefault();
    const [px, py] = point(e);
    svgRef.current.setPointerCapture(e.pointerId);
    dragRef.current = { mode, hour: hourAt(px), pct: pctAt(py), box };
  };
  const moveDrag = (e) => {
    const d = dragRef.current;
    if (!d) return;
    const [px, py] = point(e);
    const dh = Math.round(hourAt(px) - d.hour);
    const dp = pctAt(py) - d.pct;
    const b = { ...d.box };
    if (d.mode === 'move') {
      const shift = clamp(dh, -b.fromHour, hours - b.toHour);
      b.fromHour += shift;
      b.toHour += shift;
      b.minPct += dp;
      b.maxPct += dp;
    } else {
      if (d.mode.includes('l')) b.fromHour = clamp(b.fromHour + dh, 0, b.toHour - 2);
      if (d.mode.includes('r')) b.toHour = clamp(b.toHour + dh, b.fromHour + 2, hours);
      if (d.mode.includes('t')) b.maxPct = Math.max(b.minPct + 0.2, b.maxPct + dp);
      if (d.mode.includes('b')) b.minPct = Math.min(b.maxPct - 0.2, b.minPct + dp);
    }
    onBoxChange(b);
  };
  const endDrag = () => {
    dragRef.current = null;
  };

  const colorOf = (m) => (m.kept === (side === 'low') ? 'var(--bullish)' : 'var(--bearish)');
  const barW = Math.max(1, (plotW / (WEEK_HOURS + history)) * 0.62);
  const ends = [...lines].sort((a, b) => b.end - a.end);
  const extremes = ends.length > 1 ? [ends[0], ends[ends.length - 1]] : ends;
  const steps = Array.from({ length: WEEK_HOURS / STEP_HOURS - 1 }, (_, i) => (i + 1) * STEP_HOURS);
  const endBase = anchor === 'open' ? target.open : snap.now;
  const railY = HEIGHT - 34;
  const maxStep = isPreviousWeek ? WEEK_HOURS : latestHours;

  return (
    <div ref={wrapRef} className="wk-chart">
      <svg
        ref={svgRef}
        width={width}
        height={HEIGHT}
        role="group"
        aria-label={`This week's price with ${visible.length} similar past weeks`}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={0} x2={plotW} y1={y(t)} y2={y(t)} className="wk-grid" />
            <text x={plotW + 8} y={y(t) + 4} className="wk-axis">{formatPrice(t)}</text>
          </g>
        ))}
        {DAYS.map((d, i) => (
          <text key={d} x={x(i * 24 + 12)} y={HEIGHT - 6} textAnchor="middle" className="wk-axis">
            {narrow ? d[0] : `${d} ${new Date(target.startMs + i * 86400000).getUTCDate()}`}
          </text>
        ))}

        <line x1={x(0)} x2={x(0)} y1={M.top} y2={railY} stroke="var(--bullish)" />
        <line x1={x(WEEK_HOURS)} x2={x(WEEK_HOURS)} y1={M.top} y2={railY} stroke="var(--bearish)" />
        <line x1={x(hours)} x2={x(hours)} y1={M.top} y2={railY} stroke="var(--accent)" strokeWidth={2} />

        {lines.map(({ m, pts, end }) => {
          const on = highlighted === m.startMs;
          return (
            <g key={m.startMs} opacity={highlighted ? (on ? 1 : 0.12) : 0.5}>
              <polyline
                fill="none"
                stroke={colorOf(m)}
                strokeWidth={on ? 2.5 : 1.2}
                points={pts.map(([h, p]) => `${x(h).toFixed(1)},${y(p).toFixed(1)}`).join(' ')}
              />
              <circle cx={x(WEEK_HOURS)} cy={y(end)} r={3.5} fill={colorOf(m)} />
            </g>
          );
        })}

        {bars.map((b) => {
          const c = b.close >= b.open ? 'var(--text-primary)' : 'var(--text-muted)';
          const top = y(Math.max(b.open, b.close));
          return (
            <g key={b.hour} opacity={b.hour >= hours ? 0.55 : 1}>
              <line x1={x(b.hour + 0.5)} x2={x(b.hour + 0.5)} y1={y(b.high)} y2={y(b.low)} stroke={c} />
              <rect x={x(b.hour + 0.5) - barW / 2} y={top} width={barW} height={Math.max(1, y(Math.min(b.open, b.close)) - top)} fill={c} />
            </g>
          );
        })}

        {!highlighted && extremes.map(({ m, end }, i) => (
          <text key={m.startMs} x={x(WEEK_HOURS) - 9} y={y(end) + (i ? 15 : -7)} textAnchor="end" className="wk-end">
            <tspan fill={colorOf(m)} fontWeight="700">
              {end >= endBase ? '+' : ''}{((end / endBase - 1) * 100).toFixed(1)}%
            </tspan>{' '}
            {weekLabel(m.startMs)}
          </text>
        ))}

        <line x1={0} x2={plotW} y1={y(snap.now)} y2={y(snap.now)} stroke="var(--text-secondary)" strokeDasharray="2 4" />
        <rect x={plotW + 2} y={y(snap.now) - 10} width={M.right - 4} height={20} rx={4} fill="var(--accent)" />
        <text x={plotW + 8} y={y(snap.now) + 4} className="wk-axis" style={{ fill: '#07101f', fontWeight: 700 }}>{formatPrice(snap.now)}</text>

        {/* Search box: drag to move, corners to resize */}
        <g style={{ touchAction: 'none' }}>
          <rect
            x={x(box.fromHour)}
            y={y(boxHi)}
            width={Math.max(4, x(box.toHour) - x(box.fromHour))}
            height={Math.max(4, y(boxLo) - y(boxHi))}
            className="wk-box"
            strokeDasharray={boxIsManual ? undefined : '5 4'}
            onPointerDown={(e) => startDrag('move', e)}
          >
            <title>Drag to change which weeks match</title>
          </rect>
          {visible.map((m) => (
            <circle
              key={m.startMs}
              cx={x((side === 'low' ? m.snap.lowHour : m.snap.highHour) + 0.5)}
              cy={y(target.open * (1 + (side === 'low' ? m.snap.lowPct : m.snap.highPct) / 100))}
              r={highlighted === m.startMs ? 5 : 3}
              fill="var(--gold)"
              opacity={0.85}
              pointerEvents="none"
            />
          ))}
          {[['lt', box.fromHour, boxHi], ['rt', box.toHour, boxHi], ['lb', box.fromHour, boxLo], ['rb', box.toHour, boxLo]].map(([k, h, p]) => (
            <g key={k} onPointerDown={(e) => startDrag(k, e)} style={{ cursor: k === 'lt' || k === 'rb' ? 'nwse-resize' : 'nesw-resize' }}>
              <circle cx={x(h)} cy={y(p)} r={15} fill="transparent" />
              <circle cx={x(h)} cy={y(p)} r={5} fill="var(--text-primary)" stroke="var(--gold)" strokeWidth={2} />
            </g>
          ))}
        </g>

        <text x={x(0) + 6} y={M.top + 10} className="wk-end">Weekly open</text>
        <text x={x(WEEK_HOURS) - 6} y={M.top + 10} textAnchor="end" className="wk-end">Weekly close</text>

        <line x1={x(0)} x2={x(WEEK_HOURS)} y1={railY} y2={railY} stroke="var(--border-bright)" strokeWidth={2} />
        {steps.map((h) => {
          const off = h > maxStep;
          const label = `Compare at ${formatHoursIn(h)} into the week`;
          return (
            <g
              key={h}
              role="button"
              tabIndex={off ? -1 : 0}
              aria-label={label}
              aria-disabled={off}
              aria-pressed={h === hours}
              className="wk-step"
              onClick={() => !off && onHoursChange(h)}
              onKeyDown={(e) => {
                if (!off && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onHoursChange(h);
                }
              }}
              style={{ cursor: off ? 'default' : 'pointer', opacity: off ? 0.35 : 1 }}
            >
              <title>{off ? 'Not reached yet' : label}</title>
              <rect x={x(h) - 10} y={railY - 16} width={20} height={32} fill="transparent" />
              <circle cx={x(h)} cy={railY} r={h === hours ? 9 : 5} fill={h === hours ? 'var(--accent)' : 'var(--bg-chart)'} stroke={h === hours ? 'var(--accent)' : 'var(--text-muted)'} strokeWidth={1.5} />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

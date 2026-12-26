'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { formatHoursIn, formatPrice, reachLevels, sessionPath, usualPath } from '@/analog/outcomes';
import { formatUtcHour, weekTime } from '@/analog/time';

const M = { top: 26, right: 64, bottom: 66 };
const HEIGHT = 540;
/** Room after the close for the target labels on wide screens */
const LABELS = 118;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export default function OutcomeChart({ analysis, previous, scenarios, anchor, highlighted, editing, timeWindow, onBoxChange, onHoursChange }) {
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const dragRef = useRef(null);
  const [width, setWidth] = useState(900);
  const { period, target, snap, hours, box, side, latestHours, isPrevious } = analysis;
  const narrow = width < 560;
  const total = period.hours;
  const history = Math.round(total * (narrow ? 1 / 7 : 3 / 7));

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  const bars = useMemo(() => {
    const before = previous
      ? previous.bars.filter((b) => b.hour >= total - history).map((b) => ({ ...b, hour: b.hour - total }))
      : [];
    return [...before, ...target.bars];
  }, [previous, target, history, total]);

  const paths = useMemo(() => scenarios.map((s) => ({ ...s, path: usualPath(s.group, analysis, anchor) })), [scenarios, analysis, anchor]);
  // Targets and timing only make sense for one scenario at a time
  const only = scenarios.length === 1 ? scenarios[0] : null;
  const levels = useMemo(() => (only ? reachLevels(only.group, analysis, only.up, anchor) : []), [only, analysis, anchor]);
  const oneDay = useMemo(() => {
    if (!highlighted) return null;
    return sessionPath(highlighted.session, period)
      .filter((p) => anchor === 'open' || p.hour >= hours)
      .map((p) => [p.hour, anchor === 'open' ? target.open * (1 + p.pct / 100) : (snap.now * (1 + p.pct / 100)) / (1 + highlighted.snap.nowPct / 100)]);
  }, [highlighted, period, anchor, hours, target.open, snap.now]);

  const boxLo = target.open * (1 + box.minPct / 100);
  const boxHi = target.open * (1 + box.maxPct / 100);
  const shown = [
    snap.now,
    ...bars.flatMap((b) => [b.low, b.high]),
    ...paths.flatMap((s) => s.path.flatMap((p) => p.outer)),
    ...levels.map((l) => l.price),
    ...(timeWindow ? [timeWindow.low, timeWindow.high] : []),
    ...(oneDay ?? []).map(([, p]) => p),
    ...(editing ? [boxLo, boxHi] : []),
  ];
  let lo = Math.min(...shown);
  let hi = Math.max(...shown);
  // Leave room for the label above or below the time window box
  if (timeWindow && only) {
    const room = (hi - lo) * 0.1;
    if (only.up) hi = Math.max(hi, timeWindow.high + room);
    else lo = Math.min(lo, timeWindow.low - room);
  }
  const pad = (hi - lo) * 0.04;
  lo -= pad;
  hi += pad;

  const gutter = narrow ? 0 : LABELS;
  const axisX = width - M.right;
  const plotW = axisX - gutter;
  const plotH = HEIGHT - M.top - M.bottom;
  const x = (h) => ((h + history) / (total + history)) * plotW;
  const y = (p) => M.top + ((hi - p) / (hi - lo)) * plotH;
  const hourAt = (px) => (px / plotW) * (total + history) - history;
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
    const dh = Math.round((hourAt(px) - d.hour) / period.barHours) * period.barHours;
    const minSpan = period.barHours * 2;
    const dp = pctAt(py) - d.pct;
    const b = { ...d.box };
    if (d.mode === 'move') {
      const shift = clamp(dh, -b.fromHour, hours - b.toHour);
      b.fromHour += shift;
      b.toHour += shift;
      b.minPct += dp;
      b.maxPct += dp;
    } else {
      if (d.mode.includes('l')) b.fromHour = clamp(b.fromHour + dh, 0, b.toHour - minSpan);
      if (d.mode.includes('r')) b.toHour = clamp(b.toHour + dh, b.fromHour + minSpan, hours);
      if (d.mode.includes('t')) b.maxPct = Math.max(b.minPct + 0.1, b.maxPct + dp);
      if (d.mode.includes('b')) b.minPct = Math.min(b.maxPct - 0.1, b.minPct + dp);
    }
    onBoxChange(b);
  };
  const endDrag = () => {
    dragRef.current = null;
  };

  const barW = Math.max(1, (plotW / (total + history)) * period.barHours * 0.62);
  const half = period.barHours / 2;
  const title = period.id === 'day' ? 'Daily' : 'Weekly';
  const steps = Array.from({ length: total / period.stepHours }, (_, i) => (i + 1) * period.stepHours);
  const axis =
    period.id === 'week'
      ? DAYS.map((d, i) => ({
          hour: i * 24 + 12,
          text: narrow ? d[0] : `${d} ${new Date(target.startMs + i * 86400000).getUTCDate()}`,
        }))
      : (narrow ? [4, 8, 12, 16, 20, 24] : steps).map((h) => ({ hour: h, text: narrow ? `${h}h` : String(h) }));
  const railY = HEIGHT - 34;
  // The last dot is the close, when there is nothing left to compare
  const maxStep = isPrevious ? total - period.stepHours : latestHours;
  const pickHour = (e) => {
    const h = clamp(Math.round(hourAt(point(e)[0]) / period.stepHours) * period.stepHours, period.stepHours, total);
    if (h <= maxStep && h !== hours) onHoursChange(h);
  };
  const line = (pts) => pts.map(([h, p]) => `${x(h).toFixed(1)},${y(p).toFixed(1)}`).join(' ');
  const band = (path, key) => line([...path.map((p) => [p.hour, p[key][1]]), ...[...path].reverse().map((p) => [p.hour, p[key][0]])]);
  const labelYs = [];
  for (const l of [...levels].sort((a, b) => b.price - a.price)) {
    const last = labelYs.length ? labelYs[labelYs.length - 1].y : -Infinity;
    labelYs.push({ ...l, y: Math.max(y(l.price) + 4, last + 17) });
  }
  const levelsFrom = x(anchor === 'open' ? 0 : hours);
  // The time window box, with its two label lines kept inside the plot
  const win = timeWindow && only && {
    x: x(timeWindow.fromHour),
    w: x(timeWindow.toHour) - x(timeWindow.fromHour),
    y: y(timeWindow.high),
    h: Math.max(8, y(timeWindow.low) - y(timeWindow.high)),
    clock: period.id === 'day' ? `${formatUtcHour(timeWindow.fromHour)}–${formatUtcHour(timeWindow.toHour % 24)} UTC` : `${weekTime(timeWindow.fromHour)} – ${weekTime(timeWindow.toHour)}`,
  };
  const winLabelX = win && clamp(win.x + win.w / 2, x(0) + 84, x(total) - 84);
  const winLabelY = win && (only.up ? Math.max(M.top + 14, win.y - 25) : Math.min(railY - 32, win.y + win.h + 19));
  const extremeHour = (side === 'low' ? snap.lowHour : snap.highHour) + half;
  const extremeY = y(side === 'low' ? snap.low : snap.high);

  return (
    <div ref={wrapRef} className="wk-chart">
      <svg
        ref={svgRef}
        width={width}
        height={HEIGHT}
        role="group"
        aria-label={`This ${period.noun}'s price and what similar past ${period.noun}s usually did next`}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={0} x2={axisX} y1={y(t)} y2={y(t)} className="wk-grid" />
            <text x={axisX + 8} y={y(t) + 4} className="wk-axis">{formatPrice(t)}</text>
          </g>
        ))}
        {axis.map(({ hour, text }) => (
          <text key={hour} x={x(hour)} y={HEIGHT - 6} textAnchor="middle" className="wk-axis">{text}</text>
        ))}

        <line x1={x(0)} x2={x(0)} y1={M.top} y2={railY} stroke="var(--bullish)" />
        <line x1={x(total)} x2={x(total)} y1={M.top} y2={railY} stroke="var(--bearish)" />
        <line x1={x(hours)} x2={x(hours)} y1={M.top} y2={railY} stroke="var(--accent)" strokeWidth={2} />

        {paths.map((s) => (
          <g key={s.id} fill={s.color} pointerEvents="none">
            {only && <polygon points={band(s.path, 'outer')} opacity={0.16} />}
            <polygon points={band(s.path, 'inner')} opacity={0.24} />
          </g>
        ))}

        {bars.map((b) => {
          const c = b.close >= b.open ? 'var(--text-primary)' : 'var(--text-muted)';
          const top = y(Math.max(b.open, b.close));
          return (
            <g key={b.hour} opacity={b.hour >= hours ? 0.55 : 1}>
              <line x1={x(b.hour + half)} x2={x(b.hour + half)} y1={y(b.high)} y2={y(b.low)} stroke={c} />
              <rect x={x(b.hour + half) - barW / 2} y={top} width={barW} height={Math.max(1, y(Math.min(b.open, b.close)) - top)} fill={c} />
            </g>
          );
        })}

        {paths.map((s) => (
          <polyline key={s.id} fill="none" stroke={s.color} strokeWidth={2.5} strokeLinejoin="round" points={line(s.path.map((p) => [p.hour, p.mid]))} />
        ))}
        {oneDay && <polyline fill="none" stroke="var(--text-primary)" strokeWidth={1.5} strokeDasharray="5 3" points={line(oneDay)} />}

        {labelYs.map((l) => (
          <g key={l.share}>
            <line x1={levelsFrom} x2={x(total)} y1={y(l.price)} y2={y(l.price)} className="wk-target" />
            <text x={narrow ? x(total) - 5 : x(total) + 8} y={narrow ? l.y - 9 : l.y} textAnchor={narrow ? 'end' : 'start'} className="wk-end">
              <tspan className="wk-target-share">{l.share}%</tspan> {formatPrice(l.price)}{l.hit ? ' hit' : ''}
            </text>
          </g>
        ))}

        {!editing && (
          <g pointerEvents="none">
            <circle cx={x(extremeHour)} cy={extremeY} r={5} fill="none" stroke="var(--gold)" strokeWidth={2} />
            <text x={x(extremeHour)} y={extremeY + (side === 'low' ? 21 : -12)} textAnchor="middle" className="wk-end">{title} {side}</text>
          </g>
        )}

        <line x1={0} x2={axisX} y1={y(snap.now)} y2={y(snap.now)} stroke="var(--text-secondary)" strokeDasharray="2 4" />
        <rect x={axisX + 2} y={y(snap.now) - 10} width={M.right - 4} height={20} rx={4} fill="var(--accent)" />
        <text x={axisX + 8} y={y(snap.now) + 4} className="wk-axis" style={{ fill: 'var(--bg-primary)', fontWeight: 700 }}>{formatPrice(snap.now)}</text>

        {/* Search box: drag to move, corners to resize */}
        {editing && <g style={{ touchAction: 'none' }}>
          <rect
            x={x(box.fromHour)}
            y={y(boxHi)}
            width={Math.max(4, x(box.toHour) - x(box.fromHour))}
            height={Math.max(4, y(boxLo) - y(boxHi))}
            className="wk-box"
            onPointerDown={(e) => startDrag('move', e)}
          >
            <title>{`Drag to change which ${period.noun}s match`}</title>
          </rect>
          {scenarios.flatMap((s) => s.group).map((m) => (
            <circle
              key={m.startMs}
              cx={x((side === 'low' ? m.snap.lowHour : m.snap.highHour) + half)}
              cy={y(target.open * (1 + (side === 'low' ? m.snap.lowPct : m.snap.highPct) / 100))}
              r={highlighted === m ? 5 : 3}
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
        </g>}

        <text x={x(0) + 6} y={16} className="wk-end">{title} open</text>
        <text x={x(total) - 6} y={16} textAnchor="end" className="wk-end">{title} close</text>

        {win && (
          <g pointerEvents="none">
            <rect x={win.x} y={win.y} width={win.w} height={win.h} rx={3} className="wk-window" />
            <text x={winLabelX} y={winLabelY} textAnchor="middle" className="wk-end">
              <tspan className="wk-target-share">{timeWindow.share.toFixed(0)}%</tspan> made the {only.up ? 'high' : 'low'} here
              <tspan x={winLabelX} dy={17}>{win.clock}</tspan>
            </text>
          </g>
        )}

        <line x1={x(0)} x2={x(total)} y1={railY} y2={railY} stroke="var(--border-bright)" strokeWidth={2} />
        {steps.map((h) => {
          const off = h > maxStep;
          const label = `Compare at ${formatHoursIn(h)} into the ${period.noun}`;
          return (
            <g
              key={h}
              role="button"
              tabIndex={off ? -1 : 0}
              aria-label={label}
              aria-disabled={off}
              aria-pressed={h === hours}
              className="wk-step"
              onKeyDown={(e) => {
                if (!off && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  onHoursChange(h);
                }
              }}
              style={{ opacity: off ? 0.35 : 1 }}
            >
              <title>{off ? 'Not reached yet' : label}</title>
              <circle cx={x(h)} cy={railY} r={h === hours ? 8 : Math.min(5, (x(period.stepHours) - x(0)) * 0.3)} fill={h === hours ? 'var(--accent)' : 'var(--bg-chart)'} stroke={h === hours ? 'var(--accent)' : 'var(--text-muted)'} strokeWidth={1.5} />
            </g>
          );
        })}
        {/* One wide target: tap near a dot or slide along the row */}
        <rect
          x={x(0)}
          y={railY - 17}
          width={x(total) - x(0) + 10}
          height={48}
          fill="transparent"
          className="wk-rail"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            pickHour(e);
          }}
          onPointerMove={(e) => e.buttons > 0 && pickHour(e)}
        />
        {period.id === 'day' && !narrow && <text x={x(0) - 8} y={HEIGHT - 6} textAnchor="end" className="wk-axis">Hour (UTC)</text>}
      </svg>
    </div>
  );
}

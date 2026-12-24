'use client';

import { useEffect, useRef, useState } from 'react';
import { HOUR_MS } from '@/flow/flow';

const M = { left: 2, right: 92, top: 26, gap: 40, bottom: 26 };
const PERPS = { key: 'perpCvd', cls: 'main', label: 'Perps' };
const BINANCE_SPOT = { key: 'binanceSpotCvd', cls: 'spot', label: 'Binance spot' };
const COINBASE_SPOT = { key: 'coinbaseCvd', cls: 'coinbase', label: 'Coinbase spot' };
const PANELS = [
  { id: 'price', title: 'Price', h: 240, lines: [{ key: 'price', cls: 'main' }] },
  { id: 'binance', title: 'Binance CVD, perps and spot', h: 180, lines: [PERPS, BINANCE_SPOT], zero: true },
  { id: 'spot', title: 'Spot CVD, Binance and Coinbase', h: 180, lines: [BINANCE_SPOT, COINBASE_SPOT], zero: true },
  { id: 'oi', title: 'Open interest', h: 140, lines: [{ key: 'oi', cls: 'main' }] },
];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const fmtAmount = (n) => {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}K` : a >= 100 ? a.toFixed(0) : a.toFixed(1);
  return `${n < 0 ? '-' : ''}${s}`;
};
export const fmtSigned = (n) => `${n > 0 ? '+' : ''}${fmtAmount(n)}`;
export const fmtFlowPrice = (n) => n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 0 : 2 });
export const fmtTime = (ms) => new Date(ms).toISOString().slice(11, 16);
export const fmtDay = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const fmtPkt = (ms) => fmtTime(ms + 5 * HOUR_MS);

/** Splits a line where data is missing instead of drawing across the gap */
function segments(points, key) {
  const out = [];
  let cur = [];
  points.forEach((p, i) => {
    if (p[key] === null) {
      if (cur.length) out.push(cur);
      cur = [];
    } else cur.push([i, p[key]]);
  });
  if (cur.length) out.push(cur);
  return out;
}

export default function FlowChart({ points, highlight, onHighlight }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(900);
  const [hover, setHover] = useState(null);
  const [drag, setDrag] = useState(null);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(300, Math.round(e.contentRect.width))));
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  const formats = { price: fmtFlowPrice, oi: fmtAmount };
  const panels = PANELS.map((p) => ({ ...p, fmt: formats[p.id] ?? fmtSigned }));
  let top = M.top;
  for (const p of panels) {
    p.top = top;
    top += p.h + M.gap;
    let lo = Infinity;
    let hi = -Infinity;
    for (const l of p.lines) for (const pt of points) {
      const v = pt[l.key];
      if (v === null) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    p.empty = lo > hi;
    if (p.zero && !p.empty) {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    const pad = (hi - lo || Math.abs(hi) * 0.01 || 1) * 0.06;
    p.lo = lo - pad;
    p.hi = hi + pad;
    p.y = (v) => p.top + ((p.hi - v) / (p.hi - p.lo)) * p.h;
  }
  const height = top - M.gap + M.bottom;
  const plotW = width - M.right - M.left;
  const n = points.length;
  const x = (i) => M.left + (n > 1 ? (i / (n - 1)) * plotW : 0);
  const indexAt = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    return clamp(Math.round(((e.clientX - r.left - M.left) / plotW) * (n - 1)), 0, n - 1);
  };

  const shown = drag && drag[0] !== drag[1] ? [Math.min(...drag), Math.max(...drag)] : highlight;
  // Without a highlight the whole line is bright
  const [a, b] = shown ?? [0, n - 1];
  const line = (seg, y) => seg.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const spanHours = n > 1 ? (points[n - 1].time - points[0].time) / HOUR_MS : 0;
  const every = (spanHours > 30 ? 12 : 3) * (width < 560 ? 2 : 1);
  const ticks = points
    .map((p, i) => [p.time, i])
    .filter(([t]) => t % (every * HOUR_MS) === 0);
  const hp = hover !== null ? points[hover] : null;

  return (
    <div ref={wrapRef} className="flow-chart">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="Price, cumulative volume delta and open interest over time."
        style={{ touchAction: 'pan-y' }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const i = indexAt(e);
          setDrag([i, i]);
        }}
        onPointerMove={(e) => {
          const i = indexAt(e);
          setHover(i);
          setDrag((d) => (d ? [d[0], i] : d));
        }}
        onPointerUp={() => {
          if (drag) onHighlight(Math.abs(drag[1] - drag[0]) >= 2 ? [Math.min(...drag), Math.max(...drag)] : null);
          setDrag(null);
        }}
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <clipPath id="flow-window">
            <rect x={x(a)} y={0} width={Math.max(1, x(b) - x(a))} height={height} />
          </clipPath>
        </defs>

        {panels.map((p) => (
          <g key={p.id}>
            <text x={M.left} y={p.top - 11} className="flow-title">{p.title}</text>
            {shown && <rect x={x(a)} y={p.top} width={Math.max(1, x(b) - x(a))} height={p.h} className="flow-window" />}
            {p.empty ? (
              <text x={M.left + plotW / 2} y={p.top + p.h / 2} textAnchor="middle" className="wk-axis">No data yet</text>
            ) : (
              <>
                {p.zero && <line x1={M.left} x2={M.left + plotW} y1={p.y(0)} y2={p.y(0)} className="flow-zero" />}
                {p.lines.map((l) =>
                  segments(points, l.key).map((seg) => (
                    <g key={`${l.key}${seg[0][0]}`} className={`flow-line ${l.cls}`}>
                      <polyline points={line(seg, p.y)} className="dim" />
                      <polyline points={line(seg, p.y)} className="lit" clipPath="url(#flow-window)" />
                    </g>
                  ))
                )}
                {(() => {
                  // Latest value of each line, pushed apart where they would overlap
                  const labels = p.lines
                    .map((l) => {
                      let v = null;
                      for (const pt of points) if (pt[l.key] !== null) v = pt[l.key];
                      return v === null ? null : { l, v, y: p.y(v) };
                    })
                    .filter(Boolean)
                    .sort((m, o) => m.y - o.y);
                  for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 27);
                  const over = labels.length ? labels[labels.length - 1].y - (p.top + p.h) : 0;
                  if (over > 0 && labels.length > 1) for (const l of labels) l.y -= over;
                  return labels.map(({ l, v, y }) => (
                    <text key={l.key} x={M.left + plotW + 8} y={y + 4} className={`flow-end ${l.cls}`}>
                      {l.label && <tspan x={M.left + plotW + 8} dy={-6}>{l.label}</tspan>}
                      <tspan x={M.left + plotW + 8} dy={l.label ? 13 : 0} className="num">{p.fmt(v)}</tspan>
                    </text>
                  ));
                })()}
                {hp && p.lines.map((l) => hp[l.key] !== null && (
                  <circle key={l.key} cx={x(hover)} cy={p.y(hp[l.key])} r={3.5} className={`flow-dot ${l.cls}`} />
                ))}
              </>
            )}
          </g>
        ))}
        {hp && <line x1={x(hover)} x2={x(hover)} y1={M.top} y2={height - M.bottom} className="flow-cross" />}
        {ticks.map(([t, i]) => (
          <text key={t} x={clamp(x(i), 16, width - 16)} y={height - 6} textAnchor="middle" className="wk-axis">{spanHours > 30 && t % (24 * HOUR_MS) === 0 ? fmtDay(t) : fmtTime(t)}</text>
        ))}
      </svg>
      {hp && !drag && (
        <div className="flow-tip" style={x(hover) > width / 2 ? { right: width - x(hover) + 12 } : { left: x(hover) + 12 }}>
          <strong>{spanHours > 30 ? `${fmtDay(hp.time)}, ` : ''}{fmtTime(hp.time)} UTC / {fmtPkt(hp.time)} PKT</strong>
          {hp.price !== null && <span>Price <b>{fmtFlowPrice(hp.price)}</b></span>}
          {hp.perpCvd !== null && <span>Perps CVD <b>{fmtSigned(hp.perpCvd)}</b></span>}
          {hp.binanceSpotCvd !== null && <span>Binance spot CVD <b>{fmtSigned(hp.binanceSpotCvd)}</b></span>}
          {hp.coinbaseCvd !== null && <span>Coinbase spot CVD <b>{fmtSigned(hp.coinbaseCvd)}</b></span>}
          {hp.oi !== null && <span>Open interest <b>{fmtAmount(hp.oi)}</b></span>}
        </div>
      )}
    </div>
  );
}

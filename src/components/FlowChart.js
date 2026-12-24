'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { HOUR_MS } from '@/flow/flow';

const M = { left: 2, right: 92, top: 26, gap: 40, bottom: 26 };
const PERPS = { key: 'perpCvd', cls: 'main', label: 'Perps' };
const BINANCE_SPOT = { key: 'binanceSpotCvd', cls: 'spot', label: 'Binance spot' };
const COINBASE_SPOT = { key: 'coinbaseCvd', cls: 'coinbase', label: 'Coinbase spot' };
const PANELS = [
  { id: 'price', title: 'Price', h: 240, lines: [{ key: 'price', cls: 'main' }] },
  { id: 'binance', title: 'Binance CVD, perps and spot', h: 180, lines: [PERPS, BINANCE_SPOT], zero: true },
  { id: 'oi', title: 'Binance open interest', h: 140, lines: [{ key: 'oi', cls: 'main' }] },
  { id: 'spot', title: 'Spot CVD, Binance and Coinbase', h: 180, lines: [BINANCE_SPOT, COINBASE_SPOT], zero: true },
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

const NARROW = 560;
const FORMATS = { price: fmtFlowPrice, oi: fmtAmount };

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

/** Scales every pane for the current data and width */
function layout(points, width) {
  let top = M.top;
  const panels = PANELS.map((panel) => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const l of panel.lines) for (const pt of points) {
      const v = pt[l.key];
      if (v === null) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const empty = lo > hi;
    if (panel.zero && !empty) {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    const pad = (hi - lo || Math.abs(hi) * 0.01 || 1) * 0.06;
    const from = lo - pad;
    const to = hi + pad;
    const paneTop = top;
    top += panel.h + M.gap;
    return { ...panel, empty, top: paneTop, y: (v) => paneTop + ((to - v) / (to - from)) * panel.h };
  });
  const plotW = width - M.right - M.left;
  const n = points.length;
  return { panels, plotW, height: top - M.gap + M.bottom, x: (i) => M.left + (n > 1 ? (i / (n - 1)) * plotW : 0) };
}

/** Latest value of each line, pushed apart where they would overlap */
function endLabels(panel, points) {
  const labels = panel.lines
    .map((l) => {
      const p = points.findLast((pt) => pt[l.key] !== null);
      return p ? { l, v: p[l.key], y: panel.y(p[l.key]) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) labels[i].y = Math.max(labels[i].y, labels[i - 1].y + 27);
  const over = labels.length > 1 ? labels[labels.length - 1].y - (panel.top + panel.h) : 0;
  return over > 0 ? labels.map((l) => ({ ...l, y: l.y - over })) : labels;
}

/** Everything that does not follow the pointer. Kept apart so moving over 2,900 candles stays smooth. */
const Plot = memo(function Plot({ points, width, box, from, to }) {
  const { panels, plotW, height, x } = box;
  const n = points.length;
  const highlighted = from !== null;
  const a = highlighted ? from : 0;
  const b = highlighted ? to : n - 1;
  const clip = { x: x(a), width: Math.max(1, x(b) - x(a)) };
  const spanHours = n > 1 ? (points[n - 1].time - points[0].time) / HOUR_MS : 0;
  const every = (spanHours > 30 ? 6 : 3) * (width < NARROW ? 2 : 1);
  return (
    <>
      <defs>
        <clipPath id="flow-window">
          <rect {...clip} y={0} height={height} />
        </clipPath>
      </defs>
      {panels.map((p) => (
        <g key={p.id}>
          <text x={M.left} y={p.top - 11} className="flow-title">{p.title}</text>
          {highlighted && <rect {...clip} y={p.top} height={p.h} className="flow-window" />}
          {p.empty ? (
            <text x={M.left + plotW / 2} y={p.top + p.h / 2} textAnchor="middle" className="wk-axis">No data yet</text>
          ) : (
            <>
              {p.zero && <line x1={M.left} x2={M.left + plotW} y1={p.y(0)} y2={p.y(0)} className="flow-zero" />}
              {p.lines.map((l) =>
                segments(points, l.key).map((seg) => {
                  const path = seg.map(([i, v]) => `${x(i).toFixed(1)},${p.y(v).toFixed(1)}`).join(' ');
                  return (
                    <g key={`${l.key}${seg[0][0]}`} className={`flow-line ${l.cls}`}>
                      {highlighted && <polyline points={path} className="dim" />}
                      <polyline points={path} className="lit" clipPath={highlighted ? 'url(#flow-window)' : undefined} />
                    </g>
                  );
                })
              )}
              {endLabels(p, points).map(({ l, v, y }) => (
                <text key={l.key} x={M.left + plotW + 8} y={y + 4} className={`flow-end ${l.cls}`}>
                  {l.label && <tspan x={M.left + plotW + 8} dy={-6}>{l.label}</tspan>}
                  <tspan x={M.left + plotW + 8} dy={l.label ? 13 : 0} className="num">{(FORMATS[p.id] ?? fmtSigned)(v)}</tspan>
                </text>
              ))}
            </>
          )}
        </g>
      ))}
      {points.map((p, i) => {
        if (p.time % (every * HOUR_MS) !== 0) return null;
        const midnight = p.time % (24 * HOUR_MS) === 0;
        return (
          <g key={p.time}>
            {midnight && i > 0 && <line x1={x(i)} x2={x(i)} y1={M.top} y2={height - M.bottom} className="flow-midnight" />}
            <text x={clamp(x(i), 20, width - 20)} y={height - 6} textAnchor="middle" className={midnight ? 'wk-axis flow-day' : 'wk-axis'}>
              {midnight ? fmtDay(p.time) : fmtTime(p.time)}
            </text>
          </g>
        );
      })}
    </>
  );
});

function Values({ point }) {
  const rows = [
    ['Price', point.price, fmtFlowPrice],
    ['Perps CVD', point.perpCvd, fmtSigned],
    ['Binance spot', point.binanceSpotCvd, fmtSigned],
    ['Coinbase spot', point.coinbaseCvd, fmtSigned],
    ['Open interest', point.oi, fmtAmount],
  ];
  return (
    <>
      <strong>{fmtDay(point.time)}, {fmtTime(point.time)} UTC ({fmtPkt(point.time)} PKT)</strong>
      {rows.map(([label, value, format]) => (
        <span key={label}>{label} <b>{value === null ? '--' : format(value)}</b></span>
      ))}
    </>
  );
}

export default function FlowChart({ points, highlight, onHighlight }) {
  const wrapRef = useRef(null);
  const [width, setWidth] = useState(null);
  const [hover, setHover] = useState(null);
  const [drag, setDrag] = useState(null);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  const box = useMemo(() => (width ? layout(points, width) : null), [points, width]);
  if (!box) return <div ref={wrapRef} className="flow-chart" />;

  const { panels, plotW, height, x } = box;
  const n = points.length;
  const narrow = width < NARROW;
  const indexAt = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    return clamp(Math.round(((e.clientX - r.left - M.left) / plotW) * (n - 1)), 0, n - 1);
  };
  const shown = drag && drag[0] !== drag[1] ? [Math.min(...drag), Math.max(...drag)] : highlight;
  const at = hover !== null && hover < n ? hover : null;
  const hp = at !== null ? points[at] : null;

  return (
    <div ref={wrapRef} className="flow-chart">
      {/* On a phone a popup would hide the chart, so the values sit above it. Without a tap they show the latest. */}
      {narrow && n > 0 && (
        <div className="flow-values">
          <Values point={hp ?? points[n - 1]} />
        </div>
      )}
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="Price, cumulative volume delta and open interest, yesterday and today."
        style={{ touchAction: 'pan-y' }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const i = indexAt(e);
          setDrag([i, i]);
          setHover(i);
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
        // The page is being scrolled by touch, so this was not a drag
        onPointerCancel={() => {
          setDrag(null);
          setHover(null);
        }}
        // After a tap the values stay on screen; with a mouse they go when it leaves
        onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
      >
        <Plot points={points} width={width} box={box} from={shown ? shown[0] : null} to={shown ? shown[1] : null} />
        {hp && (
          <g pointerEvents="none">
            <line x1={x(at)} x2={x(at)} y1={M.top} y2={height - M.bottom} className="flow-cross" />
            {panels.map((p) => p.lines.map((l) => hp[l.key] !== null && !p.empty && (
              <circle key={p.id + l.key} cx={x(at)} cy={p.y(hp[l.key])} r={3.5} className={`flow-dot ${l.cls}`} />
            )))}
          </g>
        )}
      </svg>
      {!narrow && hp && (
        <div className="flow-tip" style={x(at) > width / 2 ? { right: width - x(at) + 12 } : { left: x(at) + 12 }}>
          <Values point={hp} />
        </div>
      )}
    </div>
  );
}

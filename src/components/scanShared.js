'use client';

import { useCallback, useEffect, useState } from 'react';


/** Exchange name to show, and its TradingView prefix */
export const EXCHANGES = {
  binance: ['Binance', 'BINANCE'],
  okx: ['OKX', 'OKX'],
  gate: ['Gate', 'GATE'],
  kucoin: ['KuCoin', 'KUCOIN'],
  bitget: ['Bitget', 'BITGET'],
  gatePerp: ['Gate perp', 'GATE'],
  bitgetPerp: ['Bitget perp', 'BITGET'],
  whitebit: ['WhiteBIT', 'WHITEBIT'],
};

export function fmtPrice(n) {
  if (n >= 10000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return Number(n.toPrecision(5)).toLocaleString('en-US', { maximumFractionDigits: 12 });
}

export function fmtVolume(n) {
  return `$${n.toLocaleString('en-US', { notation: 'compact', maximumSignificantDigits: 2 })}`;
}

export function fmtAgo(ms) {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return `${h}h ${min % 60 ? `${min % 60}m ` : ''}ago`;
}

export function Choice({ label, options, value, onChange }) {
  return (
    <div className="scan-choice" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="wk-toggle">
        {options.map(([v, text]) => (
          <button key={v} type="button" className={`analog-btn-toggle${v === value ? ' active' : ''}`} aria-pressed={v === value} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Loads a scan and refreshes it while the page is visible */
export function useScan(url, refreshMs = 60000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch(url);
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'The scan failed.');
      setData(json);
      setError(null);
    } catch (err) {
      setError(err?.message || 'The scan failed.');
    }
    setNow(Date.now());
  }, [url]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const id = setInterval(() => document.visibilityState === 'visible' && void load(), refreshMs);
    const onShow = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [load, refreshMs]);

  return { data, error, now, load };
}

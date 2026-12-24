'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadAnalogDataset, refreshLatestCandles } from '@/analog/dataLoader';
import {
  DEFAULT_WEEKLY_OPTIONS,
  formatHoursIn,
  formatPrice,
  groupCandlesIntoWeeks,
  groupStats,
  runWeeklyAnalysis,
  runWeeklyTrackRecord,
  weeklyRead,
} from '@/analog/weekly';
import SiteHeader from '@/components/SiteHeader';
import WeeklyChart from '@/components/WeeklyChart';
import { IconAlertTriangle, IconRefresh } from '@/components/Icons';

const SYMBOLS = [['BTCUSDT', 'Bitcoin'], ['ETHUSDT', 'Ethereum'], ['SOLUSDT', 'Solana']];
const fmtPct = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
const fmtWeek = (ms) =>
  new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function Toggle({ label, options, value, onChange }) {
  return (
    <div className="wk-toggle" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" className={`analog-btn-toggle${v === value ? ' active' : ''}`} aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export default function WeeklyPredictor() {
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [dataset, setDataset] = useState(null);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState('Loading price history...');
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [opts, setOpts] = useState(DEFAULT_WEEKLY_OPTIONS);
  const [outcome, setOutcome] = useState('all');
  const [anchor, setAnchor] = useState('now');
  const [highlighted, setHighlighted] = useState(null);
  const [record, setRecord] = useState(null);
  const [checking, setChecking] = useState(false);
  const [copied, setCopied] = useState(false);
  const datasetRef = useRef(null);

  useEffect(() => {
    datasetRef.current = dataset;
  }, [dataset]);

  useEffect(() => {
    const ctrl = new AbortController();
    loadAnalogDataset('binance', symbol, {
      signal: ctrl.signal,
      onProgress: (p) => !ctrl.signal.aborted && setMessage(p.message),
    })
      .then((d) => !ctrl.signal.aborted && setDataset(d))
      .catch((e) => !ctrl.signal.aborted && setError(e?.message || 'Could not load price history.'));
    return () => ctrl.abort();
  }, [symbol, attempt]);

  const refresh = useCallback(async () => {
    const current = datasetRef.current;
    if (!current) return;
    setRefreshing(true);
    try {
      const next = await refreshLatestCandles(current);
      // Ignore the result if the coin was switched while waiting
      if (datasetRef.current === current) setDataset(next);
    } catch (e) {
      console.warn('[Weekly] refresh failed:', e);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const id = setInterval(() => document.visibilityState === 'visible' && void refresh(), 60000);
    return () => clearInterval(id);
  }, [refresh]);

  const weeks = useMemo(() => (dataset ? groupCandlesIntoWeeks(dataset.candles) : []), [dataset]);
  const analysis = useMemo(
    () => (dataset ? runWeeklyAnalysis(weeks, opts, dataset.meta.fetchedAtMs) : null),
    [weeks, opts, dataset]
  );

  const patch = (p) => {
    setOpts((o) => ({ ...o, ...p }));
    setHighlighted(null);
    setCopied(false);
  };
  const changeSymbol = (s) => {
    if (s === symbol) return;
    setDataset(null);
    setError(null);
    setSymbol(s);
    setRecord(null);
    patch({ box: null, compareHours: null });
  };

  const recordKey = analysis && [symbol, opts.side, opts.lookbackYears, opts.matchPrice, analysis.hours].join('|');
  const shownRecord = record?.key === recordKey ? record : null;
  const checkRecord = () => {
    setChecking(true);
    setTimeout(() => {
      const r = runWeeklyTrackRecord(weeks, opts, analysis.hours);
      setRecord({ key: recordKey, ...r });
      setChecking(false);
    }, 20);
  };

  const header = (
    <SiteHeader active="/weekly">
      {dataset && <div className="btc-price-header">${formatPrice(dataset.candles[dataset.candles.length - 1].close)}</div>}
      <button className="live-badge-btn" onClick={() => void refresh()} disabled={!dataset || refreshing} title="Refresh prices" aria-label="Refresh prices">
        <span className="live-dot" />
        <IconRefresh size={12} className={refreshing ? 'spin-icon' : ''} />
      </button>
    </SiteHeader>
  );

  if (!analysis) {
    return (
      <div className="app-shell">
        {header}
        <main className="main container wk-state">
          {error || (dataset && !analysis) ? (
            <>
              <IconAlertTriangle size={30} color="var(--bearish)" />
              <p>{error || 'Not enough weekly history for this coin.'}</p>
              <button type="button" className="wk-btn" onClick={() => { setError(null); setAttempt((n) => n + 1); }}>Try again</button>
            </>
          ) : (
            <>
              <div className="loading-spinner" />
              <p>{message}</p>
            </>
          )}
        </main>
      </div>
    );
  }

  const { side, snap, kept, broke, matches, hours } = analysis;
  const visible = outcome === 'kept' ? kept : outcome === 'broke' ? broke : matches;
  const stats = groupStats(visible);
  const read = weeklyRead(analysis);
  const at = (pct) => formatPrice(snap.now * (1 + pct / 100));
  const prevWeek = weeks[weeks.indexOf(analysis.target) - 1];
  const name = SYMBOLS.find(([s]) => s === symbol)[1];
  const cards = [
    { id: 'broke', label: `Took out the ${side}`, group: broke, bull: side === 'high' },
    { id: 'kept', label: `Kept the ${side}`, group: kept, bull: side === 'low' },
  ];
  const share = (g) => (matches.length ? (g.length / matches.length) * 100 : 0);

  const copyRead = async () => {
    const text = [`${name} weekly, ${formatHoursIn(hours)} in, at ${formatPrice(snap.now)}`, ...read].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="app-shell">
      {header}
      <main className="main" style={{ flex: 1, padding: '20px 0 36px' }}>
        <div className="container analog-workspace">
          <div className="analog-chart-col">
            <section className="wk-card">
              <div className="wk-bar">
                <Toggle label="Coin" options={SYMBOLS} value={symbol} onChange={changeSymbol} />
                <Toggle label="Draw lines from" options={[['now', 'Lines from now'], ['open', 'From weekly open']]} value={anchor} onChange={setAnchor} />
              </div>
              <WeeklyChart
                analysis={analysis}
                prevWeek={prevWeek}
                visible={visible}
                anchor={anchor}
                highlighted={highlighted}
                boxIsManual={opts.box !== null}
                onBoxChange={(box) => patch({ box })}
                onHoursChange={(h) => patch({ compareHours: h === analysis.latestHours && !analysis.isPreviousWeek ? null : h, box: null })}
              />
              <p className="wk-note">
                {anchor === 'open'
                  ? 'Lines start at the weekly open. Where they end does not account for how far price has already moved, so do not read it as a target.'
                  : 'Each line shows what a similar week did next, starting from this price.'}{' '}
                Gold dots are where those weeks made their {side}. Drag the box to change which weeks match.
              </p>
            </section>

            {stats && (
              <section className="wk-stats" aria-label="What happened next">
                {[
                  ['Usual close', `${at(stats.closeLowPct)} – ${at(stats.closeHighPct)}`, 'middle 60% of weeks'],
                  ['Usual push up', at(stats.upMidPct), `${fmtPct(stats.upMidPct)}, stretched ${at(stats.upStretchPct)}`],
                  ['Usual dip', at(-stats.downMidPct), fmtPct(-stats.downMidPct)],
                  ['New weekly high', `${stats.newHighs} of ${stats.count}`, `above ${formatPrice(snap.high)}`],
                  ['New weekly low', `${stats.newLows} of ${stats.count}`, `below ${formatPrice(snap.low)}`],
                ].map(([k, v, s]) => (
                  <div key={k} className="wk-card wk-stat">
                    <span>{k}</span>
                    <strong>{v}</strong>
                    <small>{s}</small>
                  </div>
                ))}
              </section>
            )}

            {visible.length > 0 && (
              <section className="wk-card">
                <h2 className="wk-title">Matching weeks</h2>
                <div className="analog-table-scroll wk-table">
                  <table>
                    <thead>
                      <tr><th>Week of</th><th>Result</th><th>{side === 'low' ? 'Low' : 'High'}</th><th>At {formatHoursIn(hours)}</th><th>Rest of week</th></tr>
                    </thead>
                    <tbody>
                      {[...visible].reverse().map((m) => (
                        <tr key={m.startMs} className={highlighted === m.startMs ? 'on' : ''}>
                          <td>
                            <button type="button" aria-pressed={highlighted === m.startMs} onClick={() => setHighlighted((h) => (h === m.startMs ? null : m.startMs))}>
                              {fmtWeek(m.startMs)}
                            </button>
                          </td>
                          <td>{m.kept ? 'Kept' : 'Took out'}</td>
                          <td>{fmtPct(side === 'low' ? m.snap.lowPct : m.snap.highPct)}</td>
                          <td>{fmtPct(m.snap.nowPct)}</td>
                          <td style={{ color: m.closeFromNowPct >= 0 ? 'var(--bullish)' : 'var(--bearish)' }}>{fmtPct(m.closeFromNowPct)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>

          <aside className="analog-panel-col">
            <div>
              <h2 className="wk-head">{name} weekly candle</h2>
              <p className="wk-sub">
                {analysis.isPreviousWeek ? `Last week (${fmtWeek(analysis.target.startMs)}), ` : ''}{formatHoursIn(hours)} in, compared at {formatPrice(snap.now)}
              </p>
              {opts.compareHours !== null && (
                <button type="button" className="wk-link" onClick={() => patch({ compareHours: null, box: null })}>Back to latest</button>
              )}
            </div>

            <div>
              <h3 className="wk-title">Match weeks with a similar</h3>
              <Toggle label="Match by" options={[['low', 'Low'], ['high', 'High']]} value={side} onChange={(v) => patch({ side: v, box: null })} />
              {opts.box && <button type="button" className="wk-link" onClick={() => patch({ box: null })}>Reset box</button>}
            </div>

            <div>
              <h3 className="wk-title">What happened next</h3>
              <div className="wk-outcomes">
                {cards.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={outcome === c.id}
                    className={`wk-outcome${outcome !== 'all' && outcome !== c.id ? ' dim' : ''}`}
                    style={{ '--c': c.bull ? 'var(--bullish)' : 'var(--bearish)' }}
                    onClick={() => { setOutcome((o) => (o === c.id ? 'all' : c.id)); setHighlighted(null); }}
                  >
                    <span>{c.label}</span>
                    <strong>{matches.length ? `${share(c.group).toFixed(0)}%` : '--'}</strong>
                    <small>{c.group.length} weeks</small>
                  </button>
                ))}
              </div>
              <p className="wk-sub">
                {outcome === 'all' ? 'Tap a result to see only those weeks.' : 'Tap it again to see both.'} {matches.length} matches from {analysis.totalWeeks} weeks.
              </p>
            </div>

            <div className="wk-read">
              <h3 className="wk-title">Weekly read</h3>
              {read.map((l) => <p key={l}>{l}</p>)}
              <button type="button" className="wk-btn" onClick={copyRead}>{copied ? 'Copied' : 'Copy read'}</button>
            </div>

            <div>
              <h3 className="wk-title">Filters</h3>
              <Toggle label="History" options={[[1, '1y'], [2, '2y'], [3, '3y'], [5, '5y']]} value={opts.lookbackYears} onChange={(v) => patch({ lookbackYears: v })} />
              <label className="wk-check">
                <input type="checkbox" checked={opts.matchPrice} onChange={(e) => patch({ matchPrice: e.target.checked })} />
                <span>Also match the current price{analysis.priceTolerancePct !== null ? ` (within ${analysis.priceTolerancePct}%)` : ''}</span>
              </label>
            </div>

            <div>
              <h3 className="wk-title">Has this worked before?</h3>
              {shownRecord?.weeks ? (
                <dl className="wk-record">
                  <div><dt>Called the {side} right</dt><dd>{shownRecord.hitPct.toFixed(0)}%</dd></div>
                  <div><dt>Plain guess</dt><dd>{shownRecord.baseHitPct.toFixed(0)}%</dd></div>
                  <div><dt>Edge over plain guess</dt><dd>{shownRecord.edgePct >= 0 ? '+' : ''}{shownRecord.edgePct.toFixed(0)}%</dd></div>
                  <div><dt>Closed in usual range (60% expected)</dt><dd>{shownRecord.rangeHitPct.toFixed(0)}%</dd></div>
                </dl>
              ) : shownRecord ? (
                <p className="wk-sub">Not enough earlier weeks to test this.</p>
              ) : null}
              {!shownRecord && (
                <button type="button" className="wk-btn" disabled={checking} onClick={checkRecord}>{checking ? 'Checking...' : 'Test on the last 104 weeks'}</button>
              )}
              <p className="wk-sub">Tested with the automatic box, using only earlier weeks. Not financial advice.</p>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}

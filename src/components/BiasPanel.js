'use client';

import { useEffect, useMemo, useState } from 'react';
import { biasRecord, liveBias } from '@/analog/bias';
import { PERIODS, formatHoursIn, formatPrice, groupCandles } from '@/analog/outcomes';

const TEXT = {
  up: { word: 'Up', color: 'var(--bullish)', line: 'The high is more likely to go than the low.' },
  down: { word: 'Down', color: 'var(--bearish)', line: 'The low is more likely to go than the high.' },
  range: { word: 'Range', color: 'var(--gold)', line: 'Both the high and the low are likely to hold.' },
  both: { word: 'Both sides', color: 'var(--gold)', line: 'Both the high and the low are at risk.' },
  none: { word: 'No bias', color: 'var(--text-secondary)', line: 'At least one side looks like a normal day.' },
};
const CALL = { holds: 'likely holds', breaks: 'likely breaks', unclear: 'unclear' };
const fmtDate = (ms) =>
  new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

function summary(day, week) {
  const d = day && !day.isPrevious ? day.bias : 'none';
  const w = week && !week.isPrevious ? week.bias : 'none';
  const directional = (b) => b === 'up' || b === 'down';
  if (directional(d) && d === w) return `Daily and weekly both point ${d}.`;
  if (directional(d) && directional(w)) return `Daily points ${d} but weekly points ${w}, so they disagree.`;
  if (directional(d)) return `Only the daily has a direction: ${d}.`;
  if (directional(w)) return `Only the weekly has a direction: ${w}.`;
  return 'No clear direction right now. That is normal on most days.';
}

function BiasCard({ read, period }) {
  const title = period.id === 'day' ? 'Daily' : 'Weekly';
  if (!read || read.isPrevious) {
    return (
      <div className="bias-card">
        <h3>{title}</h3>
        <p className="wk-sub">Too early. The first read comes {formatHoursIn(period.minHours)} after the {period.adjective} open.</p>
      </div>
    );
  }
  const t = TEXT[read.bias];
  const { low, high } = read;
  // The read is taken at the last full step, so price may have reached a level since then
  const since = low.target.bars.filter((b) => b.hour >= read.hours);
  const highHit = since.some((b) => b.high > high.snap.high);
  const lowHit = since.some((b) => b.low < low.snap.low);
  const wrong = read.bias === 'up' ? lowHit : highHit;
  const line = read.bias === 'none' ? `At least one side looks like a normal ${period.noun}.` : t.line;
  return (
    <div className="bias-card">
      <h3>{title} <small>{formatHoursIn(read.hours)} in</small></h3>
      <strong className="bias-word" style={{ color: t.color }}>{t.word}</strong>
      <p className="wk-sub">{line}</p>
      <dl className="wk-record">
        {[['High', high, high.snap.high, read.highCall, highHit], ['Low', low, low.snap.low, read.lowCall, lowHit]].map(([name, a, price, call, hit]) => (
          <div key={name}>
            <dt>{name} {formatPrice(price)}</dt>
            <dd>
              {hit ? 'already hit' : CALL[call]}
              {a.keptPct !== null && <small> held {a.keptPct.toFixed(0)}%, usual {a.baselineKeptPct.toFixed(0)}%</small>}
            </dd>
          </div>
        ))}
      </dl>
      {(read.bias === 'up' || read.bias === 'down') && (
        <p className="bias-wrong">
          {wrong
            ? 'This bias has failed: the level that should have held was broken.'
            : `Wrong if price goes ${read.bias === 'up' ? `below ${formatPrice(low.snap.low)}` : `above ${formatPrice(high.snap.high)}`}.`}
          {!wrong && (read.bias === 'up' ? highHit : lowHit) ? ' The expected side has already been hit, so this call has mostly played out.' : ''}
        </p>
      )}
    </div>
  );
}

function RecordTable({ rec, noun }) {
  const row = (label, r) =>
    r && (
      <tr key={label}>
        <td>{label}</td>
        <td>{r.count}</td>
        <td>{r.brokePct.toFixed(0)}%</td>
        <td>{r.heldPct.toFixed(0)}%</td>
        <td>{r.closedWithPct.toFixed(0)}%</td>
      </tr>
    );
  const block = (dir, r, any) => (
    <table key={dir}>
      <thead>
        <tr>
          <th>Bias {dir}</th>
          <th>Count</th>
          <th>New {dir === 'up' ? 'high' : 'low'}</th>
          <th>{dir === 'up' ? 'Low' : 'High'} held</th>
          <th>Closed {dir === 'up' ? 'higher' : 'lower'}</th>
        </tr>
      </thead>
      <tbody>
        {row(`With this bias`, r)}
        {row(`Any ${noun}`, any)}
      </tbody>
    </table>
  );
  return (
    <div className="analog-table-scroll wk-table bias-tables">
      {block('up', rec.up, rec.anyUp)}
      {block('down', rec.down, rec.anyDown)}
    </div>
  );
}

export default function BiasPanel({ dataset, periodId }) {
  const nowMs = dataset.meta.fetchedAtMs;
  const day = useMemo(() => groupCandles(dataset.candles, PERIODS.day), [dataset]);
  const week = useMemo(() => groupCandles(dataset.candles, PERIODS.week), [dataset]);
  const dayRead = useMemo(() => liveBias(day, PERIODS.day, nowMs), [day, nowMs]);
  const weekRead = useMemo(() => liveBias(week, PERIODS.week, nowMs), [week, nowMs]);
  const [open, setOpen] = useState(false);
  const [record, setRecord] = useState(null);

  const period = PERIODS[periodId];
  const sessions = periodId === 'day' ? day : week;
  const read = periodId === 'day' ? dayRead : weekRead;
  // The replay takes a moment, so redo it only when the coin, mode or hour changes
  const key = `${dataset.meta.symbol}|${periodId}|${Math.floor(nowMs / 3600000)}`;
  const shown = record?.key === key ? record : null;

  useEffect(() => {
    if (!open || shown) return;
    const id = setTimeout(() => setRecord({ key, ...biasRecord(sessions, period, nowMs) }), 30);
    return () => clearTimeout(id);
  }, [open, shown, key, sessions, period, nowMs]);

  const time = periodId === 'day' ? '12:00 UTC (17:00 PKT)' : '3d 12h into the week';
  const mark = (ok) => (ok ? 'Yes' : 'No');

  return (
    <section className="wk-card bias-panel" aria-label="Bias">
      <h2 className="wk-head">{summary(dayRead, weekRead)}</h2>
      <p className="wk-sub">
        The bias says which side is likely to be hit next, not where price will close. It always uses the automatic settings, so your box and filters do not change it.
      </p>
      <div className="bias-grid">
        <BiasCard read={dayRead} period={PERIODS.day} />
        <BiasCard read={weekRead} period={PERIODS.week} />
      </div>
      <button type="button" className="wk-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? 'Hide record' : `Show ${period.adjective} record`}
      </button>
      {open && !shown && <p className="wk-sub">Working out past calls...</p>}
      {open && shown && (
        <div className="bias-record">
          <p className="wk-sub">
            Every call taken at {time}, over the last {shown.sample} {period.noun}s, using only the data available then. {shown.rows.length} had an up or down bias.
            {read && !read.isPrevious && read.hours !== shown.hours ? ' The live bias above updates through the ' + period.noun + ', so it can differ from the logged call.' : ''}
          </p>
          <RecordTable rec={shown} noun={period.noun} />
          <h3 className="wk-title">Latest calls</h3>
          <div className="analog-table-scroll wk-table">
            <table>
              <thead>
                <tr><th>{periodId === 'day' ? 'Day' : 'Week of'}</th><th>Bias</th><th>Side was hit</th><th>Other side held</th><th>Close vs call</th></tr>
              </thead>
              <tbody>
                {shown.rows.slice(0, 15).map((r) => {
                  const up = r.bias === 'up';
                  return (
                    <tr key={r.startMs}>
                      <td>{fmtDate(r.startMs)}</td>
                      <td style={{ color: TEXT[r.bias].color }}>{TEXT[r.bias].word}</td>
                      {r.result ? (
                        <>
                          <td>{mark(up ? r.result.madeNewHigh : r.result.madeNewLow)}</td>
                          <td>{mark(up ? !r.result.madeNewLow : !r.result.madeNewHigh)}</td>
                          <td>{r.result.closePct >= 0 ? '+' : ''}{r.result.closePct.toFixed(1)}%</td>
                        </>
                      ) : (
                        <td colSpan={3}>Still running</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

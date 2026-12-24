/**
 * Finds sideways ranges and the candle that closes out of them.
 * Bars are finished candles, oldest first: { t, o, h, l, c, v }.
 */
export const RANGE_LENGTHS = [144, 96, 72, 48, 32];
/** A break is listed for this many candles */
export const MAX_AGE = { '15m': 24, '1h': 24 };
const FRESH_CANDLES = 3;

const EDGE = 0.03; // edges ignore the most extreme 3% of wicks
const CLOSE_ROOM = 0.03; // closes may poke out by this share of the height
const BREAK_ROOM = 0.02; // a break must close at least this far outside

function quantile(values, p) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.round(p * (s.length - 1))];
}
const mean = (list) => list.reduce((sum, b) => sum + b.c, 0) / list.length;

/** The longest range that ends just before candle `end`, or null */
export function findRange(bars, end) {
  for (const n of RANGE_LENGTHS) {
    if (end - n < 0) continue;
    const w = bars.slice(end - n, end);
    const top = quantile(w.map((b) => b.h), 1 - EDGE);
    const bottom = quantile(w.map((b) => b.l), EDGE);
    const height = top - bottom;
    const candle = quantile(w.map((b) => b.h - b.l), 0.5);
    // Judged against the coin's own candles, so calm and wild coins are treated alike
    if (!(candle > 0) || height < 3 * candle || height > 10 * candle) continue;
    if (w.some((b) => b.c < bottom - CLOSE_ROOM * height || b.c > top + CLOSE_ROOM * height)) continue;

    // Price has to travel between the edges, not just sit at one of them
    let topTouches = 0;
    let bottomTouches = 0;
    let last = null;
    for (const b of w) {
      if (b.h >= top - height / 4 && last !== 'top') {
        topTouches++;
        last = 'top';
      } else if (b.l <= bottom + height / 4 && last !== 'bottom') {
        bottomTouches++;
        last = 'bottom';
      }
    }
    if (topTouches < 2 || bottomTouches < 2) continue;

    // Sideways: little net progress for the distance travelled, and both halves at the same level
    let path = 0;
    for (let i = 1; i < n; i++) path += Math.abs(w[i].c - w[i - 1].c);
    if (Math.abs(w[n - 1].c - w[0].c) > 0.12 * path) continue;
    if (Math.abs(mean(w.slice(0, n / 2)) - mean(w.slice(n / 2))) > height / 4) continue;
    return { length: n, top, bottom, height, topTouches, bottomTouches };
  }
  return null;
}

function breakSide(bar, range) {
  if (bar.c < range.bottom - BREAK_ROOM * range.height) return 'below';
  if (bar.c > range.top + BREAK_ROOM * range.height) return 'above';
  return null;
}

/**
 * Where a break stands now:
 *  broke - closed outside within the last 3 candles
 *  outside - still outside after that, close to the range
 *  back  - closed inside again
 *  away  - moved more than one range height from it
 *  done  - came back and then crossed the whole range, or broke out again
 */
function followBreak(bars, at, side, range) {
  const below = side === 'below';
  let extreme = below ? bars[at].l : bars[at].h;
  let stage = 'broke';
  let stageAt = at;
  for (let i = at; i < bars.length; i++) {
    const b = bars[i];
    if (stage === 'back') {
      if (below ? b.l < extreme || b.h >= range.top : b.h > extreme || b.l <= range.bottom) return { stage: 'done', stageAt: i, extreme };
      continue;
    }
    extreme = below ? Math.min(extreme, b.l) : Math.max(extreme, b.h);
    if (i > at && b.c > range.bottom && b.c < range.top) {
      stage = 'back';
      stageAt = i;
    } else if (stage === 'broke' && (below ? b.c < range.bottom - range.height : b.c > range.top + range.height)) {
      stage = 'away';
      stageAt = i;
    }
  }
  if (stage === 'broke' && bars.length - at > FRESH_CANDLES) stage = 'outside';
  return { stage, stageAt, extreme };
}

/** The most recent break within `maxAge` candles, or null */
export function findBreak(bars, maxAge) {
  const lastIndex = bars.length - 1;
  let found = null;
  for (let i = Math.max(RANGE_LENGTHS[RANGE_LENGTHS.length - 1], lastIndex - maxAge); i <= lastIndex; i++) {
    const range = findRange(bars, i);
    const side = range && breakSide(bars[i], range);
    if (!side) continue;
    const volumes = bars.slice(i - range.length, i).map((b) => b.v);
    const usual = volumes.reduce((a, b) => a + b, 0) / volumes.length;
    found = {
      side,
      range,
      at: i,
      age: lastIndex - i,
      volumeRatio: usual > 0 ? bars[i].v / usual : null,
      ...followBreak(bars, i, side, range),
    };
  }
  return found && found.stage !== 'done' ? found : null;
}

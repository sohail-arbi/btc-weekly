/**
 * Finds steep trends whose trendline was just broken, and the order block to enter from.
 * Bars are finished candles, oldest first: { t, o, h, l, c, v }.
 * Everything is written for a falling trend broken upwards; the other side is the same with prices negated.
 */
import { DEFAULT_PRICE_LIMIT } from './closeness.js';

export const TREND_LENGTHS = [200, 160, 120, 100, 80, 65, 50, 40];
/** A break is listed for this many candles */
export const TREND_MAX_AGE = { '1h': 48, '4h': 30 };

const MIN_LENGTH = 15;
const MIN_TAPS = 2; // after the swing the trend starts from
const MIN_MOVE = 6; // trend height, in normal candles
const MIN_SLOPE = 0.08; // trendline slope per candle, in normal candles
const TOUCH = 0.35; // a swing this close to the line touches it
const BREAK_ROOM = 0.1; // a break must close at least this far past the line
const FIBS = [0.5, 0.618, 0.786];

const flip = (b) => ({ ...b, o: -b.o, h: -b.l, l: -b.h, c: -b.c });

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  return s[s.length >> 1];
}

/** The trendline that candle `i` closes above, or null */
function lineBrokenAt(bars, i) {
  if (i < 60) return null;
  const candle = median(bars.slice(i - 50, i).map((b) => b.h - b.l));
  if (!(candle > 0)) return null;
  for (const n of TREND_LENGTHS) {
    if (i - n < 5) continue;
    let a = i - n;
    for (let k = a; k < i; k++) if (bars[k].h > bars[a].h) a = k;
    if (i - a < MIN_LENGTH) continue;
    // The trend has to start at a real swing, not at the edge of the window
    if (bars.slice(a - 5, a).some((b) => b.h > bars[a].h)) continue;
    const low = Math.min(...bars.slice(a, i).map((b) => b.l));
    if (bars[a].h - low < MIN_MOVE * candle) continue;

    const swings = [];
    for (let k = a + 5; k <= i - 3; k++) {
      const h = bars[k].h;
      if (h >= bars[k - 1].h && h >= bars[k - 2].h && h >= bars[k + 1].h && h >= bars[k + 2].h) swings.push(k);
    }
    if (!swings.length) continue;
    // The line from the start that no later swing pokes through
    const slope = Math.max(...swings.map((k) => (bars[k].h - bars[a].h) / (k - a)));
    if (-slope < MIN_SLOPE * candle) continue;
    const at = (k) => bars[a].h + slope * (k - a);
    if (bars[i].c < at(i) + BREAK_ROOM * candle) continue;
    let clean = true;
    for (let k = a + 1; k < i && clean; k++) clean = bars[k].c <= at(k) + 0.05 * candle;
    if (!clean) continue;

    // A tap only counts when price left the line and came back, not when it hugs the start or the last tap
    const taps = [];
    const spacing = Math.max(5, 0.1 * (i - a));
    for (const k of swings) {
      const before = taps.length ? taps[taps.length - 1] : a;
      if (k - before < spacing || at(k) - bars[k].h > TOUCH * candle) continue;
      let left = false;
      for (let m = before + 1; m < k && !left; m++) left = at(m) - bars[m].h >= candle;
      if (left) taps.push(k);
    }
    if (taps.length < MIN_TAPS) continue;
    return { start: a, slope, startPrice: bars[a].h, taps, lastTouch: taps[taps.length - 1], candle };
  }
  return null;
}

/** Entry zone, stop and target for a line broken at candle `i` */
function planTrade(bars, i, line) {
  // Order block: the last opposite candle before the break
  let j = i - 1;
  while (j > line.start && bars[j].c >= bars[j].o) j--;
  if (j <= line.start || i - j > 12) return null;
  const zoneLow = bars[j].l;
  const zoneHigh = bars[j].h - bars[j].l > 1.5 * line.candle ? bars[j].o : bars[j].h;
  const from = Math.max(line.lastTouch, i - 20);
  const lastLow = Math.min(...bars.slice(from, i + 1).map((b) => b.l));
  const stop = lastLow - 0.1 * line.candle;
  const target = line.startPrice;
  if (!(zoneHigh > stop && target > zoneHigh)) return null;
  return { block: j, zoneLow, zoneHigh, lastLow, stop, target, rr: (target - zoneHigh) / (zoneHigh - stop) };
}

/**
 * Where the setup stands:
 *  broke  - closed past the line, price has not come back to the zone yet
 *  zone   - came back to the zone, stop not hit
 *  done   - stop or target reached
 */
function follow(bars, i, plan) {
  let peak = bars[i].h;
  let stage = bars[i].c <= plan.zoneHigh ? 'zone' : 'broke';
  let stageAt = i;
  for (let k = i + 1; k < bars.length; k++) {
    const b = bars[k];
    if (b.l <= plan.stop || b.h >= plan.target) return { stage: 'done', stageAt: k, peak };
    if (stage === 'broke') {
      if (b.l <= plan.zoneHigh) {
        stage = 'zone';
        stageAt = k;
      } else peak = Math.max(peak, b.h);
    }
  }
  return { stage, stageAt, peak };
}

/** Break at exactly candle `i`, with prices the right way round again. side 'long' or 'short'. */
export function breakAt(bars, i, side, flipped = side === 'short' ? bars.map(flip) : bars) {
  const line = lineBrokenAt(flipped, i);
  const plan = line && planTrade(flipped, i, line);
  if (!plan) return null;
  const s = side === 'short' ? -1 : 1;
  const state = follow(flipped, i, plan);
  const edges = [s * plan.zoneLow, s * plan.zoneHigh].sort((a, b) => a - b);
  return {
    side,
    at: i,
    start: line.start,
    startPrice: s * line.startPrice,
    slope: s * line.slope,
    taps: line.taps,
    candle: line.candle,
    block: plan.block,
    zone: edges,
    entry: s * plan.zoneHigh,
    lastSwing: s * plan.lastLow,
    stop: s * plan.stop,
    target: s * plan.target,
    rr: plan.rr,
    stage: state.stage,
    stageAt: state.stageAt,
    peak: s * state.peak,
  };
}

/**
 * The most recent live break within `maxAge` candles, or null.
 * Only the first `finished` bars can break the line; a running candle after them can still hit the zone or stop.
 */
export function findTrendBreak(bars, maxAge, finished = bars.length) {
  const flipped = bars.map(flip);
  for (let i = finished - 1; i >= Math.max(60, finished - 1 - maxAge); i--) {
    for (const side of ['long', 'short']) {
      const found = breakAt(bars, i, side, side === 'short' ? flipped : bars);
      if (found) return found.stage === 'done' ? null : found;
    }
  }
  return null;
}

/** Price with the most volume, each candle's volume spread evenly over its own range */
export function pointOfControl(bars, rows = 120) {
  const lo = Math.min(...bars.map((b) => b.l));
  const hi = Math.max(...bars.map((b) => b.h));
  if (!(hi > lo)) return null;
  const size = (hi - lo) / rows;
  const volume = new Array(rows).fill(0);
  for (const b of bars) {
    const from = Math.min(rows - 1, Math.floor((b.l - lo) / size));
    const to = Math.min(rows - 1, Math.floor((b.h - lo) / size));
    for (let r = from; r <= to; r++) volume[r] += b.v / (to - from + 1);
  }
  return lo + (volume.indexOf(Math.max(...volume)) + 0.5) * size;
}

/** How often the POC and fibs line up with the order block. The POC is tried over four stretches, as the start point is a matter of taste. */
export function findExtras(bars, found) {
  const room = 0.25 * found.candle;
  const near = (p) => p !== null && p >= found.zone[0] - room && p <= found.zone[1] + room;
  const end = found.at + 1;
  const length = end - found.start;
  const pocs = [1, 1.5, 2, 3].map((m) => pointOfControl(bars.slice(Math.max(0, end - Math.round(length * m)), end)));
  return {
    pocHits: pocs.filter(near).length,
    fibs: FIBS.filter((f) => near(found.peak - f * (found.peak - found.lastSwing))),
  };
}

/** A setup is only shown with this many levels around its order block */
export const MIN_LEVELS = 2;

/**
 * The levels stacked around the order block: inside it, or within a quarter of a normal day of it
 * ("Very close" on the EMA × VWAP page). They must also be on the right side of the current price:
 * below it for a long, where they support, and above it for a short, where they resist.
 * `levels` are { name, price, from }, where `from` is when a VWAP starts.
 */
export function levelsAround(levels, found, normalDay, price) {
  const room = DEFAULT_PRICE_LIMIT * normalDay;
  // Early in a month or year several VWAPs start on the same day and are one and the same line
  const seen = new Set();
  return levels
    .filter((l) => (found.side === 'long' ? l.price < price : l.price > price))
    .filter((l) => l.price >= found.zone[0] - room && l.price <= found.zone[1] + room)
    .filter((l) => {
      if (l.from === undefined) return true;
      if (seen.has(l.from)) return false;
      seen.add(l.from);
      return true;
    });
}

/**
 * Whether a chart is made of proper candles: hardly any dead ones, bodies rather than only wicks,
 * no wick that dwarfs everything else, and no jumps between one candle and the next.
 */
export function hasCleanCandles(bars) {
  const ranges = bars.map((b) => b.h - b.l);
  const normal = median(ranges);
  if (!(normal > 0)) return false;
  let dead = 0;
  let bodies = 0;
  let longestWick = 0;
  let jumps = 0;
  bars.forEach((b, i) => {
    if (b.h === b.l || b.o === b.c) dead++;
    bodies += Math.abs(b.c - b.o);
    longestWick = Math.max(longestWick, b.h - Math.max(b.o, b.c), Math.min(b.o, b.c) - b.l);
    if (i) jumps += Math.abs(b.o - bars[i - 1].c);
  });
  return (
    dead <= 0.1 * bars.length &&
    bodies >= 0.35 * ranges.reduce((a, b) => a + b, 0) &&
    longestWick <= 6 * normal &&
    jumps <= 0.2 * normal * bars.length
  );
}

/** A break candle that is mostly body and closes near its end */
export function isStrongCandle(bar, side) {
  const range = bar.h - bar.l;
  if (!(range > 0)) return false;
  const close = side === 'long' ? bar.c - bar.l : bar.h - bar.c;
  return Math.abs(bar.c - bar.o) >= 0.5 * range && close >= 0.6 * range;
}

const MOVE_MIN = 2; // normal candles travelled past the close of the break candle
const MOVE_AWAY_BY = 6; // candles it may take to get one normal candle away
const MOVE_EFFICIENCY = 0.35; // net distance as a share of all the ground covered
const MOVE_GIVEBACK = 0.5; // share of the best move that may be lost again

/** Whether price left the break at candle `i` and kept going, instead of hanging around it */
function isCleanMove(bars, i, line) {
  const from = bars[i].c;
  const last = bars[bars.length - 1].c;
  const after = bars.slice(i + 1);
  if (!after.length || last - from < MOVE_MIN * line.candle) return false;
  if (!after.slice(0, MOVE_AWAY_BY).some((b) => b.c >= from + line.candle)) return false;
  const level = line.startPrice + line.slope * (i - line.start);
  // Never back through the line, and never settled back at the break
  if (after.some((b) => b.l < level - 0.5 * line.candle || b.c < from - line.candle)) return false;
  let travelled = 0;
  for (let k = i + 1; k < bars.length; k++) travelled += Math.abs(bars[k].c - bars[k - 1].c);
  if (last - from < MOVE_EFFICIENCY * travelled) return false;
  const best = Math.max(...after.map((b) => b.h));
  return best - last <= MOVE_GIVEBACK * (best - from);
}

/** A trendline break within `maxAge` candles that price moved cleanly away from, or null. Needs no order block or levels. */
export function findCleanMove(bars, maxAge, finished = bars.length) {
  const last = bars[bars.length - 1].c;
  for (const side of ['long', 'short']) {
    const s = side === 'short' ? -1 : 1;
    const flipped = side === 'short' ? bars.map(flip) : bars;
    // Oldest first: later breaks inside the same move are only echoes of the real one
    for (let i = Math.max(60, finished - 1 - maxAge); i < finished; i++) {
      if (s * (last - bars[i].c) <= 0) continue;
      const line = lineBrokenAt(flipped, i);
      if (!line || !isCleanMove(flipped, i, line)) continue;
      return { side, at: i, start: line.start, startPrice: s * line.startPrice, slope: s * line.slope, taps: line.taps, candle: line.candle, from: bars[i].c };
    }
  }
  return null;
}

/** Net distance between two closes as a share of all the ground covered on the way */
function straightness(bars, a, b) {
  let travelled = 0;
  for (let k = a + 1; k <= b; k++) travelled += Math.abs(bars[k].c - bars[k - 1].c);
  return travelled > 0 ? Math.abs(bars[b].c - bars[a].c) / travelled : 0;
}

/**
 * Whether an order block setup looks clean from the break to now:
 * a solid break candle, a straight move away from the block, a straight way back to it,
 * and no hanging around or closing through it once price is there.
 */
export function isCleanSetup(bars, found) {
  const long = found.side === 'long';
  const b = found.side === 'short' ? bars.map(flip) : bars;
  const edge = long ? found.entry : -found.entry;
  const far = long ? found.zone[0] : -found.zone[1];
  const at = found.at;
  const back = found.stage === 'broke' ? null : found.stageAt;

  if (!isStrongCandle(b[at], 'long')) return false;

  // The furthest candle before price came back, or so far
  let peak = at;
  for (let k = at; k < (back ?? b.length); k++) if (b[k].h > b[peak].h) peak = k;
  if (b[peak].h - edge < 1.25 * found.candle || straightness(b, at - 1, peak) < 0.5) return false;
  if (back === null) return true;
  if (back <= peak || straightness(b, peak, back) < 0.4) return false;

  let hanging = 0;
  for (let k = back; k < b.length; k++) {
    if (b[k].c < far) return false;
    if (b[k].c <= edge + 0.5 * found.candle) hanging++;
  }
  return hanging <= 6;
}

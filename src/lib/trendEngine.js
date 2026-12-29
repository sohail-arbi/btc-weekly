/**
 * Finds steep trends whose trendline was just broken, and the order block to enter from.
 * Bars are finished candles, oldest first: { t, o, h, l, c, v }.
 * Everything is written for a falling trend broken upwards; the other side is the same with prices negated.
 */
import { DEFAULT_BAND_LIMIT } from './closeness.js';

export const TREND_LENGTHS = [120, 80, 50];
/** A break is listed for this many candles */
export const TREND_MAX_AGE = { '1h': 48, '4h': 30 };

const MIN_LENGTH = 15;
const MIN_TOUCHES = 3; // counting the swing the trend starts from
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

    let touches = 1;
    let lastTouch = a;
    for (const k of swings) {
      if (k - lastTouch >= 4 && at(k) - bars[k].h <= TOUCH * candle) {
        touches++;
        lastTouch = k;
      }
    }
    if (touches < MIN_TOUCHES) continue;
    return { start: a, slope, startPrice: bars[a].h, touches, lastTouch, candle };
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
    touches: line.touches,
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

/**
 * What lines up with the entry zone.
 * `levels` are EMA 200s and VWAPs: { kind: 'ema' | 'vwap', name, price }.
 * The POC is tried over four stretches of history, as the start point is a matter of taste.
 */
export function findConfluence(bars, found, levels) {
  const room = 0.25 * found.candle;
  const near = (p) => p !== null && p >= found.zone[0] - room && p <= found.zone[1] + room;
  const end = found.at + 1;
  const length = end - found.start;
  const pocs = [1, 1.5, 2, 3].map((m) => pointOfControl(bars.slice(Math.max(0, end - Math.round(length * m)), end)));
  const pocHits = pocs.filter(near).length;
  const fibs = FIBS.filter((f) => near(found.peak - f * (found.peak - found.lastSwing)));
  const hits = levels.filter((l) => near(l.price));
  const ema = hits.filter((l) => l.kind === 'ema').map((l) => l.name);
  const vwap = hits.filter((l) => l.kind === 'vwap').map((l) => l.name);
  return {
    pocHits,
    poc: pocs[0],
    fibs,
    ema,
    vwap,
    // The POC needs two of four stretches, so one lucky start point is not enough.
    // Fibs are shown but not counted: in testing about 9 in 10 zones had one.
    score: Number(pocHits >= 2) + Number(ema.length > 0) + Number(vwap.length > 0),
  };
}

/**
 * Zones where two or more levels sit together, using the EMA × VWAP page's limit:
 * at most `maxGap` normal days from the lowest to the highest. Biggest groups are taken first.
 */
export function findLevelZones(levels, normalDay, maxGap = DEFAULT_BAND_LIMIT) {
  if (!(normalDay > 0)) return [];
  // Early in a month or year several VWAPs start on the same day and are one and the same line
  const seen = new Set();
  let left = levels
    .filter((l) => {
      if (l.kind !== 'vwap') return true;
      if (seen.has(l.from)) return false;
      seen.add(l.from);
      return true;
    })
    .sort((a, b) => a.price - b.price);
  const zones = [];
  for (;;) {
    let best = null;
    for (let i = 0; i < left.length; i++) {
      const group = left.slice(i).filter((l) => l.price - left[i].price <= maxGap * normalDay);
      const width = group[group.length - 1].price - group[0].price;
      if (group.length >= 2 && (!best || group.length > best.group.length || (group.length === best.group.length && width < best.width))) best = { group, width };
    }
    if (!best) return zones;
    zones.push({ low: best.group[0].price, high: best.group[best.group.length - 1].price, names: best.group.map((l) => l.name) });
    left = left.filter((l) => !best.group.includes(l));
  }
}

/** Whether a level zone reaches the entry zone */
export function zoneAtEntry(zone, found) {
  const room = 0.25 * found.candle;
  return zone.high >= found.zone[0] - room && zone.low <= found.zone[1] + room;
}

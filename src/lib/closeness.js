/**
 * One ruler for every coin and pair: a "normal day", the typical daily range over 20 days.
 * 0.1 means a tenth of what this coin normally moves in a day, whether that is 0.1% or 1%.
 */
export const PRICE_LIMITS = [
  { value: 0.1, label: 'Touching' },
  { value: 0.25, label: 'Very close' },
  { value: 0.5, label: 'Close' },
  { value: 1, label: 'Within a day' },
];
export const BAND_LIMITS = [
  { value: 0.1, label: 'Almost same price' },
  { value: 0.25, label: 'Tight' },
  { value: 0.5, label: 'Loose' },
];
export const DEFAULT_PRICE_LIMIT = 0.25;
export const DEFAULT_BAND_LIMIT = 0.25;
/** Nothing further away than this is kept by the scanner */
export const MAX_PRICE_LIMIT = 1;
export const MAX_BAND_LIMIT = 0.5;

/**
 * Builds the band from EMA 200 plus every chosen VWAP that sits close enough to it.
 * Returns null when no VWAP does, so a band always has at least two levels.
 */
export function buildBand(price, normalDay, ema200, vwaps, maxGap, anchors = Object.keys(vwaps)) {
  if (!(price > 0) || !(normalDay > 0) || !(ema200 > 0)) return null;
  const levels = anchors
    .filter((a) => vwaps[a] > 0)
    .map((anchor) => ({ anchor, price: vwaps[anchor], gap: Math.abs(vwaps[anchor] - ema200) / normalDay }))
    .filter((l) => l.gap <= maxGap)
    .sort((a, b) => a.gap - b.gap);
  if (!levels.length) return null;
  const prices = [ema200, ...levels.map((l) => l.price)];
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  // Measured to the nearest edge; inside the band is zero
  const away = price > high ? price - high : price < low ? low - price : 0;
  return {
    levels,
    low,
    high,
    count: 1 + levels.length,
    width: (high - low) / normalDay,
    distance: away / normalDay,
    distancePct: (away / price) * 100,
    away,
    side: away === 0 ? 'inside' : price > high ? 'support' : 'resistance',
  };
}

/** Bands of one asset that pass the filters, closest first */
export function findBands(asset, { maxPrice, maxGap, timeframe = 'all', anchor = 'all', minLevels = 2, side = 'all' }) {
  const out = [];
  for (const [tf, data] of Object.entries(asset.timeframes ?? {})) {
    if (timeframe !== 'all' && tf !== timeframe) continue;
    const band = buildBand(asset.price, asset.normalDay, data.ema200, data.vwaps, maxGap);
    if (!band || band.distance > maxPrice || band.count < minLevels) continue;
    if (anchor !== 'all' && !band.levels.some((l) => l.anchor === anchor)) continue;
    if (side !== 'all' && band.side !== side) continue;
    out.push({ timeframe: tf, ...data, ...band });
  }
  return out.sort((a, b) => a.distance - b.distance || a.width - b.width);
}

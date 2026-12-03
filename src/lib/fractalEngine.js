/**
 * fractalEngine.js — wolf_xbt Fractal Finder
 *
 * Matches the current period's price action shape against all historical
 * windows of the same length, ranked by Euclidean distance on normalised
 * % returns. Deduplicates overlapping shifted windows so top-K represent
 * distinct historical market episodes, and projects 30-day targets from CMP.
 */

export const FRACTAL_ENGINE_VERSION = 5;

// ─── 1. Normalise a candle window to % returns from window open ───────────────

export function normalizeWindow(candles) {
  if (!candles || candles.length === 0) return [];
  const base = candles[0].o;
  if (!base || base === 0) return candles.map(() => 0);
  return candles.map((c) => ((c.c - base) / base) * 100);
}

// ─── 2. Similarity score (lower = more similar) ───────────────────────────────

export function similarityScore(winA, winB) {
  if (winA.length !== winB.length || winA.length === 0) return Infinity;
  return Math.sqrt(winA.reduce((sum, v, i) => sum + (v - winB[i]) ** 2, 0));
}

// ─── 3. Scale-invariant RMSE → percentage match (100% = identical) ────────────

export function distToMatchPct(dist, windowLen = 30, maxRmse = 25) {
  const rmse = dist / Math.sqrt(Math.max(1, windowLen));
  return Math.max(0, Math.min(99, Math.round((1 - rmse / maxRmse) * 100)));
}

// ─── 4. Slide and collect all historical windows ─────────────────────────────

export function extractHistoricalWindows(candles, windowLen = 30, forwardLen = 30) {
  const windows = [];
  // Strictly exclude overlap with the active trailing `windowLen` slice
  const limit = candles.length - windowLen - forwardLen;

  for (let i = 0; i < limit; i++) {
    const window = candles.slice(i, i + windowLen);
    const forward = candles.slice(i + windowLen, i + windowLen + forwardLen);
    const normed = normalizeWindow(window);

    // Express forward closes as cumulative % return from window open for continuous chart overlay
    const windowOpen = window[0].o || 1;
    const windowClose = window[window.length - 1].c || 1;
    const fwdSeriesFromOpen = forward.map((c) => ((c.c - windowOpen) / windowOpen) * 100);
    // Exact forward % move measured from window close (analogous to CMP)
    const fwdFromClose = forward.map((c) => ((c.c - windowClose) / windowClose) * 100);

    const fwdHighPct = forward.length
      ? ((Math.max(...forward.map((c) => c.h)) - windowClose) / windowClose) * 100
      : null;
    const fwdLowPct = forward.length
      ? ((Math.min(...forward.map((c) => c.l)) - windowClose) / windowClose) * 100
      : null;
    const fwdClosePct = forward.length
      ? ((forward[forward.length - 1].c - windowClose) / windowClose) * 100
      : null;

    const drawdown = window.reduce((min, c) => {
      const pct = ((c.l - windowOpen) / windowOpen) * 100;
      return Math.min(min, pct);
    }, 0);

    windows.push({
      startIdx: i,
      startTime: window[0].t,
      endTime: window[window.length - 1].tClose,
      startDate: new Date(window[0].t).toISOString().split('T')[0],
      endDate: new Date(window[window.length - 1].tClose).toISOString().split('T')[0],
      normed,
      fwdNormed: fwdSeriesFromOpen,
      fwdFromClose,
      fwdHighPct,
      fwdLowPct,
      fwdClosePct,
      drawdownPct: drawdown,
      openPrice: windowOpen,
      closePrice: windowClose,
    });
  }

  return windows;
}

// ─── 5. Find top-K non-overlapping distinct matches ───────────────────────────

export function findTopMatches(currentNormed, historicalWindows, k = 5, minSeparation = null, interval = '1d') {
  const winLen = currentNormed.length || 30;
  const isWeekly = interval === '1w';
  const minSep = minSeparation ?? Math.max(isWeekly ? 4 : 7, Math.floor(winLen * 0.5));
  const effectiveDays = winLen * (isWeekly ? 7 : 1);
  // Scale allowed RMSE with sqrt(duration) so weekly multi-month shapes get realistic % match scores
  const maxRmse = Math.max(25, Math.round(Math.sqrt(effectiveDays) * 4.2));

  const scored = historicalWindows
    .map((w) => ({
      ...w,
      dist: similarityScore(currentNormed, w.normed),
    }))
    .sort((a, b) => a.dist - b.dist);

  const picked = [];
  for (const cand of scored) {
    if (picked.length >= k) break;
    const tooClose = picked.some((p) => Math.abs(cand.startIdx - p.startIdx) < minSep);
    if (!tooClose) {
      picked.push({
        ...cand,
        matchPct: distToMatchPct(cand.dist, winLen, maxRmse),
      });
    }
  }

  return picked;
}

// ─── 6. Aggregate forward statistics & CMP target projections ─────────────────

function calcMedian(arr) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted.length % 2 === 0
    ? (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
    : sorted[Math.floor(sorted.length / 2)];
}

function calcMean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((s, v) => s + v, 0) / arr.length;
}

export function aggregateForwardStats(topMatches, currentPrice = null, forwardLen = 30) {
  if (!topMatches || topMatches.length === 0) return null;

  const valid = topMatches.filter((m) => m.fwdClosePct !== null);
  if (valid.length === 0) return null;

  const closes = valid.map((m) => m.fwdClosePct);
  const lows = valid.map((m) => m.fwdLowPct).filter((v) => v !== null);
  const highs = valid.map((m) => m.fwdHighPct).filter((v) => v !== null);

  const bullishMatches = valid.filter((m) => m.fwdClosePct > 0);
  const bearishMatches = valid.filter((m) => m.fwdClosePct <= 0);
  const bullishCount = bullishMatches.length;
  const bearishCount = bearishMatches.length;
  const bullishPct = Math.round((bullishCount / valid.length) * 100);
  const bearishPct = 100 - bullishPct;

  const dominantBias =
    bullishCount > bearishCount ? 'BULLISH' : bearishCount > bullishCount ? 'BEARISH' : 'NEUTRAL';

  const medianForwardClose = calcMedian(closes);
  const meanForwardClose = calcMean(closes);

  // Similarity-weighted expected close %
  const totalWeight = valid.reduce((s, m) => s + Math.max(1, m.matchPct || 50), 0);
  const weightedForwardClose =
    valid.reduce((s, m) => s + m.fwdClosePct * Math.max(1, m.matchPct || 50), 0) /
    (totalWeight || 1);

  // Majority-side average (e.g., average of the 4 bearish matches out of 5)
  const majorityPool =
    dominantBias === 'BEARISH'
      ? bearishMatches
      : dominantBias === 'BULLISH'
        ? bullishMatches
        : valid;
  const majorityMeanClose = calcMean(majorityPool.map((m) => m.fwdClosePct));
  const majorityMedianClose = calcMedian(majorityPool.map((m) => m.fwdClosePct));

  const meanDrawdown = calcMean(lows);
  const medianDrawdown = calcMedian(lows);
  const meanUpside = calcMean(highs);
  const medianUpside = calcMedian(highs);
  const maxUpside = highs.length ? Math.max(...highs) : 0;
  const maxDownside = lows.length ? Math.min(...lows) : 0;

  const toPrice = (pct) =>
    currentPrice ? Math.round(currentPrice * (1 + pct / 100)) : null;

  // Day-by-day similarity-weighted composite forward path from CMP (0% on day 0 -> day forwardLen)
  const compositePath = [{ day: 0, pct: 0, price: currentPrice ? Math.round(currentPrice) : null }];
  for (let d = 0; d < forwardLen; d++) {
    let wSum = 0;
    let vSum = 0;
    for (const m of valid) {
      const val = m.fwdFromClose?.[d];
      if (val !== undefined && val !== null) {
        const w = Math.max(1, m.matchPct || 50);
        wSum += w;
        vSum += val * w;
      }
    }
    const dayPct = wSum > 0 ? vSum / wSum : 0;
    compositePath.push({
      day: d + 1,
      pct: parseFloat(dayPct.toFixed(2)),
      price: toPrice(dayPct),
    });
  }

  return {
    n: valid.length,
    bullishCount,
    bearishCount,
    dominantBias,
    medianForwardClose: parseFloat(medianForwardClose.toFixed(2)),
    meanForwardClose: parseFloat(meanForwardClose.toFixed(2)),
    weightedForwardClose: parseFloat(weightedForwardClose.toFixed(2)),
    majorityMeanClose: parseFloat(majorityMeanClose.toFixed(2)),
    majorityMedianClose: parseFloat(majorityMedianClose.toFixed(2)),
    meanDrawdown: parseFloat(meanDrawdown.toFixed(2)),
    medianDrawdown: parseFloat(medianDrawdown.toFixed(2)),
    meanUpside: parseFloat(meanUpside.toFixed(2)),
    medianUpside: parseFloat(medianUpside.toFixed(2)),
    maxUpside: parseFloat(maxUpside.toFixed(2)),
    maxDownside: parseFloat(maxDownside.toFixed(2)),
    bullishPct,
    bearishPct,
    compositePath,
    targets: {
      cmp: currentPrice ? Math.round(currentPrice) : null,
      weightedClosePrice: toPrice(weightedForwardClose),
      medianClosePrice: toPrice(medianForwardClose),
      meanClosePrice: toPrice(meanForwardClose),
      majorityClosePrice: toPrice(majorityMeanClose),
      medianLowPrice: toPrice(medianDrawdown),
      meanLowPrice: toPrice(meanDrawdown),
      maxLowPrice: toPrice(maxDownside),
      medianHighPrice: toPrice(medianUpside),
      maxHighPrice: toPrice(maxUpside),
    },
  };
}

// ─── 7. Main Entry Point ─────────────────────────────────────────────────────

export function runFractalFinder(candles, { windowLen = 30, forwardLen = 30, k = 5, interval = '1d' } = {}) {
  if (candles.length < windowLen + forwardLen + 10) {
    throw new Error(`Need at least ${windowLen + forwardLen + 10} candles for fractal analysis`);
  }

  const cleanInterval = interval === '1w' ? '1w' : interval || '1d';
  const currentWindow = candles.slice(-windowLen);
  const currentNormed = normalizeWindow(currentWindow);
  const cmp = currentWindow[currentWindow.length - 1].c;

  const currentInfo = {
    startDate: new Date(currentWindow[0].t).toISOString().split('T')[0],
    endDate: new Date(currentWindow[currentWindow.length - 1].tClose).toISOString().split('T')[0],
    openPrice: currentWindow[0].o,
    closePrice: cmp,
    returnPct: parseFloat((((cmp - currentWindow[0].o) / currentWindow[0].o) * 100).toFixed(2)),
    drawdownPct: parseFloat(
      (((Math.min(...currentWindow.map((c) => c.l)) - currentWindow[0].o) / currentWindow[0].o) * 100).toFixed(2)
    ),
    normed: currentNormed,
  };

  const historicalWindows = extractHistoricalWindows(candles, windowLen, forwardLen);
  const topMatches = findTopMatches(currentNormed, historicalWindows, k, null, cleanInterval);
  const forwardStats = aggregateForwardStats(topMatches, cmp, forwardLen);

  return {
    engineVersion: FRACTAL_ENGINE_VERSION,
    interval: cleanInterval,
    unit: cleanInterval === '1w' ? 'W' : 'D',
    windowLen,
    forwardLen,
    historyDays: candles.length,
    historyBars: candles.length,
    historyStart: new Date(candles[0].t).toISOString().split('T')[0],
    current: currentInfo,
    topMatches: topMatches.map((m) => ({
      startDate: m.startDate,
      endDate: m.endDate,
      matchPct: m.matchPct,
      dist: parseFloat(m.dist.toFixed(2)),
      openPrice: m.openPrice,
      closePrice: m.closePrice,
      drawdownPct: parseFloat(m.drawdownPct.toFixed(2)),
      fwdClosePct: m.fwdClosePct !== null ? parseFloat(m.fwdClosePct.toFixed(2)) : null,
      fwdHighPct: m.fwdHighPct !== null ? parseFloat(m.fwdHighPct.toFixed(2)) : null,
      fwdLowPct: m.fwdLowPct !== null ? parseFloat(m.fwdLowPct.toFixed(2)) : null,
      normed: m.normed,
      fwdNormed: m.fwdNormed,
    })),
    forwardStats,
  };
}

// ─── 8. Weekly Open → Weekly Close (7D Cohort Scan across 3 Years) ───────────

function getUtcMondayKey(tsMs) {
  const d = new Date(tsMs);
  const offsetToMon = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - offsetToMon);
}

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function runWeeklyOpen7dStudy(dailyCandles, { lookbackYears = 3, topK = 6 } = {}) {
  if (!dailyCandles || dailyCandles.length < 120) {
    throw new Error('Need at least 120 daily candles for Weekly Open 7D scan');
  }

  // Group daily candles strictly into UTC Monday-to-Sunday weeks
  const bucketMap = new Map();
  for (const c of dailyCandles) {
    const monKey = getUtcMondayKey(c.t);
    if (!bucketMap.has(monKey)) bucketMap.set(monKey, []);
    bucketMap.get(monKey).push(c);
  }

  const orderedWeeks = Array.from(bucketMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([monKey, bars]) => ({
      monKey,
      startDate: new Date(monKey).toISOString().split('T')[0],
      bars: bars.sort((a, b) => a.t - b.t),
    }));

  if (orderedWeeks.length < 20) {
    throw new Error('Not enough weekly buckets for 7D study');
  }

  const activeWeek = orderedWeeks[orderedWeeks.length - 1];
  const K = Math.max(1, Math.min(7, activeWeek.bars.length));
  const activeBars = activeWeek.bars.slice(0, K);
  const curOpen = activeBars[0].o;
  const cmp = activeBars[activeBars.length - 1].c;
  const curHigh = Math.max(...activeBars.map((c) => c.h));
  const curLow = Math.min(...activeBars.map((c) => c.l));
  const curRet = ((cmp - curOpen) / curOpen) * 100;
  const curHighPct = ((curHigh - curOpen) / curOpen) * 100;
  const curLowPct = ((curLow - curOpen) / curOpen) * 100;
  const curNormed = activeBars.map((c) => ((c.c - curOpen) / curOpen) * 100);

  // Collect complete Mon-Sun weeks paired with their immediate next week across last N years
  const allCompletePairs = [];
  for (let i = 0; i < orderedWeeks.length - 2; i++) {
    const w = orderedWeeks[i];
    const nextW = orderedWeeks[i + 1];
    if (w.bars.length === 7 && nextW.bars.length === 7 && nextW.monKey === w.monKey + 7 * 86400000) {
      allCompletePairs.push({ w, nextW });
    }
  }

  const maxWeeks = lookbackYears * 52;
  const recentPairs = allCompletePairs.slice(-maxWeeks);
  if (recentPairs.length < 12) {
    throw new Error('Not enough complete 7-day calendar weeks in lookback');
  }

  const maxRmse = Math.max(12, Math.abs(curRet) * 0.9, Math.round(Math.sqrt(K) * 4.5));

  const evaluated = recentPairs.map(({ w, nextW }) => {
    const wOpen = w.bars[0].o;
    const wClose = w.bars[6].c;
    const wHigh = Math.max(...w.bars.map((c) => c.h));
    const wLow = Math.min(...w.bars.map((c) => c.l));

    const sliceK = w.bars.slice(0, K);
    const barAtK = sliceK[K - 1];
    const retAtK = ((barAtK.c - wOpen) / wOpen) * 100;
    const highAtK = Math.max(...sliceK.map((c) => c.h));
    const lowAtK = Math.min(...sliceK.map((c) => c.l));
    const highPctAtK = ((highAtK - wOpen) / wOpen) * 100;
    const lowPctAtK = ((lowAtK - wOpen) / wOpen) * 100;
    const normedK = sliceK.map((c) => ((c.c - wOpen) / wOpen) * 100);

    // Rest of THAT same week (Day K+1 .. Sunday)
    const restBars = w.bars.slice(K);
    const midLowHeld = restBars.length === 0 ? true : Math.min(...restBars.map((c) => c.l)) >= lowAtK;
    const midHighHeld = restBars.length === 0 ? true : Math.max(...restBars.map((c) => c.h)) <= highAtK;
    const fullWeekRet = ((wClose - wOpen) / wOpen) * 100;

    // Next Mon-Sun week following this week
    const nClose = nextW.bars[6].c;
    const nHigh = Math.max(...nextW.bars.map((c) => c.h));
    const nLow = Math.min(...nextW.bars.map((c) => c.l));
    const nextLowHeld = nLow >= wLow;
    const nextHighHeld = nHigh <= wHigh;
    const nextHighSwept = nHigh > wHigh;
    const nextWeekRet = ((nClose - wClose) / wClose) * 100;
    const nextWeekHighPct = ((nHigh - wClose) / wClose) * 100;
    const nextWeekLowPct = ((nLow - wClose) / wClose) * 100;

    // 7 days immediately forward from Day K (for CMP composite curve & overlay)
    const fwd7Bars = [...restBars, ...nextW.bars].slice(0, 7);
    const baseAtK = barAtK.c || 1;
    const fwdFromClose = fwd7Bars.map((c) => ((c.c - baseAtK) / baseAtK) * 100);
    const fwdNormed = fwd7Bars.map((c) => ((c.c - wOpen) / wOpen) * 100);
    const fwdHighPct = fwd7Bars.length
      ? ((Math.max(...fwd7Bars.map((c) => c.h)) - baseAtK) / baseAtK) * 100
      : 0;
    const fwdLowPct = fwd7Bars.length
      ? ((Math.min(...fwd7Bars.map((c) => c.l)) - baseAtK) / baseAtK) * 100
      : 0;
    const fwdClosePct = fwd7Bars.length
      ? ((fwd7Bars[fwd7Bars.length - 1].c - baseAtK) / baseAtK) * 100
      : 0;

    const shapeRmse = similarityScore(curNormed, normedK) / Math.sqrt(K);
    const retDiff = Math.abs(retAtK - curRet);
    const rangeDiff = (Math.abs(highPctAtK - curHighPct) + Math.abs(lowPctAtK - curLowPct)) * 0.5;
    const score = shapeRmse * 0.6 + retDiff * 0.65 + rangeDiff * 0.3;
    const matchPct = distToMatchPct(score * Math.sqrt(K), K, maxRmse);

    return {
      startDate: w.startDate,
      endDate: new Date(w.bars[6].tClose).toISOString().split('T')[0],
      openPrice: wOpen,
      closePrice: wClose,
      retAtK: parseFloat(retAtK.toFixed(2)),
      fullWeekRet: parseFloat(fullWeekRet.toFixed(2)),
      drawdownPct: parseFloat(lowPctAtK.toFixed(2)),
      highPctAtK: parseFloat(highPctAtK.toFixed(2)),
      midLowHeld,
      midHighHeld,
      nextLowHeld,
      nextHighHeld,
      nextHighSwept,
      nextWeekRet: parseFloat(nextWeekRet.toFixed(2)),
      nextWeekHighPct: parseFloat(nextWeekHighPct.toFixed(2)),
      nextWeekLowPct: parseFloat(nextWeekLowPct.toFixed(2)),
      normed: normedK,
      fwdNormed,
      fwdFromClose,
      fwdHighPct: parseFloat(fwdHighPct.toFixed(2)),
      fwdLowPct: parseFloat(fwdLowPct.toFixed(2)),
      fwdClosePct: parseFloat(fwdClosePct.toFixed(2)),
      retDiff,
      score,
      dist: parseFloat(score.toFixed(2)),
      matchPct,
    };
  });

  // Select ALL weeks from the 3-year lookback that performed like the active week
  const isDirectional = Math.abs(curRet) >= 1.5;
  const retTol = Math.max(3.0, Math.abs(curRet) * 0.55);
  let cohort = [];
  let criteriaLabel = '';

  if (isDirectional) {
    const dirPool = evaluated
      .filter((e) => (curRet < 0 ? e.retAtK <= -0.75 : e.retAtK >= 0.75))
      .sort((a, b) => a.score - b.score);
    const tight = dirPool.filter((e) => e.retDiff <= retTol);
    if (tight.length >= 10) {
      cohort = tight;
      criteriaLabel = `All ${tight.length} weeks within ±${retTol.toFixed(1)}% of this week's ${curRet >= 0 ? '+' : ''}${curRet.toFixed(1)}% move (Mon–${WEEKDAY_LABELS[K - 1]})`;
    } else {
      cohort = dirPool.slice(0, Math.min(18, dirPool.length));
      criteriaLabel = `Closest ${cohort.length} same-direction ${curRet < 0 ? 'down' : 'up'} weeks (Mon–${WEEKDAY_LABELS[K - 1]})`;
    }
  } else {
    const tightFlat = evaluated
      .filter((e) => Math.abs(e.retAtK - curRet) <= 2.5)
      .sort((a, b) => a.score - b.score);
    if (tightFlat.length >= 10) {
      cohort = tightFlat;
      criteriaLabel = `All ${tightFlat.length} quiet/flat weeks within ±2.5% by ${WEEKDAY_LABELS[K - 1]}`;
    } else {
      cohort = evaluated.slice().sort((a, b) => a.score - b.score).slice(0, Math.min(20, evaluated.length));
      criteriaLabel = `Closest ${cohort.length} weeks matching Mon–${WEEKDAY_LABELS[K - 1]} structure`;
    }
  }

  const n = cohort.length;
  const pctOf = (cnt) => (n > 0 ? Math.round((cnt / n) * 100) : 0);
  const toPrice = (pct, base = cmp) => (base ? Math.round(base * (1 + pct / 100)) : null);

  // Rest-of-Week breakdown (Day K+1 .. Sun)
  const midLowHeldCount = cohort.filter((w) => w.midLowHeld).length;
  const midHighHeldCount = cohort.filter((w) => w.midHighHeld).length;
  const sunGreenCount = cohort.filter((w) => w.fullWeekRet > 0).length;
  const sunRedCount = n - sunGreenCount;
  const medFullWeekRet = calcMedian(cohort.map((w) => w.fullWeekRet));

  // Next-Week (Mon-Sun) Low / High hold & follow-through breakdown
  const nextLowHeldCount = cohort.filter((w) => w.nextLowHeld).length;
  const nextHighHeldCount = cohort.filter((w) => w.nextHighHeld).length;
  const nextHighSweptCount = n - nextHighHeldCount;
  const nextBullCount = cohort.filter((w) => w.nextWeekRet > 0).length;
  const nextBearCount = n - nextBullCount;
  const medNextRet = calcMedian(cohort.map((w) => w.nextWeekRet));
  const meanNextRet = calcMean(cohort.map((w) => w.nextWeekRet));
  const medNextHighPct = calcMedian(cohort.map((w) => w.nextWeekHighPct));
  const medNextLowPct = calcMedian(cohort.map((w) => w.nextWeekLowPct));

  // Swing combinations in the following week
  const bullReversalCount = cohort.filter((w) => w.nextLowHeld && w.nextHighSwept).length;
  const bearBreakCount = cohort.filter((w) => !w.nextLowHeld && w.nextHighHeld).length;
  const outsideSweepCount = cohort.filter((w) => !w.nextLowHeld && w.nextHighSwept).length;
  const insideWeekCount = cohort.filter((w) => w.nextLowHeld && w.nextHighHeld).length;

  const topMatches = cohort.slice(0, topK);
  const forwardStats = aggregateForwardStats(cohort, cmp, 7);

  return {
    engineVersion: FRACTAL_ENGINE_VERSION,
    mode: '7d_weekly_open',
    interval: '1d',
    unit: 'D',
    windowLen: 7,
    forwardLen: 7,
    lookbackYears,
    totalWeeksScanned: recentPairs.length,
    historyDays: dailyCandles.length,
    historyBars: dailyCandles.length,
    historyStart: recentPairs[0].w.startDate,
    current: {
      startDate: activeWeek.startDate,
      endDate: new Date(activeBars[activeBars.length - 1].tClose).toISOString().split('T')[0],
      daysElapsed: K,
      daysRemaining: 7 - K,
      weekdayLabel: WEEKDAY_LABELS[K - 1],
      openPrice: curOpen,
      closePrice: cmp,
      highPrice: curHigh,
      lowPrice: curLow,
      returnPct: parseFloat(curRet.toFixed(2)),
      drawdownPct: parseFloat(curLowPct.toFixed(2)),
      upsidePct: parseFloat(curHighPct.toFixed(2)),
      normed: curNormed,
    },
    cohortStats: {
      matchedCount: n,
      totalWeeksScanned: recentPairs.length,
      criteriaLabel,
      restOfWeek: {
        active: K < 7,
        daysRemaining: 7 - K,
        lowHeldCount: midLowHeldCount,
        lowHeldPct: pctOf(midLowHeldCount),
        lowSweptPct: 100 - pctOf(midLowHeldCount),
        highHeldCount: midHighHeldCount,
        highHeldPct: pctOf(midHighHeldCount),
        highSweptPct: 100 - pctOf(midHighHeldCount),
        sunGreenCount,
        sunRedCount,
        sunGreenPct: pctOf(sunGreenCount),
        sunRedPct: 100 - pctOf(sunGreenCount),
        medianFullWeekRet: parseFloat(medFullWeekRet.toFixed(2)),
        projectedSunCloseFromOpen: toPrice(medFullWeekRet, curOpen),
      },
      nextWeek: {
        lowHeldCount: nextLowHeldCount,
        lowHeldPct: pctOf(nextLowHeldCount),
        lowSweptCount: n - nextLowHeldCount,
        lowSweptPct: 100 - pctOf(nextLowHeldCount),
        highHeldCount: nextHighHeldCount,
        highHeldPct: pctOf(nextHighHeldCount),
        highSweptCount: nextHighSweptCount,
        highSweptPct: pctOf(nextHighSweptCount),
        bullCount: nextBullCount,
        bearCount: nextBearCount,
        bullPct: pctOf(nextBullCount),
        bearPct: 100 - pctOf(nextBullCount),
        medianRet: parseFloat(medNextRet.toFixed(2)),
        meanRet: parseFloat(meanNextRet.toFixed(2)),
        medianHighPct: parseFloat(medNextHighPct.toFixed(2)),
        medianLowPct: parseFloat(medNextLowPct.toFixed(2)),
        projectedCloseFromCmp: toPrice(medNextRet, cmp),
        projectedHighFromCmp: toPrice(medNextHighPct, cmp),
        projectedLowFromCmp: toPrice(medNextLowPct, cmp),
      },
      combos: {
        bullReversalPct: pctOf(bullReversalCount),
        bearBreakPct: pctOf(bearBreakCount),
        outsideSweepPct: pctOf(outsideSweepCount),
        insideWeekPct: pctOf(insideWeekCount),
      },
    },
    matchingWeeks: cohort
      .slice()
      .sort((a, b) => (a.startDate < b.startDate ? 1 : -1))
      .map((w) => ({
        startDate: w.startDate,
        endDate: w.endDate,
        matchPct: w.matchPct,
        retAtK: w.retAtK,
        fullWeekRet: w.fullWeekRet,
        midLowHeld: w.midLowHeld,
        midHighHeld: w.midHighHeld,
        nextLowHeld: w.nextLowHeld,
        nextHighHeld: w.nextHighHeld,
        nextWeekRet: w.nextWeekRet,
      })),
    topMatches: topMatches.map((m) => ({
      startDate: m.startDate,
      endDate: m.endDate,
      matchPct: m.matchPct,
      dist: m.dist,
      openPrice: m.openPrice,
      closePrice: m.closePrice,
      drawdownPct: m.drawdownPct,
      fwdClosePct: m.fwdClosePct,
      fwdHighPct: m.fwdHighPct,
      fwdLowPct: m.fwdLowPct,
      normed: m.normed,
      fwdNormed: m.fwdNormed,
    })),
    forwardStats,
  };
}

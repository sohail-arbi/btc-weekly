import { NextResponse } from 'next/server';

export const maxDuration = 60;

/**
 * Spot buy/sell flow for one UTC hour, in 1-minute steps, counted from every Coinbase trade.
 * Coinbase has no ready-made buy volume, so trades are read page by page (public limit: 10 requests/s).
 * Finished hours never change, so they are cached for good.
 */
const PRODUCTS = new Set(['BTC-USD', 'ETH-USD', 'SOL-USD']);
const HOUR_MS = 3600000;
const STEP_MS = 60000;
const STEPS = 60;
const MAX_AGE_MS = 31 * 24 * HOUR_MS;
const PAGE = 1000;
const REQUEST_GAP_MS = 140;
/** Pause for everyone after Coinbase says we are too fast */
const COOL_DOWN_MS = 1500;
const TIME_BUDGET_MS = 42000;
const PARALLEL = 6;
const MAX_CACHED_HOURS = 400;

const hours = new Map();
const running = new Map();
let nextSlot = 0;

async function getJson(url) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    const now = Date.now();
    const at = Math.max(now, nextSlot);
    nextSlot = at + REQUEST_GAP_MS;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'WolfTerminal/3.0' },
        signal: AbortSignal.timeout(10000),
        cache: 'no-store',
      });
      if (res.ok) return await res.json();
      lastError = new Error(`Coinbase answered ${res.status}`);
      if (res.status === 429) nextSlot = Math.max(nextSlot, Date.now() + COOL_DOWN_MS);
      else if (res.status < 500) break;
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
  }
  throw lastError;
}

/** Id of the last trade at or before a time */
async function lastTradeId(product, ms) {
  const end = Math.floor(ms / 1000);
  const url = `https://api.coinbase.com/api/v3/brokerage/market/products/${product}/ticker?limit=1&start=${end - 3600}&end=${end}`;
  const id = Number((await getJson(url))?.trades?.[0]?.trade_id);
  if (!Number.isFinite(id)) throw new Error('Coinbase returned no trades for this hour');
  return id;
}

function addTrades(state, trades, afterId) {
  for (const t of trades) {
    const id = Number(t.trade_id);
    if (id <= afterId) continue;
    const ms = Date.parse(t.time);
    const i = Math.max(0, Math.min(STEPS - 1, Math.floor((ms - state.start) / STEP_MS)));
    // "side" is the resting order, so a "sell" trade means someone bought at market
    const size = Number(t.size);
    state.delta[i] += t.side === 'sell' ? size : -size;
    if (id > state.closeId[i]) {
      state.closeId[i] = id;
      state.close[i] = Number(t.price);
    }
  }
}

async function loadHour(product, start) {
  const key = `${product}:${start}`;
  const end = start + HOUR_MS;
  let state = hours.get(key);
  if (state?.complete) return state;
  if (!state) {
    state = {
      start,
      delta: Array(STEPS).fill(0),
      close: Array(STEPS).fill(null),
      closeId: Array(STEPS).fill(0),
      doneId: await lastTradeId(product, start),
      pages: [],
      complete: false,
    };
    hours.set(key, state);
    if (hours.size > MAX_CACHED_HOURS) hours.delete(hours.keys().next().value);
  }

  const deadline = Date.now() + TIME_BUDGET_MS;
  if (!state.pages.length) {
    // Small delay so late trades of a just-finished hour are included
    const finished = Date.now() > end + 5000;
    const toId = await lastTradeId(product, finished ? end : Date.now());
    for (let cursor = toId + 1; cursor > state.doneId + 1; cursor -= PAGE) {
      state.pages.push({ cursor, afterId: Math.max(state.doneId, cursor - PAGE - 1) });
    }
    state.doneId = Math.max(state.doneId, toId);
    state.finishing = finished;
  }

  // A refused page goes back in the queue. Whatever is left when time runs out is finished by the next request.
  let failures = 0;
  let lastError = null;
  const total = state.pages.length;
  const worker = async () => {
    while (state.pages.length && Date.now() < deadline && failures < 25) {
      const page = state.pages.pop();
      try {
        const url = `https://api.exchange.coinbase.com/products/${product}/trades?limit=${PAGE}&after=${page.cursor}`;
        addTrades(state, await getJson(url), page.afterId);
      } catch (err) {
        state.pages.unshift(page);
        failures++;
        lastError = err;
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  // No progress at all means Coinbase is not reachable
  if (lastError && state.pages.length === total) throw lastError;
  if (!state.pages.length && state.finishing) state.complete = true;
  return state;
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const product = searchParams.get('product') || 'BTC-USD';
  const start = Number(searchParams.get('start'));
  const now = Date.now();
  if (!PRODUCTS.has(product) || !Number.isInteger(start) || start % HOUR_MS !== 0 || start > now || start < now - MAX_AGE_MS) {
    return NextResponse.json({ success: false, error: 'Unknown coin or hour.' }, { status: 400 });
  }

  const key = `${product}:${start}`;
  const round = (list) => list.map((v) => Number(v.toFixed(4)));
  try {
    if (!running.has(key)) running.set(key, loadHour(product, start).finally(() => running.delete(key)));
    const state = await running.get(key);
    const pending = state.pages.length > 0;
    return NextResponse.json(
      { success: true, start, pending, complete: state.complete, delta: round(state.delta), close: state.close },
      {
        headers: {
          'Cache-Control': state.complete
            ? 'public, max-age=86400, s-maxage=2592000, immutable'
            : pending
              ? 'no-store'
              : 'public, max-age=0, s-maxage=30',
        },
      }
    );
  } catch (err) {
    console.error('[coinbase-flow]', err?.message);
    return NextResponse.json({ success: false, error: 'Coinbase did not answer. Try again shortly.' }, { status: 502 });
  }
}

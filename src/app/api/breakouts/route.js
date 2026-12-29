import { NextResponse } from 'next/server';
import { scanTrendBreaks } from '@/lib/trendScanner';

export const maxDuration = 60;

/** Hundreds of coins on 1h and 4h: nothing changes fast enough to scan more often */
const FRESH_MS = 180000;
let latest = null;
let running = null;

export async function GET(request) {
  // Reading the request keeps this route from being prerendered at build time
  void request.headers.get('accept');
  try {
    if (!latest || Date.now() - latest.scannedAt >= FRESH_MS) {
      running ??= scanTrendBreaks().finally(() => {
        running = null;
      });
      latest = await running;
    }
    return NextResponse.json({ success: true, ...latest }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=170, stale-while-revalidate=600' } });
  } catch (err) {
    console.error('[breakouts]', err?.message);
    return NextResponse.json({ success: false, error: 'The exchanges did not answer. Try again shortly.' }, { status: 502 });
  }
}

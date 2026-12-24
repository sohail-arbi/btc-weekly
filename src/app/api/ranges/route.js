import { NextResponse } from 'next/server';
import { scanRanges } from '@/lib/rangeScanner';

export const maxDuration = 60;

const FRESH_MS = 60000;
let latest = null;
let running = null;

export async function GET(request) {
  // Reading the request keeps this route from being prerendered at build time
  void request.headers.get('accept');
  try {
    if (!latest || Date.now() - latest.scannedAt >= FRESH_MS) {
      running ??= scanRanges().finally(() => {
        running = null;
      });
      latest = await running;
    }
    return NextResponse.json({ success: true, ...latest }, { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=45' } });
  } catch (err) {
    console.error('[ranges]', err?.message);
    return NextResponse.json({ success: false, error: 'The exchanges did not answer. Try again shortly.' }, { status: 502 });
  }
}

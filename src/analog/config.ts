export type ExchangeId = 'binance' | 'bybit';
export type MatchMode = 'similarHighs' | 'similarLows';
export type LookbackOption = '6m' | '1y' | '2y' | '3y' | '5y';
export type DayFilter = 'weekdays' | 'all' | 'custom';

export interface AnalogConfig {
  exchange: ExchangeId;
  symbol: string;
  /** null = live mode (latest completed UTC hour; falls back to yesterday at 8 if < 2h completed) */
  compareAtHour: number | null;
  /** Fallback hour when today's session has < 2 completed UTC hours */
  youngSessionFallbackHour: number;
  matchMode: MatchMode;
  lookback: LookbackOption;
  dayFilter: DayFilter;
  /** UTC weekdays 0=Sun..6=Sat used when dayFilter === 'custom' */
  customWeekdays: number[];
  /** Starting tolerance (%) applied to both highSoFar% and currentFromHigh% (mirrored for lows) */
  tolerancePct: number;
  /** Minimum matches before auto-widening tolerance */
  minSampleSize: number;
  /** Step size (%) for auto-widening tolerance */
  toleranceStepPct: number;
  /** Max tolerance (%) allowed during auto-widening */
  maxTolerancePct: number;
  /** Percentile (0–100) of kept-days max retrace used for KEY HIGH / KEY LOW */
  keyLevelPercentile: number;
  /** HH:MM UTC string used as timing cutoff (default NY open 14:30 UTC) */
  timingCutoffUtc: string;
  /** Extension percentiles projected on breakout days */
  extensionPercentiles: [number, number, number];
  /** Optional filter requiring hourOfHighSoFar / hourOfLowSoFar within ±2h */
  filterHourOfExtreme: boolean;
  /** Tolerance in hours when filterHourOfExtreme is enabled */
  hourOfExtremeWindow: number;
  /** Panel display mode */
  viewMode: 'simple' | 'detailed';
}

export const ANALOG_CONFIG_STORAGE_KEY = 'wolf_analog_explorer_config_v1';

export const DEFAULT_ANALOG_CONFIG: AnalogConfig = {
  exchange: 'binance',
  symbol: 'BTCUSDT',
  compareAtHour: null, // Live mode ("Latest – Nh in")
  youngSessionFallbackHour: 8,
  matchMode: 'similarHighs',
  lookback: '5y',
  dayFilter: 'weekdays', // Mon–Fri UTC
  customWeekdays: [1, 2, 3, 4, 5],
  tolerancePct: 0.5,
  minSampleSize: 30,
  toleranceStepPct: 0.25,
  maxTolerancePct: 1.5,
  keyLevelPercentile: 80,
  timingCutoffUtc: '14:30',
  extensionPercentiles: [25, 50, 75],
  filterHourOfExtreme: false,
  hourOfExtremeWindow: 2,
  viewMode: 'detailed',
};

export function sanitizeSymbol(raw: string | undefined | null): string {
  if (!raw) return DEFAULT_ANALOG_CONFIG.symbol;
  const cleaned = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
  return cleaned || DEFAULT_ANALOG_CONFIG.symbol;
}

export function sanitizeConfig(partial: Partial<AnalogConfig> | null | undefined): AnalogConfig {
  const src = partial && typeof partial === 'object' ? partial : {};
  const exchange: ExchangeId = src.exchange === 'bybit' ? 'bybit' : 'binance';
  const matchMode: MatchMode = src.matchMode === 'similarLows' ? 'similarLows' : 'similarHighs';
  const lookback: LookbackOption =
    src.lookback === '6m' ||
    src.lookback === '1y' ||
    src.lookback === '2y' ||
    src.lookback === '3y' ||
    src.lookback === '5y'
      ? src.lookback
      : '5y';
  const dayFilter: DayFilter =
    src.dayFilter === 'all' || src.dayFilter === 'custom' || src.dayFilter === 'weekdays'
      ? src.dayFilter
      : 'weekdays';

  const compareAtHour =
    src.compareAtHour === null || src.compareAtHour === undefined
      ? null
      : Math.max(1, Math.min(23, Math.round(Number(src.compareAtHour) || 8)));

  const customWeekdays = Array.isArray(src.customWeekdays)
    ? Array.from(new Set(src.customWeekdays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort()
    : [1, 2, 3, 4, 5];

  const tolerancePct = Math.max(
    0.1,
    Math.min(5, Number.isFinite(Number(src.tolerancePct)) ? Number(src.tolerancePct) : DEFAULT_ANALOG_CONFIG.tolerancePct)
  );

  const keyLevelPercentile = Math.max(
    50,
    Math.min(99, Number.isFinite(Number(src.keyLevelPercentile)) ? Math.round(Number(src.keyLevelPercentile)) : 80)
  );

  const timingCutoffUtc =
    typeof src.timingCutoffUtc === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(src.timingCutoffUtc)
      ? src.timingCutoffUtc
      : DEFAULT_ANALOG_CONFIG.timingCutoffUtc;

  const viewMode = src.viewMode === 'simple' ? 'simple' : 'detailed';

  return {
    ...DEFAULT_ANALOG_CONFIG,
    exchange,
    symbol: sanitizeSymbol(src.symbol),
    compareAtHour,
    matchMode,
    lookback,
    dayFilter,
    customWeekdays: customWeekdays.length > 0 ? customWeekdays : [1, 2, 3, 4, 5],
    tolerancePct,
    keyLevelPercentile,
    timingCutoffUtc,
    filterHourOfExtreme: Boolean(src.filterHourOfExtreme),
    viewMode,
  };
}

export function loadAnalogConfig(): AnalogConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_ANALOG_CONFIG };
  try {
    const raw = window.localStorage.getItem(ANALOG_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ANALOG_CONFIG };
    // Always start in live Auto UTC mode on page load; manual compareAtHour only lasts for the current view.
    return { ...sanitizeConfig(JSON.parse(raw)), compareAtHour: null };
  } catch {
    return { ...DEFAULT_ANALOG_CONFIG };
  }
}

export function saveAnalogConfig(config: AnalogConfig): void {
  if (typeof window === 'undefined') return;
  try {
    const sanitized = { ...sanitizeConfig(config), compareAtHour: null };
    window.localStorage.setItem(ANALOG_CONFIG_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function parseTimingCutoffMinutes(hhmm: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm || '14:30');
  if (!match) return 14 * 60 + 30;
  return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
}

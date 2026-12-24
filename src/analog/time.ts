/** Pure UTC ↔ PKT (Pakistan Standard Time, always UTC+5, no DST) formatting helpers */

export const PKT_OFFSET_HOURS = 5;

/** Formats integer UTC hour (0..24) as "HH:00" */
export function formatUtcHour(hour: number): string {
  if (hour === 24) return '24:00';
  const h = ((Math.round(hour) % 24) + 24) % 24;
  return `${String(h).padStart(2, '0')}:00`;
}

/** Converts integer UTC hour (0..24) to PKT "HH:00" */
export function utcHourToPkt(hour: number): string {
  const h = (((Math.round(hour) + PKT_OFFSET_HOURS) % 24) + 24) % 24;
  return `${String(h).padStart(2, '0')}:00`;
}

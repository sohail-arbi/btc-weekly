/** Pure UTC ↔ PKT (Pakistan Standard Time, always UTC+5, no DST) formatting helpers */

export const PKT_OFFSET_HOURS = 5;
export const PKT_OFFSET_MS = PKT_OFFSET_HOURS * 60 * 60 * 1000;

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

/** Converts "HH:MM" UTC string to PKT "HH:MM" string */
export function utcHhmmToPkt(hhmm: string): string {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm || '00:00');
  if (!match) return hhmm;
  const h = (parseInt(match[1], 10) + PKT_OFFSET_HOURS) % 24;
  return `${String(h).padStart(2, '0')}:${match[2]}`;
}

/** Formats UTC HH:MM with PKT companion: "14:30 UTC (19:30 PKT)" */
export function formatUtcHhmmWithPkt(hhmm: string): string {
  return `${hhmm} UTC (${utcHhmmToPkt(hhmm)} PKT)`;
}

/** Formats UTC hour with PKT companion: "05:00 UTC (10:00 PKT)" */
export function formatUtcHourWithPkt(hour: number): string {
  return `${formatUtcHour(hour)} UTC (${utcHourToPkt(hour)} PKT)`;
}

/** Formats fractional UTC hour (e.g. 4.25 -> "04:15 UTC / 09:15 PKT") */
export function formatFractionalUtcHourWithPkt(hourFloat: number): string {
  const totalMin = ((Math.round(hourFloat * 60) % 1440) + 1440) % 1440;
  const uh = Math.floor(totalMin / 60);
  const um = totalMin % 60;
  const pktMin = (totalMin + PKT_OFFSET_HOURS * 60) % 1440;
  const ph = Math.floor(pktMin / 60);
  const pm = pktMin % 60;
  return `${String(uh).padStart(2, '0')}:${String(um).padStart(2, '0')} UTC / ${String(ph).padStart(2, '0')}:${String(pm).padStart(2, '0')} PKT`;
}

/** Formats a UTC ms timestamp as "YYYY-MM-DD HH:MM UTC (HH:MM PKT)" */
export function formatTimestampUtcPkt(ms: number | null | undefined): string {
  if (!ms) return '--';
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const uh = String(d.getUTCHours()).padStart(2, '0');
  const um = String(d.getUTCMinutes()).padStart(2, '0');

  const p = new Date(ms + PKT_OFFSET_MS);
  const ph = String(p.getUTCHours()).padStart(2, '0');
  const pm = String(p.getUTCMinutes()).padStart(2, '0');

  return `${y}-${m}-${day} ${uh}:${um} UTC (${ph}:${pm} PKT)`;
}

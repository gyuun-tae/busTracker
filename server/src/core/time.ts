const KST_OFFSET = 9 * 3600_000;

export type DayType = 'wd' | 'sat' | 'sun';

/** fixed-date Korean public holidays (lunar holidays not included) -> treated like Sunday */
const FIXED_HOLIDAYS = new Set(['01-01', '03-01', '05-05', '06-06', '08-15', '10-03', '10-09', '12-25']);

export function kst(ts: number) {
  const d = new Date(ts + KST_OFFSET);
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    dow: d.getUTCDay(),
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

export function kstDate(ts: number): string {
  const k = kst(ts);
  return `${k.y}-${pad(k.mo)}-${pad(k.d)}`;
}

export function kstHour(ts: number): number {
  return kst(ts).hour;
}

export function kstMinuteOfDay(ts: number): number {
  const k = kst(ts);
  return k.hour * 60 + k.minute;
}

/** epoch ms of 00:00 KST of the day containing ts */
export function kstMidnight(ts: number): number {
  return Math.floor((ts + KST_OFFSET) / 86_400_000) * 86_400_000 - KST_OFFSET;
}

export function dayType(ts: number): DayType {
  const k = kst(ts);
  if (k.dow === 0 || FIXED_HOLIDAYS.has(`${pad(k.mo)}-${pad(k.d)}`)) return 'sun';
  if (k.dow === 6) return 'sat';
  return 'wd';
}

export function inQuietHours(ts: number, quiet: [number, number]): boolean {
  const h = kstHour(ts);
  const [a, b] = quiet;
  return a <= b ? h >= a && h < b : h >= a || h < b;
}

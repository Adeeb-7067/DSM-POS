import { IST_TIMEZONE } from '../../../source-of-truth/src/index';

export { IST_TIMEZONE };

export interface IstDate {
  year: number;
  month: number;
  day: number;
}

/** Calendar date in Asia/Kolkata. Financial year and "today" use this, never UTC. */
export function istDate(date = new Date()): IstDate {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const read = (type: string) => {
    const part = parts.find((item) => item.type === type);
    return Number(part?.value ?? '0');
  };
  return { year: read('year'), month: read('month'), day: read('day') };
}

/** FY label for document numbers. 11 Dec 2026 → "26-27". 31 Mar 2026 IST → "25-26". */
export function financialYearLabel(date = new Date()): string {
  const { year, month } = istDate(date);
  const start = month >= 4 ? year : year - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
}

/** Midnight IST for a `YYYY-MM-DD` day. Null when the text is not that calendar day. */
export function istMidnight(day: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const dayOfMonth = Number(match[3]);
  if (month < 1 || month > 12 || dayOfMonth < 1 || dayOfMonth > 31) return null;
  const instant = new Date(Date.UTC(year, month - 1, dayOfMonth, 0, 0, 0) - 5.5 * 60 * 60 * 1000);
  const check = istDate(instant);
  if (check.year !== year || check.month !== month || check.day !== dayOfMonth) return null;
  return instant;
}

/** Midnight at the start of an IST day, as a UTC instant. offsetDays 0 is today, -1 is yesterday. */
export function istDayStart(offsetDays = 0): Date {
  const today = istDate();
  const noonUtc = Date.UTC(today.year, today.month - 1, today.day, 12, 0, 0);
  const shifted = new Date(noonUtc + offsetDays * 86_400_000);
  const day = istDate(shifted);
  return new Date(Date.UTC(day.year, day.month - 1, day.day, 0, 0, 0) - 5.5 * 60 * 60 * 1000);
}

export function formatIst(date: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

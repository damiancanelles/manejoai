// Calendar dates: invoice issue and due dates, quote issue dates, payment
// dates and job scheduled dates are days, not moments in time.
//
// The web and mobile date pickers send the chosen day as midnight UTC
// ("2026-11-20" -> 2026-11-20T00:00:00.000Z), and that is how most saved
// rows look. Reading that value back in US Eastern time lands on 7 PM the
// evening before, which is why a date entered as Nov 20 showed as 11/19.
//
// Older rows (and anything that defaulted to now()) hold a real timestamp
// instead. Those are read as the day they were in the business's time zone,
// which is what they already showed before, so no saved row changes meaning
// and no migration is needed.
//
// Rule used everywhere: exactly midnight UTC -> that UTC day; any other
// moment -> its day in BUSINESS_TIME_ZONE. New values are always saved as
// midnight UTC of the day, so everything converges on one shape.
//
// Keep in step with apps/web/src/lib/dates.ts and apps/mobile/src/lib/dates.ts.

// Every business today is in US Eastern time (the reminder crons assume the
// same). Overridable for a future business elsewhere.
export const BUSINESS_TIME_ZONE = process.env.BUSINESS_TIME_ZONE || 'America/New_York';

const DAY_MS = 86_400_000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface CalendarDay {
  year: number;
  month: number; // 1-12
  day: number;
}

function isUtcMidnight(d: Date) {
  return d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
}

/** The day a stored or submitted calendar-date value stands for. */
export function calendarDay(value: Date | string, timeZone: string = BUSINESS_TIME_ZONE): CalendarDay {
  if (typeof value === 'string') {
    const m = DATE_ONLY.exec(value.trim());
    if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) throw new RangeError(`Invalid date: ${String(value)}`);
  if (isUtcMidnight(d)) {
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  }
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(d);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/**
 * Normalize a calendar date for saving: midnight UTC of the day it stands
 * for. With no value, today's date in the business's time zone.
 */
export function toCalendarDate(value?: Date | string | null, timeZone: string = BUSINESS_TIME_ZONE): Date {
  const { year, month, day } = calendarDay(value ?? new Date(), timeZone);
  return new Date(Date.UTC(year, month - 1, day));
}

export function addCalendarDays(date: Date, days: number): Date {
  return new Date(toCalendarDate(date).getTime() + days * DAY_MS);
}

/** "2026-11-20" */
export function calendarDateKey(value: Date | string, timeZone: string = BUSINESS_TIME_ZONE): string {
  const { year, month, day } = calendarDay(value, timeZone);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "November 20, 2026" by default; any toLocaleDateString options work. */
export function formatCalendarDate(
  value: Date | string,
  locale = 'en-US',
  options: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'long', day: 'numeric' },
  timeZone: string = BUSINESS_TIME_ZONE,
): string {
  const { year, month, day } = calendarDay(value, timeZone);
  return new Date(Date.UTC(year, month - 1, day, 12)).toLocaleDateString(locale, { ...options, timeZone: 'UTC' });
}

/** Same shape as Date.prototype.toDateString(): "Fri Nov 20 2026". */
export function calendarDateString(value: Date | string, timeZone: string = BUSINESS_TIME_ZONE): string {
  const { year, month, day } = calendarDay(value, timeZone);
  return new Date(year, month - 1, day, 12).toDateString();
}

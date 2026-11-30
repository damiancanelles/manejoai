// Calendar dates: invoice issue and due dates, quote issue dates, payment
// dates and job scheduled dates are days, not moments in time.
//
// The date pickers send the chosen day as midnight UTC ("2026-11-20" ->
// 2026-11-20T00:00:00.000Z). Formatting that with a plain
// new Date(x).toLocaleDateString() in US Eastern time gives 7 PM the day
// before, which is why a date entered as Nov 20 showed as 11/19.
//
// Rule: a value at exactly midnight UTC is that UTC day; any other moment
// (older rows that hold a real timestamp) is its day in the viewer's own
// time zone, as before. Use these helpers for those fields; real moments
// (createdAt, clock-in times, reminder sent times) keep using Date directly.
//
// Keep in step with apps/api/src/common/calendar-date.ts and
// apps/mobile/src/lib/dates.ts.

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface CalendarDay {
  year: number;
  month: number; // 1-12
  day: number;
}

export function calendarDay(value: string | Date): CalendarDay {
  if (typeof value === 'string') {
    const m = DATE_ONLY.exec(value.trim());
    if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  }
  const d = value instanceof Date ? value : new Date(value);
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0) {
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
  }
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

/** A local Date at noon on the calendar day, safe to format or bucket. */
export function calendarDateLocal(value: string | Date): Date {
  const { year, month, day } = calendarDay(value);
  return new Date(year, month - 1, day, 12);
}

/** Like toLocaleDateString, but shows the day that was entered. */
export function formatCalendarDate(value: string | Date, locale?: string, options?: Intl.DateTimeFormatOptions): string {
  return calendarDateLocal(value).toLocaleDateString(locale, options);
}

/** "2026-11-20", for an <input type="date"> or a sort/group key. */
export function calendarDateKey(value: string | Date): string {
  const { year, month, day } = calendarDay(value);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** "2026-11-20" from a date input -> what the API stores (midnight UTC). */
export function calendarDateToIso(input: string): string {
  const { year, month, day } = calendarDay(input);
  return new Date(Date.UTC(year, month - 1, day)).toISOString();
}

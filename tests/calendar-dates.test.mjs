// Regression tests for "a date entered as Nov 20 shows as 11/19".
// Run with: npm test   (Node 22.18+ runs the .ts helpers directly)
//
// Pin the clock's time zone to US Eastern, where the bug showed up, before
// any Date is created.
process.env.TZ = 'America/New_York';

const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const api = await import('../apps/api/src/common/calendar-date.ts');
const web = await import('../apps/web/src/lib/dates.ts');
const mobile = await import('../apps/mobile/src/lib/dates.ts');

// What the date pickers have always sent for "Nov 20" (and what is saved).
const NOV_20_AS_SAVED = '2026-11-20T00:00:00.000Z';

test('the old display code shows the day before (the bug)', () => {
  assert.equal(new Date(NOV_20_AS_SAVED).toLocaleDateString('en-US'), '11/19/2026');
});

for (const [name, lib] of [['web', web], ['mobile', mobile]]) {
  test(`${name}: a date saved from the picker shows the day that was entered`, () => {
    assert.equal(lib.formatCalendarDate(NOV_20_AS_SAVED, 'en-US'), '11/20/2026');
    assert.equal(lib.formatCalendarDate(NOV_20_AS_SAVED, 'es'), '20/11/2026');
    assert.equal(lib.calendarDateKey(NOV_20_AS_SAVED), '2026-11-20');
  });

  test(`${name}: Jan 1 stays in its own year and month`, () => {
    const jan1 = '2027-01-01T00:00:00.000Z';
    assert.equal(lib.calendarDateLocal(jan1).getFullYear(), 2027);
    assert.equal(lib.calendarDateLocal(jan1).getMonth(), 0);
  });

  test(`${name}: an older row holding a real timestamp keeps the day it showed before`, () => {
    // 9:30 PM Eastern on Nov 19 (02:30 UTC on Nov 20)
    const evening = '2026-11-20T02:30:00.000Z';
    assert.equal(lib.formatCalendarDate(evening, 'en-US'), new Date(evening).toLocaleDateString('en-US'));
    assert.equal(lib.calendarDateKey(evening), '2026-11-19');
  });

  test(`${name}: a date input round-trips through what the API stores`, () => {
    const iso = lib.calendarDateToIso('2026-11-20');
    assert.equal(iso, NOV_20_AS_SAVED);
    assert.equal(lib.calendarDateKey(iso), '2026-11-20');
    assert.equal(lib.calendarDateKey('2026-11-20'), '2026-11-20');
  });
}

test('api: saving normalizes every input shape to midnight UTC of the right day', () => {
  assert.equal(api.toCalendarDate('2026-11-20').toISOString(), NOV_20_AS_SAVED);
  assert.equal(api.toCalendarDate(NOV_20_AS_SAVED).toISOString(), NOV_20_AS_SAVED);
  // local midnight sent from a client in Eastern time
  assert.equal(api.toCalendarDate('2026-11-20T05:00:00.000Z').toISOString(), NOV_20_AS_SAVED);
  // "now" at 9:30 PM Eastern on Nov 19 is still Nov 19 for the business
  assert.equal(api.toCalendarDate(new Date('2026-11-20T02:30:00.000Z')).toISOString(), '2026-11-19T00:00:00.000Z');
});

test('api: PDFs and emails show the day that was entered, whatever the server time zone', () => {
  for (const tz of ['UTC', 'America/New_York', 'America/Los_Angeles']) {
    process.env.TZ = tz;
    assert.equal(api.formatCalendarDate(new Date(NOV_20_AS_SAVED)), 'November 20, 2026');
    assert.equal(api.calendarDateString(new Date(NOV_20_AS_SAVED)), 'Fri Nov 20 2026');
    assert.equal(api.calendarDateKey(new Date(NOV_20_AS_SAVED)), '2026-11-20');
  }
  process.env.TZ = 'America/New_York';
});

test('api: an older timestamp row is read in Eastern time, as it showed before', () => {
  process.env.TZ = 'UTC'; // like Heroku
  assert.equal(api.formatCalendarDate(new Date('2026-11-20T02:30:00.000Z')), 'November 19, 2026');
  process.env.TZ = 'America/New_York';
});

test('api: 30 days after Nov 20 is Dec 20', () => {
  assert.equal(api.addCalendarDays(new Date(NOV_20_AS_SAVED), 30).toISOString(), '2026-12-20T00:00:00.000Z');
});

test('api: an invalid date is refused instead of saved', () => {
  assert.throws(() => api.toCalendarDate('not a date'), RangeError);
});

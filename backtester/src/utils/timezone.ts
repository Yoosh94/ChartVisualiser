/**
 * The only place that converts between UTC and a time zone.
 *
 * Everything is stored as true UTC seconds. A zone's offset depends on the date (daylight saving),
 * so each instant converts with the offset in force at that instant — never one offset for a whole
 * chart or day.
 */

/** Selectable chart time zones. */
export const TIMEZONE_OPTIONS = [
  { name: 'JST', label: 'Tokyo (JST)', ianaZone: 'Asia/Tokyo' },
  { name: 'AEST', label: 'Sydney (AEST/AEDT)', ianaZone: 'Australia/Sydney' },
  { name: 'UTC', label: 'UTC', ianaZone: 'UTC' },
  { name: 'ET', label: 'New York (EST/EDT)', ianaZone: 'America/New_York' },
  { name: 'CT', label: 'Chicago (CST/CDT)', ianaZone: 'America/Chicago' },
  { name: 'PT', label: 'Los Angeles (PST/PDT)', ianaZone: 'America/Los_Angeles' },
  { name: 'GMT', label: 'London (GMT/BST)', ianaZone: 'Europe/London' },
  { name: 'CET', label: 'Frankfurt (CET/CEST)', ianaZone: 'Europe/Berlin' },
  { name: 'IST', label: 'Mumbai (IST)', ianaZone: 'Asia/Kolkata' },
  { name: 'SGT', label: 'Singapore (SGT)', ianaZone: 'Asia/Singapore' },
  { name: 'HKT', label: 'Hong Kong (HKT)', ianaZone: 'Asia/Hong_Kong' },
] as const;

export type TimezoneOption = (typeof TIMEZONE_OPTIONS)[number];

/** Used until the user picks a zone. */
export const DEFAULT_TIMEZONE: TimezoneOption = TIMEZONE_OPTIONS[1];

const HOUR = 3600;
const DAY = 86400;

const formatters = new Map<string, Intl.DateTimeFormat>();

function readOffsetSec(epochSec: number, ianaZone: string): number {
  let formatter = formatters.get(ianaZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: ianaZone,
      hourCycle: 'h23',   // midnight must print as 00, never 24
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(ianaZone, formatter);
  }
  const parts = formatter.formatToParts(new Date(epochSec * 1000));
  const field = (type: string) => Number(parts.find(p => p.type === type)?.value ?? 0);
  // The zone's wall-clock digits read as if they were UTC, minus the true instant, is the offset.
  const asIfUtc = Date.UTC(field('year'), field('month') - 1, field('day'), field('hour'), field('minute'), field('second'));
  return Math.round(asIfUtc / 1000 - Math.floor(epochSec));
}

/** Per zone: UTC day → its offset, or the 24 hourly offsets on a day the clocks change. */
const offsetCache = new Map<string, Map<number, number | number[]>>();

function offsetSecAt(epochSec: number, ianaZone: string): number {
  if (ianaZone === 'UTC') return 0;
  let days = offsetCache.get(ianaZone);
  if (!days) offsetCache.set(ianaZone, days = new Map());

  const day = Math.floor(epochSec / DAY);
  let entry = days.get(day);
  if (entry === undefined) {
    const first = readOffsetSec(day * DAY, ianaZone);
    entry = first === readOffsetSec((day + 1) * DAY - 1, ianaZone)
      ? first
      // Every zone offered changes its clocks on a whole UTC hour.
      : Array.from({ length: 24 }, (_, h) => readOffsetSec(day * DAY + h * HOUR, ianaZone));
    days.set(day, entry);
  }
  return typeof entry === 'number' ? entry : entry[Math.floor((epochSec - day * DAY) / HOUR)];
}

/** The UTC offset in hours a zone observes at an instant (-4 for New York in July). */
export function getUtcOffsetHours(epochSec: number, ianaZone: string): number {
  return offsetSecAt(epochSec, ianaZone) / HOUR;
}

/** An instant as the zone's wall clock, held as if that clock were UTC. For display only: the chart
 *  library draws every time as UTC, so this is what goes on its axis. */
export function toZoneTime(epochSec: number, ianaZone: string): number {
  return epochSec + offsetSecAt(epochSec, ianaZone);
}

/** The instant a zone's wall clock shows `zoneTime` — the inverse of toZoneTime. */
export function fromZoneTime(zoneTime: number, ianaZone: string): number {
  const guess = zoneTime - offsetSecAt(zoneTime, ianaZone);
  return zoneTime - offsetSecAt(guess, ianaZone);
}

/** The UTC instant a 'YYYY-MM-DD' day starts in a zone. */
export function zoneDayStart(date: string, ianaZone: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return fromZoneTime(Date.UTC(y, m - 1, d) / 1000, ianaZone);
}

/** The 'YYYY-MM-DD' day after a date. */
export function nextDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + DAY * 1000).toISOString().slice(0, 10);
}

/** "UTC+11", "UTC-4", "UTC+5:30" — the zone's offset at an instant. */
export function formatUtcOffset(epochSec: number, ianaZone: string): string {
  const minutes = offsetSecAt(epochSec, ianaZone) / 60;
  const abs = Math.abs(minutes);
  const mm = abs % 60;
  return `UTC${minutes < 0 ? '-' : '+'}${Math.floor(abs / 60)}${mm ? `:${String(mm).padStart(2, '0')}` : ''}`;
}

const NYSE_OPEN_MIN = 9 * 60 + 30;  // 09:30 America/New_York
const NYSE_CLOSE_MIN = 16 * 60;     // 16:00 America/New_York

/** Is this raw-UTC instant within NYSE regular trading hours (09:30-16:00 America/New_York)?
 *  DST-aware. Shared by the chart's extended-hours filter and the reveal-cursor skip-ahead, so
 *  the two can never disagree about what's "visible". */
export function isNyseRegularHours(epochSec: number): boolean {
  const d = new Date(toZoneTime(epochSec, 'America/New_York') * 1000);
  const minutesOfDay = d.getUTCHours() * 60 + d.getUTCMinutes();
  return minutesOfDay >= NYSE_OPEN_MIN && minutesOfDay < NYSE_CLOSE_MIN;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A stored UTC instant as wall-clock text in a zone: "18:51 (Tue)", or "2026-05-26 18:51 (Tue)"
 *  with the date. Times are only ever stored as UTC; this is the display step. */
export function formatInZone(epochSec: number, ianaZone: string, withDate = false): string {
  const d = new Date(toZoneTime(epochSec, ianaZone) * 1000);
  const iso = d.toISOString();
  return `${withDate ? `${iso.slice(0, 10)} ` : ''}${iso.slice(11, 16)} (${DAY_NAMES[d.getUTCDay()]})`;
}

/** Convert the start and end of a drawing, or of a partial update to one. Each end converts on its
 *  own, so a drawing can span a clock change. */
export function convertSpan<T extends { startTime?: number; endTime?: number }>(item: T, convert: (time: number) => number): T {
  return {
    ...item,
    ...(item.startTime !== undefined && { startTime: convert(item.startTime) }),
    ...(item.endTime !== undefined && { endTime: convert(item.endTime) }),
  };
}

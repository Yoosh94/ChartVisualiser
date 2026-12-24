/**
 * Display-timezone presets and DST-aware offset resolution.
 *
 * Candle data is always stored/loaded as true UTC (see dataLoader.ts / csvParser.ts). The chart
 * shifts a derived copy of the candles by `displayTimezoneOffset` hours for rendering. That
 * offset used to be a hardcoded number per zone (e.g. EST always -5), which is wrong for half
 * the year in any zone that observes daylight saving. Real IANA zones don't have a single fixed
 * offset — it depends on the date — so it's resolved per-instant via Intl instead.
 */

/** Display-timezone presets. `ianaZone` drives DST-correct offset resolution via getUtcOffsetHours. */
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

/** Tokyo Stock Exchange session hours are always quoted in JST. Asia/Tokyo has observed no DST
 *  since 1951, so this is safe to treat as a fixed offset (unlike the user-selectable zones). */
export const TSE_JST_OFFSET_HOURS = 9;

const offsetCache = new Map<string, number>();

/**
 * The real UTC offset (hours, e.g. -4 for EDT in July) an IANA zone observes at a given instant.
 * DST-aware: the same zone can return different values for a winter vs. summer timestamp.
 * Cached per UTC calendar day since a zone's offset only ever changes on transition days.
 */
export function getUtcOffsetHours(epochSec: number, ianaZone: string): number {
  if (ianaZone === 'UTC') return 0;

  const dayBucket = Math.floor(epochSec / 86400);
  const cacheKey = `${ianaZone}|${dayBucket}`;
  const cached = offsetCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const instant = new Date(epochSec * 1000);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ianaZone,
    hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(instant);

  const field = (type: string) => Number(parts.find(p => p.type === type)?.value ?? 0);
  // Re-interpret the zone's local wall-clock digits as if they were UTC; the gap between that
  // and the true UTC instant is exactly the zone's current offset.
  const asIfUTC = Date.UTC(field('year'), field('month') - 1, field('day'), field('hour'), field('minute'), field('second'));
  const offsetHours = Math.round(((asIfUTC - instant.getTime()) / 3600000) * 100) / 100;

  offsetCache.set(cacheKey, offsetHours);
  return offsetHours;
}

/** Noon UTC for a 'YYYY-MM-DD' calendar date — a stable reference instant for DST resolution
 *  (transitions happen in the early-morning local hours, so noon is never itself ambiguous). */
export function noonUtcSecondsForDateString(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12, 0, 0) / 1000;
}

const NYSE_OPEN_MIN = 9 * 60 + 30;  // 09:30 America/New_York
const NYSE_CLOSE_MIN = 16 * 60;     // 16:00 America/New_York

/** Is this raw-UTC instant within NYSE regular trading hours (09:30-16:00 America/New_York)?
 *  DST-aware. Shared by the chart's extended-hours filter and the reveal-cursor skip-ahead, so
 *  the two can never disagree about what's "visible". */
export function isNyseRegularHours(epochSec: number): boolean {
  const etOffsetSec = getUtcOffsetHours(epochSec, 'America/New_York') * 3600;
  const d = new Date((epochSec + etOffsetSec) * 1000);
  const minutesOfDay = d.getUTCHours() * 60 + d.getUTCMinutes();
  return minutesOfDay >= NYSE_OPEN_MIN && minutesOfDay < NYSE_CLOSE_MIN;
}

/** Is this raw-UTC instant within the TSE session (09:00-15:00 JST)? Shared by the chart's
 *  session filter and the reveal-cursor skip-ahead. */
export function isTseSessionHours(epochSec: number): boolean {
  const jstSec = epochSec + TSE_JST_OFFSET_HOURS * 3600;
  const h = new Date(jstSec * 1000).getUTCHours();
  return h >= 9 && h < 15;
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** A stored UTC instant as wall-clock text in a zone: "18:51 (Tue)", or "2026-05-26 18:51 (Tue)"
 *  with the date. Times are only ever stored as UTC; this is the display step. */
export function formatInZone(epochSec: number, ianaZone: string, withDate = false): string {
  const d = new Date((epochSec + getUtcOffsetHours(epochSec, ianaZone) * 3600) * 1000);
  const iso = d.toISOString();
  return `${withDate ? `${iso.slice(0, 10)} ` : ''}${iso.slice(11, 16)} (${DAY_NAMES[d.getUTCDay()]})`;
}

/** Move a drawing (or a partial update to one) between stored UTC and the chart's shifted time
 *  axis: +offsetSec to draw it, -offsetSec to store it. */
export function shiftSpan<T extends { startTime?: number; endTime?: number }>(item: T, deltaSec: number): T {
  if (deltaSec === 0) return item;
  return {
    ...item,
    ...(item.startTime !== undefined && { startTime: item.startTime + deltaSec }),
    ...(item.endTime !== undefined && { endTime: item.endTime + deltaSec }),
  };
}

// The calendar days replay can visit, in the chart's time zone.

import type { Candle } from '../types';
import { extractTradingDates } from './csvParser';
import { toZoneTime } from './timezone';

const HOUR = 3600;
const isoDate = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** The date an instant falls on in a zone, as YYYY-MM-DD. */
export function zoneDateOf(timeSec: number, ianaZone: string): string {
  return isoDate(toZoneTime(timeSec, ianaZone));
}

/**
 * Every date with prices in a zone. Loaded years are read from their candles. The other years come
 * from dates.json, which lists Tokyo days, so they are worked out from the hours each Tokyo day trades
 * and can hold a date without prices until that year loads.
 */
export function tradingDatesIn(tokyoDates: string[], loadedYears: Record<number, Candle[]>, ianaZone: string): string[] {
  const dates = new Set<string>();
  for (const candles of Object.values(loadedYears)) {
    for (const date of extractTradingDates(candles, ianaZone)) dates.add(date);
  }
  for (const date of tokyoDates) {
    const midnight = Date.parse(`${date}T00:00:00+09:00`) / 1000;
    const year = new Date((midnight + 12 * HOUR) * 1000).getUTCFullYear();
    if (loadedYears[year]?.length) continue;
    // The trading week runs from about 07:00 on Monday to 07:00 on Saturday, Tokyo time.
    const day = weekday(date);
    dates.add(zoneDateOf(midnight + (day === 1 ? 7 * HOUR : 0), ianaZone));
    dates.add(zoneDateOf(midnight + (day === 6 ? 7 : 24) * HOUR - 1, ianaZone));
  }
  return [...dates].sort();
}

/** The next Monday-to-Friday date after `date`. */
export function nextTradingWeekday(dates: string[], date: string): string | undefined {
  return dates.find(d => d > date && weekday(d) !== 0 && weekday(d) !== 6);
}

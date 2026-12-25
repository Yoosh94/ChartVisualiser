// The trading day that daily and 4-hour candles are cut from.
//
// It starts at a New York time that follows daylight saving, whichever time zone the chart shows,
// so the candles match TradingView. Start times checked against TradingView on 2026-12-25.

import { fromZoneTime, toZoneTime } from './timezone';

const NEW_YORK = 'America/New_York';
const HOUR = 3600;
const DAY = 86400;

/** OANDA forex, gold and index symbols all start their day at 17:00 New York. */
export const DEFAULT_DAY_START_HOUR = 17;

/** Instruments that start at another New York hour, by the part of the name before the source. */
const DAY_START_HOURS: Record<string, number> = {
  TSLA: 4,   // NASDAQ with extended hours on
};

/** The New York hour an instrument's trading day starts at. */
export function dayStartHourFor(symbol: string): number {
  return DAY_START_HOURS[symbol.split('_')[0]] ?? DEFAULT_DAY_START_HOUR;
}

export interface TimeSpan {
  start: number;
  /** Exclusive. */
  end: number;
}

/** The trading day an instant falls in. */
export function tradingDaySpan(timeSec: number, dayStartHour: number): TimeSpan {
  const startOfDay = dayStartHour * HOUR;
  const day = Math.floor((toZoneTime(timeSec, NEW_YORK) - startOfDay) / DAY);
  return {
    start: fromZoneTime(day * DAY + startOfDay, NEW_YORK),
    end: fromZoneTime((day + 1) * DAY + startOfDay, NEW_YORK),
  };
}

// A day that starts at noon or later is named after the next date, which holds most of it:
// Sunday 17:00 to Monday 17:00 is Monday.
const namedAfterNextDate = (dayStartHour: number) => dayStartHour >= 12;

/** The date TradingView prints for an instant's trading day, as midnight UTC of that date. */
export function tradingDateOf(timeSec: number, dayStartHour: number): number {
  const date = Math.floor((toZoneTime(timeSec, NEW_YORK) - dayStartHour * HOUR) / DAY) * DAY;
  return namedAfterNextDate(dayStartHour) ? date + DAY : date;
}

/** The instant the trading day with that date starts — the inverse of tradingDateOf. */
export function tradingDateStart(date: number, dayStartHour: number): number {
  const startDate = namedAfterNextDate(dayStartHour) ? date - DAY : date;
  return fromZoneTime(startDate + dayStartHour * HOUR, NEW_YORK);
}

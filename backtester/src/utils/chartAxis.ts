import type { Timeframe } from '../types';
import { fromZoneTime, toZoneTime } from './timezone';
import { tradingDateOf, tradingDateStart, tradingDaySpan } from './tradingDay';

/** Converts between stored UTC and the times a chart draws. The chart library draws every time as
 *  UTC, so a chart in another zone is given that zone's wall clock. */
export interface ChartAxis {
  toAxis: (utc: number) => number;
  toUtc: (axisTime: number) => number;
}

/**
 * The time axis of one chart. A daily chart is laid out by trading date instead of clock time: each
 * candle sits at midnight of the date TradingView gives it, and a time within the day sits as far
 * after that midnight as it is after the day's start.
 */
export function chartAxis(ianaZone: string, timeframe: Timeframe, dayStartHour: number): ChartAxis {
  if (timeframe === '1d') {
    return {
      toAxis: (utc) => tradingDateOf(utc, dayStartHour) + (utc - tradingDaySpan(utc, dayStartHour).start),
      toUtc: (axisTime) => {
        const date = Math.floor(axisTime / 86400) * 86400;
        return tradingDateStart(date, dayStartHour) + (axisTime - date);
      },
    };
  }
  return {
    toAxis: (utc) => toZoneTime(utc, ianaZone),
    toUtc: (axisTime) => fromZoneTime(axisTime, ianaZone),
  };
}

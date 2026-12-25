// "When does the bar I'm watching actually close?"
//
// A common way to run the backtester is to watch a higher timeframe (say 30m) while revealing one
// 1-minute candle at a time, so the forming bar grows in front of you. Nothing on screen says how
// much of that bar is left — you have to do the arithmetic off the axis. This computes it.

import type { Timeframe } from '../types';
import { TIMEFRAME_SECONDS, candleSpan } from './aggregation';
import { toZoneTime } from './timezone';

export interface HtfProgress {
  /** 1-minute bars revealed into the current higher-timeframe bar, including the newest one. */
  elapsed: number;
  /** 1-minute bars the higher-timeframe bar spans in total (30 for 30m). */
  total: number;
  /** 1-minute bars still to come before it closes. 0 means the next reveal opens a new bar. */
  remaining: number;
  /** Epoch seconds the current higher-timeframe bar opened at. */
  openTime: number;
  /** Epoch seconds the current higher-timeframe bar closes at (exclusive). */
  closeTime: number;
}

/**
 * Progress through the higher-timeframe bar that `lastCandleTime` falls inside.
 *
 * `lastCandleTime` is the OPEN time of the newest revealed 1-minute bar, so that bar covers
 * [t, t+60) and is itself already part of the count — reveal 1 minute into a 30m bar and you are
 * 1/30 through it with 29 to go, not 0/30.
 *
 * Returns null when there is nothing to count: no candle revealed yet, or a timeframe that is
 * already 1m (or unknown), where the bar closes on every reveal.
 */
export function htfProgress(
  lastCandleTime: number | null | undefined,
  timeframe: Timeframe,
  dayStartHour: number,
): HtfProgress | null {
  if (typeof lastCandleTime !== 'number' || !isFinite(lastCandleTime)) return null;

  const interval = TIMEFRAME_SECONDS[timeframe];
  if (!interval || interval <= 60) return null;

  const { start: openTime, end: closeTime } = candleSpan(lastCandleTime, interval, dayStartHour);
  const total = Math.round((closeTime - openTime) / 60);
  // +1 because the newest bar counts as revealed, not as still to come.
  const elapsed = Math.floor((lastCandleTime - openTime) / 60) + 1;

  return {
    elapsed,
    total,
    remaining: Math.max(total - elapsed, 0),
    openTime,
    closeTime,
  };
}

/** "8m left" / "closing" — the short form for the chart corner. */
export function formatRemaining(progress: HtfProgress): string {
  if (progress.remaining === 0) return 'closing';
  if (progress.remaining < 60) return `${progress.remaining}m left`;
  const hours = Math.floor(progress.remaining / 60);
  const minutes = progress.remaining % 60;
  // A weekly bar can be days from closing — "3d 4h" reads better than "76h".
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return hours % 24 ? `${days}d ${hours % 24}h left` : `${days}d left`;
  }
  return minutes ? `${hours}h ${minutes}m left` : `${hours}h left`;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Wall-clock "HH:MM" of the close, in the display timezone. A bar longer than
 *  a day closes on another day, so it gets the weekday too ("Sun 21:00"). */
export function formatCloseClock(progress: HtfProgress, ianaZone: string): string {
  const local = new Date(toZoneTime(progress.closeTime, ianaZone) * 1000);
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  const clock = `${hh}:${mm}`;
  return progress.closeTime - progress.openTime > 86400 ? `${WEEKDAYS[local.getUTCDay()]} ${clock}` : clock;
}

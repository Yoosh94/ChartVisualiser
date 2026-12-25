// The Asia, London and New York trading sessions: their hours, and where a chart marks them.

import type { Candle, Timeframe } from '../types';
import { TIMEFRAME_SECONDS } from './aggregation';
import { candleEnd } from './replay';
import { lowerBoundByTime } from './reveal';
import { fromZoneTime, toZoneTime } from './timezone';

const MINUTE = 60;
const HOUR = 3600;
const DAY = 86400;

export type SessionId = 'asia' | 'london' | 'newYork';

export interface TradingSession {
  id: SessionId;
  name: string;
  /** The tag a drawing gets when it starts in this session. */
  tagId: string;
  color: string;
  ianaZone: string;
  /** Seconds after local midnight. The close is exclusive. */
  open: number;
  close: number;
}

/** Each session keeps its own city's hours, Monday to Friday, so it follows that city's clock changes. */
export const SESSIONS: readonly TradingSession[] = [
  { id: 'asia', name: 'Asia', tagId: 'asia-session', color: '#38bdf8', ianaZone: 'Australia/Sydney', open: 8 * HOUR, close: 16 * HOUR },
  { id: 'london', name: 'London', tagId: 'london-session', color: '#818cf8', ianaZone: 'Europe/London', open: 8 * HOUR, close: 16 * HOUR + 30 * MINUTE },
  { id: 'newYork', name: 'New York', tagId: 'us-session', color: '#fb923c', ianaZone: 'America/New_York', open: 9 * HOUR + 30 * MINUTE, close: 16 * HOUR },
];

export type SessionSwitches = Record<SessionId, boolean>;

export const ALL_SESSIONS_ON: SessionSwitches = { asia: true, london: true, newYork: true };

/** `day` counts days since 1970-01-01, a Thursday. */
function isWeekday(day: number): boolean {
  const weekday = (day + 4) % 7;   // 0 is Sunday
  return weekday !== 0 && weekday !== 6;
}

/** The sessions open at an instant. London and New York overlap. */
export function sessionsAt(timeSec: number): TradingSession[] {
  return SESSIONS.filter(({ ianaZone, open, close }) => {
    const local = toZoneTime(timeSec, ianaZone);
    const day = Math.floor(local / DAY);
    const timeOfDay = local - day * DAY;
    return isWeekday(day) && timeOfDay >= open && timeOfDay < close;
  });
}

export interface SessionMark {
  session: TradingSession;
  kind: 'open' | 'close';
  time: number;
}

export interface SessionMarkOptions {
  /** Sorted one-minute candles, which may run past the replay time. */
  candles: Candle[];
  /** The first time on the chart. */
  from: number;
  replayTime: number;
  timeframe: Timeframe;
  switches: SessionSwitches;
  /** Whether the chart shows this one-minute candle. */
  isShown?: (candle: Candle) => boolean;
}

/**
 * The session opens and closes to mark on a chart, in time order. Charts above 1 hour get none.
 *
 * An open is on the session's first candle, and is marked once that candle is shown, so it never
 * reveals that prices will follow. A session without prices is not marked. When the chart hides
 * some candles, a mark goes with the candle it belongs to: the session's first or last one.
 */
export function sessionMarks({ candles, from, replayTime, timeframe, switches, isShown = () => true }: SessionMarkOptions): SessionMark[] {
  if (TIMEFRAME_SECONDS[timeframe] > HOUR) return [];

  const marks: SessionMark[] = [];
  for (const session of SESSIONS) {
    if (!switches[session.id]) continue;
    const { ianaZone } = session;
    const lastDay = Math.floor(toZoneTime(replayTime, ianaZone) / DAY);
    for (let day = Math.floor(toZoneTime(from, ianaZone) / DAY); day <= lastDay; day++) {
      if (!isWeekday(day)) continue;
      const open = fromZoneTime(day * DAY + session.open, ianaZone);
      const close = fromZoneTime(day * DAY + session.close, ianaZone);

      const first = candles[lowerBoundByTime(candles, open)];
      if (!first || first.time >= close || candleEnd(first) > replayTime) continue;
      if (first.time >= from && isShown(first)) marks.push({ session, kind: 'open', time: first.time });

      if (close < from || close > replayTime) continue;
      const last = candles[lowerBoundByTime(candles, close) - 1];
      if (isShown(last)) marks.push({ session, kind: 'close', time: close });
    }
  }
  return marks.sort((a, b) => a.time - b.time);
}

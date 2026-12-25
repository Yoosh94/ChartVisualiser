import type { Candle } from '../types';
import { isNyseRegularHours } from './timezone';

/**
 * Contiguous non-regular-hours stretches (pre-market, post-market, and the overnight closure
 * between them) in a RAW-UTC 1-minute candle array, each collapsed into one band spanning its
 * first to last candle. Used to shade the chart background so pre/post-market reads as visually
 * distinct from the regular session — NOT to decide which candles are shown (that's the Pre/Post
 * display filter); pass it the full raw range you want bands computed over.
 */
export function computeExtendedHoursBands(candles: Candle[]): { startTime: number; endTime: number }[] {
  const bands: { startTime: number; endTime: number }[] = [];
  let bandStart: number | null = null;
  let bandEnd: number | null = null;

  for (const c of candles) {
    if (isNyseRegularHours(c.time)) {
      if (bandStart !== null && bandEnd !== null) bands.push({ startTime: bandStart, endTime: bandEnd });
      bandStart = null;
      bandEnd = null;
    } else {
      if (bandStart === null) bandStart = c.time;
      bandEnd = c.time;
    }
  }
  if (bandStart !== null && bandEnd !== null) bands.push({ startTime: bandStart, endTime: bandEnd });
  return bands;
}

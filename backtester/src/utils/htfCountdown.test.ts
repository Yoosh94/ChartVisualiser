// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { htfProgress as progress, formatRemaining, formatCloseClock } from './htfCountdown';
import { aggregateCandles } from './aggregation';
import type { Timeframe } from '../types';

const DAY_START = 17;   // New York hour
const htfProgress = (t: number | null | undefined, timeframe: Timeframe) => progress(t, timeframe, DAY_START);

/** Epoch seconds for a UTC wall-clock time. */
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

describe('weekly bars', () => {
  // 2026-11-25 is a Wednesday.
  it('open at the Sunday-noon week cut and close a week later', () => {
    const p = htfProgress(at('2026-11-25T10:00:00Z'), '1w')!;

    expect(p.openTime).toBe(at('2026-11-22T12:00:00Z'));
    expect(p.closeTime).toBe(at('2026-11-29T12:00:00Z'));
    expect(p.total).toBe(7 * 24 * 60);
  });

  it('count down in days and name the closing weekday', () => {
    const p = htfProgress(at('2026-11-25T10:00:00Z'), '1w')!;

    expect(formatRemaining(p)).toBe('4d 1h left');
    expect(formatCloseClock(p, 'Asia/Tokyo')).toBe('Sun 21:00');
  });

  it('leave a daily bar with the plain clock', () => {
    expect(formatCloseClock(htfProgress(at('2026-11-25T10:00:00Z'), '1d')!, 'Asia/Tokyo')).toBe('07:00');
  });
});

describe('htfProgress', () => {
  it('counts the newest revealed bar as elapsed, not as still to come', () => {
    // 09:00 is the first minute of the 09:00-09:30 bar.
    const p = htfProgress(at('2026-09-21T09:00:00Z'), '30m')!;

    expect(p).toMatchObject({ elapsed: 1, total: 30, remaining: 29 });
    expect(p.openTime).toBe(at('2026-09-21T09:00:00Z'));
    expect(p.closeTime).toBe(at('2026-09-21T09:30:00Z'));
  });

  it('tracks progress through the bar', () => {
    expect(htfProgress(at('2026-09-21T09:11:00Z'), '30m')).toMatchObject({ elapsed: 12, remaining: 18 });
    expect(htfProgress(at('2026-09-21T09:29:00Z'), '30m')).toMatchObject({ elapsed: 30, remaining: 0 });
  });

  it('rolls into the next bar', () => {
    const p = htfProgress(at('2026-09-21T09:30:00Z'), '30m')!;

    expect(p).toMatchObject({ elapsed: 1, remaining: 29 });
    expect(p.closeTime).toBe(at('2026-09-21T10:00:00Z'));
  });

  it('handles every higher timeframe', () => {
    expect(htfProgress(at('2026-09-21T09:07:00Z'), '5m')).toMatchObject({ elapsed: 3, total: 5, remaining: 2 });
    expect(htfProgress(at('2026-09-21T09:07:00Z'), '15m')).toMatchObject({ elapsed: 8, total: 15, remaining: 7 });
    expect(htfProgress(at('2026-09-21T09:07:00Z'), '1h')).toMatchObject({ elapsed: 8, total: 60, remaining: 52 });
    expect(htfProgress(at('2026-09-21T09:07:00Z'), '4h')).toMatchObject({ elapsed: 8, total: 240, remaining: 232 });
  });

  it('returns null where there is nothing to count', () => {
    expect(htfProgress(at('2026-09-21T09:07:00Z'), '1m')).toBeNull();   // closes every reveal
    expect(htfProgress(null, '30m')).toBeNull();                        // nothing revealed yet
    expect(htfProgress(undefined, '30m')).toBeNull();
    expect(htfProgress(NaN, '30m')).toBeNull();
  });
});

describe('formatRemaining', () => {
  it('reads as minutes, then hours, and flags the closing bar', () => {
    expect(formatRemaining(htfProgress(at('2026-09-21T09:11:00Z'), '30m')!)).toBe('18m left');
    expect(formatRemaining(htfProgress(at('2026-09-21T09:29:00Z'), '30m')!)).toBe('closing');
    // 09:00 UTC is 05:00 New York, where a 4h candle opens.
    expect(formatRemaining(htfProgress(at('2026-09-21T09:00:00Z'), '4h')!)).toBe('3h 59m left');
    expect(formatRemaining(htfProgress(at('2026-09-21T09:00:00Z'), '1h')!)).toBe('59m left');
  });
});

describe('formatCloseClock', () => {
  it('renders the close in the display timezone', () => {
    const p = htfProgress(at('2026-09-21T09:11:00Z'), '30m')!;

    expect(formatCloseClock(p, 'UTC')).toBe('09:30');            // UTC
    expect(formatCloseClock(p, 'Asia/Tokyo')).toBe('18:30');     // JST
    expect(formatCloseClock(p, 'America/New_York')).toBe('05:30');    // EDT
  });

  it('wraps across midnight', () => {
    const p = htfProgress(at('2026-09-21T23:45:00Z'), '30m')!;

    expect(formatCloseClock(p, 'UTC')).toBe('00:00');
    expect(formatCloseClock(p, 'Asia/Tokyo')).toBe('09:00');
  });
});

describe('4h candle', () => {
  it('counts down to the minute the candle on the chart closes', () => {
    const first = at('2024-11-04T10:00:00Z');   // 05:00 New York
    const day = Array.from({ length: 300 }, (_, i) => ({ time: first + i * 60, open: 1, high: 1, low: 1, close: 1 }));
    const [candle, next] = aggregateCandles(day, '4h', DAY_START);
    const closing = day.filter(c => htfProgress(c.time, '4h')!.remaining === 0).map(c => c.time);

    expect(candle.time).toBe(first);
    expect(closing).toEqual([next.time - 60]);
    expect(formatCloseClock(htfProgress(first, '4h')!, 'Australia/Sydney')).toBe('01:00');
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { countEnded, previousClose, skipTarget } from './replay';
import type { Candle } from '../types';

const at = (iso: string) => Date.parse(iso) / 1000;
const iso = (sec: number | null) => sec === null ? null : new Date(sec * 1000).toISOString().slice(0, 16);
const minutes = (from: string, count: number): Candle[] =>
  Array.from({ length: count }, (_, i) => ({ time: at(from) + i * 60, open: 1, high: 1, low: 1, close: 1 }));

describe('countEnded', () => {
  it('leaves out the minute that has not ended', () => {
    const day = minutes('2024-11-04T09:00:00Z', 10);
    expect(countEnded(day, at('2024-11-04T09:03:00Z'))).toBe(3);
    expect(countEnded(day, at('2024-11-04T09:03:59Z'))).toBe(3);
    expect(countEnded(day, at('2024-11-04T09:00:00Z'))).toBe(0);
  });
});

describe('skipTarget', () => {
  // Gold in winter: no prices from 22:00 to 23:00 UTC.
  const gold = [...minutes('2024-11-04T20:00:00Z', 120), ...minutes('2024-11-04T23:00:00Z', 60)];
  const now = at('2024-11-04T20:30:00Z');

  it('stops at the chosen time', () => {
    expect(iso(skipTarget(gold, now, at('2024-11-04T21:15:00Z')))).toBe('2024-11-04T21:15');
    expect(iso(skipTarget(gold, now, at('2024-11-04T22:00:00Z')))).toBe('2024-11-04T22:00');
  });

  it('inside a break, moves to the first minute after it', () => {
    expect(iso(skipTarget(gold, now, at('2024-11-04T22:30:00Z')))).toBe('2024-11-04T23:01');
    expect(iso(skipTarget(gold, now, at('2024-11-04T23:00:00Z')))).toBe('2024-11-04T23:01');
  });

  it('shows nothing after the chosen time when only the minute before it is missing', () => {
    const thin = gold.filter(c => c.time !== at('2024-11-04T20:59:00Z'));
    expect(iso(skipTarget(thin, now, at('2024-11-04T21:00:00Z')))).toBe('2024-11-04T20:59');
    // Already there: move on rather than stand still.
    expect(iso(skipTarget(thin, at('2024-11-04T20:59:00Z'), at('2024-11-04T21:00:00Z')))).toBe('2024-11-04T21:01');
  });

  it('has no answer after the last price', () => {
    expect(skipTarget(gold, now, at('2024-11-05T00:01:00Z'))).toBeNull();
    expect(iso(skipTarget(gold, now, at('2024-11-05T00:00:00Z')))).toBe('2024-11-05T00:00');
  });
});

describe('previousClose', () => {
  const cut = (minutes: number) => (t: number) => {
    const start = Math.floor(t / (minutes * 60)) * minutes * 60;
    return { start, end: start + minutes * 60 };
  };
  const all = () => true;

  it('crosses a market break', () => {
    const gold = [...minutes('2024-11-04T20:00:00Z', 120), ...minutes('2024-11-04T23:00:00Z', 60)];
    expect(iso(previousClose(gold, at('2024-11-04T23:20:00Z'), cut(60), all))).toBe('2024-11-04T22:00');
  });

  it('goes to the candle before when the last minutes of this one are missing', () => {
    const thin = minutes('2024-11-04T20:00:00Z', 180).filter(c => c.time < at('2024-11-04T21:58:00Z') || c.time >= at('2024-11-04T22:00:00Z'));
    expect(iso(previousClose(thin, at('2024-11-04T21:58:00Z'), cut(60), all))).toBe('2024-11-04T21:00');
  });

  it('counts only the minutes the chart shows', () => {
    // Shown from 14:30 to 21:00 UTC each day, with prices around the clock.
    const candles = minutes('2024-11-04T12:00:00Z', 36 * 60);
    const shown = (c: Candle) => { const m = (c.time % 86400) / 60; return m >= 870 && m < 1260; };
    expect(iso(previousClose(candles, at('2024-11-05T14:31:00Z'), cut(1), shown))).toBe('2024-11-04T21:00');
    // Skipped into the hidden hours: the last close shown is still behind.
    expect(iso(previousClose(candles, at('2024-11-05T09:00:00Z'), cut(60), shown))).toBe('2024-11-04T21:00');
  });

  it('goes to the candle before when hidden minutes end this one', () => {
    // Shown until 21:00 UTC, but the 4-hour candle runs from 18:00 to 22:00.
    const candles = minutes('2024-11-04T12:00:00Z', 12 * 60);
    const spanOf = (t: number) => { const start = Math.floor((t - 7200) / 14400) * 14400 + 7200; return { start, end: start + 14400 }; };
    const shown = (c: Candle) => c.time < at('2024-11-04T21:00:00Z');
    expect(iso(previousClose(candles, at('2024-11-04T22:00:00Z'), spanOf, shown))).toBe('2024-11-04T18:00');
  });

  it('has no answer at the first price', () => {
    const day = minutes('2024-11-04T09:00:00Z', 10);
    expect(previousClose(day, at('2024-11-04T09:01:00Z'), cut(1), all)).toBeNull();
  });
});

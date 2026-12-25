// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { countEnded, skipTarget } from './replay';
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

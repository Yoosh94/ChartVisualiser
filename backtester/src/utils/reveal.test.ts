import { describe, it, expect } from 'vitest';
import { sliceUpToTime, primaryRevealTime, countUpToTime, nextRevealCount } from './reveal';
import type { Candle } from '../types';

const mk = (times: number[]): Candle[] =>
  times.map(t => ({ time: t, open: 1, high: 1, low: 1, close: 1 }));

describe('sliceUpToTime', () => {
  const c = mk([100, 160, 220, 280, 340]);

  it('returns empty for empty input or -Infinity', () => {
    expect(sliceUpToTime([], 999)).toEqual([]);
    expect(sliceUpToTime(c, -Infinity)).toEqual([]);
  });

  it('includes bars at exactly T (inclusive upper bound)', () => {
    expect(sliceUpToTime(c, 220).map(b => b.time)).toEqual([100, 160, 220]);
  });

  it('handles T between bars', () => {
    expect(sliceUpToTime(c, 200).map(b => b.time)).toEqual([100, 160]);
  });

  it('returns nothing before the first bar, everything past the last', () => {
    expect(sliceUpToTime(c, 50)).toEqual([]);
    expect(sliceUpToTime(c, 9999).map(b => b.time)).toEqual([100, 160, 220, 280, 340]);
  });
});

describe('primaryRevealTime', () => {
  const day = mk([1000, 1060, 1120, 1180]);

  it('returns -Infinity for an empty day', () => {
    expect(primaryRevealTime([], 5)).toBe(-Infinity);
  });

  it('returns the first bar time when nothing revealed (overnight context shows at T0)', () => {
    expect(primaryRevealTime(day, 0)).toBe(1000);
    expect(primaryRevealTime(day, -1)).toBe(1000);
  });

  it('returns the last revealed bar time', () => {
    expect(primaryRevealTime(day, 1)).toBe(1000);
    expect(primaryRevealTime(day, 3)).toBe(1120);
  });

  it('clamps to the last bar when revealedCount exceeds length', () => {
    expect(primaryRevealTime(day, 99)).toBe(1180);
  });
});

describe('countUpToTime matches sliceUpToTime length', () => {
  const c = mk([10, 20, 30, 40, 50]);
  it('agrees across boundaries', () => {
    for (const T of [5, 10, 25, 30, 55]) {
      expect(countUpToTime(c, T)).toBe(sliceUpToTime(c, T).length);
    }
  });
});

describe('nextRevealCount steps to candle closes', () => {
  // One bar per minute from 00:00 UTC, so bar i opens at minute i.
  const start = Date.UTC(2026, 10, 25) / 1000;
  const day = mk(Array.from({ length: 1440 }, (_, i) => start + i * 60));
  const clockOfLast = (count: number) => new Date(day[count - 1].time * 1000).toISOString().slice(11, 16);

  it('reveals up to the close of the next 4h candle', () => {
    const through0907 = 9 * 60 + 8;

    expect(clockOfLast(nextRevealCount(day, through0907, 'auto', 4 * 3600))).toBe('11:59');
    expect(clockOfLast(nextRevealCount(day, 12 * 60, 'auto', 4 * 3600))).toBe('15:59');
  });

  it('reveals a single bar on a 1m step', () => {
    expect(nextRevealCount(day, 100, 'auto', 60)).toBe(101);
  });

  it('stops at the end of the day when less than a step is left', () => {
    expect(nextRevealCount(day, 1430, 'auto', 4 * 3600)).toBe(1440);
  });
});

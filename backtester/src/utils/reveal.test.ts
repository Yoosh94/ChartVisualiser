import { describe, it, expect } from 'vitest';
import { candleContinues, nextRevealCount } from './reveal';
import type { Candle } from '../types';

const DAY_START = 17;   // New York hour
const mk = (times: number[]): Candle[] =>
  times.map(t => ({ time: t, open: 1, high: 1, low: 1, close: 1 }));

describe('nextRevealCount steps to candle closes', () => {
  // One bar per minute from 00:00 UTC, so bar i opens at minute i.
  const start = Date.UTC(2026, 10, 25) / 1000;
  const day = mk(Array.from({ length: 1440 }, (_, i) => start + i * 60));
  const clockOfLast = (count: number) => new Date(day[count - 1].time * 1000).toISOString().slice(11, 16);

  it('reveals up to the close of the next 4h candle', () => {
    const through0907 = 9 * 60 + 8;

    expect(clockOfLast(nextRevealCount(day, through0907, 4 * 3600, DAY_START))).toBe('09:59');
    expect(clockOfLast(nextRevealCount(day, 12 * 60, 4 * 3600, DAY_START))).toBe('13:59');
  });

  it('reveals a single bar on a 1m step', () => {
    expect(nextRevealCount(day, 100, 60, DAY_START)).toBe(101);
  });

  it('stops at the end of the day when less than a step is left', () => {
    expect(nextRevealCount(day, 1430, 4 * 3600, DAY_START)).toBe(1440);
  });

  it('after a break, completes the candle that trading resumes in', () => {
    // Gold in winter stops after 21:59 UTC and resumes at 23:00, inside the 22:00-02:00 candle.
    const from = (iso: string, n: number) => Array.from({ length: n }, (_, i) => Date.parse(iso) / 1000 + i * 60);
    const gold = mk([...from('2026-11-24T21:00:00Z', 60), ...from('2026-11-24T23:00:00Z', 300)]);
    const count = nextRevealCount(gold, 60, 4 * 3600, DAY_START);

    expect(new Date(gold[count - 1].time * 1000).toISOString().slice(11, 16)).toBe('01:59');
  });

  it('knows when the last candle of a day runs on into the next', () => {
    const last = start + 1439 * 60;   // 23:59 UTC, inside the 22:00-02:00 candle
    const next = mk([last + 60]);

    expect(candleContinues([...day, ...next], last, 4 * 3600, DAY_START)).toBe(true);
    expect(candleContinues([...day, ...next], last, 3600, DAY_START)).toBe(false);
    expect(candleContinues(day, last, 4 * 3600, DAY_START)).toBe(false);   // no more data
  });
});

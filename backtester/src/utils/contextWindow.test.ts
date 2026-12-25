// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { completeFirstCandle, DEFAULT_CONTEXT_DAYS, MAX_CONTEXT_DAYS, lastTradingDays, mergeContextDays, splitViewTimeframes } from './contextWindow';
import type { SplitViewConfig } from '../types';

const split: SplitViewConfig = {
  enabled: true, leftTimeframe: '15m', rightTimeframe: '1m', panes: 2, stackedSide: 'left', stackedTimeframe: '1w',
};

describe('splitViewTimeframes', () => {
  it('lists the left and right charts for two panes', () => {
    expect(splitViewTimeframes(split)).toEqual(['15m', '1m']);
  });

  it('adds the stacked chart for three panes', () => {
    expect(splitViewTimeframes({ ...split, panes: 3 })).toEqual(['15m', '1m', '1w']);
  });
});

describe('weekly context', () => {
  it('loads the full history cap for a weekly chart', () => {
    expect(DEFAULT_CONTEXT_DAYS['1w']).toBe(MAX_CONTEXT_DAYS);
  });

  it('fills 1w in for settings saved before it existed', () => {
    expect(mergeContextDays({ '15m': 12 })).toMatchObject({ '15m': 12, '1w': MAX_CONTEXT_DAYS });
  });
});

describe('lastTradingDays', () => {
  const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
  // Three Tokyo trading days: 23:30 UTC on the 23rd is already the 24th in Tokyo.
  const candles = [
    { time: at('2026-11-23T01:00:00Z') },   // Tokyo 23rd
    { time: at('2026-11-23T23:30:00Z') },   // Tokyo 24th
    { time: at('2026-11-24T05:00:00Z') },   // Tokyo 24th
    { time: at('2026-11-25T02:00:00Z') },   // Tokyo 25th
  ];

  it('keeps the most recent days, on display-timezone day boundaries', () => {
    expect(lastTradingDays(candles, 2, 'Asia/Tokyo')).toEqual(candles.slice(1));
    expect(lastTradingDays(candles, 1, 'Asia/Tokyo')).toEqual(candles.slice(3));
  });

  it('returns everything when there are no more days than asked for', () => {
    expect(lastTradingDays(candles, 3, 'Asia/Tokyo')).toBe(candles);
    expect(lastTradingDays([], 2, 'UTC')).toEqual([]);
  });
});

describe('completeFirstCandle', () => {
  const start = Date.parse('2024-11-03T22:00:00Z') / 1000;   // Monday's candle, 17:00 New York
  const all = Array.from({ length: 48 }, (_, h) => ({ time: start + (h - 24) * 3600, open: h, high: h, low: h, close: h }));
  const sinceSydneyMidnight = all.slice(24 + 15);            // 13:00 UTC on 4 November

  it('adds the part of the first daily candle from before the history starts', () => {
    expect(completeFirstCandle(sinceSydneyMidnight, all, '1d', 17)).toEqual(all.slice(24));
  });

  it('adds nothing when the history already starts with a candle', () => {
    expect(completeFirstCandle(sinceSydneyMidnight, all, '1h', 17)).toBe(sinceSydneyMidnight);
  });
});

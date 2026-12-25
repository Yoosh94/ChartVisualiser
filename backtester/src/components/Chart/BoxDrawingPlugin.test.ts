import { describe, expect, it } from 'vitest';
import type { IChartApi } from 'lightweight-charts';
import { markToPixel } from './BoxDrawingPlugin';

// Candles 10 px apart, the first at 0.
const chart = {
  timeScale: () => ({ logicalToCoordinate: (i: number) => i * 10, options: () => ({ barSpacing: 10 }) }),
} as unknown as IChartApi;
const at = (iso: string) => Date.parse(iso) / 1000;
const x = (time: string, ...candles: string[]) => markToPixel(chart, candles.map(c => ({ time: at(c) })), at(time), 900);

describe('where a session mark is drawn on a 15-minute chart', () => {
  const [before, last, next] = ['2024-11-01T15:30Z', '2024-11-01T15:45Z', '2024-11-01T16:00Z'];
  const nextDay = '2024-11-04T09:30Z';

  it('puts a close after the last candle, and on the next one when prices go on', () => {
    expect(x('2024-11-01T16:00Z', before, last)).toBe(20);
    expect(x('2024-11-01T16:00Z', before, last, next)).toBe(20);
  });

  it('keeps a close between the last candle and the next day when prices stopped', () => {
    expect(x('2024-11-01T16:00Z', before, last, nextDay)).toBe(15);
    expect(x('2024-11-01T18:00Z', before, last, nextDay)).toBe(15);
  });

  it('puts a time inside a candle that far along it, also before a gap', () => {
    expect(x('2024-11-01T15:48Z', before, last, next)).toBe(12);
    expect(x('2024-11-01T15:48Z', before, last, nextDay)).toBe(12);
  });

  it('draws nothing before the first candle', () => {
    expect(x('2024-11-01T15:00Z', before, last)).toBeNull();
  });
});

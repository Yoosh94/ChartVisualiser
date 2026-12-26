import { describe, expect, it } from 'vitest';
import type { IChartApi } from 'lightweight-charts';
import { boxToPixels, markToPixel } from './BoxDrawingPlugin';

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

describe('where a box from 11:00 to 12:00 is drawn', () => {
  const time = (clock: string) => at(`2024-11-01T${clock}Z`);
  const box = (candleSeconds: number, ...candles: string[]) =>
    boxToPixels(chart, candles.map(c => ({ time: time(c) })), time('11:00'), time('12:00'), candleSeconds);

  it('has the width of one candle as soon as replay reaches its start, on every timeframe', () => {
    expect(box(60, '10:58', '10:59')).toEqual([20, 30]);
    expect(box(60, '10:58', '10:59', '11:00')).toEqual([20, 30]);
    expect(box(900, '10:30', '10:45')).toEqual([20, 30]);
    expect(box(3600, '10:00', '11:00')).toEqual([10, 20]);
    expect(box(4 * 3600, '06:00', '10:00')).toEqual([12.5, 22.5]);
  });

  it('then ends at the last candle, until replay passes its end', () => {
    expect(box(900, '10:45', '11:00', '11:15', '11:30')).toEqual([10, 30]);
    expect(box(900, '11:00', '11:30', '12:00', '12:15')).toEqual([0, 20]);
  });

  it('stays visible while it is narrower than a pixel', () => {
    const zoomedOut = { timeScale: () => ({ logicalToCoordinate: (i: number) => i * 0.3, options: () => ({ barSpacing: 0.3 }) }) } as unknown as IChartApi;
    const candles = ['10:59', '11:00', '11:01'].map(c => ({ time: time(c) }));
    expect(boxToPixels(zoomedOut, candles, time('11:00'), time('12:00'), 60)).toEqual([0.3, 1.3]);
  });

  it('is not drawn when it starts before the first candle', () => {
    expect(box(900, '11:15', '11:30')).toBeNull();
    expect(box(900)).toBeNull();
  });
});

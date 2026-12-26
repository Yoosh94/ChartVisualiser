import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Candle, Trade } from '../types';
import { captureTradeScreenshots } from './tradeScreenshot';

type Point = { time: number; high?: number; value?: number };
/** What each series of each off-screen chart was given. jsdom has no canvas to draw on. */
const drawn = vi.hoisted(() => [] as { kind: string; data: Point[] }[]);
/** The diamonds of each off-screen chart. */
const marked = vi.hoisted(() => [] as { fills: { time: unknown; price: number; side: string }[] }[]);
vi.mock('lightweight-charts', () => ({
  ColorType: {}, CrosshairMode: {}, LineStyle: {},
  CandlestickSeries: 'candles', LineSeries: 'line',
  createChart: () => ({
    addSeries: (kind: string) => ({ setData: (data: Point[]) => drawn.push({ kind, data }), createPriceLine: () => {}, attachPrimitive: (primitive: (typeof marked)[number]) => marked.push(primitive) }),
    timeScale: () => ({ setVisibleLogicalRange: () => {} }),
    takeScreenshot: () => ({ toDataURL: () => 'data:image/png;base64,AA==' }),
    remove: () => {},
  }),
}));

const at = (clock: string) => Date.parse(`2024-11-04T${clock}:00Z`) / 1000;
/** At 100 until the minute after the exit, then far higher. */
const candles: Candle[] = Array.from({ length: 24 * 60 }, (_, i) => {
  const time = at('00:00') + i * 60;
  const price = time < at('10:07') ? 100 : 500;
  return { time, open: price, high: price + 0.5, low: price - 0.5, close: price };
});
const trade = {
  symbol: 'GOLD_DUKA', direction: 'long', entryTime: at('09:00'), entryPrice: 100, stopLoss: 99,
  exitTime: at('10:06'), exitPrice: 100, pnl: 0,
} as Trade;

beforeEach(() => { drawn.length = 0; marked.length = 0; });

describe('trade screenshots', () => {
  it('draw nothing after the minute the trade closed on, on any chart or EMA', async () => {
    const shots = await captureTradeScreenshots(candles, trade, 'Europe/London', { emas: [{ period: 3, color: '#fff' }] });
    expect(shots.endTime).toBe(at('10:07'));
    expect([shots.chart15m, shots.chart3m, shots.chart1m].every(Boolean)).toBe(true);
    expect(drawn.map(d => d.kind)).toEqual(['candles', 'line', 'candles', 'line', 'candles', 'line']);
    for (const { data } of drawn) {
      expect(Math.max(...data.map(p => p.high ?? p.value!))).toBeLessThan(101);
    }
    // In London in winter the chart's times are UTC. The last 15m, 3m and 1m candles:
    expect(drawn.filter(d => d.kind === 'candles').map(d => d.data.at(-1)!.time)).toEqual([at('10:00'), at('10:06'), at('10:06')]);
  });

  it('mark each fill with a diamond at its price, on the candle of each chart that holds it', async () => {
    const leg = (type: string, clock: string, price: number) => ({ type, time: at(clock), price, size: 1 });
    const legs = [leg('entry', '09:07', 100), leg('partial_exit', '09:31', 100.25), leg('final_exit', '10:06', 100.5)];
    await captureTradeScreenshots(candles, { ...trade, status: 'closed', legs } as unknown as Trade, 'Europe/London');
    // 15m, 3m and 1m, in London in winter.
    expect(marked.map(m => m.fills.map(f => [f.time, f.price, f.side]))).toEqual([
      ['09:00', '09:30', '10:00'], ['09:06', '09:30', '10:06'], ['09:07', '09:31', '10:06'],
    ].map(([entry, part, exit]) => [[at(entry), 100, 'buy'], [at(part), 100.25, 'sell'], [at(exit), 100.5, 'sell']]));
  });
});

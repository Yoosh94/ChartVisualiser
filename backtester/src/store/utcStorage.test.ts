import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from './useStore';
import { makeBacktest, makePlaybook } from '../test/backtests';
import { db } from '../db/database';
import type { Candle, ChartBox } from '../types';
import { convertSpan, formatInZone } from '../utils/timezone';

// Everything saved is UTC. The chart timezone only changes how a time is displayed.

const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const bar = (iso: string, price: number): Candle => ({ time: at(iso), open: price, high: price + 2, low: price - 2, close: price });

// One winter and one summer day, so London paging crosses a daylight-saving change.
const candles = [
  bar('2025-01-06T10:00:00Z', 100), bar('2025-01-06T10:01:00Z', 101),
  bar('2025-07-07T10:00:00Z', 100), bar('2025-07-07T10:01:00Z', 101),
];

const box = (over: Partial<ChartBox> = {}): ChartBox => ({
  id: 'b1', startTime: at('2025-01-06T09:55:00Z'), endTime: at('2025-01-06T10:30:00Z'),
  startPrice: 90, endPrice: 110, fillColor: '#fff', borderColor: '#fff', opacity: 0.1,
  zoneTags: ['demand'], syncAcrossCharts: true, ...over,
});

const initial = useStore.getState();

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no server in tests')));
  useStore.setState({ ...initial, autoScreenshotOnClose: false, openBacktest: makeBacktest({ symbol: 'TEST' }), playbooks: [makePlaybook()] }, true);
  await Promise.all([db.trades.clear(), db.settings.clear()]);
  useStore.getState().loadData(candles, 'TEST');
});

afterEach(() => { vi.unstubAllGlobals(); });

describe('drawings', () => {
  it('keep their UTC times when the chart timezone or daylight saving changes', async () => {
    const s = useStore.getState();
    s.setDisplayTimezone('GMT', 'Europe/London');
    s.addBox(box());
    await s.goToDate('2025-01-06');
    await s.goToDate('2025-07-07');
    s.setDisplayTimezone('ET', 'America/New_York');

    expect(useStore.getState().boxes[0]).toMatchObject({ startTime: box().startTime, endTime: box().endTime });
  });

});

describe('the day shown', () => {
  it('starts at Sydney midnight until a zone is chosen, on both sides of a clock change', async () => {
    const hourly = (from: string, n: number) => Array.from({ length: n }, (_, i) => bar(new Date(Date.parse(from) + i * 3600_000).toISOString(), 100));
    const s = useStore.getState();
    s.loadData([...hourly('2024-10-03T00:00:00Z', 45), ...hourly('2024-10-06T21:00:00Z', 24)], 'EURUSD_DUKA');

    await s.goToDate('2024-10-04');
    expect(useStore.getState().dayCandles[0].time).toBe(at('2024-10-03T14:00:00Z'));
    await s.goToDate('2024-10-08');
    expect(useStore.getState().dayCandles[0].time).toBe(at('2024-10-07T13:00:00Z'));
    // The days shown before it run up to that midnight, with no gap and no overlap.
    expect(useStore.getState().previousDaysCandles.at(-1)!.time).toBe(at('2024-10-07T12:00:00Z'));
  });
});

describe('trades', () => {
  it('a manual close outside UTC picks up the exit zone and stores no local time labels', async () => {
    const s = useStore.getState();
    expect(s.displayTimezoneZone).toBe('Australia/Sydney');
    await s.goToDate('2025-01-06');
    s.addBox(box());

    s.startPlacement('long');
    s.setPlacementEntry(100, candles[0].time);
    useStore.setState({ placement: { ...useStore.getState().placement, isMarket: true } });
    s.setPlacementStopLoss(95);
    s.setPlacementPlaybook('pb1');
    await s.confirmPlacement('test');
    await s.manualCloseTrade(101, candles[1].time);

    const [trade] = useStore.getState().trades;
    expect(trade).toMatchObject({ entryTime: candles[0].time, exitTime: candles[1].time });
    expect(trade.metadata!.entryZoneTags).toContain('demand');
    expect(trade.metadata!.exitZoneTags).toContain('demand');
    expect(Object.keys(trade.metadata!).filter((k) => /TimeOfDay|DayOfWeek/.test(k))).toEqual([]);
  });
});

describe('display helpers', () => {
  it('formats one instant for each chart timezone, following daylight saving', () => {
    expect(formatInZone(at('2025-01-06T10:00:00Z'), 'Europe/London')).toBe('10:00 (Mon)');
    expect(formatInZone(at('2025-07-07T10:00:00Z'), 'Europe/London')).toBe('11:00 (Mon)');
    expect(formatInZone(at('2025-01-06T20:00:00Z'), 'Asia/Tokyo', true)).toBe('2025-01-07 05:00 (Tue)');
  });

  it('converts only the times present in a partial update', () => {
    expect(convertSpan({ startTime: 100 }, t => t + 60)).toEqual({ startTime: 160 });
    expect(convertSpan({ label: 'x' } as { startTime?: number; label: string }, t => t + 60)).toEqual({ label: 'x' });
  });
});

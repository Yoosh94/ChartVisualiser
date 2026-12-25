import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from './useStore';
import type { Candle } from '../types';

/** Epoch seconds for a UTC wall-clock time. */
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const minutes = (from: string, count: number) =>
  Array.from({ length: count }, (_, i): Candle => ({ time: at(from) + i * 60, open: 1, high: 1, low: 1, close: 1 }));

const initial = useStore.getState();
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no server in tests')));
  useStore.setState(initial, true);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('split view panes', () => {
  it('sizes the loaded history for the largest timeframe across all three panes', () => {
    useStore.getState().setSplitPanes(3);
    useStore.getState().setStackedTimeframe('1w');

    expect(useStore.getState().splitView).toMatchObject({ enabled: true, panes: 3, stackedTimeframe: '1w' });
    expect(useStore.getState().previousDayCount).toBe(250);
  });

  it('ignores the stacked chart in two-pane mode', () => {
    useStore.getState().setStackedTimeframe('1w');
    useStore.getState().setSplitPanes(2);

    expect(useStore.getState().previousDayCount).toBe(10);   // the left 15m pane's default
  });

  it('Off goes back to one chart and keeps the three-pane layout for next time', () => {
    useStore.getState().setSplitPanes(3);
    useStore.getState().setSplitPanes(1);

    expect(useStore.getState().splitView).toMatchObject({ enabled: false, panes: 3 });
  });
});

describe('reveal step', () => {
  it('defaults to one minute', () => {
    expect(useStore.getState().skipInterval).toBe(1);
  });

  it("Next reveals up to the close of the chosen step's candle", async () => {
    const day = minutes('2026-11-25T00:00:00Z', 600);
    useStore.setState({
      dayCandles: day, visibleCandles: [], skipInterval: 240,
      backtest: {
        ...useStore.getState().backtest, isActive: true, currentDate: '2026-11-25',
        availableDates: ['2026-11-25'], currentDateIndex: 0, revealedCount: 0, totalCandlesForDay: day.length,
      },
    });

    await useStore.getState().revealNext();

    expect(useStore.getState().backtest.revealedCount).toBe(120);   // 00:00-01:59, the end of the 22:00-02:00 candle
  });

  it('finishes a 4h candle that runs past midnight, so Next stops where it closes', async () => {
    // London in winter: the 22:00-02:00 candle holds the end of Monday and the start of Tuesday.
    useStore.setState({ displayTimezoneName: 'GMT', displayTimezoneZone: 'Europe/London', skipInterval: 240 });
    useStore.getState().loadData(minutes('2024-11-04T10:00:00Z', 24 * 60), 'EURUSD_DUKA');
    await useStore.getState().goToDate('2024-11-04');
    const lastShown = () => new Date(useStore.getState().visibleCandles.at(-1)!.time * 1000).toISOString().slice(0, 16);

    const stops: string[] = [];
    for (let i = 0; i < 5; i++) { await useStore.getState().revealNext(); stops.push(lastShown()); }

    expect(stops).toEqual(['2024-11-04T13:59', '2024-11-04T17:59', '2024-11-04T21:59', '2024-11-05T01:59', '2024-11-05T05:59']);
  });

  it('with Pre/Post off, stops at every 4h candle that shows part of the US session', async () => {
    // July: the session is 13:30-20:00 UTC, so it is seen in the 13:00-17:00 and 17:00-21:00 candles.
    useStore.setState({ displayTimezoneName: 'GMT', displayTimezoneZone: 'Europe/London', skipInterval: 240, showExtendedHours: false });
    useStore.getState().loadData(minutes('2024-07-08T00:00:00Z', 48 * 60), 'NAS100_DUKA');
    await useStore.getState().goToDate('2024-07-08');

    const stops: string[] = [];
    for (let i = 0; i < 4; i++) {
      await useStore.getState().revealNext();
      stops.push(new Date(useStore.getState().visibleCandles.at(-1)!.time * 1000).toISOString().slice(0, 16));
    }

    expect(stops).toEqual(['2024-07-08T16:59', '2024-07-08T20:59', '2024-07-09T16:59', '2024-07-09T20:59']);
  });
});

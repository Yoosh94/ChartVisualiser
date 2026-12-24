import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from './useStore';
import type { Candle } from '../types';

/** Epoch seconds for a UTC wall-clock time. */
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const bar = (iso: string, price: number): Candle => ({ time: at(iso), open: price, high: price, low: price, close: price });

const initial = useStore.getState();
beforeEach(() => useStore.setState(initial, true));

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

describe('weekly OHLC lines', () => {
  // Two completed EUR/USD weeks before Monday 2026-11-23.
  const fx: Candle[] = [
    bar('2026-11-08T22:00:00Z', 1.0812),
    bar('2026-11-13T21:59:00Z', 1.0823),
    bar('2026-11-15T22:00:00Z', 1.0830),
    bar('2026-11-20T21:59:00Z', 1.0845),
  ];
  const weekly = () => useStore.getState().autoZones.filter((b) => b.id.startsWith('wk-'));

  it('label forex levels with the full quote and disappear when switched off', () => {
    useStore.setState({
      candles: fx, dayCandles: [], previousDaysCandles: [], displayTimezoneOffset: 0,
      showOpeningGap: false, symbol: 'EURUSD_DUKA',
      backtest: { ...useStore.getState().backtest, isActive: true, currentDate: '2026-11-23' },
    });
    useStore.getState().syncAutoDrawings('2026-11-23');
    expect(weekly().map((b) => b.label)).toContain('1W C 1.08450');

    useStore.getState().toggleWeeklyLevels();

    expect(useStore.getState().showWeeklyLevels).toBe(false);
    expect(weekly()).toEqual([]);
  });
});

describe('reveal step', () => {
  it('defaults to one minute', () => {
    expect(useStore.getState().skipInterval).toBe(1);
  });

  it("Next reveals up to the close of the chosen step's candle", async () => {
    const start = at('2026-11-25T00:00:00Z');
    const day = Array.from({ length: 600 }, (_, i): Candle => ({ time: start + i * 60, open: 1, high: 1, low: 1, close: 1 }));
    useStore.setState({
      dayCandles: day, visibleCandles: [], skipInterval: 240,
      backtest: {
        ...useStore.getState().backtest, isActive: true, currentDate: '2026-11-25',
        availableDates: ['2026-11-25'], currentDateIndex: 0, revealedCount: 0, totalCandlesForDay: day.length,
      },
    });

    await useStore.getState().revealNext();

    expect(useStore.getState().backtest.revealedCount).toBe(240);   // 00:00-03:59, the first 4h candle
  });
});

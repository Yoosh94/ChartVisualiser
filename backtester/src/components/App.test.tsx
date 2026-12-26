import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useStore } from '../store/useStore';
import { FakeServer } from '../test/fakeServer';
import App from './App';

// The chart library needs a real canvas.
vi.mock('./Chart/ChartContainer', () => ({ default: () => null }));

const initial = useStore.getState();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  new FakeServer().files.set('/data/manifest.json', JSON.stringify({ tickers: [] }));
  useStore.setState(initial, true);
});
afterEach(() => vi.unstubAllGlobals());

it('offers Auto at the end of a day, as Step, unless it is the last one', async () => {
  const page = document.createElement('div');
  const root = createRoot(page);
  await act(async () => { root.render(<App />); });
  const disabled = async (currentDateIndex: number, revealedCount: number) => {
    await act(async () => useStore.setState({
      backtest: {
        ...initial.backtest, isActive: true, availableDates: ['2024-11-04', '2024-11-05'], currentDate: '2024-11-04',
        currentDateIndex, revealedCount, totalCandlesForDay: 10,
      },
    }));
    const button = (text: RegExp) => [...page.querySelectorAll('button')].find(b => text.test(b.textContent!))!;
    return [button(/Next( Day)?$/), button(/Auto$/)].map(b => b.disabled);
  };
  expect(await disabled(0, 5)).toEqual([false, false]);
  expect(await disabled(0, 10)).toEqual([false, false]);
  expect(await disabled(1, 10)).toEqual([true, true]);
  await act(async () => root.unmount());
});

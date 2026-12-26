import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useStore } from '../../store/useStore';
import type { Trade } from '../../types';
import { closeHits, createReentry, placeTrade } from '../../utils/tradeCalculations';
import PartialForm from './PartialForm';

const initial = useStore.getState();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no server in tests')));
  useStore.setState(initial, true);
});
afterEach(() => vi.unstubAllGlobals());

it('closes nothing when the entries ticked have closed, rather than taking the oldest', async () => {
  const open = placeTrade({
    uid: 'u', datasetName: 'X', symbol: 'X', direction: 'long', entryTime: 0, entryPrice: 100, stopLoss: 90, initialStopLoss: 90,
    takeProfit: 130, initialSize: 1, currentSize: 1, status: 'active', legs: [], comment: '', createdAt: new Date(0), updatedAt: new Date(0),
  } as Trade, 0, true);
  const trade = { ...open, ...createReentry(open, 110, 120, 1, undefined, { stop: 105, risk: 0.5 }).tradeUpdates };
  const exit = vi.fn();
  const done = vi.fn();
  useStore.setState({ replayTime: 180, candles: [{ time: 120, open: 110, high: 110, low: 110, close: 110 }], partialExitTrade: exit });
  const page = document.body.appendChild(document.createElement('div'));
  const root = createRoot(page);
  await act(async () => root.render(<PartialForm trade={trade} onDone={done} />));
  const boxes = () => [...page.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  const confirm = () => [...page.querySelectorAll('button')].find(b => b.textContent === 'Confirm Exit')!;
  await act(async () => boxes()[1].click());

  const left = closeHits(trade, { time: 120, open: 108, high: 108, low: 104, close: 106 });
  await act(async () => root.render(<PartialForm trade={left} onDone={done} />));
  await act(async () => confirm().click());
  expect(exit).not.toHaveBeenCalled();
  expect(done).not.toHaveBeenCalled();
  expect(page.querySelector('[role=alert]')!.textContent).toBe('Nothing was closed. The entries ticked have closed.');

  // The ticks are gone, so confirming again takes the oldest, as the form now says.
  await act(async () => confirm().click());
  expect(exit).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount());
  page.remove();
});

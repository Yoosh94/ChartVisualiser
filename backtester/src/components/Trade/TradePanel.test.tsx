import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useStore } from '../../store/useStore';
import type { Trade } from '../../types';
import TradePanel from './TradePanel';

const initial = useStore.getState();

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no server in tests')));
  useStore.setState(initial, true);
});
afterEach(() => vi.unstubAllGlobals());

it("names a waiting order by the last price shown, before the day's first candle too", async () => {
  const page = document.createElement('div');
  const root = createRoot(page);
  const label = async (direction: 'long' | 'short', entryPrice: number) => {
    await act(async () => {
      useStore.setState({
        showTradePanel: true, visibleCandles: [], replayTime: 60,
        candles: [{ time: 0, open: 100, high: 100, low: 100, close: 100 }],
        activeTrade: { id: 1, status: 'pending', direction, entryPrice, stopLoss: 1, legs: [] } as unknown as Trade,
      });
      root.render(<TradePanel />);
    });
    return page.textContent!.match(/(Limit|Stop) (Buy|Sell)/)?.[0];
  };
  expect(await label('long', 96)).toBe('Limit Buy');
  expect(await label('long', 104)).toBe('Stop Buy');
  expect(await label('short', 104)).toBe('Limit Sell');
  expect(await label('short', 96)).toBe('Stop Sell');
  await act(async () => root.unmount());
});

it('does not send the old level again when the box is left after Enter', async () => {
  const sent = vi.fn().mockResolvedValue(undefined);   // still on its way, so the trade keeps the old stop
  const page = document.body.appendChild(document.createElement('div'));
  const root = createRoot(page);
  await act(async () => {
    useStore.setState({
      showTradePanel: true, adjustActiveTradeLevels: sent,
      activeTrade: { uid: 't', status: 'pending', direction: 'long', entryPrice: 100, stopLoss: 95, legs: [] } as unknown as Trade,
    });
    root.render(<TradePanel />);
  });
  const box = [...page.querySelectorAll('input')].find(i => i.value === '95')!;
  await act(async () => {
    box.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, '90');
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => { box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  await act(async () => { box.blur(); });
  expect(sent.mock.calls).toEqual([[{ stopLoss: 90 }, 't']]);
  await act(async () => root.unmount());
  page.remove();
});

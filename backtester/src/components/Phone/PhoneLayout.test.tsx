// The app on a phone: which controls are shown, and trading with a finger.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from '../../store/useStore';
import { makeBacktest, makePlaybook } from '../../test/backtests';
import { yOf } from '../../test/chartScale';
import { FakeServer } from '../../test/fakeServer';
import { closeNotesAtOnce, drawTrade } from '../../test/trades';
import type { Trade } from '../../types';
import { resetBacktestStore } from '../../utils/backtestStore';
import { resetEmaStore } from '../../utils/emaStore';
import { PHONE_QUERY } from '../../utils/screen';
import { resetServerStore } from '../../utils/serverStore';
import App from '../App';

// The chart library needs a real canvas: the stand-in draws the draft and the trade's levels.
vi.mock('../Chart/ChartContainer', async () => {
  const { FakeChart } = await import('../../test/chart');
  return { default: ({ chartId }: { chartId: string }) => <FakeChart chartId={chartId} /> };
});

closeNotesAtOnce();

const at = (clock: string) => Date.parse(`2024-11-04T${clock}:00Z`) / 1000;
const PRICES = ['Date,Open,High,Low,Close', ...Array.from({ length: 20 * 60 }, (_, i) =>
  `${new Date((at('00:00') + i * 60) * 1000).toISOString().slice(0, 19).replace('T', ' ')}+00:00,100,100,100,100`,
)].join('\n');

const initial = useStore.getState();
const s = () => useStore.getState();
const settle = () => new Promise(resolve => setTimeout(resolve, 40));
let server: FakeServer;
let page: HTMLElement;
let root: Root;
let phone: boolean;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  phone = true;
  // A touch screen as narrow as a phone's, unless a test says otherwise.
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: phone && (query === PHONE_QUERY || query === '(pointer: coarse)'),
    addEventListener: () => {}, removeEventListener: () => {},
  }));
  server = new FakeServer();
  server.files.set('/data/manifest.json', JSON.stringify({ tickers: [] }));
  server.files.set('/data/GOLD_DUKA/2024.csv', PRICES);
  server.put('playbooks/pb1', { ...makePlaybook(), revision: 1 });
  server.put('backtests/one', {
    ...makeBacktest({ uid: 'one', symbol: 'GOLD_DUKA', replayTime: at('10:00'), riskAmount: 100 }), revision: 1,
  });
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  useStore.setState({
    ...initial, displayTimezoneZone: 'Europe/London', autoScreenshotOnClose: false,
    availableTickers: [{ symbol: 'GOLD_DUKA', name: 'Gold', years: [2024], dataPath: '/data/GOLD_DUKA' }],
  }, true);
  page = document.body.appendChild(document.createElement('div'));
  root = createRoot(page);
  await act(async () => { await s().syncFromServer(); await s().openSavedBacktest('one'); });
  s().setAutoScreenshotOnClose(false);   // it draws with the chart library
  await act(async () => { root.render(<App />); await settle(); });
});
afterEach(async () => {
  await act(async () => root.unmount());
  page.remove();
  vi.unstubAllGlobals();
});

const button = (text: string | RegExp) => [...page.querySelectorAll('button')]
  .find(b => (typeof text === 'string' ? b.textContent === text : text.test(b.textContent!)));
const tap = (text: string | RegExp) => act(async () => { button(text)!.click(); await settle(); });
const step = (run: () => unknown) => act(async () => { await run(); await settle(); });
const trades = () => server.all('trades') as unknown as Trade[];
const buy = () => step(async () => {
  drawTrade({ stop: 90, target: 120, playbook: 'pb1' });
  await s().confirmPlacement({ atMarket: true });
});

/** One finger on a level: pressed, moved and lifted, with a second finger moving about meanwhile. */
async function swipe(level: string, from: number, to: number, end = 'pointerup') {
  const finger = { bubbles: true, pointerType: 'touch', pointerId: 7 };
  await act(async () => {
    page.querySelector(`[data-level="${level}"]`)!.dispatchEvent(new PointerEvent('pointerdown', { ...finger, clientY: yOf(from) }));
    window.dispatchEvent(new PointerEvent('pointermove', { ...finger, clientY: yOf(to) }));
    window.dispatchEvent(new PointerEvent('pointermove', { ...finger, pointerId: 8, clientY: yOf(to + 30) }));
    window.dispatchEvent(new PointerEvent('pointerup', { ...finger, pointerId: 8 }));
    window.dispatchEvent(new PointerEvent(end, finger));
    await settle();
  });
}

describe('the phone layout', () => {
  it('shows one chart and what replays and trades, with the step chosen apart from the timeframe', async () => {
    expect(page.querySelectorAll('[data-chart]')).toHaveLength(1);
    for (const text of ['◀ Back', '▶ Next', 'Long', 'Short']) expect(button(text)!.disabled).toBe(false);
    const timeframe = s().mainTimeframe;
    await tap('15m');
    expect([s().skipInterval, s().mainTimeframe]).toEqual([15, timeframe]);
    await tap('▶ Next');
    expect(s().replayTime).toBe(at('10:15'));
  });

  it('keeps the computer\'s split view', async () => {
    await act(async () => s().setSplitPanes(3));
    const split = s().splitView;
    await act(async () => {
      const select = page.querySelector<HTMLSelectElement>('select[aria-label="Chart timeframe"]')!;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, '5m');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(page.querySelectorAll('[data-chart]')).toHaveLength(1);
    expect(s().splitView).toEqual(split);
  });

  it('opens the other controls from the menu', async () => {
    expect(button('Playbook')).toBeUndefined();
    await act(async () => page.querySelector<HTMLButtonElement>('button[aria-label="Menu"]')!.click());
    for (const text of ['Strategy', 'Playbook', 'Tags', 'Trades', 'Trade details']) expect(button(text)).toBeDefined();
    await tap('‹ Back to the chart');
    expect(button('Playbook')).toBeUndefined();
  });

  it('moves the stop and target under one finger, grabbed from further than a mouse would', async () => {
    await buy();
    const stop = page.querySelector<HTMLElement>('[data-level="stop"]')!;
    expect(stop.style.height).toBe('24px');
    await swipe('stop', 90, 95);
    await swipe('target', 120, 130, 'pointercancel');   // the browser can take a touch over
    expect(trades()[0]).toMatchObject({ stopLoss: 95, takeProfit: 130 });
    // The finger is up: another one moving does not move a level.
    await act(async () => { window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, clientY: yOf(99) })); });
    expect(s().levelPreview).toBeNull();
  });

  it('closes a trade on the second tap only', async () => {
    await buy();
    await tap('Close trade');
    await tap('Keep it');
    expect(trades()[0].status).toBe('active');
    await tap('Close trade');
    await tap(/^Close at 100/);
    expect(trades()[0].status).toBe('closed');
  });

  it('closes part of a trade', async () => {
    await buy();
    await tap('Part close');
    expect(page.querySelector('[role="dialog"][aria-label="Part close"]')).not.toBeNull();
    await tap('50%');
    await tap('Confirm Exit');
    expect(trades()[0].currentSize).toBe(0.5);
    expect(page.querySelector('[role="dialog"]')).toBeNull();
  });

  it('cancels a waiting order', async () => {
    await step(async () => {
      drawTrade({ entry: 95, stop: 90, target: 120, playbook: 'pb1' });
      await s().confirmPlacement();
    });
    expect(trades()[0].status).toBe('pending');
    await tap('Cancel order');
    expect(trades()[0].status).toBe('cancelled');
  });

  it('gives way to the computer\'s layout on a wider screen', async () => {
    await act(async () => root.unmount());
    phone = false;
    root = createRoot(page);
    await act(async () => { root.render(<App />); });
    expect(page.querySelector('.phone')).toBeNull();
    expect(button('Playbook')).toBeDefined();
  });
});

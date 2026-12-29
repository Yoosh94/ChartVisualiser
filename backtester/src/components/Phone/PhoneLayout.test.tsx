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

/** The first finger pressing something. */
const finger = { bubbles: true, pointerType: 'touch', pointerId: 7, isPrimary: true };
const other = { ...finger, pointerId: 8, isPrimary: false };
const strip = (level: string) => page.querySelector<HTMLElement>(`[data-level="${level}"]`)!;
const fire = (target: EventTarget, type: string, price: number, more: PointerEventInit = {}, x = 0) =>
  target.dispatchEvent(new PointerEvent(type, { ...finger, ...more, clientX: x, clientY: yOf(price) }));

/** One finger on a level: pressed, moved and lifted. */
async function swipe(level: string, from: number, to: number, { end = 'pointerup', dx = 0 } = {}) {
  await act(async () => {
    fire(strip(level), 'pointerdown', from);
    fire(window, 'pointermove', to, {}, dx);
    fire(window, end, to, {}, dx);
    await settle();
  });
}
const levels = () => [trades()[0].stopLoss, trades()[0].takeProfit];
const wait = () => act(() => new Promise<void>(resolve => setTimeout(resolve, 550)));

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

  it('moves a level by as far as the finger is dragged, from a tab at one edge of its line', async () => {
    await buy();
    expect([strip('stop').style.height, strip('stop').style.width, strip('stop').style.left]).toEqual(['24px', '64px', '536px']);
    expect(strip('stop').textContent).toContain('stop');
    await swipe('stop', 91, 96);   // pressed a point above the line, which does not jump there
    await swipe('target', 119, 129);
    expect(levels()).toEqual([95, 130]);
    // The finger is up: another one moving does not move a level.
    await act(async () => { fire(window, 'pointermove', 99); });
    expect(s().levelPreview).toBeNull();
  });

  it.each([
    ['a wobble under 8 pixels', 91.5, 0],
    ['a sideways pan', 96, 80],
  ])('moves no level on %s', async (_, to, dx) => {
    await buy();
    await swipe('stop', 90, to, { dx });
    expect(levels()).toEqual([90, 120]);
  });

  it('gives up a drag for good once it has started sideways', async () => {
    await buy();
    await act(async () => {
      fire(strip('stop'), 'pointerdown', 90);
      fire(window, 'pointermove', 90, {}, 30);
      fire(window, 'pointermove', 110, {}, 30);
      fire(window, 'pointerup', 110, {}, 30);
      await settle();
    });
    expect(levels()).toEqual([90, 120]);
  });

  it('puts the level back when a second finger comes down, or the browser takes the touch', async () => {
    await buy();
    await act(async () => {
      fire(strip('stop'), 'pointerdown', 90);
      fire(window, 'pointermove', 96);
    });
    expect(s().levelPreview).toMatchObject({ stopLoss: 96 });
    await act(async () => {
      fire(strip('target'), 'pointerdown', 120, other);   // on another tab, where it must not start a drag
      fire(window, 'pointermove', 130, other);
      fire(window, 'pointerup', 130, other);
      fire(window, 'pointermove', 99);
      fire(window, 'pointerup', 99);
      await settle();
    });
    await swipe('target', 120, 130, { end: 'pointercancel' });
    expect([...levels(), s().levelPreview]).toEqual([90, 120, null]);
  });

  it('puts a draft back when its drag is taken over', async () => {
    await tap('Long');
    const draft = () => [s().placement.entryPrice, s().placement.stopLoss, s().placement.takeProfit];
    const before = draft();
    for (const part of ['stop', 'profit zone']) {
      await act(async () => {
        const grabbed = page.querySelector(`[data-draft="${part}"]`)!;
        fire(grabbed, 'pointerdown', 100);
        fire(window, 'pointermove', 110);
      });
      expect(draft()).not.toEqual(before);
      await act(async () => { fire(window, 'pointercancel', 110); });
      expect(draft()).toEqual(before);
    }
  });

  it('closes a trade on a second tap, and not on a double tap', async () => {
    await buy();
    await tap('Close trade');
    // Where "Close trade" was, under the same finger, is "Keep it".
    expect(button('Keep it')!.parentElement!.lastElementChild).toBe(button('Keep it'));
    await tap(/^Close at 100/);
    expect(trades()[0].status).toBe('active');
    await tap('Keep it');
    await tap('Close trade');
    await wait();
    await tap(/^Close at 100/);
    expect(trades()[0].status).toBe('closed');
  });

  it('keeps a draft that was double tapped into being', async () => {
    await tap('Long');
    await tap('Cancel trade');
    expect(s().placement.step).toBe('draft');
    await wait();
    await tap('Cancel trade');
    expect(s().placement.step).toBe('idle');
  });

  it('names a filled trade and prices its close before the day\'s first candle', async () => {
    await buy();
    await act(async () => useStore.setState({ visibleCandles: [] }));
    expect(page.querySelector('.phone-trade')!.textContent).toContain('+0.00R');
    expect(page.querySelector('.phone-trade')!.textContent).not.toContain('Waiting order');
    await tap('Close trade');
    expect(button(/^Close at 100/)!.disabled).toBe(false);
  });

  it('dates the replay time', () => {
    expect(page.querySelector('.phone-clock')!.textContent).toBe('4 Nov 10:00 (Mon)');
  });

  it('loads the history of its one chart, whatever the computer\'s split view holds', async () => {
    await act(async () => { s().setSplitPanes(2); s().setMainTimeframe('1d'); });
    expect(s().previousDayCount).toBe(s().contextDaysByTimeframe['1d']);
    expect(s().splitView.enabled).toBe(true);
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

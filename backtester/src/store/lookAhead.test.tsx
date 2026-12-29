// Looking at the next candles from an exit or stop-out note: how far it goes, and that it changes nothing.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../components/App';
import Dexie from 'dexie';
import { makeBacktest, makePlaybook } from '../test/backtests';
import { FakeServer } from '../test/fakeServer';
import { placeTrade } from '../test/trades';
import type { Trade } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { resetServerStore } from '../utils/serverStore';
import { lookUntilOf } from '../utils/lookAhead';
import { useStore } from './useStore';

vi.mock('../components/Chart/ChartContainer', async () => ({ default: (await import('../test/chart')).FakeChart }));

const at = (clock: string) => Date.parse(`2024-11-04T${clock}:00Z`) / 1000;
/** Gold on Monday 4 November 2024 at 100, except for the minutes given. */
function prices(moves: Record<string, [high: number, low: number]>) {
  return ['Date,Open,High,Low,Close', ...Array.from({ length: 20 * 60 }, (_, i) => {
    const iso = new Date((at('00:00') + i * 60) * 1000).toISOString();
    const [high, low] = moves[iso.slice(11, 16)] ?? [100, 100];
    return `${iso.slice(0, 19).replace('T', ' ')}+00:00,100,${high},${low},100`;
  })].join('\n');
}

const initial = useStore.getState();
const s = () => useStore.getState();
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
let server: FakeServer;
let page: HTMLElement;
let root: Root | undefined;

/** A fresh page, as in the other Chrome profile: nothing in memory or in the browser. */
async function reload() {
  await act(async () => root?.unmount());
  root = undefined;
  await settle();
  await Dexie.delete('BacktesterDB');
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  useStore.setState({ ...initial, displayTimezoneZone: 'Europe/London', autoScreenshotOnClose: false }, true);
  root = createRoot(page);
  await act(async () => { root!.render(<App />); await settle(); });
  await act(async () => { useStore.setState({ autoScreenshotOnClose: false }); await s().syncFromServer(); });
}
const step = (run: () => unknown) => act(async () => { await run(); await settle(); });
const reopen = () => step(async () => { expect(await s().openSavedBacktest('one')).toBeNull(); });
/** A new backtest at 10:00 over these minutes. */
async function start(moves: Record<string, [number, number]> = {}) {
  server.files.set('/data/GOLD_DUKA/2024.csv', prices(moves));
  server.put('backtests/one', {
    ...makeBacktest({ uid: 'one', symbol: 'GOLD_DUKA', replayTime: at('10:00'), riskAmount: 100 }), revision: 1,
  });
  await reload();
  await reopen();
}
const saved = () => server.all('trades').filter(t => !t.deletedAt) as unknown as Trade[];
const skip = (hours: number, minutes = 0) => step(() => s().revealToTime(hours, minutes));

/** Place a trade and give its uid. `entry` left out, it is bought or sold at 100. */
async function place(direction: 'long' | 'short', stop: number, target: number, entry?: number) {
  const before = new Set(s().trades.map(t => t.uid));
  await step(() => placeTrade({ direction, stop, target, entry, playbook: 'pb1' }));
  return s().trades.find(t => !before.has(t.uid))!.uid!;
}

const dialog = () => page.querySelector<HTMLElement>('[role="dialog"]');
const asked = () => dialog()?.getAttribute('aria-label') ?? null;
const button = (text: string, within: Element = page) =>
  [...within.querySelectorAll('button')].find(b => b.textContent === text)!;
const click = (element: Element) => act(async () => { (element as HTMLElement).click(); await settle(); });
const type = (box: HTMLTextAreaElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, value);
  box.dispatchEvent(new Event('input', { bubbles: true }));
});
const noteBox = () => dialog()!.querySelector<HTMLTextAreaElement>('textarea')!;
const close = () => click(button('Close', dialog()!));
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  server = new FakeServer();
  server.files.set('/data/manifest.json', JSON.stringify({
    tickers: [{ symbol: 'GOLD_DUKA', name: 'Gold', years: [2024], dataPath: '/data/GOLD_DUKA' }],
  }));
  server.put('playbooks/pb1', { ...makePlaybook(), revision: 1 });
  page = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  page.remove();
  vi.unstubAllGlobals();
});

const nextButton = () => button('Show next candles', dialog()!) as HTMLButtonElement | undefined;
const look = () => click(nextButton()!);
const until = () => lookUntilOf(s());

/** Stopped out in the minute 10:05, on a 15 minute chart, with the exit note asked for. */
async function stopOut(moves: Record<string, [number, number]> = {}) {
  await start({ '10:05': [100, 89], ...moves });
  s().setMainTimeframe('15m');
  const uid = await place('long', 90, 120);
  await close();
  await skip(12);
  return uid;
}

describe('show next candles', () => {
  it('is offered on a stop-out and a close by hand, not on an entry', async () => {
    await start();
    const uid = await place('long', 90, 120);
    expect(asked()).toContain('Entry note');
    expect(nextButton()).toBeUndefined();
    await close();
    await step(() => s().manualCloseTrade(100, at('09:59'), uid));
    expect(asked()).toContain('Exit note');
    expect(nextButton()!.disabled).toBe(false);
  });

  it('is offered when a part is stopped out', async () => {
    await start({ '10:05': [100, 94] });
    await place('long', 90, 120);
    await close();
    await step(async () => {
      s().startAddition(s().activeTrade!.uid);
      s().updateDraft({ entryPrice: 100, stopLoss: 95, takeProfit: 120, size: 1 });
      await s().confirmPlacement();
    });
    await close();
    await skip(12);
    expect(asked()).toContain('stop-out');
    expect(nextButton()).toBeDefined();
  });

  it('finishes the unfinished candle and shows five more, then five more again', async () => {
    await stopOut();
    expect(s().replayTime).toBe(at('10:06'));
    await look();
    expect(until()).toBe(at('11:30'));
    await look();
    expect(until()).toBe(at('12:45'));
  });

  it('counts in the left chart\'s timeframe when the view is split', async () => {
    await stopOut();
    useStore.setState({ splitView: { ...s().splitView, enabled: true, leftTimeframe: '5m', rightTimeframe: '1h' } });
    await look();
    expect(until()).toBe(at('10:35'));
  });

  it('changes nothing, keeps the text, and ends with the note; Next goes on from the exit', async () => {
    await stopOut({ '10:20': [125, 100] });   // past the target
    const before = JSON.stringify([s().trades, s().visibleCandles, server.all('trades'), server.all('backtests')]);
    await type(noteBox(), 'stopped, then it ran');
    const writes = server.writes.length;
    await look();
    expect(noteBox().value).toBe('stopped, then it ran');
    expect(s().replayTime).toBe(at('10:06'));
    expect(server.writes).toHaveLength(writes);
    expect(JSON.stringify([s().trades, s().visibleCandles, server.all('trades'), server.all('backtests')])).toBe(before);

    await click(button('Save note', dialog()!));
    expect(dialog()).toBeNull();
    expect(until()).toBeNull();
    await step(() => s().revealNext());
    expect(s().replayTime).toBe(at('10:07'));
    expect(saved()[0]).toMatchObject({ status: 'closed', closeReason: 'stop_loss' });
    expect(saved()[0].actions!.at(-1)).toMatchObject({ type: 'closed', price: 90, comment: 'stopped, then it ran' });
    expect(saved()[0].potentialMaxRR ?? 0).toBeLessThan(2);
  });

  it.each([
    ['Close', () => close()],
    ['Escape', () => act(async () => { noteBox().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(); })],
    ['deleting the trade', () => step(() => s().removeTrade(s().trades[0].uid))],
    ['closing the backtest', () => step(() => s().stopBacktest())],
  ])('ends on %s', async (_name, end) => {
    await stopOut();
    await look();
    expect(until()).not.toBeNull();
    await end();
    expect(dialog()).toBeNull();
    expect(until()).toBeNull();
  });

  it('does not carry over to the next note', async () => {
    await start({ '10:05': [100, 89] });
    await place('long', 90, 120);
    await close();
    await place('long', 90, 130);
    await close();
    await skip(12);
    expect(s().notePrompts).toHaveLength(2);
    await look();
    await close();
    expect(asked()).toContain('Exit note');
    expect(until()).toBeNull();
  });

  it('is disabled when the exit is on the last price', async () => {
    await start({ '19:59': [100, 89] });
    await place('long', 90, 120);
    await close();
    await skip(19, 59);
    while (!dialog()) await step(() => s().revealNext());
    expect(s().replayTime).toBe(at('20:00'));
    expect(nextButton()!.disabled).toBe(true);
  });

  it('loads the next year for the candles that are in it, and disables at the end of the data', async () => {
    server.files.set('/data/manifest.json', JSON.stringify({
      tickers: [{ symbol: 'GOLD_DUKA', name: 'Gold', years: [2024, 2025], dataPath: '/data/GOLD_DUKA' }],
    }));
    server.files.set('/data/GOLD_DUKA/2025.csv', 'Date,Open,High,Low,Close\n2025-01-02 00:00:00+00:00,100,100,100,100');
    await start();
    const uid = await place('long', 90, 120);
    await close();
    await step(() => s().manualCloseTrade(100, at('09:59'), uid));
    useStore.setState({ replayTime: at('19:59') });
    await look();
    expect(until()).toBe(Date.parse('2025-01-02T00:01:00Z') / 1000);
    expect(s().replayTime).toBe(at('19:59'));
    expect(nextButton()!.disabled).toBe(true);
  });
});

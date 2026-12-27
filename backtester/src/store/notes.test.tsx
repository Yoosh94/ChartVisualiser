// Notes at entry and exit: when they are asked for, what shows meanwhile, and writing them later.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../components/App';
import { db } from '../db/database';
import { makeBacktest, makePlaybook } from '../test/backtests';
import { FakeServer } from '../test/fakeServer';
import { placeTrade } from '../test/trades';
import type { Trade } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { resetServerStore } from '../utils/serverStore';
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
  await Promise.all(db.tables.map(t => t.clear()));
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
const trade = (uid: string) => s().trades.find(t => t.uid === uid)!;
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
/** Write in the pop-up that is up and save it. */
async function write(text: string) {
  await type(noteBox(), text);
  await click(button('Save note', dialog()!));
}
const close = () => click(button('Close', dialog()!));
const listBox = (label: string) => [...page.querySelectorAll('label')]
  .find(l => l.textContent!.startsWith(label))!.querySelector('textarea')!;
/** Open the trade list and the only trade in it. */
async function openInList() {
  await step(() => s().setShowTradeList(true));
  await act(async () => {
    const status = [...page.querySelectorAll('select')].find(x => [...x.options].some(o => o.value === 'all'))!;
    status.value = 'all';
    status.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await click(page.querySelector('tbody tr')!);
}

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

describe('asking for notes', () => {
  it('asks when bought now, names the trade, and leaves the note empty when closed', async () => {
    await start();
    await place('long', 90, 120);
    expect(asked()).toBe('Entry note: LONG 1.00 · raja banks');
    expect(noteBox().value).toBe('');
    expect(noteBox().placeholder).toContain('Supply zone, demand zone, weekly gap');
    await close();
    expect(dialog()).toBeNull();
    expect(saved()).toHaveLength(1);
    expect(saved()[0].comment).toBeUndefined();
  });

  it.each([
    ['a skip', async () => skip(12)],
    ['auto-play', async () => {
      await step(() => s().setAutoPlay(true));
      while (s().backtest.isAutoPlaying) await step(() => s().revealNext());
    }],
  ])('stops at the minute that fills an order and asks then: %s', async (_name, move) => {
    await start({ '10:05': [100, 98] });
    await place('long', 90, 120, 99);
    expect(dialog()).toBeNull();
    await move();
    expect(s().replayTime).toBe(at('10:06'));
    expect(asked()).toBe('Entry note: LONG 1.00 · raja banks');
  });

  it('asks nothing of a waiting order, also when it is cancelled', async () => {
    await start();
    const uid = await place('long', 90, 120, 99);
    await skip(10, 30);
    await step(() => s().cancelOrder(uid));
    expect(dialog()).toBeNull();
  });

  it.each([
    ['by hand', {}, async (uid: string) => step(() => s().manualCloseTrade(100, at('09:59'), uid))],
    ['by its stop', { '10:05': [100, 89] as [number, number] }, async () => skip(12)],
    ['by its target', { '10:05': [121, 100] as [number, number] }, async () => skip(12)],
  ])('asks for an exit note when a trade closes %s', async (_name, moves, finish) => {
    await start(moves);
    const uid = await place('long', 90, 120);
    await close();
    await finish(uid);
    expect(asked()).toBe('Exit note: LONG 1.00 · raja banks');
    await write('closed it, calm');
    expect(dialog()).toBeNull();
    expect(saved()[0].actions!.at(-1)).toMatchObject({ type: 'closed', comment: 'closed it, calm' });
    expect(saved()[0].legs.at(-1)!.comment).toBe('closed it, calm');
  });

  it('asks nothing for a part closed by hand', async () => {
    await start();
    const uid = await place('long', 90, 120);
    await close();
    await step(() => s().partialExitTrade(100, at('09:59'), 0.5, undefined, uid));
    expect(dialog()).toBeNull();
  });

  it('asks one at a time, entry first, and shows nothing of the result while asking for the entry', async () => {
    await start({ '10:05': [106, 94] });
    const open = await place('long', 90, 105);
    await close();
    const order = await place('long', 95, 130, 99);
    await skip(12);

    expect(asked()).toBe('Entry note: LONG 1.00 · raja banks');
    expect(dialog()!.textContent).toContain('99.00');
    expect(trade(order)).toMatchObject({ status: 'active', currentSize: 1 });
    expect(trade(order).pnl).toBeUndefined();
    expect(trade(order).exitTime).toBeUndefined();
    expect(trade(order).legs.map(l => l.type)).toEqual(['entry']);
    await step(() => s().setShowTradeList(true));
    // The close message, side panel and trade list speak only of the other trade.
    expect(page.textContent).not.toContain('2 TRADES CLOSED');
    expect(page.textContent).not.toContain('Stop Loss Hit');
    expect(page.textContent).toContain('TRADE ACTIVE');
    expect(page.querySelectorAll(`[data-label="${order}"]`)).toHaveLength(1);
    // It is saved as closed all the same, so that a reload finds it so.
    expect(saved().find(t => t.uid === order)).toMatchObject({ status: 'closed', closeReason: 'stop_loss' });

    // Its screenshots can be saved meanwhile, which must not save it as still open.
    await step(() => s().editTrade(order, { hasScreenshots: true }));
    expect(trade(order).status).toBe('active');
    expect(saved().find(t => t.uid === order)).toMatchObject({ status: 'closed', hasScreenshots: true });

    await write('bias up');
    expect(trade(order).hasScreenshots).toBe(true);
    expect(trade(order)).toMatchObject({ status: 'closed', closeReason: 'stop_loss', comment: 'bias up' });
    expect(page.textContent).toContain('Stop Loss Hit');
    expect(asked()).toMatch(/^Exit note/);
    expect(dialog()!.textContent).toContain('105.00');   // the trade that was open, placed first
    await close();
    expect(asked()).toMatch(/^Exit note/);
    expect(dialog()!.textContent).toContain('95.00');
    await write('stopped');
    expect(dialog()).toBeNull();
    expect(saved().find(t => t.uid === order)).toMatchObject({ status: 'closed', comment: 'bias up' });
    expect(saved().find(t => t.uid === order)!.actions!.at(-1)!.comment).toBe('stopped');
    expect(trade(open).status).toBe('closed');
  });

  it('does not let the keyboard move replay while asking', async () => {
    await start();
    await place('long', 90, 120);
    const before = s().replayTime;
    await step(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })));
    expect(s().replayTime).toBe(before);
  });

  it('keeps the text and says so when it cannot be saved, and writes it once when tried again', async () => {
    await start();
    await place('long', 90, 120);
    server.down = true;
    await write('do not lose me');
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('could not be saved');
    expect(noteBox().value).toBe('do not lose me');
    server.down = false;
    await write('do not lose me, please');
    expect(dialog()).toBeNull();
    expect(saved()[0].comment).toBe('do not lose me, please');
  });
});

describe('moving the pop-up', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const pointer = (element: Element, name: string, clientX: number, clientY: number) => act(async () => {
    element.dispatchEvent(new MouseEvent(name, { bubbles: true, cancelable: true, button: 0, clientX, clientY }));
  });

  it('follows its heading, stays in the window, and opens the next note where it was left', async () => {
    await start();
    await place('long', 90, 120);
    const heading = () => dialog()!.querySelector('[title="Drag to move"]')!;
    const where = () => [dialog()!.style.left, dialog()!.style.top];
    expect(where()).toEqual(['50%', '18%']);

    // Only while it is held.
    await pointer(heading(), 'pointermove', 300, 200);
    expect(where()).toEqual(['50%', '18%']);
    await pointer(heading(), 'pointerdown', 0, 0);
    await pointer(heading(), 'pointermove', 300, 200);
    await pointer(heading(), 'pointerup', 300, 200);
    await pointer(heading(), 'pointermove', 10, 10);
    expect(where()).toEqual(['300px', '200px']);

    await pointer(heading(), 'pointerdown', 0, 0);
    await pointer(heading(), 'pointermove', -50, window.innerHeight + 50);
    await pointer(heading(), 'pointerup', 0, 0);
    expect(where()).toEqual(['0px', `${window.innerHeight}px`]);

    await close();
    await place('short', 110, 80);
    expect(where()).toEqual(['0px', `${window.innerHeight}px`]);
  });

  it('is pushed in by a smaller window, and goes back when there is room', async () => {
    // jsdom lays nothing out, so the box is given a size.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(560);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300);
    const resize = (width: number, height: number) => act(async () => {
      vi.stubGlobal('innerWidth', width);
      vi.stubGlobal('innerHeight', height);
      window.dispatchEvent(new Event('resize'));
    });
    await resize(1400, 900);
    await start();
    await place('long', 90, 120);
    const heading = dialog()!.querySelector('[title="Drag to move"]')!;
    const where = () => [dialog()!.style.left, dialog()!.style.top];
    await pointer(heading, 'pointerdown', 0, 0);
    await pointer(heading, 'pointermove', 2000, 2000);
    await pointer(heading, 'pointerup', 2000, 2000);
    expect(where()).toEqual(['840px', '600px']);

    await resize(900, 500);
    expect(where()).toEqual(['340px', '200px']);
    await resize(1400, 900);
    expect(where()).toEqual(['840px', '600px']);
  });
});

describe('the reminder list', () => {
  it('shows beside an empty box, and a change is used in the other profile', async () => {
    server.put('reminders/entry', { items: ['bias'], revision: 1 });
    await start();
    await place('long', 90, 120);
    const reminders = () => [...dialog()!.querySelectorAll('li')].map(li => li.textContent);
    expect(reminders()).toEqual(['bias']);
    await click(button('Change list', dialog()!));
    await type(dialog()!.querySelector<HTMLTextAreaElement>('[aria-label^="Reminder list"]')!, 'bias\nsupply or demand\n\ntimeframe ');
    await click(button('Save list', dialog()!));
    expect(reminders()).toEqual(['bias', 'supply or demand', 'timeframe']);
    expect(noteBox().value).toBe('');
    expect(server.get('reminders/entry')).toMatchObject({ items: ['bias', 'supply or demand', 'timeframe'], revision: 2 });

    await reload();
    await reopen();
    await place('long', 90, 120);
    expect(reminders()).toEqual(['bias', 'supply or demand', 'timeframe']);
  });

  it('is not shown for an exit note', async () => {
    await start();
    const uid = await place('long', 90, 120);
    await close();
    await step(() => s().manualCloseTrade(100, at('09:59'), uid));
    expect(dialog()!.querySelector('[aria-label="Reminders"]')).toBeNull();
  });
});

describe('notes later', () => {
  it('shows an earlier comment as the entry note, and writes an exit note that changes nothing else', async () => {
    await start();
    const uid = await place('long', 90, 120);
    await close();
    await step(() => s().manualCloseTrade(101, at('09:59'), uid));
    await close();
    const old = { ...saved()[0], comment: 'from before' };
    server.put(`trades/${uid}`, old);
    await reload();
    await reopen();
    await openInList();
    expect(page.textContent).toContain('Entry note: from before');
    await click(button('Edit Trade'));
    expect(listBox('Entry note').value).toBe('from before');
    await type(listBox('Exit note'), 'a day later');
    await click(button('Save'));
    expect(page.textContent).toContain('Exit note: a day later');
    const { actions, legs, updatedAt, metadata, ...rest } = saved()[0];
    const was = JSON.parse(JSON.stringify(old)) as Trade;
    expect({ ...rest, updatedAt, metadata }).toEqual({ ...was, actions: undefined, legs: undefined, updatedAt, metadata });
    expect(actions!.map(a => ({ ...a, comment: undefined }))).toEqual(was.actions!.map(a => ({ ...a, comment: undefined })));
    expect(legs.map(l => ({ ...l, comment: undefined }))).toEqual(was.legs.map(l => ({ ...l, comment: undefined })));
  });

  it('keeps the text in the trade list when it cannot be saved', async () => {
    await start();
    await place('long', 90, 120);
    await close();
    await openInList();
    await click(button('Edit Trade'));
    await type(listBox('Entry note'), 'typed offline');
    server.down = true;
    await click(button('Save'));
    expect([...page.querySelectorAll('[role="alert"]')].map(a => a.textContent).join(' ')).toContain('could not be saved');
    expect(listBox('Entry note').value).toBe('typed offline');
  });

  it('appends for an addition and a stop-out, and hides each on going back before it', async () => {
    await start({ '10:30': [100, 94], '10:40': [100, 89] });
    const uid = await place('long', 90, 120);
    await write('first');
    await skip(10, 10);
    await step(() => s().startAddition(uid));
    await step(() => s().updateDraft({ entryPrice: 100, stopLoss: 95, size: 1 }));
    await step(() => s().confirmPlacement());
    expect(asked()).toMatch(/^Note on the addition/);
    await write('second');
    await skip(12);
    expect(asked()).toMatch(/^Note on the stop-out/);
    await write('third');
    await skip(12);
    expect(asked()).toMatch(/^Exit note/);
    await write('fourth');

    await openInList();
    const shown = () => page.textContent!;
    expect(shown()).toContain('Entry note: first\nsecond');
    expect(shown()).toContain('Exit note: third\nfourth');

    const back = async (clock: string) => {
      while (s().replayTime > at(clock)) await step(() => s().goBack());
    };
    await back('10:35');   // past the stop-out, before the exit
    expect(shown()).toContain('Exit note: third');
    expect(shown()).not.toContain('fourth');
    await back('10:20');   // before the stop-out
    expect(shown()).toContain('Exit note: —');
    expect(shown()).toContain('Entry note: first\nsecond');
    await back('10:05');   // before the addition
    expect(shown()).toContain('Entry note: first');
    expect(shown()).not.toContain('second');
    await click(button('Edit Trade'));
    expect([...page.querySelectorAll('label')].filter(l => l.querySelector('textarea')).map(l => l.textContent!.replace(l.querySelector('textarea')!.value, '')))
      .toEqual(['Entry note']);
    await type(listBox('Entry note'), 'first, changed');
    await click(button('Save'));
    expect(saved()[0].comment).toBe('first, changed');
    expect(saved()[0].actions!.map(a => a.comment).filter(Boolean)).toEqual(['second', 'third', 'fourth']);
  });

  it('keeps the comments of a file exported before notes as entry notes', async () => {
    await start();
    await step(() => s().stopBacktest());
    await step(() => s().importData({
      backtests: [makeBacktest({ uid: 'old', name: 'Imported', symbol: 'GOLD_DUKA', replayTime: at('12:00') })],
      trades: [{
        uid: 't', backtestUid: 'old', symbol: 'GOLD_DUKA', datasetName: 'GOLD_DUKA', direction: 'long', status: 'closed',
        entryTime: at('10:00'), entryPrice: 100, stopLoss: 90, takeProfit: 120, exitTime: at('10:30'), exitPrice: 110,
        initialSize: 1, currentSize: 0, legs: [], comment: 'old comment', createdAt: new Date(), updatedAt: new Date(),
      } as unknown as Trade],
    }));
    const copy = saved()[0];
    await step(async () => { await s().openSavedBacktest(copy.backtestUid!); });
    await openInList();
    expect(page.textContent).toContain('Entry note: old comment');
    expect(page.textContent).toContain('Exit note: —');
  });
});

const alerts = () => [...page.querySelectorAll('[role="alert"]')].map(a => a.textContent).join(' ');
/** The other profile saves the backtest, so that this page's next save of it is refused. */
const saveElsewhere = () => server.put('backtests/one', { ...server.get('backtests/one'), revision: 99, saveId: 'other' });
const key = (box: Element, name: string, ctrlKey = false) => act(async () => {
  box.dispatchEvent(new KeyboardEvent('keydown', { key: name, ctrlKey, bubbles: true }));
  await settle();
});
const listEditor = () => dialog()!.querySelector<HTMLTextAreaElement>('[aria-label^="Reminder list"]');
/** Hold the answers to saves until the returned function is called. */
function holdSaves() {
  let release!: () => void;
  server.holdAnswers = new Promise<void>(resolve => { release = resolve; });
  return () => step(() => { server.holdAnswers = null; release(); });
}

describe('while a note is asked for', () => {
  it('does not run a move that was waiting for the one that stopped', async () => {
    await start({ '10:05': [106, 94] });
    const order = await place('long', 95, 130, 99);
    await step(() => Promise.all([s().revealToTime(12, 0), s().revealToTime(12, 0)]));
    expect(s().replayTime).toBe(at('10:06'));
    expect(s().heldResults).toHaveLength(1);
    expect(trade(order).status).toBe('active');
    for (const move of [s().revealNext, s().revealAll, s().nextDay, s().goBack, () => s().goToDate('2024-11-04'),
      () => s().goToNextDayAtTime(12, 0)]) await step(move);
    expect(s().replayTime).toBe(at('10:06'));
    expect(s().heldResults).toHaveLength(1);
  });

  it('makes the page behind the pop-up inert', async () => {
    await start();
    const auto = () => page.querySelector('[title^="Toggle Auto-play"]')!;
    await place('long', 90, 120);
    expect(auto().closest('[inert]')).not.toBeNull();
    expect(dialog()!.closest('[inert]')).toBeNull();
    await close();
    expect(auto().closest('[inert]')).toBeNull();
  });
});

describe('text that could be lost', () => {
  it('says to copy and reload when the pop-up note is refused', async () => {
    await start();
    await place('long', 90, 120);
    saveElsewhere();
    await write('mine');
    expect(alerts()).toContain('Copy your text, then reload');
    expect(alerts()).not.toContain('try again');
    expect(noteBox().value).toBe('mine');
  });

  it('says to copy and reload when a note in the trade list is refused', async () => {
    await start();
    await place('long', 90, 120);
    await close();
    await openInList();
    await click(button('Edit Trade'));
    await type(listBox('Entry note'), 'mine');
    saveElsewhere();
    await click(button('Save'));
    expect(alerts()).toContain('Copy your text, then reload');
    expect(alerts()).not.toContain('try again');
  });

  it('cannot be typed over while the pop-up is saving', async () => {
    await start();
    await place('long', 90, 120);
    const release = holdSaves();
    await write('mine');
    expect(noteBox().readOnly).toBe(true);
    await release();
    expect(dialog()).toBeNull();
  });

  it('cannot be typed over while the trade list is saving', async () => {
    await start();
    await place('long', 90, 120);
    await close();
    await openInList();
    await click(button('Edit Trade'));
    await type(listBox('Entry note'), 'mine');
    const release = holdSaves();
    await click(button('Save'));
    expect(listBox('Entry note').readOnly).toBe(true);
    await release();
    expect(page.textContent).toContain('Entry note: mine');
  });

  it('handles Escape and Ctrl+Enter in the reminder list box there', async () => {
    await start();
    await place('long', 90, 120);
    await click(button('Change list', dialog()!));
    await key(listEditor()!, 'Escape');
    expect(dialog()).not.toBeNull();
    expect(listEditor()).toBeNull();
    await click(button('Change list', dialog()!));
    await type(listEditor()!, 'bias');
    await key(listEditor()!, 'Escape');
    expect(listEditor()!.value).toBe('bias');
    await key(listEditor()!, 'Enter', true);
    expect(dialog()).not.toBeNull();
    expect(listEditor()).toBeNull();
    expect(server.get('reminders/entry')).toMatchObject({ items: ['bias'] });
  });

  it.each(['', 'mine'])('saves a list still being changed with the note "%s"', async (note) => {
    await start();
    await place('long', 90, 120);
    await click(button('Change list', dialog()!));
    await type(listEditor()!, 'bias');
    if (!note) {
      await key(noteBox(), 'Escape');
      expect(dialog()).not.toBeNull();
    }
    await write(note);
    expect(dialog()).toBeNull();
    expect(server.get('reminders/entry')).toMatchObject({ items: ['bias'] });
  });

  it('stays in the trade list when replay has gone back before what the note is about', async () => {
    await start();
    await skip(10, 30);
    const uid = await place('long', 90, 120);
    await close();
    await skip(11);
    await step(() => s().manualCloseTrade(100, at('10:59'), uid));
    await close();
    await openInList();
    await click(button('Edit Trade'));
    await type(listBox('Exit note'), 'typed, then stepped back');
    while (s().replayTime > at('10:45')) await step(() => s().goBack());
    await click(button('Save'));
    expect(alerts()).toContain('not saved');
    expect(saved()[0].actions!.at(-1)!.comment).toBeUndefined();
    await skip(11);
    expect(listBox('Exit note').value).toBe('typed, then stepped back');
    await click(button('Save'));
    expect(saved()[0].actions!.at(-1)!.comment).toBe('typed, then stepped back');
  });

  it('says that saving is still tried, so that Cancel does not take the change back', async () => {
    await start();
    await place('long', 90, 120);
    await close();
    await openInList();
    await click(button('Edit Trade'));
    await type(listBox('Entry note'), 'typed offline');
    server.down = true;
    await click(button('Save'));
    expect(alerts()).toContain('keeps trying to save it, also if you press Cancel');
  });
});

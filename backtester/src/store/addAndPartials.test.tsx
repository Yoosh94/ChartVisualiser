// Adding to a trade and taking part of it off: entries with their own stops, on every chart.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TradePanel from '../components/Trade/TradePanel';
import { db } from '../test/oldDatabase';
import { makeBacktest, makePlaybook } from '../test/backtests';
import { FakeChart } from '../test/chart';
import { FakeServer } from '../test/fakeServer';
import { closeNotesAtOnce, placeTrade } from '../test/trades';
import { yOf } from '../test/chartScale';
import type { Trade } from '../types';
import { levelsToShow } from '../utils/levelRange';
import { openEntries } from '../utils/tradeEntries';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { resetServerStore } from '../utils/serverStore';
import { useStore } from './useStore';

closeNotesAtOnce();

const at = (clock: string) => Date.parse(`2024-11-04T${clock}:00Z`) / 1000;
/** Gold on Monday 4 November 2024 at 100, except for the minutes given. Each opens at the close before it. */
function prices(moves: Record<string, [high: number, low: number, close?: number]>) {
  let last = 100;
  return ['Date,Open,High,Low,Close', ...Array.from({ length: 20 * 60 }, (_, i) => {
    const iso = new Date((at('00:00') + i * 60) * 1000).toISOString();
    const [high, low, close = 100] = moves[iso.slice(11, 16)] ?? [100, 100];
    const open = last;
    last = close;
    return `${iso.slice(0, 19).replace('T', ' ')}+00:00,${open},${high},${low},${close}`;
  })].join('\n');
}

const initial = useStore.getState();
const s = () => useStore.getState();
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
let server: FakeServer;
let page: HTMLElement;
let root: Root;

/** A fresh page, as in the other Chrome profile: nothing in memory or in the browser. */
async function reload() {
  await settle();
  await Promise.all(db.tables.map(t => t.clear()));
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  useStore.setState({
    ...initial, displayTimezoneZone: 'Europe/London', autoScreenshotOnClose: false,
    availableTickers: [{ symbol: 'GOLD_DUKA', name: 'Gold', years: [2024], dataPath: '/data/GOLD_DUKA' }],
  }, true);
  await s().syncFromServer();
}
const reopen = () => act(async () => { expect(await s().openSavedBacktest('one')).toBeNull(); });
/** A new backtest at 10:00 over these minutes. */
async function start(moves: Record<string, [number, number, number?]> = {}) {
  server.files.set('/data/GOLD_DUKA/2024.csv', prices(moves));
  server.put('backtests/one', {
    ...makeBacktest({ uid: 'one', symbol: 'GOLD_DUKA', replayTime: at('10:00'), riskAmount: 100 }), revision: 1,
  });
  await reload();
  await reopen();
}
const step = (run: () => unknown) => act(async () => { await run(); await settle(); });
const saved = () => server.all('trades').filter(t => !t.deletedAt) as unknown as Trade[];

/** Place a trade and give its uid. `entry` left out, it is bought or sold at 100. */
async function place(direction: 'long' | 'short', stop: number, target: number, entry?: number, playbook = 'pb1') {
  const before = new Set(s().trades.map(t => t.uid));
  await step(() => placeTrade({ direction, stop, target, entry, playbook }));
  return s().trades.find(t => !before.has(t.uid))!.uid;
}
const trade = (uid: string) => s().trades.find(t => t.uid === uid)!;
const skip = (hours: number, minutes = 0) => step(() => s().revealToTime(hours, minutes));

/** Draw an addition to the trade and confirm it, choosing R or a size. 1R is $100. */
async function add(uid: string, price: number, stop: number, over: { size?: number; risk?: number; target?: number } = {}) {
  await step(() => s().startAddition(uid));
  await step(() => s().updateDraft({
    entryPrice: price, stopLoss: stop, ...(over.target && { takeProfit: over.target }),
    ...(over.size !== undefined ? { size: over.size } : { risk: over.risk ?? 1 }),
  }));
  await step(() => s().confirmPlacement());
}
const open = (uid: string) => openEntries(trade(uid)).map(e => [e.open, e.stop]);
const drag = (element: Element, to: number) => act(async () => {
  // Pressed on the middle of the strip, which is where its level is.
  const strip = (element as HTMLElement).style;
  const on = parseFloat(strip.top) + parseFloat(strip.height) / 2;
  element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientY: on }));
  window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: yOf(to) }));
  window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientY: yOf(to) }));
  await settle();
});
const strip = (id: string, uid: string, entry: number) =>
  chart(id).querySelector(`[data-trade="${uid}"][data-level="stop"][data-entry="${entry}"]`)!;
/** As `start`, with the price given from 09:00 on. */
const flat = (price: number) => Object.fromEntries(Array.from({ length: 11 * 60 }, (_, i) => {
  const clock = new Date((at('09:00') + i * 60) * 1000).toISOString().slice(11, 16);
  return [clock, [price, price, price] as [number, number, number]];
}));
const charts = ['left', 'main', 'right'];
const chart = (id: string) => page.querySelector<HTMLElement>(`[data-chart="${id}"]`)!;
const show = (panel = true) => act(async () => {
  root.render(<>{charts.map(id => <FakeChart key={id} chartId={id} isPrimary={id === 'main'} />)}{panel && <TradePanel />}</>);
  await settle();
});
const label = (id: string, uid: string) => chart(id).querySelector<HTMLElement>(`[data-label="${uid}"]`)!;
const button = (within: Element, text: string) => [...within.querySelectorAll('button')].find(b => b.textContent === text)!;
const click = (element: HTMLElement) => act(async () => { element.click(); await settle(); });
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  server = new FakeServer();
  server.put('playbooks/pb1', { ...makePlaybook(), revision: 1 });
  server.put('playbooks/pb2', { ...makePlaybook({ uid: 'pb2', name: 'Reversal' }), revision: 1 });
  page = document.body.appendChild(document.createElement('div'));
  root = createRoot(page);
});
afterEach(async () => {
  await act(async () => root.unmount());
  page.remove();
  vi.unstubAllGlobals();
});

describe('adding to a trade', () => {
  it('adds with its own stop and R, also past the size it began with', async () => {
    await start();
    const uid = await place('long', 90, 120);
    await add(uid, 100, 95, { size: 2 });
    expect(trade(uid).currentSize).toBe(3);
    expect(open(uid)).toEqual([[1, 90], [2, 95]]);
    expect(saved()[0].actions!.at(-1)).toMatchObject({ type: 'added', price: 100, size: 2, stop: 95, own: true });
  });

  it('sizes the entry from the R chosen', async () => {
    await start();
    const uid = await place('long', 90, 120);   // 1 lot of gold, 10 points: 1R is $1000
    await add(uid, 100, 95, { risk: 0.3 });
    expect(saved()[0].actions!.at(-1)).toMatchObject({ type: 'added', size: 0.6, risk: 0.3 });
  });

  it('asks whether L starts a new trade or adds to the open one, until it is placed or cancelled', async () => {
    await start();
    const uid = await place('long', 90, 120);
    await show();
    await step(() => s().startPlacement('long'));
    const choice = () => [...page.querySelectorAll('[aria-label="New trade or adding"] button')].map(b => [b.textContent, b.getAttribute('aria-pressed')]);
    expect(choice()).toEqual([['New trade', 'false'], ['Add to LONG 1.00 · raja banks', 'false']]);
    await step(() => s().placeDraft(100, 5, 'main'));
    await step(() => s().updateDraft({ playbookUid: 'pb1' }));
    await click(button(chart('main'), 'Buy now'));
    expect(s().placement.problem).toBe('Choose first: a new trade, or adding to an open one.');
    expect(saved()).toHaveLength(1);

    await click(button(chart('main'), 'Add to LONG 1.00 · raja banks'));   // the choice
    expect(s().placement.addTo).toBe(uid);
    expect(page.textContent).toContain('Adding to LONG 1.00 · raja banks');
    const confirm = [...chart('main').querySelectorAll('button')].filter(b => b.textContent!.startsWith('Add to LONG'));
    expect(confirm).toHaveLength(2);   // the choice, and the button that confirms
    await click(confirm[1]);
    expect(s().placement.step).toBe('idle');
    expect(saved()).toHaveLength(1);
    expect(trade(uid).currentSize).toBeGreaterThan(1);

    await step(() => s().startPlacement('long'));
    await step(() => s().placeDraft(100, 5, 'main'));
    await click(button(chart('main'), 'New trade'));
    expect(button(chart('main'), 'Buy now (new trade)')).toBeDefined();
    await step(() => s().cancelPlacement());
    expect(page.querySelector('[aria-label="New trade or adding"]')).toBeNull();
  });

  it('asks nothing for the other direction', async () => {
    await start();
    await place('long', 90, 120);
    await show();
    await step(() => s().startPlacement('short'));
    expect(page.querySelector('[aria-label="New trade or adding"]')).toBeNull();
  });

  it('refuses a stop on the wrong side, or already passed', async () => {
    await start(flat(104));
    const uid = await place('long', 90, 130);
    await add(uid, 110, 112);
    expect(s().placement.problem).toBe('Nothing was added. Move the stop below the entry: a long trade stops out on that side.');
    await add(uid, 110, 105);
    expect(s().placement.problem).toBe('Nothing was added. The last price, 104.00, is already past the stop. Move the stop below it.');
    expect(trade(uid).legs).toHaveLength(1);
  });

  it.each([
    ['long', 90, 120, 125, 135],
    ['short', 110, 80, 75, 65],
  ] as const)('wants a new target to add beyond it (%s), for the whole trade', async (direction, stop, target, price, next) => {
    await start();
    const uid = await place(direction, stop, target);
    // The stop must not be past the last price, 100.
    const addStop = direction === 'long' ? 99 : 101;
    await add(uid, price, addStop);
    expect(s().placement.problem).toContain('Set a new target');
    expect([trade(uid).legs.length, trade(uid).takeProfit]).toEqual([1, target]);
    await step(() => s().updateDraft({ takeProfit: next }));
    await step(() => s().confirmPlacement());
    expect(s().placement.step).toBe('idle');
    expect([trade(uid).legs.length, trade(uid).takeProfit]).toEqual([2, next]);
    expect(saved()[0].actions!.slice(-2).map(a => a.type)).toEqual(['targetMoved', 'added']);
  });

  it('closes only the entry whose stop price reaches, and stops replay there', async () => {
    await start({ ...flat(110), '10:05': [110, 104, 110], '10:40': [110, 89, 110] });
    const uid = await place('long', 90, 200);
    await add(uid, 110, 105, { size: 1 });
    await skip(11, 0);
    expect(s().replayTime).toBe(at('10:06'));
    expect([trade(uid).status, trade(uid).currentSize, trade(uid).stopLoss]).toEqual(['active', 1, 90]);
    expect(open(uid)).toEqual([[1, 90]]);
    expect(trade(uid).legs.at(-1)).toMatchObject({ type: 'partial_exit', price: 105, size: 1 });
    expect(s().replayNotice!.text).toBe('A stop closed part of the long trade. 1.00 lots stays open.');
    await skip(11, 0);
    expect([trade(uid).status, trade(uid).closeReason, trade(uid).exitPrice]).toEqual(['closed', 'stop_loss', 90]);
  });

  it('takes the older entry out at its own stop and leaves the newer one', async () => {
    await start({ '10:05': [100, 94] });
    const uid = await place('long', 95, 200);
    await add(uid, 100, 80, { size: 1 });
    await skip(11, 0);
    expect(open(uid)).toEqual([[1, 80]]);
    expect(trade(uid).stopLoss).toBe(80);
  });
});

describe('moving one entry\'s stop', () => {
  it('moves only that stop, from another chart, and keeps it after a reload', async () => {
    await start();
    const uid = await place('long', 90, 120);
    await add(uid, 100, 95, { size: 1 });
    await show();
    await drag(strip('right', uid, 1), 97);
    expect(open(uid)).toEqual([[1, 90], [1, 97]]);
    expect(levelsToShow(s().trades, s().placement)).toEqual(expect.arrayContaining([90, 97]));
    for (const id of charts) expect(strip(id, uid, 1)).not.toBeNull();
    await reload();
    await reopen();
    expect(open(uid)).toEqual([[1, 90], [1, 97]]);
    await step(() => s().adjustActiveTradeLevels({ stopLoss: 92 }, uid, 0));
    expect(open(uid)).toEqual([[1, 92], [1, 97]]);
  });

  it('keeps the old stop when the new one is past the last price', async () => {
    await start();
    const uid = await place('long', 90, 120);
    await add(uid, 100, 95, { size: 1 });
    await show();
    await drag(strip('left', uid, 1), 105);
    expect(open(uid)).toEqual([[1, 90], [1, 95]]);
    expect(s().replayNotice!.text).toBe('The stop was not moved. The last price, 100.00, is already past it.');
  });
});

describe('closing part of a trade', () => {
  it('takes the oldest first, or from the entries chosen on a chart', async () => {
    await start();
    const uid = await place('long', 90, 120);
    await add(uid, 100, 95, { size: 1 });
    await step(() => s().partialExitTrade(100, at('09:59'), 0.4, undefined, uid));
    expect(open(uid)).toEqual([[0.6, 90], [1, 95]]);

    await show(false);
    await click(label('right', uid).querySelector<HTMLElement>('[aria-label="Partly close long trade"]')!);
    const form = () => chart('right').querySelector<HTMLElement>('[aria-label="Partial exit"]')!;
    await type(form().querySelector<HTMLInputElement>('[aria-label="Size to exit"]')!, '0.4');
    await click(form().querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[1]);
    await click(button(form(), 'Confirm Exit'));
    expect(open(uid)).toEqual([[0.6, 90], [0.6, 95]]);
    expect(form()).toBeNull();
    expect(saved()[0].actions!.at(-1)).toMatchObject({ type: 'partlyClosed', entry: 1, size: 0.4 });
  });

  it('closes nothing when asked for more than is open', async () => {
    await start();
    const uid = await place('long', 90, 120);
    await step(() => s().partialExitTrade(100, at('09:59'), 1.5, undefined, uid));
    expect(s().replayNotice!.text).toBe('Nothing was closed. 1.00 lots is open.');
    expect([trade(uid).status, trade(uid).currentSize]).toEqual(['active', 1]);
  });

  it('starts an addition from a label, at the last price', async () => {
    await start();
    const uid = await place('long', 90, 120);
    await show(false);
    await click(label('left', uid).querySelector<HTMLElement>('[aria-label="Add to long trade"]')!);
    expect(s().placement).toMatchObject({ step: 'draft', addTo: uid, entryPrice: 100, stopLoss: 90, takeProfit: 120, chartId: 'left' });
  });
});

describe('an addition being drawn', () => {
  it('follows the last price and the trade\'s target until others are set', async () => {
    await start({ '10:05': [101, 99, 101] });
    const uid = await place('long', 90, 120);
    await step(() => s().startAddition(uid));
    await step(() => s().adjustActiveTradeLevels({ takeProfit: 130 }, uid));
    expect(s().placement.takeProfit).toBe(130);
    await skip(10, 6);
    expect(s().placement.entryPrice).toBe(101);
    await step(() => s().updateDraft({ entryPrice: 100.5 }));
    await skip(10, 30);
    expect(s().placement.entryPrice).toBe(100.5);
  });
});

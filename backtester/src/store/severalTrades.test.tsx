// Several trades open at once: each is changed alone, and replay checks them all together.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TradePanel from '../components/Trade/TradePanel';
import { db } from '../test/oldDatabase';
import { makeBacktest, makePlaybook } from '../test/backtests';
import { FakeChart } from '../test/chart';
import { FakeServer } from '../test/fakeServer';
import { closeNotesAtOnce, placeTrade } from '../test/trades';
import type { Trade } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { resetServerStore } from '../utils/serverStore';
import { useStore } from './useStore';

closeNotesAtOnce();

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
async function start(moves: Record<string, [number, number]> = {}) {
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
/** How a trade ended: nothing that differs between two runs of the same minutes. */
const ending = (uid: string) => {
  const t = trade(uid);
  return [t.status, t.closeReason, t.entryTime, t.exitTime, t.exitPrice, t.rMultiple, t.maxRR, t.maxFavorableExcursion, t.maxAdverseExcursion];
};

const charts = ['left', 'main', 'right'];
const chart = (id: string) => page.querySelector<HTMLElement>(`[data-chart="${id}"]`)!;
const show = (panel = true) => act(async () => {
  root.render(<>{charts.map(id => <FakeChart key={id} chartId={id} isPrimary={id === 'main'} />)}{panel && <TradePanel />}</>);
  await settle();
});
const label = (id: string, uid: string) => chart(id).querySelector<HTMLElement>(`[data-label="${uid}"]`)!;
const labels = (id: string) => [...chart(id).querySelectorAll<HTMLElement>('[data-label]')];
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

describe('several trades at once', () => {
  it('keeps a long, a short and a waiting order, and brings them all back in the other profile', async () => {
    await start();
    await place('long', 90, 120);
    await place('short', 110, 80);
    await place('long', 80, 130, 98);
    expect(saved().map(t => [t.direction, t.status]).sort()).toEqual([['long', 'active'], ['long', 'pending'], ['short', 'active']]);
    await skip(10, 30);

    const before = { time: s().replayTime, trades: saved() };
    await reload();
    await reopen();
    await show();
    expect(s().replayTime).toBe(before.time);
    expect(s().trades.map(t => [t.uid, t.status]).sort()).toEqual(before.trades.map(t => [t.uid, t.status]).sort());
    for (const id of charts) expect(labels(id)).toHaveLength(3);
  });

  it('labels each on every chart with its direction, size and playbook', async () => {
    await start();
    await place('long', 90, 120);
    await show();
    for (const id of charts) expect(labels(id).map(l => l.firstChild!.textContent)).toEqual(['LONG 1.00 · raja banks']);
    await place('long', 90, 120, undefined, 'pb2');
    for (const id of charts) {
      expect(labels(id).map(l => l.firstChild!.textContent)).toEqual(['1 · LONG 1.00 · raja banks', '2 · LONG 1.00 · Reversal']);
      // Both entries are at 100: neither label covers the other.
      const [first, second] = labels(id).map(l => parseFloat(l.style.top));
      expect(Math.abs(first - second)).toBeGreaterThanOrEqual(22);
    }
  });

  it('changes, partly closes and cancels only the one asked for', async () => {
    await start();
    const [a, b, c] = [await place('long', 90, 120), await place('long', 91, 121), await place('long', 80, 130, 98)];
    const untouched = structuredClone(trade(a));
    await step(() => s().adjustActiveTradeLevels({ stopLoss: 95 }, b));
    await step(() => s().partialExitTrade(100, at('09:59'), 0.5, undefined, b));
    await step(() => s().cancelOrder(c));
    expect(trade(a)).toEqual(untouched);
    expect([trade(b).stopLoss, trade(b).currentSize, trade(c).status]).toEqual([95, 0.5, 'cancelled']);
    expect(saved().find(t => t.uid === a)).toMatchObject({ stopLoss: 90, currentSize: 1, status: 'active' });
  });

  it('closes from one chart and cancels from another, without the side panel', async () => {
    await start();
    const [a, b, c] = [await place('long', 90, 120), await place('short', 110, 80), await place('long', 80, 130, 98)];
    await show(false);
    await click(button(label('left', a), 'Close'));
    const price = label('left', a).querySelector('input')!;
    expect(price.value).toBe('100');
    await type(price, '104');
    await click(button(label('left', a), 'Confirm'));
    await click(button(label('right', c), 'Cancel'));
    expect(saved().find(t => t.uid === a)).toMatchObject({ status: 'closed', exitPrice: 104, closeReason: 'manual' });
    expect(saved().find(t => t.uid === c)).toMatchObject({ status: 'cancelled' });
    expect(saved().find(t => t.uid === b)).toMatchObject({ status: 'active', currentSize: 1 });
    for (const id of charts) expect(labels(id).map(l => l.dataset.label)).toEqual([b]);
  });

  it('shows the one chosen in the side panel, and drops its dialog when another is chosen', async () => {
    await start();
    const [a, b] = [await place('long', 90, 120), await place('short', 110, 80)];
    await show();
    const list = () => page.querySelector<HTMLElement>('[aria-label="Open trades"]')!;
    expect(s().activeTrade!.uid).toBe(b);   // the one just placed
    await click(button(list(), '1 · LONG 1.00 · raja banks'));
    await click(button(page, 'Close All'));
    expect(page.textContent).toContain('Confirm Close');
    // Dragging or clicking the other one on a chart chooses it, and the dialog for the first is gone.
    await act(async () => { label('left', b).dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(page.textContent).not.toContain('Confirm Close');
    await click(button(page, 'Close All'));
    await click(button(page, 'Confirm Close'));
    expect([trade(a).status, trade(b).status]).toEqual(['active', 'closed']);
    // Its result shows, the other stays in the panel, and another can still be started.
    expect(page.textContent).toContain('TRADE CLOSED');
    expect(page.textContent).toContain('TRADE ACTIVE');
    expect(button(page, 'Long')).toBeDefined();
  });

  it('refuses to go back, saying how many there are', async () => {
    await start();
    await place('long', 90, 120);
    await place('short', 110, 80);
    await place('long', 80, 130, 98);
    const time = s().replayTime;
    await step(() => s().goBack());
    expect([s().replayTime, s().replayNotice!.text]).toEqual([time, expect.stringContaining('all 3')]);
  });
});

describe('a level typed in the side panel', () => {
  it.each(['label', 'line'])('is saved when another trade is chosen by its %s on a chart', async (by) => {
    await start();
    const a = await place('long', 90, 120);
    const b = await place('long', 91, 121);
    await show();
    await step(() => s().chooseTrade(a));
    const input = [...page.querySelectorAll('input')].find(i => i.value === '90')!;
    await act(async () => input.focus());
    await type(input, '85');
    const target = by === 'label' ? label('main', b) : chart('main').querySelector<HTMLElement>(`[data-trade="${b}"]`)!;
    await step(() => {
      // A label takes a mouse press, a line a pointer's, which a finger makes too.
      if (by === 'label') target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      else target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });
    expect([s().activeTrade!.uid, trade(a).stopLoss, trade(b).stopLoss]).toEqual([b, 85, 91]);
  });

  it('leaves a long label inside the pane, with its buttons in full', async () => {
    await start();
    const a = await place('long', 90, 120);
    await show();
    // Not asking: the label stops short of the right, where its levels can still be taken hold of.
    expect(label('main', a).style.maxWidth).toBe('564px');
    await click(button(label('main', a), 'Close'));
    const box = label('main', a);
    expect([box.style.maxWidth, box.style.boxSizing]).toEqual(['588px', 'border-box']);
    const text = box.firstChild as HTMLElement;
    expect([text.style.overflow, text.style.textOverflow, text.style.minWidth]).toEqual(['hidden', 'ellipsis', '0']);
    for (const control of box.querySelectorAll<HTMLElement>('input, button')) expect(control.style.flexShrink).toBe('0');
  });
});

describe('replay with several trades', () => {
  it('stops at the first minute that closes one, and again at the next', async () => {
    await start({ '10:12': [105, 100], '10:40': [110, 100] });
    const [a, b] = [await place('long', 90, 105), await place('short', 110, 80)];
    await skip(12);
    expect(s().replayTime).toBe(at('10:13'));
    expect(trade(a)).toMatchObject({ status: 'closed', closeReason: 'take_profit', exitTime: at('10:12'), exitPrice: 105 });
    expect(trade(b)).toMatchObject({ status: 'active', maxFavorableExcursion: 0 });
    expect(saved().find(t => t.uid === b)).toMatchObject({ status: 'active' });
    await skip(12);
    expect(s().replayTime).toBe(at('10:41'));
    expect(trade(b)).toMatchObject({ status: 'closed', closeReason: 'stop_loss', exitTime: at('10:40') });
  });

  const minutes: Record<string, [number, number]> = { '10:05': [100, 98], '10:12': [105, 95] };
  const ways: [string, () => Promise<unknown>][] = [
    // Each stops at 10:05 too, where the order fills.
    ['two skips', async () => { await skip(10, 13); await skip(10, 13); }],
    ['single steps', async () => { while (s().replayTime < at('10:13')) await step(() => s().revealNext()); }],
    ['auto-play', async () => {
      while (s().replayTime < at('10:13')) {
        s().setAutoPlay(true);
        while (s().backtest.isAutoPlaying) await step(() => s().revealNext());
      }
    }],
  ];

  it.each(ways)('ends every trade the same way: %s', async (_name, move) => {
    await start(minutes);
    const a = await place('long', 90, 105);
    const b = await place('long', 95, 130);
    const c = await place('long', 80, 130, 98);
    await act(async () => { await move(); });
    expect(s().replayTime).toBe(at('10:13'));
    expect(ending(a)).toEqual(['closed', 'take_profit', at('09:59'), at('10:12'), 105, 0.5, 0.5, 5, 5]);
    expect(ending(b)).toEqual(['closed', 'stop_loss', at('09:59'), at('10:12'), 95, -1, 1, 5, 5]);
    expect(trade(c)).toMatchObject({ status: 'active', entryTime: at('10:05') });
    expect(saved().map(t => t.status).sort()).toEqual(['active', 'closed', 'closed']);
  });
});

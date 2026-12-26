import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gatherContext } from '../components/Ai/analyzeContext';
import DrawingToolbar from '../components/Controls/DrawingToolbar';
import { db } from '../db/database';
import { makeBacktest } from '../test/backtests';
import { FakeServer } from '../test/fakeServer';
import type { BacktestDrawings, ChartBox, ChartFib, ChartLine, ChartRay } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { checkServer, useServerStatus } from '../utils/serverStatus';
import { resetServerStore, retryUnsaved, watchServer } from '../utils/serverStore';
import { useStore } from './useStore';

const at = (clock: string) => Date.parse(`2024-11-04T${clock}:00Z`) / 1000;
/** Gold on Monday 4 November 2024, from midnight in London, always at 100. */
const prices = ['Date,Open,High,Low,Close', ...Array.from({ length: 20 * 60 }, (_, i) =>
  `${new Date((at('00:00') + i * 60) * 1000).toISOString().slice(0, 19).replace('T', ' ')}+00:00,100,100.5,99.5,100`)].join('\n');

const line = (id: string, from = '11:00', to = '12:00') =>
  ({ id, startTime: at(from), startPrice: 90, endTime: at(to), endPrice: 110, color: '#fff', lineWidth: 2, lineStyle: 'solid', syncAcrossCharts: true }) as ChartLine;
const ray = (id: string, from?: string, to?: string) => line(id, from, to) as ChartRay;
const fib = (id: string, from?: string, to?: string) => ({ ...line(id, from, to), levels: [0, 1] }) as ChartFib;
const box = (id: string, from = '11:00', to = '12:00'): ChartBox => ({
  id, startTime: at(from), endTime: at(to), startPrice: 90, endPrice: 110, fillColor: '#fff', borderColor: '#fff', opacity: 0.1,
  zoneTags: ['demand'], syncAcrossCharts: true,
});

const initial = useStore.getState();
const s = () => useStore.getState();
const status = () => useServerStatus.getState();
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
type Kinds = Partial<BacktestDrawings> | undefined;
const ids = (from: Kinds) => [from?.boxes, from?.lines, from?.rays, from?.fibs].flatMap(items => (items ?? []).map(d => d.id));
const saved = (uid: string) => ids(server.get(`backtest-drawings/${uid}`) as Kinds);
let server: FakeServer;

const tickers = ['GOLD_DUKA', 'TSLA_IB'].map(symbol => ({ symbol, name: symbol, years: [2024], dataPath: `/data/${symbol}` }));
/** The page's memory is gone; the browser's database and the server stay. */
async function reload() {
  await settle();
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  useStore.setState({ ...initial, autoScreenshotOnClose: false, availableTickers: tickers, displayTimezoneZone: 'Europe/London' }, true);
  await s().syncFromServer();
}
async function otherProfile() {
  await settle();
  await Promise.all(db.tables.map(t => t.clear()));
  await reload();
}
const open = async (uid: string) => expect(await s().openSavedBacktest(uid)).toBeNull();

beforeEach(async () => {
  server = new FakeServer();
  for (const { symbol } of tickers) {
    server.files.set(`/data/${symbol}/2024.csv`, prices);
    server.files.set(`/data/${symbol}/dates.json`, JSON.stringify({ offsetHours: 9, dates: ['2024-11-04'] }));
  }
  server.put('playbooks/pb1', { uid: 'pb1', name: 'raja banks', createdAt: new Date(), revision: 1 });
  for (const uid of ['one', 'two', 'tsla']) {
    server.put(`backtests/${uid}`, { ...makeBacktest({ uid, name: uid, symbol: uid === 'tsla' ? 'TSLA_IB' : 'GOLD_DUKA', replayTime: at('13:00') }), revision: 1 });
  }
  await otherProfile();
});
afterEach(() => vi.unstubAllGlobals());

/** The toolbar with its drawings panel open. */
async function toolbar() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const page = document.createElement('div');
  const root = createRoot(page);
  await act(async () => root.render(<DrawingToolbar />));
  const button = (text: RegExp) => [...page.querySelectorAll('button')].find(b => text.test(b.textContent!))!;
  const counts = /^\d+ (box|line|ray|fib|drawing)/;
  await act(async () => button(counts).click());
  return {
    button, page,
    counts: () => button(counts).textContent,
    listed: () => page.querySelectorAll('[title^="Delete this"]').length,
    close: () => act(async () => root.unmount()),
  };
}

describe('a drawing belongs to the backtest it was made in', () => {
  it('shows only there', async () => {
    await open('one');
    s().addBox(box('b'));
    s().addLine(line('l'));
    s().addRay(ray('r'));
    s().addFib(fib('f'));
    for (const other of ['two', 'tsla']) {
      await open(other);
      expect(ids(s())).toEqual([]);
      await open('one');
      expect(ids(s())).toEqual(['b', 'l', 'r', 'f']);
    }
    s().stopBacktest();
    expect(ids(s())).toEqual([]);
    s().addLine(line('nowhere'));
    expect(ids(s())).toEqual([]);
  });

  it('keeps its changes and deletions, with a box named after its tags', async () => {
    await open('one');
    s().addBox(box('b'));
    s().addLine(line('l'));
    s().updateBox('b', { zoneTags: ['demand', 'london-session'], endPrice: 120 });
    s().updateLine('l', { endPrice: 130 });
    s().addRay(ray('r'));
    s().removeRay('r');
    await reload();
    await open('one');
    expect(ids(s())).toEqual(['b', 'l']);
    expect(s().boxes[0]).toMatchObject({ label: 'demand', zoneTags: ['demand', 'london-session'], endPrice: 120, startTime: at('11:00') });
    expect(s().lines[0].endPrice).toBe(130);
    s().removeLine('l');   // a change to what was loaded is not an outdated one
    await settle();
    expect([saved('one'), status().refused]).toEqual([['b'], 0]);
  });

  it('gives no tag to a trade in another one, and is not cleared from there', async () => {
    await open('one');
    s().addBox(box('b', '12:00', '14:00'));
    const trade = async () => {
      s().startMarketPlacement('long');
      s().setPlacementStopLoss(95);
      s().setPlacementPlaybook('pb1');
      await s().confirmPlacement('');
      await s().manualCloseTrade(100, s().visibleCandles.at(-1)!.time);
      return s().trades.at(-1)!.metadata!;
    };
    expect(await trade()).toMatchObject({ entryZoneTags: expect.arrayContaining(['demand']), exitZoneTags: expect.arrayContaining(['demand']) });
    await open('two');
    expect(await trade()).toMatchObject({ entryZoneTags: [], exitZoneTags: [] });
    s().addBox(box('mine'));
    s().clearAllDrawings();
    await settle();
    expect(saved('two')).toEqual([]);
    expect(saved('one')).toEqual(['b']);
  });
});

describe('a drawing replay has not reached', () => {
  it('is hidden until its earliest point, and is still there after a save meanwhile', async () => {
    await open('one');
    s().addBox(box('b'));
    s().addLine(line('l', '12:00', '11:00'));   // drawn from right to left
    s().addRay(ray('early', '10:00', '12:00'));
    s().addFib(fib('f', '12:00', '11:00'));
    const bar = await toolbar();
    const shown = () => [bar.counts(), bar.listed(), gatherContext().zones.length];
    const all = ['1 box, 1 line, 1 ray, 1 fib', 4, 1];
    expect(shown()).toEqual(all);

    s().setSkipInterval(30);
    await act(async () => { for (let i = 0; i < 5; i++) await s().goBack(); });
    expect(s().replayTime).toBe(at('10:30'));
    expect(shown()).toEqual(['1 ray', 1, 0]);
    await act(async () => s().addLine(line('new', '10:10', '10:20')));
    await act(async () => s().removeLine('new'));
    await act(async () => s().revealToTime(10, 59));
    expect(shown()).toEqual(['1 ray', 1, 0]);
    s().setSkipInterval(1);
    await act(async () => s().revealNext());
    expect(s().replayTime).toBe(at('11:00'));
    expect(shown()).toEqual(all);
    await bar.close();
    await reload();
    await open('one');
    expect(ids(s())).toEqual(['b', 'l', 'early', 'f']);
  });

  it('is counted when either Clear all button asks, and deleted with the rest', async () => {
    await open('one');
    s().addFib(fib('late'));
    s().addLine(line('early', '09:00', '10:00'));
    await s().goToDate('2024-11-04');
    await s().revealToTime(10, 0);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const bar = await toolbar();
    for (const text of [/^Clear All$/, /^Clear all$/]) await act(async () => bar.button(text).click());
    expect(confirm.mock.calls).toEqual(Array(2).fill(['Delete all 2 drawings in this backtest, including 1 hidden because replay has not reached it?']));
    expect(ids(s())).toEqual(['early', 'late']);

    // Also when only the hidden one is left.
    await act(async () => s().removeLine('early'));
    expect([bar.counts(), bar.listed()]).toEqual(['0 drawings', 0]);
    confirm.mockReturnValue(true);
    await act(async () => bar.button(/^Clear All$/).click());
    expect(confirm).toHaveBeenLastCalledWith('Delete the 1 drawing in this backtest, including 1 hidden because replay has not reached it?');
    await act(async () => s().revealToTime(11, 30));
    expect(bar.counts()).toBe('0 drawings');
    await bar.close();
    await reload();
    await open('one');
    expect(ids(s())).toEqual([]);
  });
});

describe('saving drawings', () => {
  it('goes to the server only, so the other profile has them', async () => {
    await open('one');
    s().addBox(box('b'));
    await settle();
    expect(await db.drawings.count()).toBe(0);
    await otherProfile();
    await open('one');
    expect(ids(s())).toEqual(['b']);
  });

  it('is under way before the next backtest opens, whatever the server is doing', async () => {
    await open('one');
    s().addBox(box('b'));
    await open('two');
    s().addLine(line('second'));
    server.down = true;
    s().addLine(line('third'));
    s().stopBacktest();
    await settle();
    expect(status().unsaved).toBe(1);
    server.down = false;
    await retryUnsaved();
    expect([saved('one'), saved('two'), status().unsaved]).toEqual([['b'], ['second', 'third'], 0]);
  });

  it('is finished by the browser when the tab closes at once', async () => {
    const stop = watchServer(() => {});
    await open('one');
    await settle();
    let answer = () => {};
    server.holdAnswers = new Promise(resolve => { answer = resolve; });
    s().addBox(box('first'));
    await settle();
    s().addBox(box('second'));   // waits for the first one's answer, which this page never sees
    window.dispatchEvent(new Event('pagehide'));
    stop();
    await settle();
    expect(saved('one')).toEqual(['first', 'second']);
    server.holdAnswers = null;
    answer();
  });

  it('is never refused because of this window\'s own saves', async () => {
    await open('one');
    server.delay = () => new Promise(resolve => setTimeout(resolve, 3));
    for (let i = 0; i < 10; i++) {
      if (i === 5) server.loseNextAnswer = true;
      void s().revealNext();
      s().addLine(line(`l${i}`));
      await new Promise(r => setTimeout(r, 2));
    }
    await vi.waitFor(async () => { await retryUnsaved(); expect([saved('one').length, status().unsaved]).toEqual([10, 0]); });
    expect(status().refused).toBe(0);
  });

  it('is not possible on an older server, and waits for a newer one', async () => {
    await open('one');
    server.outdated = true;
    useServerStatus.setState({ connection: 'outdated' });
    s().addBox(box('b'));
    await settle();
    expect([saved('one'), status().unsaved]).toEqual([[], 1]);
    server.outdated = false;
    await checkServer();
    await retryUnsaved();
    expect(saved('one')).toEqual(['b']);
  });
});

describe('two windows on one backtest', () => {
  /** A second window: its own copy of every module, on the same server. */
  async function secondWindow() {
    vi.resetModules();
    const { useStore: store } = await import('./useStore');
    const { useServerStatus: serverStatus } = await import('../utils/serverStatus');
    store.setState({ availableTickers: tickers, displayTimezoneZone: 'Europe/London' });
    expect(await store.getState().openSavedBacktest('one')).toBeNull();
    return { s: () => store.getState(), refused: () => serverStatus.getState().refused };
  }

  it('lets one step replay while the other draws', async () => {
    await open('one');
    const other = await secondWindow();
    for (let i = 0; i < 3; i++) {
      s().addLine(line(`l${i}`));
      await other.s().revealNext();
      await settle();
    }
    expect([status().refused, other.refused()]).toEqual([0, 0]);
    expect(saved('one')).toEqual(['l0', 'l1', 'l2']);
    expect(server.get('backtests/one')!.replayTime).toBe(at('13:03'));
  });

  it('refuses the drawing of the one that did not see the first, and keeps the first', async () => {
    await open('one');
    const other = await secondWindow();
    s().addBox(box('first'));
    await settle();
    other.s().addBox(box('second'));
    await settle();
    expect([status().refused, other.refused(), saved('one')]).toEqual([0, 1, ['first']]);
    expect(ids(other.s())).toEqual(['second']);   // still on screen until the reload
    other.s().clearAllDrawings();
    expect(await other.s().openSavedBacktest('one')).toContain('Reload the page');
    s().addLine(line('later'));
    await settle();
    expect([status().refused, saved('one')]).toEqual([0, ['first', 'later']]);
  });
});

describe('EMAs', () => {
  const shown = () => s().emas.map(e => [e.period, e.color, e.visible]);

  it('stay with the instrument when switching backtest and clearing drawings', async () => {
    await open('one');
    s().addEMA(9, '#abc', 2);
    await open('two');
    expect(shown()).toEqual([[9, '#abc', true]]);
    s().addBox(box('b'));
    s().clearAllDrawings();
    s().updateEMA(s().emas[0].id, { visible: false });
    expect(shown()).toEqual([[9, '#abc', false]]);
    await open('tsla');
    expect(shown()).toEqual([]);
    await otherProfile();
    await open('one');
    expect(shown()).toEqual([[9, '#abc', false]]);
    s().removeEMA(s().emas[0].id);
    await open('two');
    expect(shown()).toEqual([]);
  });

  it('keeps a change on screen that the server has not taken', async () => {
    await open('one');
    server.put('emas/GOLD_DUKA', { emas: [], revision: 5 });   // changed in the other profile
    s().addEMA(9, '#abc', 2);
    await settle();
    expect(status().refused).toBe(1);
    await open('two');
    expect(shown()).toEqual([[9, '#abc', true]]);
    await reload();
    await open('two');
    expect(shown()).toEqual([]);
  });

  it('are not shown as missing when they cannot be loaded', async () => {
    server.unreadable.add('emas');
    expect(await s().openSavedBacktest('one')).toContain('could not read');
    expect(s().openBacktest).toBeNull();
  });
});

describe('export and import', () => {
  it('puts every drawing on the copy of its own backtest, and leaves the original its own', async () => {
    await open('one');
    s().addBox(box('b', '15:00', '16:00'));
    s().addLine(line('l'));
    await open('two');
    s().addFib(fib('f'));
    const file = JSON.parse(JSON.stringify(await s().exportData()));
    await otherProfile();
    expect((await s().importData(file)).backtests).toBe(3);
    const copyOf = (name: string) => s().backtests!.find(b => b.name === name && b.uid !== name)!.uid;
    const original = server.get('backtest-drawings/one');
    await open(copyOf('one'));
    expect(ids(s())).toEqual(['b', 'l']);
    expect(s().boxes[0]).toEqual(original!.boxes && (original!.boxes as ChartBox[])[0]);
    s().removeLine('l');
    await settle();
    expect([saved('one'), saved(copyOf('two'))]).toEqual([['b', 'l'], ['f']]);
  });

  it('exports nothing while a drawing is not saved, and takes a file from before drawings were in it', async () => {
    await open('one');
    const { drawings, ...older } = await s().exportData();
    expect(drawings).toHaveLength(3);
    expect((await s().importData(older)).backtests).toBe(3);
    server.put('backtest-drawings/one', { lines: [], revision: 5 });
    s().addBox(box('b'));
    await settle();
    await expect(s().exportData()).rejects.toThrow('not saved');
  });
});

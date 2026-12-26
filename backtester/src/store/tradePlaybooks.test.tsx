// Every trade has a playbook that the user chose, and can be moved to another one.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TradeList from '../components/Trade/TradeList';
import TradePanel from '../components/Trade/TradePanel';
import { db } from '../db/database';
import { makeBacktest, makePlaybook } from '../test/backtests';
import { FakeServer } from '../test/fakeServer';
import type { Trade } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { resetServerStore } from '../utils/serverStore';
import { useStore } from './useStore';
import { drawTrade } from '../test/trades';
import { FakeChartDraft } from '../test/chart';

const at = (clock: string) => Date.parse(`2024-11-04T${clock}:00Z`) / 1000;
/** Gold on Monday 4 November 2024, always at 100. */
const prices = ['Date,Open,High,Low,Close', ...Array.from({ length: 20 * 60 }, (_, i) =>
  `${new Date((at('00:00') + i * 60) * 1000).toISOString().slice(0, 19).replace('T', ' ')}+00:00,100,100.5,99.5,100`)].join('\n');

const initial = useStore.getState();
const s = () => useStore.getState();
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
let server: FakeServer;

async function reload() {
  await settle();
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  useStore.setState({
    ...initial, displayTimezoneZone: 'Europe/London', autoScreenshotOnClose: false,
    availableTickers: [{ symbol: 'GOLD_DUKA', name: 'Gold', years: [2024], dataPath: '/data/GOLD_DUKA' }],
  }, true);
  await s().syncFromServer();
}
/** A fresh Chrome profile. */
async function otherProfile() {
  await settle();
  await Promise.all(db.tables.map(t => t.clear()));
  await reload();
}
const open = async (uid: string) => expect(await s().openSavedBacktest(uid)).toBeNull();
const lastMinute = () => s().visibleCandles.at(-1)!.time;
/** A draft ready to confirm but for its playbook, at the market or waiting at a price. */
function prepare(entry?: number) {
  drawTrade({ entry, stop: 90 });
}
async function buy(playbook: string, entry?: number) {
  prepare(entry);
  s().updateDraft({ playbookUid: playbook });
  await s().confirmPlacement({ atMarket: entry === undefined });
}
const close = () => s().manualCloseTrade(100, lastMinute());
const savedTrades = (backtestUid = 'one') => server.all('trades').filter(t => t.backtestUid === backtestUid && !t.deletedAt) as unknown as Trade[];
const playbooksOf = (trades: Trade[]) => trades.map(t => [t.playbookUid, t.playbookName]);
const counted = async () => {
  await s().refreshPlaybookStats();
  return Object.fromEntries(s().playbookStats.map(p => [p.playbookUid, p.totalTrades]));
};
/** As the version before this one saved it, with a playbook on the backtest. */
const olderBacktest = (uid: string) => ({ ...makeBacktest({ uid, name: uid, replayTime: at('13:00') }), playbookUid: 'pb1', revision: 1 });

beforeEach(async () => {
  server = new FakeServer();
  server.files.set('/data/GOLD_DUKA/2024.csv', prices);
  server.files.set('/data/GOLD_DUKA/dates.json', JSON.stringify({ offsetHours: 9, dates: ['2024-11-04', '2024-11-05'] }));
  server.put('playbooks/pb1', { ...makePlaybook(), revision: 1 });
  server.put('playbooks/pb2', { ...makePlaybook({ uid: 'pb2', name: 'Other' }), revision: 1 });
  for (const uid of ['one', 'two']) server.put(`backtests/${uid}`, { ...makeBacktest({ uid, name: uid, replayTime: at('13:00') }), revision: 1 });
  await otherProfile();
});
afterEach(() => vi.unstubAllGlobals());

describe('placing a trade', () => {
  it('keeps two trades in one backtest on their own playbooks, in both profiles', async () => {
    await open('one');
    await buy('pb1');
    await close();
    await buy('pb2');
    for (const nextPage of [reload, otherProfile]) {
      await nextPage();
      await open('one');
      expect(playbooksOf(s().trades).sort()).toEqual([['pb1', 'raja banks'], ['pb2', 'Other']]);
      expect(await counted()).toEqual({ all: 1, pb1: 1, pb2: 0 });   // only closed trades count
    }
  });

  it.each([['a market trade', undefined], ['a waiting order', 95]])('does not place %s without a playbook, and says so', async (_, entry) => {
    await open('one');
    prepare(entry);
    const { placement } = s();
    for (const uid of [undefined, 'gone']) {
      if (uid) s().updateDraft({ playbookUid: uid });
      await s().confirmPlacement();
      expect(s().placement).toMatchObject({ ...placement, problem: 'Choose a playbook. Every trade needs one.' });
    }
    await settle();
    expect([s().activeTrade, s().trades, savedTrades(), await db.trades.count()]).toEqual([null, [], [], 0]);
    s().updateDraft({ playbookUid: 'pb2' });
    expect(s().placement.problem).toBeUndefined();
    await s().confirmPlacement();
    expect(s().activeTrade).toMatchObject({ playbookUid: 'pb2', status: entry ? 'pending' : 'active' });
  });

  it('says to add a playbook when there are none', async () => {
    await open('one');
    useStore.setState({ playbooks: [] });
    prepare();
    await s().confirmPlacement();
    expect(s().placement.problem).toContain('Add one first');
    expect(s().trades).toEqual([]);
  });

  it('asks again for the next trade, also after a cancelled one', async () => {
    await open('one');
    await buy('pb1');
    await close();
    prepare();
    expect(s().placement.playbookUid).toBeUndefined();
    s().updateDraft({ playbookUid: 'pb1' });
    s().cancelPlacement();
    prepare(95);
    expect(s().placement.playbookUid).toBeUndefined();
  });

  it('stays on its playbook when it is partly closed, added to and closed', async () => {
    await open('one');
    await buy('pb2');
    await s().partialExitTrade(100, lastMinute(), 0.5);
    await s().reenterTrade(100, lastMinute(), 0.25);
    await s().revealNext();
    await close();
    await settle();
    expect(savedTrades()).toMatchObject([{ status: 'closed', playbookUid: 'pb2', playbookName: 'Other' }]);
    expect(savedTrades()[0].legs).toHaveLength(4);
  });
});

describe('a trade from before', () => {
  it('keeps its playbook, and the next one asks for its own', async () => {
    await open('one');
    await buy('pb1');
    await close();
    await buy('pb1');
    await settle();
    server.put('backtests/one', { ...server.get('backtests/one'), ...olderBacktest('one'), revision: server.get('backtests/one')!.revision });
    await otherProfile();
    await open('one');
    expect(playbooksOf(s().trades)).toEqual([['pb1', 'raja banks'], ['pb1', 'raja banks']]);
    await close();
    prepare();
    await s().confirmPlacement();
    expect(s().placement.problem).toContain('Choose a playbook');
    await buy('pb2');
    await settle();
    expect(playbooksOf(savedTrades()).sort()).toEqual([['pb1', 'raja banks'], ['pb1', 'raja banks'], ['pb2', 'Other']]);
  });
});

describe('moving a trade to another playbook', () => {
  it.each(['pending', 'active', 'closed'])('changes nothing else about one that is %s', async (status) => {
    await open('one');
    await buy('pb1', status === 'pending' ? 95 : undefined);
    if (status === 'closed') await close();
    await settle();
    const [before] = plain(savedTrades());
    expect(before.status).toBe(status);
    await s().editTrade(s().trades[0].uid!, { playbookUid: 'pb2' });
    const expected = { ...before, playbookUid: 'pb2', playbookName: 'Other' };
    for (const nextPage of [reload, otherProfile]) {
      await nextPage();
      await open('one');
      expect(plain(s().trades)).toMatchObject([{ ...expected, updatedAt: expect.any(String) }]);
    }
    expect(await counted()).toEqual(status === 'closed' ? { all: 1, pb1: 0, pb2: 1 } : { all: 0, pb1: 0, pb2: 0 });
  });

  it.each([undefined, '', 'gone'])('never leaves it without one: %o', async (playbookUid) => {
    await open('one');
    await buy('pb1');
    await s().editTrade(s().trades[0].uid!, { comment: 'edited', playbookUid, playbookName: undefined });
    await settle();
    expect(savedTrades()).toMatchObject([{ comment: 'edited', playbookUid: 'pb1', playbookName: 'raja banks' }]);
  });
});

describe('deleting a playbook', () => {
  it('goes by the trades, not by what an older backtest holds', async () => {
    server.put('backtests/two', olderBacktest('two'));
    await reload();
    await open('one');
    await buy('pb2');
    expect(await s().removePlaybook('pb2')).toBe('"Other" was not deleted, because trades in the backtest "one" use it.');
    expect(await s().removePlaybook('pb1')).toBeNull();
  });

  it('works once its only trades were deleted or moved', async () => {
    await open('one');
    await buy('pb1');
    await s().removeTrade(s().trades[0].uid!);
    await buy('pb1');
    expect(await s().removePlaybook('pb1')).toContain('"one"');
    await s().editTrade(s().trades[0].uid!, { playbookUid: 'pb2' });
    expect(await s().removePlaybook('pb1')).toBeNull();
  });

  it('counts a trade that the server did not take yet', async () => {
    await open('one');
    await settle();
    const ask = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => init?.method === 'PUT' ? Promise.reject(new TypeError()) : ask(url, init));
    await buy('pb1');
    expect(await s().removePlaybook('pb1')).toContain('"one"');
  });
});

describe('export and import', () => {
  async function exported() {
    await open('one');
    await buy('pb1');
    await close();
    await buy('pb2');
    s().stopBacktest();
    return plain(await s().exportData());
  }
  const copied = () => savedTrades(s().backtests!.find(b => b.name === 'one' && b.uid !== 'one')!.uid);

  it('keeps each trade on its own playbook', async () => {
    await s().importData(await exported());
    expect(playbooksOf(copied()).sort()).toEqual([['pb1', 'raja banks'], ['pb2', 'Other']]);
  });

  it('links each trade to the playbook of that name when it has another uid here', async () => {
    const file = await exported();
    server.docs.clear();
    server.put('playbooks/mine', { ...makePlaybook({ uid: 'mine', name: 'Other' }), revision: 1 });
    await otherProfile();
    await s().importData(file);
    expect(playbooksOf(copied()).sort()).toEqual([['mine', 'Other'], ['pb1', 'raja banks']]);
  });

  it('keeps the playbook of trades in a file from before, where the backtest had it', async () => {
    const file = await exported();
    const older = { ...file, backtests: file.backtests.map(b => ({ ...b, playbookUid: 'pb1' })), trades: file.trades.map(t => ({ ...t, playbookUid: 'pb1', playbookName: 'raja banks' })) };
    await s().importData(older);
    expect(playbooksOf(copied())).toEqual([['pb1', 'raja banks'], ['pb1', 'raja banks']]);
  });
});

describe('on screen', () => {
  let page: HTMLElement;
  let root: Root;
  const show = async (what: React.ReactNode) => { await act(async () => { root.render(what); await settle(); }); };
  const button = (text: string) => [...page.querySelectorAll('button')].find(b => b.textContent!.includes(text))!;
  const click = (el: HTMLElement) => act(async () => { el.click(); await settle(); });
  const select = () => page.querySelector<HTMLSelectElement>('select[aria-label="Playbook"]')!;
  const choices = () => [...select().options].map(o => o.text);
  const choose = (uid: string) => act(async () => {
    select().focus();
    select().value = uid;
    select().dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
  });

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    page = document.body.appendChild(document.createElement('div'));
    root = createRoot(page);
    await open('one');
    useStore.setState({ showTradePanel: true, showTradeList: true });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    page.remove();
  });

  it('the draft asks for a playbook, keeps what was typed when there is none, and the panel can change it later', async () => {
    await show(<><FakeChartDraft /><TradePanel /></>);
    await act(async () => prepare());
    expect([select().value, choices()]).toEqual(['', ['Choose', 'raja banks', 'Other']]);
    const note = page.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(note, 'my note');
      note.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(button('Buy now'));
    expect(page.querySelector('[role="alert"]')!.textContent).toContain('Choose a playbook');
    expect(page.querySelector('textarea')!.value).toBe('my note');
    await choose('pb2');
    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(choices()).toEqual(['raja banks', 'Other']);
    expect(document.activeElement).not.toBe(select());   // or an arrow key would change it instead of moving replay
    await click(button('Buy now'));
    expect(s().activeTrade).toMatchObject({ playbookUid: 'pb2', comment: 'my note' });
    expect([select().value, choices()]).toEqual(['pb2', ['raja banks', 'Other']]);
    await choose('pb1');
    expect(savedTrades()).toMatchObject([{ playbookUid: 'pb1', comment: 'my note' }]);
  });

  it('the trade list changes it with the rest of an edit, or not when cancelled', async () => {
    await buy('pb1');
    await close();
    await show(<TradeList />);
    await click(page.querySelector('tbody tr')!);
    for (const [end, after] of [['Cancel', 'pb1'], ['Save', 'pb2'], ['Save', 'pb2']]) {
      await click(button('Edit Trade'));
      expect(choices()).toEqual(['raja banks', 'Other']);
      if (after === 'pb2' || end === 'Cancel') await choose('pb2');
      await click(button(end));
      expect(s().trades[0].playbookUid).toBe(after);
    }
    expect(page.textContent).toContain('Playbook: Other');
  });
});

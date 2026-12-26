import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BacktestList from '../components/Backtest/BacktestList';
import ServerNotice from '../components/ServerNotice';
import { db } from '../db/database';
import { makeBacktest } from '../test/backtests';
import { FakeServer } from '../test/fakeServer';
import type { ChartLine } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { useServerStatus } from '../utils/serverStatus';
import { resetServerStore, retryUnsaved } from '../utils/serverStore';
import { captureTradeScreenshots } from '../utils/tradeScreenshot';
import { useStore } from './useStore';

vi.mock('../utils/tradeScreenshot', () => ({ captureTradeScreenshots: vi.fn() }));
const shots = { chart1m: 'data:1', chart3m: null, chart15m: null };

const at = (clock: string) => Date.parse(`2024-11-04T${clock}:00Z`) / 1000;
/** Gold on Monday 4 November 2024, always at 100. */
const prices = ['Date,Open,High,Low,Close', ...Array.from({ length: 20 * 60 }, (_, i) =>
  `${new Date((at('00:00') + i * 60) * 1000).toISOString().slice(0, 19).replace('T', ' ')}+00:00,100,100.5,99.5,100`)].join('\n');
const line = (id: string) =>
  ({ id, startTime: at('11:00'), startPrice: 90, endTime: at('12:00'), endPrice: 110, color: '#fff', lineWidth: 2, lineStyle: 'solid', syncAcrossCharts: true }) as ChartLine;

const initial = useStore.getState();
const s = () => useStore.getState();
const status = () => useServerStatus.getState();
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
const yes = () => true;
let server: FakeServer;

async function reload() {
  await settle();
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  useStore.setState({
    ...initial, displayTimezoneZone: 'Europe/London',
    availableTickers: [{ symbol: 'GOLD_DUKA', name: 'Gold', years: [2024], dataPath: '/data/GOLD_DUKA' }],
  }, true);
  await s().syncFromServer();
  await settle();
}
const names = () => s().backtests!.map(b => b.name).sort();
const open = async (uid: string) => expect(await s().openSavedBacktest(uid)).toBeNull();
const lastMinute = () => s().visibleCandles.at(-1)!.time;
async function buy() {
  s().startMarketPlacement('long');
  s().setPlacementStopLoss(90);
  s().setPlacementTakeProfit(120);
  await s().confirmPlacement('');
}
/** Everything the server holds on one backtest, to see that it does not change. */
const belongings = (uid: string) => {
  const trades = server.all('trades').filter(t => t.backtestUid === uid);
  return structuredClone([server.get(`backtests/${uid}`), server.get(`backtest-drawings/${uid}`), trades,
    trades.map(t => server.get(`trade-screenshots/${t.uid}`))]);
};
const localTrades = async (uid: string) => (await db.trades.toArray()).filter(t => t.backtestUid === uid);
const counted = async () => {
  await s().refreshPlaybookStats();
  return s().playbookStats[0]?.totalTrades ?? 0;
};
/** A backtest with a closed trade with screenshots, an open trade and a drawing, left open. */
async function fill(uid: string) {
  await open(uid);
  await buy();
  await s().manualCloseTrade(100, lastMinute());
  await settle();
  await buy();
  s().addLine(line(`line-${uid}`));
  await settle();
}
/** The same change, saved by the other profile. */
function otherSteps(uid: string, clock: string) {
  const theirs = server.get(`backtests/${uid}`)!;
  server.put(`backtests/${uid}`, { ...theirs, revision: Number(theirs.revision) + 1, saveId: 'theirs', replayTime: at(clock), tradeChanges: [] });
}

const otherDraws = (uid: string) => {
  const theirs = server.get(`backtest-drawings/${uid}`)!;
  server.put(`backtest-drawings/${uid}`, { ...theirs, revision: Number(theirs.revision) + 1, saveId: 'theirs', lines: [line('theirs')] });
};

beforeEach(async () => {
  vi.mocked(captureTradeScreenshots).mockReset().mockResolvedValue(shots);
  server = new FakeServer();
  server.files.set('/data/GOLD_DUKA/2024.csv', prices);
  server.files.set('/data/GOLD_DUKA/dates.json', JSON.stringify({ offsetHours: 9, dates: ['2024-11-04'] }));
  server.put('playbooks/pb1', { uid: 'pb1', name: 'raja banks', createdAt: new Date(), revision: 1 });
  for (const uid of ['one', 'two']) server.put(`backtests/${uid}`, { ...makeBacktest({ uid, name: uid, replayTime: at('13:00') }), revision: 1 });
  await settle();
  await Promise.all(db.tables.map(t => t.clear()));
  await reload();
});
afterEach(() => vi.unstubAllGlobals());

/** A component on a page of its own. */
async function shown(component: React.ReactNode) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const page = document.createElement('div');
  const root = createRoot(page);
  await act(async () => { root.render(component); await settle(); });
  const click = (text: string) => act(async () => {
    [...page.querySelectorAll('button')].find(b => b.textContent === text)!.click();
    await settle();
  });
  return { page, click, close: () => act(async () => root.unmount()) };
}

const type = (field: HTMLInputElement, text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
});

describe('renaming', () => {
  it('changes the name only, and shows it in both profiles', async () => {
    await fill('one');
    await settle();
    s().stopBacktest();
    const before = belongings('one');
    expect(await s().renameBacktest('one', ' New ')).toBeNull();
    expect(names()).toEqual(['New', 'two']);
    const { name, replayTime, ...rest } = server.get('backtests/one')!;
    expect([name, replayTime]).toEqual(['New', at('13:00')]);
    expect(before[0]).toMatchObject({ symbol: rest.symbol, playbookUid: rest.playbookUid, startDate: rest.startDate, commission: rest.commission, createdAt: rest.createdAt });
    expect(belongings('one').slice(1)).toEqual(before.slice(1));
    await Promise.all(db.tables.map(t => t.clear()));
    await reload();
    expect(names()).toEqual(['New', 'two']);
    await open('one');
    expect(s().trades).toHaveLength(2);
  });

  it('needs a name', async () => {
    expect(await s().renameBacktest('one', '  ')).toBe('Enter a name.');
    expect(server.writes).toEqual([]);
  });

  it.each(['the button', 'Escape'])('leaves no message behind when it is cancelled with %s', async how => {
    const list = await shown(<BacktestList />);
    await list.click('Rename');
    const field = list.page.querySelector('input')!;
    await type(field, '');
    await list.click('Save');
    expect(list.page.textContent).toContain('Enter a name.');
    if (how === 'Escape') await act(async () => { field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    else await list.click('Cancel');
    expect(list.page.querySelector('input')).toBeNull();
    expect(list.page.textContent).not.toContain('Enter a name.');
    await list.close();
  });

  it('keeps the minute that the other profile has reached since the list was loaded', async () => {
    otherSteps('one', '14:00');
    expect(await s().renameBacktest('one', 'New')).toBeNull();
    expect(server.get('backtests/one')).toMatchObject({ name: 'New', replayTime: at('14:00') });
  });

  it('is refused, and says so, when the other profile steps at that moment', async () => {
    server.delay = async (_, init) => { if (init?.method === 'PUT') { server.delay = null; otherSteps('one', '14:00'); } };
    await s().renameBacktest('one', 'New');
    expect(server.get('backtests/one')).toMatchObject({ name: 'one', replayTime: at('14:00') });
    expect(status().refused).toBe(1);
    expect(names()).toEqual(['New', 'two']);   // what was typed stays until a reload
  });

  it('in the other profile is not undone by a step here, which is refused', async () => {
    await open('one');
    const theirs = server.get('backtests/one')!;
    server.put('backtests/one', { ...theirs, name: 'Theirs', revision: Number(theirs.revision) + 1 });
    await s().revealNext();
    await settle();
    expect(status().refused).toBe(1);
    expect(server.get('backtests/one')).toMatchObject({ name: 'Theirs', replayTime: at('13:00') });
  });

  it('is done in the list, which offers to change nothing else', async () => {
    const list = await shown(<BacktestList />);
    await list.click('Rename');
    const inputs = [...list.page.querySelectorAll('input, select, textarea')] as HTMLInputElement[];
    expect(inputs.map(i => i.getAttribute('aria-label'))).toEqual(['New name']);
    await type(inputs[0], 'Typed');
    await list.click('Save');
    expect(list.page.textContent).toContain('Typed');
    expect(list.page.querySelector('input')).toBeNull();
    expect(server.all('backtests').map(b => b.name)).toContain('Typed');
    await list.close();
  });
});

describe('deleting', () => {
  it('asks first with what will go, and changes nothing when the answer is no', async () => {
    await fill('one');
    s().stopBacktest();
    await settle();
    const [before, writes] = [belongings('one'), server.writes.length];
    const confirm = vi.fn<(question: string) => boolean>(() => false);
    vi.stubGlobal('confirm', confirm);
    window.confirm = confirm as typeof window.confirm;
    const list = await shown(<BacktestList />);
    const row = [...list.page.querySelectorAll('tbody tr')].find(r => r.textContent!.startsWith('one'))!;
    await act(async () => { [...row.querySelectorAll('button')].find(b => b.textContent === 'Delete')!.click(); await settle(); });
    expect(confirm.mock.calls).toEqual([['Delete "one" with its 2 trades and 1 drawing? This cannot be undone.']]);
    expect(names()).toEqual(['one', 'two']);
    expect([belongings('one'), server.writes.length, server.backups]).toEqual([before, writes, []]);
    expect(await localTrades('one')).toHaveLength(2);
    await list.close();
  });

  it('removes its trades, screenshots and drawings in both profiles, and nothing of another backtest', async () => {
    await fill('one');
    await fill('two');
    s().stopBacktest();
    await settle();
    const other = belongings('two');
    const theirCopies = await db.trades.toArray();
    const closed = server.all('trades').find(t => t.backtestUid === 'one' && t.status === 'closed')!;
    expect(server.get(`trade-screenshots/${closed.uid}`)).toMatchObject({ chart1m: 'data:1', backtestUid: 'one' });
    expect(await counted()).toBe(2);

    expect(await s().deleteBacktest('one', yes)).toBeNull();
    expect(server.backups[0].records['trade-screenshots']).toEqual({});   // the server's own are in it already
    expect(names()).toEqual(['two']);
    expect(server.get('backtests/one')).toHaveProperty('deletedAt');
    expect(server.all('trades').filter(t => t.backtestUid === 'one').every(t => t.deletedAt)).toBe(true);
    expect([server.get(`trade-screenshots/${closed.uid}`), server.get('backtest-drawings/one')]).toEqual([undefined, undefined]);
    expect(belongings('two')).toEqual(other);
    expect(await counted()).toBe(1);
    expect(await db.tradeScreenshots.count()).toBe(1);

    // The other profile still has its copies.
    await Promise.all(db.tables.map(t => t.clear()));
    await db.trades.bulkAdd(theirCopies);
    const writes = server.writes.length;
    for (let i = 0; i < 2; i++) {
      await reload();
      expect(names()).toEqual(['two']);
      expect(await localTrades('one')).toEqual([]);
      expect(await counted()).toBe(1);
    }
    expect(server.writes).toHaveLength(writes);
  });

  it('makes a backup first, with what only this browser holds', async () => {
    await fill('one');
    const closed = server.all('trades').find(t => t.status === 'closed')!;
    server.docs.delete(`trade-screenshots/${closed.uid}`);
    s().stopBacktest();
    await s().deleteBacktest('one', yes);
    const [backup] = server.backups;
    expect(backup.docs.get('backtests/one')).not.toHaveProperty('deletedAt');
    expect(backup.docs.get('backtest-drawings/one')).toBeDefined();
    expect(Object.keys(backup.records.trades)).toHaveLength(2);
    expect(Object.keys(backup.records['trade-screenshots'])).toEqual([closed.uid]);
  });

  it.each<[string, () => void, string]>([
    ['the backup fails', () => { server.backupFails = true; }, 'the backup failed'],
    ['the server is down', () => { server.down = true; }, 'not running'],
    ['the server is an older version', () => { server.outdated = true; }, 'older version'],
    ['the server goes away after the backup', () => { server.delay = async (_, init) => { if (init?.method === 'PUT') server.down = true; }; }, 'was not deleted'],
    ['another window changed it meanwhile', () => { server.delay = async url => { if (url === '/api/backups') otherSteps('one', '14:00'); }; }, 'Try again'],
    ['another window drew in it after the backup', () => { server.delay = async (_, init) => { if (init?.method === 'PUT') otherDraws('one'); }; }, 'Try again'],
  ])('deletes nothing when %s', async (_, prepare, text) => {
    await fill('one');
    s().stopBacktest();
    prepare();
    expect(await s().deleteBacktest('one', yes)).toContain(text);
    expect(server.get('backtests/one')).not.toHaveProperty('deletedAt');
    expect(await localTrades('one')).toHaveLength(2);
    expect(names()).toEqual(['one', 'two']);
    Object.assign(server, { backupFails: false, down: false, outdated: false, delay: null });
    expect(await s().deleteBacktest('one', yes)).toBeNull();
    expect(names()).toEqual(['two']);
  });

  it('counts as done when only the answer was lost', async () => {
    await fill('one');
    s().stopBacktest();
    await settle();
    server.loseNextAnswer = true;
    expect(await s().deleteBacktest('one', yes)).toBeNull();
    expect(names()).toEqual(['two']);
    expect(await localTrades('one')).toEqual([]);
  });

  it('closes the backtest when it is the open one, and waits for its save under way', async () => {
    await fill('one');
    let answer = () => {};
    server.holdAnswers = new Promise(resolve => { answer = resolve; });
    await s().revealNext();
    s().addLine(line('last'));
    const question: string[] = [];
    const deleting = s().deleteBacktest('one', q => { question.push(q); return true; });
    await settle();
    expect(question).toEqual([]);
    server.holdAnswers = null;
    answer();
    expect(await deleting).toBeNull();
    expect(question[0]).toContain('2 trades and 2 drawings');
    expect([s().openBacktest, s().trades, names()]).toEqual([null, [], ['two']]);
    await settle();
    expect(status()).toMatchObject({ unsaved: 0, refused: 0, deleted: 0 });
  });

  it.each<[string, (url: string, init?: RequestInit) => boolean]>([
    ['during the backup', url => url === '/api/backups'],
    ['while the delete is on its way', (_, init) => String(init?.body).includes('deletedAt')],
    ['after it', () => false],
  ])('leaves no screenshots that were drawn %s', async (_, isNow) => {
    let drawn = () => {};
    vi.mocked(captureTradeScreenshots).mockReturnValue(new Promise(resolve => { drawn = () => resolve(shots); }));
    await fill('one');
    server.delay = async (url, init) => {
      if (isNow(url, init)) drawn();
      if (init?.method) await settle();   // slow enough for one save to overlap the next request
    };
    expect(await s().deleteBacktest('one', yes)).toBeNull();
    drawn();
    await settle();
    await settle();
    await settle();
    expect(server.all('trade-screenshots')).toEqual([]);
    expect(await db.tradeScreenshots.count()).toBe(0);
    expect(status()).toMatchObject({ unsaved: 0, refused: 0, deleted: 0 });
  });

  it('is not undone in this browser by a list of trades from just before', async () => {
    await fill('one');
    s().stopBacktest();
    await settle();
    let arrive = () => {};
    const arrived = new Promise<void>(resolve => { arrive = resolve; });
    const ask = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const answer = await ask(url, init);
      if (url !== '/api/store/trades') return answer;
      const listed = await answer.json();
      await arrived;
      return { ok: true, json: async () => listed };
    });
    const syncing = s().syncTradesFromServer();
    await settle();
    await s().deleteBacktest('one', yes);
    arrive();
    await syncing;
    expect(await localTrades('one')).toEqual([]);
  });

  it('lets a playbook go that only it used', async () => {
    server.docs.delete('backtests/two');
    expect(await s().removePlaybook('pb1')).toContain('uses it');
    await s().deleteBacktest('one', yes);
    expect(await s().removePlaybook('pb1')).toBeNull();
  });
});

describe('screenshots that are ready while the backtest is opened again', () => {
  it.each(['/api/backtests/one', '/api/store/emas/GOLD_DUKA'])('show on the trade, and refuse no later save: %s is slow', async slow => {
    let drawn = () => {};
    vi.mocked(captureTradeScreenshots).mockReturnValue(new Promise(resolve => { drawn = () => resolve(shots); }));
    await open('one');
    await buy();
    await s().manualCloseTrade(100, lastMinute());
    await settle();
    s().stopBacktest();
    // The answer holds what was saved before the screenshots.
    const inner = fetch;
    let answer = () => {};
    const held = new Promise<void>(resolve => { answer = resolve; });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const reply = await inner(url, init);
      if (url === slow) await held;
      return reply;
    });
    const opening = s().openSavedBacktest('one');
    await settle();
    drawn();
    await settle();
    answer();
    expect(await opening).toBeNull();
    await settle();
    await settle();
    expect(s().trades[0].hasScreenshots).toBe(true);
    await s().editTradeById(s().trades[0].id!, { comment: 'later' });
    await settle();
    expect(status().refused).toBe(0);
    expect(server.all('trades')[0]).toMatchObject({ hasScreenshots: true, comment: 'later' });
  });
});

describe('a backtest deleted in the other profile while it is open here', () => {
  type Case = [string, () => unknown];
  const trade = async () => { await buy(); };
  it.each<Case>([
    ['a step', () => s().revealNext()],
    ['a closed trade', () => s().manualCloseTrade(100, lastMinute())],
    ['a new trade', async () => { await s().removeTradeById(s().activeTrade!.id!); await trade(); }],
    ['a drawing', () => s().addLine(line('late'))],
  ])('refuses %s with a message, keeps it on screen, and sends nothing again', async (_, change) => {
    await fill('one');
    await fill('two');
    await open('one');
    server.deleteBacktest('one');
    const left = belongings('one');
    await change();
    await settle();
    await settle();
    expect(status()).toMatchObject({ unsaved: 0, refused: 0 });
    expect(status().deleted).toBeGreaterThan(0);
    const notice = await shown(<ServerNotice />);
    expect(notice.page.textContent).toContain('was deleted in another window');
    expect(notice.page.textContent).not.toMatch(/still trying|latest version/i);
    await notice.close();
    expect(s().openBacktest?.uid).toBe('one');
    expect(s().trades.length + s().lines.length).toBeGreaterThan(1);
    expect(await localTrades('one')).toEqual([]);
    expect(await db.tradeScreenshots.count()).toBe(1);
    expect(await counted()).toBe(1);

    await s().revealNext();
    await settle();
    let requests = 0;
    server.delay = async (_url, init) => { if (init?.method) requests++; };
    await s().revealNext();
    await retryUnsaved();
    await settle();
    expect(requests).toBe(0);
    expect(belongings('one')).toEqual(left);
    expect(server.all('trade-screenshots')).toHaveLength(1);

    await reload();
    expect(names()).toEqual(['two']);
    expect(await s().openSavedBacktest('one')).toBe('This backtest was deleted.');
    expect([status().deleted, await counted()]).toEqual([0, 1]);
  });

  it('refuses screenshots that arrive after the delete, without an endless retry', async () => {
    let drawn = () => {};
    vi.mocked(captureTradeScreenshots).mockReturnValue(new Promise(resolve => { drawn = () => resolve(shots); }));
    await fill('one');
    server.deleteBacktest('one');
    drawn();
    await settle();
    await settle();
    expect(server.all('trade-screenshots')).toEqual([]);
    expect(status()).toMatchObject({ unsaved: 0, refused: 0, deleted: 1 });
    expect([await localTrades('one'), await db.tradeScreenshots.count()]).toEqual([[], 0]);
  });

  it('does not count its trades once it is closed, although nothing was saved', async () => {
    await fill('one');
    server.deleteBacktest('one');
    s().stopBacktest();
    await s().loadBacktests();
    await settle();
    expect(names()).toEqual(['two']);
    expect(await counted()).toBe(0);
  });

  it('says so when it is opened again without a reload', async () => {
    await open('one');
    server.deleteBacktest('one');
    await s().revealNext();
    await settle();
    expect(await s().openSavedBacktest('one')).toBe('This backtest was deleted.');
  });
});

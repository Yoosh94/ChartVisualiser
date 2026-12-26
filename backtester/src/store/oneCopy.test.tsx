// The server holds the only copy of each trade and screenshot.
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PlaybookManager from '../components/Playbook/PlaybookManager';
import ServerNotice from '../components/ServerNotice';
import StrategyBuilder from '../components/Strategy/StrategyBuilder';
import TradeList from '../components/Trade/TradeList';
import { db } from '../db/database';
import { makeBacktest } from '../test/backtests';
import { FakeServer } from '../test/fakeServer';
import type { Trade } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { checkServer, useServerStatus } from '../utils/serverStatus';
import { resetServerStore, retryUnsaved } from '../utils/serverStore';
import { captureTradeScreenshots } from '../utils/tradeScreenshot';
import { useStore } from './useStore';

vi.mock('../utils/tradeScreenshot', () => ({ captureTradeScreenshots: vi.fn() }));
const drawn = { chart1m: 'data:1', chart3m: 'data:3', chart15m: null, endTime: 1730718000 };

const at = (clock: string) => Date.parse(`2024-11-04T${clock}:00Z`) / 1000;
const prices = ['Date,Open,High,Low,Close', ...Array.from({ length: 20 * 60 }, (_, i) =>
  `${new Date((at('00:00') + i * 60) * 1000).toISOString().slice(0, 19).replace('T', ' ')}+00:00,100,100.5,99.5,100`)].join('\n');

const initial = useStore.getState();
const s = () => useStore.getState();
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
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
const clearBrowser = () => Promise.all(db.tables.map(t => t.clear()));
const open = async (uid = 'one') => expect(await s().openSavedBacktest(uid)).toBeNull();
const lastMinute = () => s().visibleCandles.at(-1)!.time;
async function buy() {
  s().startMarketPlacement('long');
  s().setPlacementStopLoss(90);
  s().setPlacementTakeProfit(120);
  s().setPlacementPlaybook('pb1');
  await s().confirmPlacement('');
}
async function close() {
  await s().manualCloseTrade(101, lastMinute());
  await settle();
}
const trades = () => server.all('trades') as unknown as Trade[];
const shotsOf = (uid: string) => server.get(`trade-screenshots/${uid}`);
const counted = async () => {
  await s().refreshPlaybookStats();
  return s().playbookStats[0]?.totalTrades;
};
const inBrowser = async () => [await db.trades.count(), await db.tradeScreenshots.count()];

const saved = (uid: string, over: Partial<Trade> = {}): Trade => ({
  uid, backtestUid: 'one', datasetName: 'GOLD_DUKA', symbol: 'GOLD_DUKA', entryTime: at('10:00'), exitTime: at('11:00'),
  entryPrice: 100, stopLoss: 90, weightedEntryPrice: 100, initialSize: 1, currentSize: 0, direction: 'long', legs: [],
  status: 'closed', pnl: 1, rMultiple: 0.1, backtestDate: '2024-11-04', playbookUid: 'pb1',
  createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z'), ...over,
});
/** A browser's own copy of a trade, with a screenshot, as the app kept them before. */
async function copy(uid: string, chart: string, over: Partial<Trade> = {}) {
  const id = await db.trades.add(saved(uid, { hasScreenshots: true, ...over })) as number;
  await db.tradeScreenshots.put({ tradeId: id, chart1m: chart, entryTime: at('10:00'), exitTime: at('11:00'), endTime: at('11:05'), createdAt: new Date() });
}
const copyBackups = () => server.backups.filter(b => b.reason === 'before-removing-browser-copies');
const error = () => useServerStatus.getState().copiesError;

beforeEach(async () => {
  vi.mocked(captureTradeScreenshots).mockReset().mockResolvedValue(drawn);
  server = new FakeServer();
  server.files.set('/data/GOLD_DUKA/2024.csv', prices);
  server.files.set('/data/GOLD_DUKA/dates.json', JSON.stringify({ offsetHours: 9, dates: ['2024-11-04'] }));
  server.put('playbooks/pb1', { uid: 'pb1', name: 'raja banks', createdAt: new Date(), revision: 1 });
  server.put('backtests/one', { ...makeBacktest({ uid: 'one', name: 'one', replayTime: at('13:00') }), revision: 1 });
  await settle();
  await clearBrowser();
  await reload();
});
afterEach(() => vi.unstubAllGlobals());

async function shown(component: React.ReactNode) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const page = document.createElement('div');
  const root = createRoot(page);
  await act(async () => { root.render(component); await settle(); });
  return { page, close: () => act(async () => root.unmount()) };
}

it('keeps a closed trade and its screenshots on the server only, where the other profile finds them', async () => {
  await open();
  await buy();
  await close();
  await settle();
  expect(await inBrowser()).toEqual([0, 0]);
  const [trade] = trades();
  expect(trade).toMatchObject({ status: 'closed', hasScreenshots: true });
  expect(shotsOf(trade.uid)).toMatchObject({ chart1m: 'data:1', chart3m: 'data:3', endTime: drawn.endTime, backtestUid: 'one' });

  await clearBrowser();
  await reload();
  await open();
  expect(await s().loadTradeScreenshots(s().trades[0])).toMatchObject({ chart1m: 'data:1', endTime: drawn.endTime });
});

describe('the copies a browser kept before', () => {
  async function fill() {
    server.put('trades/lacking', saved('lacking'));
    server.put('trades/held', saved('held', { hasScreenshots: true }));
    server.put('trade-screenshots/held', { chart1m: 'data:server' });
    server.put('trades/gone', saved('gone', { deletedAt: new Date() }));
    await copy('lacking', 'data:only-here', { hasScreenshots: undefined });
    await copy('held', 'data:older');
    await copy('gone', 'data:gone');
  }

  it('sends only what the server lacks, backs all of it up, then removes it, once', async () => {
    await fill();
    await reload();
    expect(error()).toBeNull();
    expect(await inBrowser()).toEqual([0, 0]);
    expect(shotsOf('lacking')).toEqual({ chart1m: 'data:only-here', entryTime: at('10:00'), exitTime: at('11:00'), endTime: at('11:05'), backtestUid: 'one' });
    expect(server.get('trades/lacking')).toMatchObject({ hasScreenshots: true, entryPrice: 100, pnl: 1 });
    expect(shotsOf('held')).toEqual({ chart1m: 'data:server' });
    expect(shotsOf('gone')).toBeUndefined();
    const [backup] = copyBackups();
    expect(Object.keys(backup.records.trades).sort()).toEqual(['gone', 'held', 'lacking']);
    expect(Object.keys(backup.records['trade-screenshots']).sort()).toEqual(['gone', 'held', 'lacking']);

    const writes = server.writes.length;
    await reload();
    expect([copyBackups().length, server.writes.length]).toEqual([1, writes]);
  });

  it.each<[string, () => void, () => void]>([
    ['the backup fails', () => { server.backupFails = true; }, () => { server.backupFails = false; }],
    ['the server stops part way through the copying', () => {
      server.delay = async url => { if (url === '/api/store/trade-screenshots/second') server.down = true; };
    }, () => { server.delay = null; server.down = false; }],
    ['the trade cannot be marked as having screenshots', () => {
      server.delay = async (url, init) => { if (url === '/api/store/backtests/one' && init?.method) server.down = true; };
    }, () => { server.delay = null; server.down = false; }],
  ])('are all kept, with an error, when %s; the next start finishes', async (_, fail, repair) => {
    for (const uid of ['first', 'second']) {
      server.put(`trades/${uid}`, saved(uid));
      await copy(uid, `data:${uid}`);
    }
    fail();
    await reload();
    expect(await inBrowser()).toEqual([2, 2]);
    expect(error()).toContain('Nothing was deleted');
    const notice = await shown(<ServerNotice />);
    expect(notice.page.textContent).toContain('old copies of trades and screenshots were not removed');
    await notice.close();

    repair();
    await reload();
    expect(error()).toBeNull();
    expect(await inBrowser()).toEqual([0, 0]);
    expect([shotsOf('first'), shotsOf('second')]).toMatchObject([{ chart1m: 'data:first' }, { chart1m: 'data:second' }]);
    expect(trades().map(t => t.hasScreenshots)).toEqual([true, true]);
  });

  it('are left alone, and nothing is saved, while the server is an older version', async () => {
    await fill();
    server.outdated = true;
    const writes = server.writes.length;
    await reload();
    expect(await inBrowser()).toEqual([3, 3]);
    expect([server.writes.length, server.backups]).toEqual([writes, []]);
  });
});

describe('results', () => {
  it('are the saved trades, whatever a browser holds', async () => {
    server.put('trades/a', saved('a'));
    await copy('stale', 'data:x', { backtestUid: undefined });
    server.backupFails = true;   // so that the copy stays
    await reload();
    expect(await db.trades.count()).toBe(1);
    expect(await counted()).toBe(1);
    server.put('trades/b', saved('b'));   // saved by the other profile
    expect(await counted()).toBe(2);
    expect(s().statsUnavailable).toBe(false);
  });

  it.each([['playbook statistics', <PlaybookManager />], ['the Strategy Builder', <StrategyBuilder />]])(
    'are said to be unloadable, not shown as none, by %s while the server is down', async (_, screen) => {
      server.put('trades/a', saved('a'));
      server.down = true;
      useStore.setState({ showPlaybook: true, showStrategyBuilder: true });
      const view = await shown(screen);
      expect(view.page.textContent).toContain('Results cannot be loaded');
      expect(view.page.textContent).not.toMatch(/No closed trades|No statistics available/);
      server.down = false;
      await act(async () => { useServerStatus.setState({ connection: 'down' }); await settle(); });
      await act(async () => { useServerStatus.setState({ connection: 'ok' }); await settle(); });
      expect(view.page.textContent).not.toContain('Results cannot be loaded');
      await view.close();
    });
});

describe('the export file', () => {
  it('restores the screenshots on the copies, and the originals keep theirs', async () => {
    server.put('trades/a', saved('a', { hasScreenshots: true }));
    server.put('trade-screenshots/a', { chart1m: 'data:a', endTime: at('11:00'), backtestUid: 'one' });
    server.put('trades/b', saved('b'));
    const file = JSON.parse(JSON.stringify(await s().exportData()));
    for (const emptied of [false, true]) {
      if (emptied) { server.docs.clear(); await clearBrowser(); await reload(); }
      await s().importData(file);
      await settle();
      const copies = trades().filter(t => t.backtestUid !== 'one');
      const withShots = copies.filter(t => t.hasScreenshots);
      expect([copies.length, withShots.length]).toEqual([2, 1]);
      expect(shotsOf(withShots[0].uid)).toEqual({ chart1m: 'data:a', endTime: at('11:00'), backtestUid: withShots[0].backtestUid });
      expect(copies.map(t => shotsOf(t.uid)).filter(Boolean)).toHaveLength(1);
      if (!emptied) expect(shotsOf('a')).toMatchObject({ backtestUid: 'one' });
    }
  });

  it('from before has its trades added without screenshots', async () => {
    server.put('trades/a', saved('a', { hasScreenshots: true }));
    server.put('trade-screenshots/a', { chart1m: 'data:a' });
    const file = JSON.parse(JSON.stringify(await s().exportData()));
    delete file.screenshots;
    await s().importData(file);
    const added = trades().filter(t => t.backtestUid !== 'one');
    expect(added.map(t => [t.hasScreenshots, shotsOf(t.uid)])).toEqual([[false, undefined]]);
  });

  it('is not made when a screenshot cannot be read', async () => {
    server.put('trades/a', saved('a'));
    server.unreadable.add('trade-screenshots');
    await expect(s().exportData()).rejects.toThrow('could not read');
  });
});

describe('a screenshot that the server cannot take', () => {
  const failScreenshots = () => {
    server.delay = async (url) => { if (url.startsWith('/api/store/trade-screenshots/')) throw new TypeError('fetch failed'); };
  };

  it.each(['open', 'closed'])('is shown as unsaved, tried again, and only then marked, with the backtest %s', async (backtest) => {
    await open();
    await buy();
    failScreenshots();
    await close();
    const uid = trades()[0].uid;
    expect([shotsOf(uid), trades()[0].hasScreenshots, s().trades[0].hasScreenshots]).toEqual([undefined, undefined, undefined]);
    const notice = await shown(<ServerNotice />);
    expect(notice.page.textContent).toContain('1 change is not saved');
    await notice.close();
    if (backtest === 'closed') s().stopBacktest();

    server.delay = null;
    await retryUnsaved();
    await settle();
    expect(shotsOf(uid)).toMatchObject({ chart1m: 'data:1' });
    expect(trades()[0]).toMatchObject({ hasScreenshots: true, status: 'closed' });
    expect(useServerStatus.getState()).toMatchObject({ unsaved: 0, refused: 0 });
  });

  it('is still marked after the backtest could not be read once, with the server answering', { timeout: 15_000 }, async () => {
    await open();
    await buy();
    failScreenshots();
    await close();
    s().stopBacktest();
    let failures = 1;
    server.delay = async (url) => { if (url === '/api/backtests/one' && failures-- > 0) throw new TypeError('fetch failed'); };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await retryUnsaved();
    await vi.waitFor(() => expect(trades()[0]).toMatchObject({ hasScreenshots: true }), { timeout: 8000 });
  });

  it('is marked when the backtest is opened, if the page went before it could be', async () => {
    server.put('trades/unmarked', saved('unmarked'));
    server.put('trades/without', saved('without'));
    server.put('trade-screenshots/unmarked', { chart1m: 'data:1', backtestUid: 'one' });
    await open();
    await settle();
    expect(server.get('trades/unmarked')).toMatchObject({ hasScreenshots: true });
    expect(server.get('trades/without')).not.toHaveProperty('hasScreenshots');
    expect(s().trades.map(t => !!t.hasScreenshots).sort()).toEqual([false, true]);
  });

  it('is said to be unloadable while the server cannot be reached, and shown once it can', async () => {
    server.put('trades/held', saved('held', { hasScreenshots: true }));
    server.put('trade-screenshots/held', { chart1m: 'data:server', endTime: at('11:05') });
    await open();
    act(() => useStore.setState({ showTradeList: true }));
    const list = await shown(<TradeList />);
    server.down = true;
    await act(async () => {
      list.page.querySelector<HTMLElement>('tbody tr')!.click();
      await settle();
    });
    expect(list.page.textContent).toContain('cannot be loaded because the server cannot be reached');
    expect(list.page.textContent).not.toContain('No screenshots stored.');
    server.down = false;
    await act(async () => { await checkServer(); await settle(); });
    expect(list.page.querySelector('img[alt="1m chart"]')).not.toBeNull();
    await list.close();
  });

  it('is dropped quietly when its trade was deleted meanwhile', async () => {
    await open();
    await buy();
    failScreenshots();
    await close();
    const uid = trades()[0].uid;
    await s().removeTrade(uid);
    await settle();
    server.delay = null;
    await retryUnsaved();
    await settle();
    expect(shotsOf(uid)).toBeUndefined();
    expect(useServerStatus.getState()).toMatchObject({ unsaved: 0, refused: 0 });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db/database';
import { FakeServer } from '../test/fakeServer';
import { makeBacktest } from '../test/backtests';
import type { Trade } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { useServerStatus } from '../utils/serverStatus';
import { resetServerStore } from '../utils/serverStore';
import { useStore } from './useStore';

let server: FakeServer;
const store = () => useStore.getState();
const makeTrade = (uid: string | undefined, extra: Partial<Trade> = {}): Trade => ({
  uid, datasetName: 'GOLD_DUKA', symbol: 'GOLD_DUKA', entryTime: 1767693780, entryPrice: 4443.9, stopLoss: 4448,
  weightedEntryPrice: 4443.9, initialSize: 1, currentSize: 0, direction: 'short', legs: [], status: 'closed',
  backtestDate: '2026-01-06', createdAt: new Date('2026-09-20T09:00:00Z'), updatedAt: new Date('2026-09-20T10:00:00Z'), ...extra,
});
const mine = (uid: string) => makeTrade(uid, { backtestUid: 'bt1' });

/** Open the app, twice at once as React StrictMode does. */
async function openApp() {
  resetServerStore();
  resetBacktestStore();
  await Promise.all([store().syncFromServer(), store().syncFromServer()]);
}
/** This browser's copies of trades without a backtest. Those of other trades go separately. */
const localUids = async () => (await db.trades.toArray()).filter(t => !t.backtestUid).map(t => t.uid).sort();
const liveUids = () => server.all('trades').filter(t => !t.deletedAt).map(t => t.uid).sort();
const error = () => useServerStatus.getState().removalError;
/** The backups made before loose trades were removed; see browserCopies.test.ts for the others. */
const looseBackups = () => server.backups.filter(b => b.reason === 'before-removing-loose-trades');

beforeEach(async () => {
  await Promise.all(db.tables.map(t => t.clear()));
  server = new FakeServer();
  server.put('backtests/bt1', { ...makeBacktest(), revision: 1 });
  server.put('trades/in-backtest', mine('in-backtest'));
  server.put('trades/shared', makeTrade('shared'));
  server.put('trades/deleted', makeTrade('deleted', { deletedAt: new Date() }));
  server.put('trade-screenshots/shared', { chart1m: 'data:' });
  const id = await db.trades.add(makeTrade('only-here')) as number;
  await db.tradeScreenshots.put({ tradeId: id, chart1m: 'data:mine', entryTime: 1, createdAt: new Date() });
  await db.trades.bulkAdd([makeTrade('shared', { comment: 'newer here' }), makeTrade('deleted'), makeTrade(undefined), mine('in-backtest')]);
});
afterEach(() => vi.unstubAllGlobals());

it('removes them from the server and from both profiles, for good, and leaves trades in backtests', async () => {
  await openApp();
  expect(error()).toBeNull();
  expect(await localUids()).toEqual([]);
  expect(await db.tradeScreenshots.count()).toBe(0);
  expect(liveUids()).toEqual(['in-backtest']);
  expect(server.get('trades/shared')).toMatchObject({ deletedAt: expect.any(String), entryPrice: 4443.9 });   // the marker stays
  expect(server.get('trade-screenshots/shared')).toBeUndefined();

  // The other profile has its own copies.
  await Promise.all([db.trades.clear(), db.settings.clear()]);
  await db.trades.bulkAdd([makeTrade('shared'), makeTrade('other-only')]);
  for (let i = 0; i < 2; i++) {
    await openApp();
    expect(await localUids()).toEqual([]);
    expect(liveUids()).toEqual(['in-backtest']);
  }
  expect(looseBackups()).toHaveLength(2);   // one for each profile, none for the reload
});

it('first backs up every record it removes, the browser\'s own ones too', async () => {
  let atBackup: { here: number; live: unknown[] } | null = null;
  server.delay = async (url) => { if (url === '/api/backups') atBackup ??= { here: await db.trades.count(), live: liveUids() }; };
  await openApp();
  expect(atBackup).toEqual({ here: 5, live: ['in-backtest', 'shared'] });   // nothing was gone by then
  const [backup] = looseBackups();
  const records = backup.records.trades as unknown as Record<string, Trade>;
  expect(Object.keys(records)).toHaveLength(4);
  expect(records['only-here']).toMatchObject({ uid: 'only-here', entryPrice: 4443.9 });
  expect(records.shared.comment).toBe('newer here');
  expect(backup.records['trade-screenshots']['only-here']).toMatchObject({ chart1m: 'data:mine' });
  expect(backup.docs.get('trades/shared')?.deletedAt).toBeUndefined();
});

describe('deletes nothing', () => {
  const before = ['deleted', 'only-here', 'shared', undefined];
  const untouched = async () => {
    expect(await localUids()).toEqual(before);
    expect(liveUids()).toEqual(['in-backtest', 'shared']);
    expect(server.get('trade-screenshots/shared')).toBeDefined();
  };

  it.each<[string, () => void, () => void]>([
    ['the backup fails', () => { server.backupFails = true; }, () => { server.backupFails = false; }],
    ['the backtests cannot be listed', () => server.unreadable.add('backtests'), () => server.unreadable.clear()],
    ['the trades cannot be listed', () => server.unreadable.add('trades'), () => server.unreadable.clear()],
  ])('when %s, says so, and does it once that works again', async (_, fail, repair) => {
    fail();
    await openApp();
    await untouched();
    expect(error()).toContain('Nothing was deleted');
    repair();
    await openApp();
    expect(error()).toBeNull();
    expect(await localUids()).toEqual([]);
  });

  it.each<[string, 'down' | 'outdated']>([['down', 'down'], ['an older version', 'outdated']])('when the server is %s', async (_, state) => {
    server[state] = true;
    await openApp();
    await untouched();
    expect(server.backups).toEqual([]);
    expect(useServerStatus.getState().connection).toBe(state);
    server[state] = false;
    await openApp();
    expect(await localUids()).toEqual([]);
  });
});

it('keeps this browser\'s copies until the server has taken every deletion', async () => {
  server.delay = async (url, init) => { if (url.startsWith('/api/store/trades/') && init?.method === 'PUT') server.down = true; };
  await openApp();
  expect(await localUids()).toHaveLength(4);
  expect(error()).toContain('The backup holds all of them');
  server.delay = null;
  server.down = false;
  await openApp();
  expect(await localUids()).toEqual([]);
  expect(liveUids()).toEqual(['in-backtest']);
});

it('removes nothing that was changed after the backup', async () => {
  server.delay = async (url) => { if (url === '/api/store/trades/shared') await db.trades.where('uid').equals('only-here').modify({ comment: 'late', updatedAt: new Date() }); };
  await openApp();
  expect(await localUids()).toEqual(['only-here']);
  server.delay = null;
  await openApp();
  expect(await localUids()).toEqual([]);
  expect((looseBackups()[1].records.trades['only-here'])).toMatchObject({ comment: 'late' });
});

it('brings the tags that trades use with them', async () => {
  // The tag definitions can reach the server after the page loaded.
  server.put('tag-definitions/pdl', { id: 'pdl', name: 'PDL', type: 'zone', color: '#2dd4bf', updatedAt: '2026-09-26T15:33:16.000Z' });
  await openApp();
  expect(store().zoneTags.map(t => t.name)).toContain('PDL');
  expect((await db.tagDefinitions.get('pdl'))?.name).toBe('PDL');
});

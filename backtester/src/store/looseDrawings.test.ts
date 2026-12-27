import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../test/oldDatabase';
import { FakeServer } from '../test/fakeServer';
import type { EMAConfig } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { loadEmas, resetEmaStore, saveEmas } from '../utils/emaStore';
import { useServerStatus } from '../utils/serverStatus';
import { resetServerStore } from '../utils/serverStore';
import { useStore } from './useStore';

const ema = (period: number, over: Partial<EMAConfig> = {}): EMAConfig =>
  ({ id: `ema-${period}`, period, color: '#f0db4f', lineWidth: 1, visible: true, includeExtendedHours: false, ...over });
/** An instrument's record as it was before backtests kept their own drawings. */
const old = (line: string | null, emas?: EMAConfig[]) => ({
  timeBase: 'utc', boxes: [], lines: line ? [{ id: line, startTime: 1, endTime: 2, startPrice: 1, endPrice: 2 }] : [], rays: [], fibs: [], ...(emas && { emas }),
});

let server: FakeServer;
const error = () => useServerStatus.getState().drawingRemovalError;
const here = async (records: Record<string, object>) => { await db.drawings.bulkPut(Object.entries(records).map(([symbol, data]) => ({ symbol, data }))); };
const localSymbols = async () => (await db.drawings.toArray()).map(d => d.symbol).sort();
const onServer = () => [...server.docs.keys()].filter(id => id.startsWith('drawings/')).sort();
const emasOf = async (symbol: string) => (await loadEmas(symbol)).map(e => e.period);
const settle = () => new Promise(resolve => setTimeout(resolve, 10));

/** Open the app, twice at once as React StrictMode does. */
async function openApp() {
  await settle();
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  await Promise.all([useStore.getState().syncFromServer(), useStore.getState().syncFromServer()]);
}
async function otherProfile(records: Record<string, object> = {}) {
  await settle();
  await Promise.all(db.tables.map(t => t.clear()));
  await here(records);
}

beforeEach(async () => {
  server = new FakeServer();
  await otherProfile();
});
afterEach(() => vi.unstubAllGlobals());

describe('drawings without a backtest', () => {
  beforeEach(async () => {
    server.put('drawings/GOLD_DUKA', old('shared', [ema(9)]));
    server.put('backtest-drawings/bt1', { ...old('kept'), revision: 1 });
    await here({ GOLD_DUKA: old('newer here'), EURUSD_DUKA: old('only here') });
  });

  it('are all in a new backup, then gone from the server and both profiles for good', async () => {
    let atBackup: unknown;
    server.delay = async url => { if (url === '/api/backups') atBackup = [await localSymbols(), onServer()]; };
    await openApp();
    expect(error()).toBeNull();
    expect(atBackup).toEqual([['EURUSD_DUKA', 'GOLD_DUKA'], ['drawings/GOLD_DUKA']]);   // nothing was gone by then
    const [backup] = server.backups;
    expect(backup.docs.get('drawings/GOLD_DUKA')).toMatchObject({ lines: [{ id: 'shared' }] });
    expect(backup.records.drawings).toMatchObject({ GOLD_DUKA: { lines: [{ id: 'newer here' }] }, EURUSD_DUKA: { lines: [{ id: 'only here' }] } });
    expect([await localSymbols(), onServer()]).toEqual([[], []]);
    expect(server.get('backtest-drawings/bt1')).toMatchObject({ lines: [{ id: 'kept' }], revision: 1 });

    await otherProfile({ GOLD_DUKA: old('theirs') });
    for (let i = 0; i < 2; i++) {
      await openApp();
      expect([await localSymbols(), onServer(), error()]).toEqual([[], [], null]);
    }
    expect(server.backups).toHaveLength(2);   // one for each profile, none for the reload
  });

  const untouched = async () => {
    expect([await localSymbols(), onServer()]).toEqual([['EURUSD_DUKA', 'GOLD_DUKA'], ['drawings/GOLD_DUKA']]);
  };

  it.each<[string, () => void, () => void]>([
    ['the backup fails', () => { server.backupFails = true; }, () => { server.backupFails = false; }],
    ['the drawings cannot be listed', () => server.unreadable.add('drawings'), () => server.unreadable.clear()],
    ['the EMAs cannot be saved', () => { server.delay = async (url, init) => { if (url.startsWith('/api/store/emas/') && init?.method === 'PUT') throw new TypeError('lost'); }; },
      () => { server.delay = null; }],
  ])('are all kept when %s, with an error, until that works again', async (_, fail, repair) => {
    fail();
    await openApp();
    await untouched();
    expect(error()).toContain('Nothing was deleted');
    repair();
    await openApp();
    expect(error()).toBeNull();
    expect([await localSymbols(), onServer()]).toEqual([[], []]);
    expect(await emasOf('GOLD_DUKA')).toEqual([9]);
  });

  it.each<'down' | 'outdated'>(['down', 'outdated'])('are all kept while the server is %s', async state => {
    server[state] = true;
    await openApp();
    await untouched();
    expect([server.backups, server.writes]).toEqual([[], []]);
    server[state] = false;
    await openApp();
    expect([await localSymbols(), onServer()]).toEqual([[], []]);
  });

  it('are kept when an older tab changes them after the backup', async () => {
    server.delay = async url => { if (url === '/api/backups') server.put('drawings/GOLD_DUKA', old('later')); };
    await openApp();
    expect(error()).toContain('Nothing was deleted');
    await untouched();
  });

  it('are kept in this browser until the server has deleted its own', async () => {
    server.delay = async (_, init) => { if (init?.method === 'DELETE') server.down = true; };
    await openApp();
    expect(await localSymbols()).toEqual(['EURUSD_DUKA', 'GOLD_DUKA']);
    expect(error()).toContain('The backup holds all of them');
    server.delay = null;
    server.down = false;
    await openApp();
    expect([await localSymbols(), onServer()]).toEqual([[], []]);
  });
});

describe('EMAs saved with old drawings', () => {
  it('are kept as they were, on each instrument', async () => {
    const [gold, tsla] = [ema(9, { color: '#123456', lineWidth: 3 }), ema(50, { visible: false, includeExtendedHours: true })];
    server.put('drawings/GOLD_DUKA', old('x', [gold]));
    server.put('drawings/TSLA_IB', old(null, [tsla]));
    await openApp();
    expect(onServer()).toEqual([]);
    expect([await loadEmas('GOLD_DUKA'), await loadEmas('TSLA_IB')]).toEqual([[gold], [tsla]]);
  });

  // What each profile's browser holds: the same, an older set, none, or nothing at all.
  const newest = old('x', [ema(9)]);
  const browsers = { same: { GOLD_DUKA: newest }, older: { GOLD_DUKA: old('x', [ema(200)]) }, none: { GOLD_DUKA: old('x', []) }, empty: {} };
  const pairs = Object.keys(browsers).flatMap(a => Object.keys(browsers).map(b => [a, b] as [keyof typeof browsers, keyof typeof browsers]));
  it.each(pairs)('are the server\'s, when the first profile holds %s and the second %s', async (first, second) => {
    server.put('drawings/GOLD_DUKA', newest);
    for (const profile of [first, second]) {
      await otherProfile(browsers[profile]);
      await openApp();
      expect(await emasOf('GOLD_DUKA')).toEqual([9]);
    }
  });

  it.each([['older', 'empty'], ['none', 'older'], ['empty', 'older']] as const)('come from the browser that has some, when the server knows none: %s, then %s', async (first, second) => {
    for (const profile of [first, second]) {
      await otherProfile(browsers[profile]);
      await openApp();
    }
    expect(await emasOf('GOLD_DUKA')).toEqual([200]);
  });

  it('do not return when they were removed before, or changed since', async () => {
    server.put('drawings/GOLD_DUKA', old('x', []));
    server.put('drawings/TSLA_IB', newest);
    await openApp();
    await loadEmas('TSLA_IB');
    saveEmas('TSLA_IB', [ema(21)]);
    await otherProfile({ GOLD_DUKA: old('x', [ema(200)]), TSLA_IB: newest });
    await openApp();
    expect([await emasOf('GOLD_DUKA'), await emasOf('TSLA_IB')]).toEqual([[], [21]]);
    expect(await localSymbols()).toEqual([]);
  });

  it('are kept when an older tab saves them while this page is open', async () => {
    await openApp();
    expect(await emasOf('TSLA_IB')).toEqual([]);
    server.put('drawings/GOLD_DUKA', newest);
    await here({ EURUSD_DUKA: old('x', [ema(21)]) });
    await useStore.getState().syncFromServer();
    expect([await localSymbols(), onServer(), error()]).toEqual([[], [], null]);
    expect([await emasOf('GOLD_DUKA'), await emasOf('EURUSD_DUKA')]).toEqual([[9], [21]]);
  });

  it('are left alone when the other profile brings them at the same moment', async () => {
    server.put('drawings/GOLD_DUKA', old('x', [ema(200)]));
    server.delay = async (url, init) => {
      if (url === '/api/store/emas/GOLD_DUKA' && init?.method === 'PUT' && !server.get('emas/GOLD_DUKA')) server.put('emas/GOLD_DUKA', { emas: [ema(9)], revision: 2 });
    };
    await openApp();
    expect([await emasOf('GOLD_DUKA'), onServer(), error(), useServerStatus.getState().refused]).toEqual([[9], [], null, 0]);
  });

  it('are in place before a backtest opens, even while the removal is held up or fails', async () => {
    server.put('drawings/GOLD_DUKA', newest);
    server.backupFails = true;
    resetEmaStore();
    const opening = openApp();
    await settle();
    expect(await emasOf('GOLD_DUKA')).toEqual([9]);
    await opening;
    expect(onServer()).toEqual(['drawings/GOLD_DUKA']);
  });
});

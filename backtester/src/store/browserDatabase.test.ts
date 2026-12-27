// Moving off the browser's old database: what reaches the server, what is kept, and when it is removed.
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, dbSaveSetting } from '../test/oldDatabase';
import { makeBacktest } from '../test/backtests';
import { FakeServer } from '../test/fakeServer';
import type { Trade } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { loadPreference, savePreference } from '../utils/preferences';
import { useServerStatus } from '../utils/serverStatus';
import { resetServerStore } from '../utils/serverStore';
import { useStore } from './useStore';

let server: FakeServer;
const store = () => useStore.getState();
const exists = async () => (await indexedDB.databases()).some(d => d.name === 'BacktesterDB');
const shown = () => useServerStatus.getState();

const PREFERENCES = {
  displayTimezone: { name: 'AEST', ianaZone: 'Australia/Sydney' },
  chartLayout: { mainTimeframe: '1h', splitView: { enabled: true, panes: 2 } },
  contextDaysByTimeframe: { '1m': 2 },
  autoScreenshotOnClose: false,
  sessionSwitches: { asia: false, london: true, newYork: true },
  timePresets: [{ label: '08:00', hours: 8, minutes: 0 }],
};
const keptPreferences = () => Object.fromEntries(Object.keys(PREFERENCES).map(k => [k, JSON.parse(localStorage.getItem(`backtester:${k}`) ?? 'null')]));

const makeTrade = (uid: string, extra: Partial<Trade> = {}): Trade => ({
  uid, datasetName: 'GOLD_DUKA', symbol: 'GOLD_DUKA', entryTime: 1767693780, entryPrice: 4443.9, stopLoss: 4448,
  weightedEntryPrice: 4443.9, initialSize: 1, currentSize: 0, direction: 'short', legs: [], status: 'closed',
  backtestDate: '2026-01-06', createdAt: new Date('2026-09-20T09:00:00Z'), updatedAt: new Date('2026-09-20T10:00:00Z'), ...extra,
});

/** A profile as the older app left it. */
async function seed() {
  for (const [key, value] of Object.entries(PREFERENCES)) await dbSaveSetting(key, value);
  await dbSaveSetting('referenceEnabled', true);   // of a feature long gone
  await dbSaveSetting('deletedTradeUids', ['x']);
  await dbSaveSetting('deletedPlaybookUids', ['gone']);
  await db.playbooks.bulkAdd([
    { uid: 'mine', name: 'Sweep', createdAt: new Date() },
    { uid: 'gone', name: 'Gone', createdAt: new Date() },
    { uid: 'deleted-elsewhere', name: 'Old', createdAt: new Date() },
  ]);
  await db.drawings.put({ symbol: 'GOLD_DUKA', data: { emas: [{ id: 'e', period: 20, color: '#fff', lineWidth: 1, visible: true }] } });
  const id = await db.trades.add(makeTrade('loose', { metadata: { patternTags: ['bos'] } } as never)) as number;
  await db.tradeScreenshots.put({ tradeId: id, chart1m: 'data:loose', entryTime: 1, createdAt: new Date() });
  await db.tagDefinitions.put({ id: 'pdl', name: 'Prev Low', type: 'zone' });
  db.close({ disableAutoOpen: false });
}

/** A page load, or a reload. */
async function openApp() {
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  await Promise.all([store().syncPlaybooksFromServer(), store().syncFromServer(), store().syncFromServer()]);
}

beforeEach(async () => {
  await Dexie.delete('BacktesterDB');
  server = new FakeServer();
  server.put('backtests/bt1', { ...makeBacktest(), revision: 1 });
  server.put('playbooks/deleted-elsewhere', { uid: 'deleted-elsewhere', name: 'Old', createdAt: new Date(), deletedAt: new Date(), revision: 2 });
});
afterEach(() => vi.unstubAllGlobals());

describe('a new profile', () => {
  it('gets no database', async () => {
    await openApp();
    expect(await loadPreference('timePresets')).toBeNull();
    await store().loadTimePresets();
    savePreference('timePresets', []);
    expect(await exists()).toBe(false);
    expect(shown().databaseError).toBeNull();
    expect(server.backups).toHaveLength(0);
  });
});

describe('a profile with an old database', () => {
  beforeEach(seed);

  it('moves and backs up what is in it, keeps the display choices, and removes it', async () => {
    await openApp();
    expect(shown()).toMatchObject({ playbookMoveError: null, databaseError: null, removalError: null, drawingRemovalError: null, oldTagsError: null });
    expect(await exists()).toBe(false);
    expect(keptPreferences()).toEqual(PREFERENCES);
    expect(server.get('playbooks/mine')).toMatchObject({ name: 'Sweep' });
    expect(server.get('playbooks/gone')).toBeUndefined();
    expect(server.get('playbooks/deleted-elsewhere')?.deletedAt).toBeDefined();
    expect(server.get('emas/GOLD_DUKA')).toMatchObject({ emas: [{ period: 20 }] });
    expect(server.all('trades')).toEqual([]);
    expect(server.all('tag-definitions')).toEqual([]);
    const records = Object.fromEntries(server.backups.map(b => [b.reason, b.records]));
    expect(Object.keys(records['before-removing-browser-playbooks'].playbooks)).toEqual(['mine', 'gone', 'deleted-elsewhere']);
    expect(records['before-removing-loose-trades'].trades.loose).toBeDefined();
    expect(records['before-removing-browser-database']['browser-settings'].referenceEnabled).toEqual({ key: 'referenceEnabled', value: true });

    await openApp();   // and stays removed
    expect(await exists()).toBe(false);
    expect(await loadPreference('displayTimezone')).toEqual(PREFERENCES.displayTimezone);
  });

  const stillThere = async () => {
    expect(await exists()).toBe(true);
    expect(await db.playbooks.count()).toBeGreaterThan(0);
    expect(keptPreferences()).toBeDefined();
    db.close({ disableAutoOpen: false });
  };

  it.each<[string, () => void]>([
    ['the server is down', () => { server.down = true; }],
    ['the server is an older one', () => { server.outdated = true; }],
    ['the backup fails', () => { server.backupFails = true; }],
    ['the server stops while a playbook is saved', () => {
      server.delay = async (url, init) => { if (init?.method === 'PUT' && url.includes('/playbooks/')) server.down = true; };
    }],
  ])('keeps it and says so when %s, then finishes on a later load', async (_name, fail) => {
    fail();
    await openApp();
    await stillThere();
    expect(shown().databaseError ?? shown().playbookMoveError).toBeTruthy();
    expect(server.get('playbooks/mine')).toBeUndefined();

    server.down = server.outdated = server.backupFails = false;
    server.delay = null;
    await openApp();
    expect(shown()).toMatchObject({ playbookMoveError: null, databaseError: null });
    expect(await exists()).toBe(false);
    expect(server.get('playbooks/mine')).toMatchObject({ name: 'Sweep' });
    expect(keptPreferences()).toEqual(PREFERENCES);
  });

  it('keeps it while the server will not take the EMAs', async () => {
    server.unreadable.add('emas');
    await openApp();
    expect(shown().drawingRemovalError).toBeTruthy();
    expect(shown().databaseError).toContain('drawings');
    expect(await exists()).toBe(true);
  });

  it('keeps a record that another tab saves while the last backup is made', async () => {
    server.delay = async (url, init) => {
      if (url === '/api/backups' && String(init?.body).includes('before-removing-browser-database')) {
        await db.playbooks.add({ uid: 'late', name: 'Late', createdAt: new Date() });
      }
    };
    await openApp();
    expect(await exists()).toBe(true);
    expect(shown().databaseError).toContain('playbooks');
    server.delay = null;
    await openApp();
    expect(server.get('playbooks/late')).toMatchObject({ name: 'Late' });
    expect(await exists()).toBe(false);
  });

  it('deals with a database that an older tab makes again', async () => {
    await openApp();
    // The older tab writes a choice, a playbook and a loose trade.
    await dbSaveSetting('displayTimezone', { name: 'GMT', ianaZone: 'Europe/London' });
    await db.playbooks.add({ uid: 'again', name: 'Again', createdAt: new Date() });
    await db.trades.add(makeTrade('late-loose'));
    db.close({ disableAutoOpen: false });
    await openApp();
    expect(await exists()).toBe(false);
    expect(server.get('playbooks/again')).toBeDefined();
    expect(server.all('trades')).toEqual([]);
    expect(await loadPreference('displayTimezone')).toEqual(PREFERENCES.displayTimezone);   // the choice made here stays
  });

  it('takes a playbook that another tab saved first', async () => {
    server.delay = async (url, init) => {
      if (init?.method !== 'PUT' || !url.includes('/playbooks/mine')) return;
      server.delay = null;
      server.put('playbooks/mine', { uid: 'mine', name: 'Sweep', createdAt: new Date(), revision: 1 });
    };
    await openApp();
    expect(shown()).toMatchObject({ playbookMoveError: null, databaseError: null });
    expect(await exists()).toBe(false);
  });

  it('says so when a playbook is refused twice', async () => {
    let revision = 0;
    server.delay = async (url, init) => {
      if (init?.method === 'PUT' && url.includes('/playbooks/mine')) {
        server.put('playbooks/mine', { uid: 'mine', name: 'Sweep', createdAt: new Date(0), revision: ++revision });
      }
    };
    await openApp();
    expect(shown().playbookMoveError).toContain('did not save every playbook');
    await stillThere();
  });

  it('says nothing when another tab removes it first', async () => {
    server.delay = async (url, init) => {
      if (url === '/api/backups' && String(init?.body).includes('before-removing-browser-database')) await Dexie.delete('BacktesterDB');
    };
    await openApp();
    expect(shown().databaseError).toBeNull();
    expect(await exists()).toBe(false);
  });
});

/** A window that keeps its connection when asked to let go. */
function holdOpen(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('BacktesterDB');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

describe('a database that another window will not let go of', () => {
  beforeEach(seed);

  it('is reported, without holding up this page or the next', async () => {
    await openApp();
    await Dexie.delete('BacktesterDB');
    await db.open();
    db.close({ disableAutoOpen: false });
    const holder = await holdOpen();
    await openApp();
    expect(shown().databaseError).toContain('another window still has it open');
    await openApp();   // the delete is still waiting
    expect(shown().databaseError).toContain('another window still has it open');
    expect(await loadPreference('notSaved')).toBeNull();
    holder.close();
    await vi.waitFor(async () => expect(await exists()).toBe(false));
  });

  it('does not hang a page that loads while its removal waits', async () => {
    await db.open();
    db.close({ disableAutoOpen: false });
    const holder = await holdOpen();
    indexedDB.deleteDatabase('BacktesterDB');   // as asked by a page since reloaded
    await openApp();
    expect(shown().playbookMoveError).toContain('another window still has it open');
    holder.close();
    await vi.waitFor(async () => expect(await exists()).toBe(false));
  }, 20_000);
});

describe('a database from before version 5', () => {
  it('is moved and backed up, not cleared by the upgrade', async () => {
    const old = new Dexie('BacktesterDB');
    old.version(4).stores({
      trades: '++id, datasetName, symbol, backtestDate, playbookId, status, createdAt',
      playbooks: '++id, name, createdAt',
      tagCategories: 'id, name',
      drawings: 'symbol',
      settings: 'key',
    });
    const trade: Partial<Trade> = makeTrade('v4', { tags: ['Old'] } as never);
    delete trade.uid;
    await old.table('trades').add(trade);
    await old.table('tagCategories').add({ id: 'zones', name: 'Zones', options: ['1m Supply'] });
    await old.table('drawings').add({ symbol: 'GOLD_DUKA', data: { emas: [{ id: 'e', period: 9, color: '#fff', lineWidth: 1, visible: true }] } });
    old.close();

    await openApp();
    expect(shown()).toMatchObject({ databaseError: null, removalError: null, drawingRemovalError: null, oldTagsError: null });
    expect(await exists()).toBe(false);
    const records = Object.fromEntries(server.backups.map(b => [b.reason, b.records]));
    expect(Object.values(records['before-removing-loose-trades'].trades)).toMatchObject([{ tags: ['Old'] }]);
    expect(records['before-removing-loose-drawings'].drawings.GOLD_DUKA).toBeDefined();
    expect(records['before-removing-old-tags']['tag-categories'].zones).toBeDefined();
    expect(server.get('emas/GOLD_DUKA')).toMatchObject({ emas: [{ period: 9 }] });
  });
});

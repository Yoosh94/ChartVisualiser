import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeServer } from '../test/fakeServer';
import { db, dbSaveSetting } from '../db/database';
import type { Trade } from '../types';
import { legacyPlaybookUid, playbookNameOf } from '../utils/playbookStore';
import { resetServerStore, retryUnsaved, serverSave } from '../utils/serverStore';
import { useServerStatus } from '../utils/serverStatus';
import { useStore } from './useStore';

let server: FakeServer;
const store = () => useStore.getState();
const names = () => store().playbooks.map(p => p.name);
const settle = () => new Promise(resolve => setTimeout(resolve, 5));

/** Forget this browser's memory, as a reload does. */
function reload() {
  resetServerStore();
  useStore.setState({ playbooks: [], trades: [], currentDayTrades: [], activeTrade: null });
}

/** A fresh Chrome profile. */
async function otherProfile() {
  await Promise.all([db.trades.clear(), db.playbooks.clear(), db.settings.clear(), db.tagDefinitions.clear(), db.tagCategories.clear()]);
  reload();
}

const makeTrade = (uid: string | undefined, extra: object = {}) => ({
  uid, datasetName: 'GOLD_DUKA', symbol: 'GOLD_DUKA', entryTime: 1767693780, entryPrice: 4443.9, stopLoss: 4448,
  initialStopLoss: 4448, weightedEntryPrice: 4443.9, initialSize: 1, currentSize: 0, direction: 'short', legs: [],
  status: 'closed', backtestDate: '2026-01-06', createdAt: new Date('2026-09-20T09:00:00Z'), updatedAt: new Date('2026-09-20T10:00:00Z'), ...extra,
}) as Trade;

beforeEach(async () => { await otherProfile(); server = new FakeServer(); });
afterEach(() => vi.unstubAllGlobals());

describe('playbooks are saved on the server only', () => {
  it('adds, edits and deletes there, and keeps nothing in the browser', async () => {
    await store().addPlaybook('One', 'about', 'rules');
    await store().addPlaybook('Two');
    const [one, two] = store().playbooks;
    await store().editPlaybook(one.uid, { name: 'Uno' });
    await store().removePlaybook(two.uid);
    await settle();
    expect(await db.playbooks.count()).toBe(0);
    reload();
    await store().loadPlaybooks();
    expect(store().playbooks).toMatchObject([{ name: 'Uno', description: 'about', rules: 'rules' }]);
  });

  it('keeps unsaved changes on screen when the list is loaded again, until the page is reloaded', async () => {
    await store().addPlaybook('One');
    await store().addPlaybook('Two');
    await settle();
    server.down = true;
    const [one, two] = store().playbooks;
    await store().editPlaybook(one.uid, { name: 'Edited' });
    await store().removePlaybook(two.uid);
    await store().addPlaybook('New');
    await settle();
    expect(await store().loadPlaybooks()).toBe(false);
    expect(useServerStatus.getState()).toMatchObject({ connection: 'down', unsaved: 3 });
    server.down = false;
    await store().loadPlaybooks();
    expect(names()).toEqual(['Edited', 'New']);
    await retryUnsaved();
    reload();
    await store().loadPlaybooks();
    expect(names()).toEqual(['Edited', 'New']);
  });

  it('refuses an edit made from an older copy, and keeps it on screen', async () => {
    await store().addPlaybook('One');
    await settle();
    const id = `playbooks/${store().playbooks[0].uid}`;
    server.put(id, { ...server.get(id), name: 'Theirs', revision: 2 });
    await store().editPlaybook(store().playbooks[0].uid, { name: 'Mine' });
    await settle();
    await store().loadPlaybooks();
    expect(useServerStatus.getState().refused).toBe(1);
    expect(names()).toEqual(['Mine']);
    expect(server.get(id)?.name).toBe('Theirs');
  });
});

describe('moving playbooks out of a browser', () => {
  const at = (day: number) => new Date(Date.UTC(2026, 10, day));

  it('copies up the missing and the newer ones, not older or deleted ones, and empties the browser', async () => {
    server.put('playbooks/newer-there', { uid: 'newer-there', name: 'A', rules: 'theirs', createdAt: at(1), updatedAt: at(9) });
    server.put('playbooks/newer-here', { uid: 'newer-here', name: 'B', rules: 'theirs', createdAt: at(2), updatedAt: at(3) });
    server.put('playbooks/deleted-there', { uid: 'deleted-there', name: 'C', createdAt: at(3), deletedAt: at(4) });
    server.put('playbooks/deleted-here', { uid: 'deleted-here', name: 'D', createdAt: at(4) });
    await db.playbooks.bulkAdd([
      { uid: 'newer-there', name: 'A', rules: 'mine', createdAt: at(1), updatedAt: at(5) },
      { uid: 'newer-here', name: 'B', rules: 'mine', createdAt: at(2), updatedAt: at(5) },
      { uid: 'deleted-there', name: 'C', createdAt: at(3), updatedAt: at(9) },
      { name: 'Only Here', createdAt: at(5) },
    ]);
    await dbSaveSetting('deletedPlaybookUids', ['deleted-here']);

    await store().syncPlaybooksFromServer();

    expect(store().playbooks.map(p => [p.uid, p.rules])).toEqual([
      ['newer-there', 'theirs'], ['newer-here', 'mine'], [legacyPlaybookUid('only here'), undefined],
    ]);
    expect(server.get('playbooks/deleted-here')?.deletedAt).toBeDefined();
    expect(await db.playbooks.count()).toBe(0);
    const writes = server.writes.length;
    await store().syncPlaybooksFromServer();
    expect(server.writes.length).toBe(writes);
  });

  it('waits for the server when it is down or too old, and loses nothing', async () => {
    await db.playbooks.add({ uid: 'a', name: 'A', createdAt: at(1) });
    server.down = true;
    await store().syncPlaybooksFromServer();
    server.down = false;
    server.outdated = true;
    await store().syncPlaybooksFromServer();
    expect(await db.playbooks.count()).toBe(1);
    expect(server.writes).toEqual([]);
    server.outdated = false;
    await store().syncPlaybooksFromServer();
    expect(server.get('playbooks/a')?.name).toBe('A');
    expect(await db.playbooks.count()).toBe(0);
  });
});

describe('trades stay linked to their playbook', () => {
  it('after the move and a rename, in both profiles, without the old playbook coming back', async () => {
    await db.playbooks.add({ id: 3, uid: 'a', name: 'Sweep', createdAt: new Date() });
    await db.trades.add(makeTrade('t1', { playbookId: 3, playbookName: 'sweep ' }));
    await store().syncFromServer();
    await store().editPlaybook('a', { name: 'Sweep v2' });
    await settle();
    for (const profile of ['first', 'other']) {
      if (profile === 'other') await otherProfile();
      else reload();
      await store().syncFromServer();
      await store().refreshPlaybookStats();
      expect(names()).toEqual(['Sweep v2']);
      expect(playbookNameOf(store().trades[0], store().playbooks)).toBe('Sweep v2');
      expect(store().playbookStats.find(s => s.playbookUid === 'a')?.totalTrades).toBe(1);
    }
  });

  it('links a trade that still carries the name from before a rename', async () => {
    await store().addPlaybook('Old');
    await store().editPlaybook(store().playbooks[0].uid, { name: 'New' });
    await db.trades.add(makeTrade('late', { playbookName: 'old' }));
    await store().syncFromServer();
    expect(playbookNameOf(store().trades[0], store().playbooks)).toBe('New');
  });

  it('sends no trades while the server cannot say what it holds', async () => {
    await db.trades.add(makeTrade('t1'));
    server.down = true;
    expect(await store().syncFromServer()).toBe(false);
    expect(useServerStatus.getState().unsaved).toBe(0);
  });
});

describe('export and import', () => {
  async function exported() {
    await store().addPlaybook('Sweep');
    await store().addPlaybook('Other');
    await db.trades.add(makeTrade('t1', { playbookName: 'Sweep' }));
    await store().syncFromServer();
    return JSON.parse(JSON.stringify(await store().exportData()));
  }
  async function expectOnceEach(tradeUid = 't1') {
    expect(names().sort()).toEqual(['Other', 'Sweep']);
    expect(store().trades.map(t => t.uid)).toEqual([tradeUid]);
    expect(playbookNameOf(store().trades[0], store().playbooks)).toBe('Sweep');
    expect(store().trades[0].playbookUid).toBe(store().playbooks.find(p => p.name === 'Sweep')!.uid);
    expect(server.get(`trades/${tradeUid}`)).toBeDefined();
  }

  it('holds each playbook and trade once after importing into the same data, twice', async () => {
    const file = await exported();
    await store().importData(file);
    await store().importData(file);
    await expectOnceEach();
  });

  it('restores everything into an empty server and a fresh profile', async () => {
    const file = await exported();
    server.docs.clear();
    await otherProfile();
    await store().importData(file);
    await expectOnceEach();
  });

  it('keeps the server\'s version of a playbook that is already there', async () => {
    const file = await exported();
    const uid = store().playbooks.find(p => p.name === 'Other')!.uid;
    await store().editPlaybook(uid, { rules: 'newer' });
    await settle();
    await store().importData(file);
    expect(server.get(`playbooks/${uid}`)?.rules).toBe('newer');
  });

  it('brings back what was deleted since the export, once', async () => {
    const file = await exported();
    await store().removeTradeById(store().trades[0].id!);
    for (const p of store().playbooks) await store().removePlaybook(p.uid);
    await settle();
    await store().importData(file);
    await store().importData(file);
    await expectOnceEach('t1-restored');
  });

  it('reads an export from before uids, linking trades by its own numbering', async () => {
    const file = {
      playbooks: [{ id: 3, name: 'Sweep', createdAt: new Date('2026-01-01') }],
      trades: [makeTrade(undefined, { playbookId: 3, playbookName: 'Sweep' })],
    };
    await store().importData(JSON.parse(JSON.stringify(file)));
    await store().importData(JSON.parse(JSON.stringify(file)));
    expect(store().trades).toHaveLength(1);
    expect(store().trades[0].playbookUid).toBe(legacyPlaybookUid('Sweep'));
  });

  it('imports nothing while the server is down', async () => {
    const file = await exported();
    await otherProfile();
    server.down = true;
    await expect(store().importData(file)).rejects.toThrow('not running');
    expect(await db.trades.count()).toBe(0);
  });
});

describe('upgrading a browser with unsent or duplicated data', () => {
  const at = (day: number) => new Date(Date.UTC(2026, 10, day));
  // The old app rebuilt a renamed playbook from its trades' old name, under the same uid.
  const uid = legacyPlaybookUid('Sweep');
  const renamed = { uid, name: 'Sweep v2', description: 'mine', rules: 'wait', createdAt: at(1), updatedAt: at(2) };
  const rebuilt = { uid, name: 'Sweep', description: 'Recovered from trades that referenced it', createdAt: at(3), updatedAt: at(3) };

  it.each([['the renamed one', renamed, [renamed, rebuilt]], ['the rebuilt one', rebuilt, [rebuilt, renamed]], ['neither', null, [rebuilt, renamed]]])(
    'keeps a past rename when the server holds %s', async (_, held, rows) => {
      if (held) server.put(`playbooks/${uid}`, held);
      await db.playbooks.bulkAdd(rows.map(r => ({ ...r })));
      await db.trades.add(makeTrade('t1', { playbookName: 'Sweep' }));
      await store().syncFromServer();
      expect(store().playbooks).toMatchObject([{ uid, name: 'Sweep v2', description: 'mine', rules: 'wait' }]);
      expect(store().trades[0].playbookUid).toBe(uid);
    });

  it('linking trades in one profile does not overwrite edits the other has not sent yet', async () => {
    server.put('playbooks/a', { uid: 'a', name: 'Sweep', createdAt: at(1) });
    server.put('trades/t1', makeTrade('t1', { playbookName: 'Sweep' }));
    await store().syncFromServer();
    await settle();
    expect(server.get('trades/t1')?.playbookUid).toBe('a');
    await otherProfile();
    await db.trades.add(makeTrade('t1', { playbookName: 'Sweep', comment: 'unsent', updatedAt: at(1) }));
    await store().syncFromServer();
    await settle();
    expect(store().trades[0]).toMatchObject({ comment: 'unsent', playbookUid: 'a' });
    expect(server.get('trades/t1')).toMatchObject({ comment: 'unsent', playbookUid: 'a' });
  });

  it('shows drawings that are not saved yet instead of the server\'s older ones', async () => {
    const empty = { timeBase: 'utc', boxes: [], rays: [], fibs: [], emas: [] };
    server.put('drawings/GOLD_DUKA', { ...empty, lines: [] });
    const mine = { ...empty, lines: [{ id: 'mine' }] };
    server.down = true;
    await db.drawings.put({ symbol: 'GOLD_DUKA', data: mine as never });
    await serverSave('drawings', 'GOLD_DUKA', mine);
    server.down = false;
    await store().loadDrawings('GOLD_DUKA');
    expect(store().lines.map(l => l.id)).toEqual(['mine']);
  });
});

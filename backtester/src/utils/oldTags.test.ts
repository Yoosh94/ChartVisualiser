import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DELETED_TAGS_SETTING } from '../db/database';
import { db } from '../test/oldDatabase';
import { FakeServer } from '../test/fakeServer';
import { removeOldTags } from './oldTags';
import { useServerStatus } from './serverStatus';
import { resetServerStore } from './serverStore';

let server: FakeServer;
const error = () => useServerStatus.getState().oldTagsError;
const held = async () => [
  (await db.tagDefinitions.toArray()).map(t => t.id),
  (await db.tagCategories.toArray()).map(c => c.id),
  Object.keys(((await db.settings.get(DELETED_TAGS_SETTING))?.value ?? {}) as object),
  (await db.trades.toArray()).map(t => 'metadata' in t),
];

beforeEach(async () => {
  resetServerStore();
  useServerStatus.setState({ oldTagsError: null });
  await Promise.all(db.tables.map(t => t.clear()));
  server = new FakeServer();
  server.put('tags/new', { uid: 'new', side: 'entry', name: 'Kept', revision: 1 });
  await db.tagDefinitions.put({ id: 'pdl', name: 'Prev Low', type: 'zone' });
  await db.tagCategories.put({ id: 'c', name: 'Category', options: [] });
  await db.settings.put({ key: DELETED_TAGS_SETTING, value: { gone: { id: 'gone', name: 'Gone', type: 'zone' } } });
  await db.settings.put({ key: 'sessionSwitches', value: { asia: false } });
  await db.trades.put({ uid: 't', metadata: { patternTags: ['pdl'] } } as never);
});
afterEach(() => vi.unstubAllGlobals());

it('backs up what this browser holds, then removes it, and leaves the rest', async () => {
  await removeOldTags();
  expect(error()).toBeNull();
  expect(server.backups).toHaveLength(1);
  expect(server.backups[0]).toMatchObject({
    reason: 'before-removing-old-tags',
    records: { 'tag-definitions': { pdl: { name: 'Prev Low' } }, 'tag-categories': { c: {} }, 'deleted-tag-definitions': { gone: {} }, trades: { t: { metadata: {} } } },
  });
  expect(server.oldTagRemovals).toMatchObject([{ backups: 1, names: { pdl: ['Prev Low'], gone: ['Gone'] } }]);
  expect(await held()).toEqual([[], [], [], [false]]);
  expect(await db.settings.get('sessionSwitches')).toBeDefined();
  expect(server.get('tags/new')).toMatchObject({ name: 'Kept', revision: 1 });

  await removeOldTags();   // nothing left here: the server is still asked, without another backup
  expect(server.backups).toHaveLength(1);
  expect(server.oldTagRemovals).toHaveLength(2);
});

it.each(['backupFails', 'oldTagsFail'] as const)('removes nothing and says why when %s', async (failure) => {
  server[failure] = true;
  const before = await held();
  await removeOldTags();
  expect(await held()).toEqual(before);
  expect(error()).toContain('the backup failed (no space). Nothing was deleted.');
  expect(server.oldTagRemovals).toHaveLength(0);
});

const removalAnswers = (answer: () => Promise<Response>) => {
  const handle = fetch;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (url === '/api/old-tags/remove' ? answer() : handle(url, init)));
};

it('does not claim that nothing was deleted when the answer is lost', async () => {
  removalAnswers(async () => { throw new TypeError('connection lost'); });
  await removeOldTags();
  expect(error()).toContain('connection lost');
  expect(error()).not.toContain('Nothing was deleted');
  expect(error()).toContain('may have been removed');
});

it('says that nothing was deleted when the saved trades could not be converted', async () => {
  removalAnswers(async () => new Response(JSON.stringify({ error: 'saved trades could not be converted' }), { status: 503 }));
  await removeOldTags();
  expect(error()).toContain('Nothing was deleted');
});

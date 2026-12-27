import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeServer } from '../test/fakeServer';
import { makeBacktest } from '../test/backtests';
import { resetBacktestStore } from './backtestStore';
import { exportAllData, importAllData, type ExportFile, type ImportFile } from './importExport';
import { resetServerStore, retryUnsaved } from './serverStore';
import { useTags } from './tagStore';

let server: FakeServer;
const actions = [{ type: 'placed', time: 60, price: 100, size: 1, stop: 95 }];
const trade = { uid: 't1', backtestUid: 'b1', status: 'pending', symbol: 'GOLD_DUKA', entryPrice: 100, stopLoss: 95, direction: 'long', legs: [], actions, createdAt: new Date().toISOString() };
const createdAt = '2026-12-27T00:00:00.000Z';

function freshServer() {
  resetServerStore();
  resetBacktestStore();
  server = new FakeServer();
}
beforeEach(freshServer);
afterEach(() => vi.unstubAllGlobals());

const asFile = (data: unknown) => JSON.parse(JSON.stringify(data)) as ImportFile;
const names = () => server.all('tags').map(t => t.name).sort();

it('keeps the tag list and the tags of each trade through an export and an import', async () => {
  server.put('backtests/b1', { ...makeBacktest({ uid: 'b1' }), revision: 1 });
  server.put('trades/t1', trade);
  server.put('tags/a', { uid: 'a', side: 'entry', name: 'Supply', createdAt, revision: 1 });
  server.put('tags/unused', { uid: 'unused', side: 'exit', name: 'Target', createdAt, revision: 1 });
  server.put('tags/gone', { uid: 'gone', side: 'exit', name: 'Gone', createdAt, deletedAt: createdAt, revision: 2 });
  server.put('trade-tags/t1', { uid: 't1', backtestUid: 'b1', tags: [{ tag: 'a', by: 'hand', at: 60 }, { tag: 'gone', by: 'hand' }], removed: ['unused'], revision: 1 });
  const file: ExportFile = await exportAllData([]);
  expect(file.tags.map(t => t.uid).sort()).toEqual(['a', 'unused']);

  freshServer();   // into an empty data folder
  await importAllData(asFile(file), async () => {});
  expect(names()).toEqual(['Supply', 'Target']);
  const [record] = server.all('trade-tags');
  const [added] = server.all('trades');
  expect(record).toMatchObject({ uid: added.uid, tags: [{ tag: 'a', by: 'hand', at: 60 }], removed: ['unused'] });

  // Again, where the tags are there already: none is doubled.
  await importAllData(asFile(file), async () => {});
  expect(names()).toEqual(['Supply', 'Target']);
});

it('uses the tag of the same name that is there already', async () => {
  server.put('tags/mine', { uid: 'mine', side: 'entry', name: 'supply', createdAt, revision: 1 });
  await importAllData({ backtests: [makeBacktest({ uid: 'b1' })], trades: [trade as never], tags: [{ uid: 'a', side: 'entry', name: 'Supply', createdAt: new Date() }], tradeTags: [{ uid: 't1', tags: [{ tag: 'a', by: 'hand' }], removed: [] }] }, async () => {});
  expect(names()).toEqual(['supply']);
  expect(server.all('trade-tags')[0]).toMatchObject({ tags: [{ tag: 'mine' }] });
});

it('adds the rest of the file when saving the tags of a trade fails, and tries that again', async () => {
  let failures = 1;
  server.delay = (url, init) => {
    if (url.startsWith('/api/store/trade-tags/') && init?.method === 'PUT' && failures-- > 0) throw new TypeError('fetch failed');
    return undefined;
  };
  const box = { id: 'b', startTime: 60, endTime: 120 };
  await importAllData(asFile({
    backtests: [makeBacktest({ uid: 'b1' }), makeBacktest({ uid: 'b2' })],
    trades: [trade],
    drawings: [{ backtestUid: 'b1', boxes: [box] }],
    tags: [{ uid: 'a', side: 'entry', name: 'Supply', createdAt }],
    tradeTags: [{ uid: 't1', tags: [{ tag: 'a', by: 'hand' }], removed: [] }],
  }), async () => {});
  expect(server.all('backtests')).toHaveLength(2);
  expect(server.all('backtest-drawings')).toHaveLength(1);
  await retryUnsaved();
  expect(server.all('trade-tags')).toMatchObject([{ tags: [{ tag: 'a' }] }]);
});

it('does not bring the old tags back from an older export', async () => {
  const box = { id: 'b', startTime: 60, endTime: 120, zoneTags: ['pdl'], label: 'Prev Low' };
  await importAllData(asFile({
    backtests: [makeBacktest({ uid: 'b1' })],
    trades: [{ ...trade, metadata: { patternTags: ['bos'] }, tags: ['x'] }],
    drawings: [{ backtestUid: 'b1', boxes: [box, { ...box, id: 'typed', label: 'my level' }] }],
    tagDefinitions: [{ id: 'pdl', name: 'Prev Low', type: 'zone' }],
    tagCategories: [{ id: 'c', name: 'c', options: [] }],
  }), async () => {});
  expect(server.all('trades')[0]).not.toHaveProperty('metadata');
  expect(server.all('trades')[0]).not.toHaveProperty('tags');
  const [drawings] = server.all('backtest-drawings') as { boxes: Record<string, unknown>[] }[];
  expect(drawings.boxes.map(b => [b.id, b.zoneTags, b.label])).toEqual([['b', undefined, undefined], ['typed', undefined, 'my level']]);
  expect(server.all('tag-definitions')).toEqual([]);
  expect(server.all('tags')).toEqual([]);
});

it('keeps the tags the tagger gave a trade when the list is loaded before its imported tags are saved', async () => {
  const handle = fetch;
  let done = false;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const reply = await handle(url, init);
    // Once the backtest is saved, the tagger is first, and the page lists the tags before it saves its own.
    if (!done && url.startsWith('/api/store/backtests/') && init?.method === 'PUT') {
      done = true;
      const [added] = server.all('trades');
      server.put(`trade-tags/${added.uid}`, { uid: added.uid, tags: [{ tag: 'ai', by: 'ai' }], removed: [], aiOnly: true, revision: 1 });
      await useTags.getState().load();
    }
    return reply;
  });
  await importAllData(asFile({
    backtests: [makeBacktest({ uid: 'b1' })],
    trades: [trade],
    tags: [{ uid: 'a', side: 'entry', name: 'Supply', createdAt }],
    tradeTags: [{ uid: 't1', tags: [{ tag: 'a', by: 'hand' }], removed: [] }],
  }), async () => {});
  expect((server.all('trade-tags')[0].tags as { tag: string }[]).map(t => t.tag)).toEqual(['a', 'ai']);
});

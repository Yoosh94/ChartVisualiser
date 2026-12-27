// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BacktestDeleted, InvalidSave, createBacktests } from './backtests.mjs';
import { createDocIndex } from './docIndex.mjs';
import { createDocStore, safeName } from './docStore.mjs';
import { createTags } from './tags.mjs';
import { tagNameProblem, withTagChange } from './tagRules.mjs';
import { TRADE_FORMAT } from './tradeResults.mjs';

let root;
const fileOf = (collection, key) => path.join(root, collection, `${safeName(key)}.json`);
const readJson = async (collection, key) => JSON.parse(await fs.readFile(fileOf(collection, key), 'utf8').catch(() => 'null'));

function start() {
  const store = createDocStore();
  const trades = createDocIndex(path.join(root, 'trades'));
  return {
    backtests: createBacktests({ dir: path.join(root, 'backtests'), fileOf, store, trades, log: { error() {} } }),
    tags: createTags({ fileOf, store }),
  };
}
const trade = (uid, over = {}) => ({ uid, backtestUid: 'b1', status: 'active', ...over });
const save = (server, revision, tradeChanges = [], over = {}) =>
  server.backtests.save('b1', { uid: 'b1', revision, replayTime: 60, tradeChanges, tradeFormat: TRADE_FORMAT, ...over });
const tagged = (uid, over = {}) => ({ uid, tags: [{ tag: 'a', by: 'hand' }], removed: [], ...over });
const tag = (uid, name, over = {}) => ({ uid, side: 'entry', name, createdAt: '2026-12-27T00:00:00.000Z', ...over });

beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'tags-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

describe('the tag list', () => {
  it('creates, renames and deletes a tag, and keeps a deleted one deleted', async () => {
    const { tags } = start();
    expect((await tags.save('a', tag('a', '  Supply   zone '))).doc).toMatchObject({ name: 'Supply zone', revision: 1 });
    expect((await tags.save('a', tag('a', 'Demand', { revision: 1 }))).doc.revision).toBe(2);
    expect((await tags.save('a', tag('a', 'Stale', { revision: 1 }))).refused).toBe(true);
    await tags.save('a', tag('a', 'Demand', { revision: 2, deletedAt: '2026-12-27T01:00:00.000Z' }));
    expect((await tags.save('a', tag('a', 'Back', { revision: 3 }))).refused).toBe(true);
    expect(await readJson('tags', 'a')).toMatchObject({ name: 'Demand', deletedAt: '2026-12-27T01:00:00.000Z' });
  });

  it('refuses a second live tag of one side with the same name', async () => {
    const { tags } = start();
    const both = await Promise.allSettled([tags.save('a', tag('a', 'Breakout')), tags.save('b', tag('b', 'breakout'))]);
    expect(both.map(r => r.status)).toEqual(['fulfilled', 'rejected']);
    await tags.save('c', tag('c', 'Breakout', { side: 'exit' }));
    await expect(tags.save('d', tag('d', ' '))).rejects.toThrow(InvalidSave);
    expect((await tags.list()).map(t => t.uid).sort()).toEqual(['a', 'c']);
  });

  it('says what is wrong with a name', () => {
    const list = [tag('a', 'Breakout')];
    expect(tagNameProblem(list, 'entry', 'BREAKOUT')).toContain('already');
    expect(tagNameProblem(list, 'entry', 'breakout', 'a')).toBeNull();
    expect(tagNameProblem(list, 'exit', 'Breakout')).toBeNull();
  });

  it('keeps a removal by hand until the tag is added by hand again', () => {
    const record = { uid: 't', tags: [{ tag: 'a', by: 'ai', at: 60 }], removed: [] };
    const without = withTagChange(record, { remove: 'a' });
    expect(without).toMatchObject({ tags: [], removed: ['a'] });
    expect(withTagChange(without, { add: { tag: 'a' } })).toMatchObject({ tags: [{ tag: 'a', by: 'hand' }], removed: [] });
  });
});

describe('the tags of a trade', () => {
  it('are saved apart from it, under its uid, from the revision before', async () => {
    const server = start();
    await save(server, undefined, [trade('t1')]);
    expect((await server.backtests.saveTradeTags('t1', tagged('t1'))).doc).toMatchObject({ backtestUid: 'b1', revision: 1 });
    expect((await server.backtests.saveTradeTags('t1', tagged('t1'))).refused).toBe(true);
    expect(await readJson('trades', 't1')).not.toHaveProperty('tags');
    expect(await readJson('trade-tags', 't1')).toMatchObject({ tags: [{ tag: 'a', by: 'hand' }] });
  });

  it('are refused for a trade that was never saved, or in a shape they cannot have', async () => {
    const server = start();
    await save(server, undefined, [trade('t1')]);
    await expect(server.backtests.saveTradeTags('none', tagged('none'))).rejects.toThrow(InvalidSave);
    await expect(server.backtests.saveTradeTags('t1', tagged('t1', { tags: [{ tag: 1 }] }))).rejects.toThrow(InvalidSave);
  });

  it('go when the trade is deleted, and no later ones are taken', async () => {
    const server = start();
    await save(server, undefined, [trade('t1'), trade('t2')]);
    await server.backtests.saveTradeTags('t1', tagged('t1'));
    await server.backtests.saveTradeTags('t2', tagged('t2'));
    await save(server, 1, [trade('t1', { deletedAt: '2026-12-27T00:00:00.000Z' })]);
    expect(await readJson('trade-tags', 't1')).toBeNull();
    expect(await readJson('trade-tags', 't2')).not.toBeNull();
    await expect(server.backtests.saveTradeTags('t1', tagged('t1'))).rejects.toThrow(BacktestDeleted);
    expect(await readJson('trade-tags', 't1')).toBeNull();
  });

  it('go when the backtest is deleted, and no later ones are taken', async () => {
    const server = start();
    await save(server, undefined, [trade('t1')]);
    await server.backtests.saveTradeTags('t1', tagged('t1'));
    await save(server, 1, [], { deletedAt: '2026-12-27T00:00:00.000Z' });
    expect(await readJson('trade-tags', 't1')).toBeNull();
    await expect(server.backtests.saveTradeTags('t1', tagged('t1'))).rejects.toThrow(BacktestDeleted);
  });
});

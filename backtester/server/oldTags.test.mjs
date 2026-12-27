// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBacktests } from './backtests.mjs';
import { createBackups, createGate } from './backup.mjs';
import { createDocIndex } from './docIndex.mjs';
import { createDocStore, safeName } from './docStore.mjs';
import { createOldTags } from './oldTags.mjs';
import { isTagLabel, withoutDrawingTags } from './tagRules.mjs';
import { TRADE_FORMAT } from './tradeResults.mjs';

let root;
let dataDir;
let backupDir;
const fileOf = (collection, key) => path.join(dataDir, collection, `${safeName(key)}.json`);
const readJson = async (dir, collection, key) =>
  JSON.parse(await fs.readFile(path.join(dir, collection, `${key}.json`), 'utf8').catch(() => 'null'));
const saved = (collection, key) => readJson(dataDir, collection, key);
const write = async (collection, key, doc) => {
  await fs.mkdir(path.dirname(fileOf(collection, key)), { recursive: true });
  await fs.writeFile(fileOf(collection, key), JSON.stringify(doc));
};

/** A server started on the data folder. */
function start() {
  const store = createDocStore();
  const gate = createGate();
  const trades = createDocIndex(path.join(dataDir, 'trades'));
  const backup = createBackups({ dataDir, backupDir, quietly: gate.quietly, log: { log() {}, error() {} } });
  let oldTags = null;
  const backtests = createBacktests({
    dir: path.join(dataDir, 'backtests'), fileOf, store, trades, clean: (t) => oldTags.trade(t), log: { error() {} },
  });
  oldTags = createOldTags({
    fileOf, store, trades, backup, settle: () => backtests.settle(), write: (run) => gate.write(run), log: { log() {} },
  });
  return { oldTags, backtests, trades };
}

const trade = { uid: 't1', backtestUid: 'b1', status: 'closed', entryPrice: 100, comment: 'note', playbookUid: 'p', metadata: { patternTags: ['bos'] }, tags: ['x'] };
const box = (over) => ({ id: 'box', startTime: 1, fillColor: '#fff', ...over });

async function seed() {
  await write('trades', 't1', trade);
  await write('backtests', 'b1', { uid: 'b1', revision: 4, tradeChanges: [trade] });
  await write('backtest-drawings', 'b1', { revision: 2, lines: [], boxes: [
    box({ id: 'made', zoneTags: ['pdl', 'london-session'], label: 'Prev Low' }),
    box({ id: 'typed', zoneTags: ['pdl'], label: 'my level' }),
    box({ id: 'browser', zoneTags: ['mine'], label: 'Only The Browser Knows' }),
  ] });
  await write('tag-definitions', 'pdl', { id: 'pdl', name: 'Prev Low', type: 'zone' });
  await write('tags', 'new', { uid: 'new', side: 'entry', name: 'Kept', revision: 1 });
  await write('trade-tags', 't1', { uid: 't1', tags: [{ tag: 'new', by: 'hand' }], removed: [], revision: 1 });
}
const NAMES = { mine: ['Only The Browser Knows'] };

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'oldtags-'));
  dataDir = path.join(root, 'data');
  backupDir = path.join(root, 'data-backups');
  await seed();
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

it('removes every old tag after a backup that holds them, and leaves the shared list', async () => {
  const before = await saved('tags', 'new');
  const { oldTags, trades } = start();
  const result = await oldTags.remove(NAMES);
  expect(result.removed).toBe(true);

  const { metadata, tags, ...kept } = trade;
  expect(await saved('trades', 't1')).toEqual(kept);
  expect(trades.list()).toEqual([kept]);
  expect((await saved('backtests', 'b1'))).toEqual({ uid: 'b1', revision: 4, tradeChanges: [kept] });
  expect((await saved('backtest-drawings', 'b1')).boxes).toEqual([box({ id: 'made' }), box({ id: 'typed', label: 'my level' }), box({ id: 'browser' })]);
  expect(await saved('tag-definitions', 'pdl')).toBeNull();
  expect(await saved('tags', 'new')).toEqual(before);
  expect((await saved('trade-tags', 't1')).tags).toEqual([{ tag: 'new', by: 'hand' }]);

  expect(await readJson(result.folder, 'trades', 't1')).toEqual(trade);
  expect((await readJson(result.folder, 'backtest-drawings', 'b1')).boxes[0]).toMatchObject({ zoneTags: ['pdl', 'london-session'], label: 'Prev Low' });
  expect(await readJson(result.folder, 'tag-definitions', 'pdl')).toMatchObject({ name: 'Prev Low' });
});

it('removes nothing when the backup fails', async () => {
  await fs.writeFile(backupDir, 'a file where the folder should be');
  const { oldTags } = start();
  await expect(oldTags.remove(NAMES)).rejects.toMatchObject({ started: false });
  expect(await saved('trades', 't1')).toEqual(trade);
  expect((await saved('backtest-drawings', 'b1')).boxes[0]).toHaveProperty('zoneTags');
  expect(await saved('tag-definitions', 'pdl')).not.toBeNull();
  expect(await saved('old-tags', 'removed')).toBeNull();
  expect(oldTags.trade(trade)).toBe(trade);
});

it('keeps them gone after a restart, also when an older page saves them again', async () => {
  await start().oldTags.remove(NAMES);
  const { oldTags, backtests } = start();
  expect(oldTags.isRemoved).toBe(true);
  await backtests.save('b1', { uid: 'b1', revision: 4, tradeChanges: [{ ...trade, comment: 'later' }], tradeFormat: TRADE_FORMAT });
  expect(await saved('trades', 't1')).toMatchObject({ comment: 'later' });
  expect(await saved('trades', 't1')).not.toHaveProperty('metadata');
  expect((await saved('backtests', 'b1')).tradeChanges[0]).not.toHaveProperty('metadata');
  expect(oldTags.drawings({ boxes: [box({ zoneTags: ['pdl'], label: 'Prev Low' })] }).boxes).toEqual([box()]);
});

it('backs up once, and not at all when there is nothing to remove', async () => {
  const { oldTags } = start();
  await Promise.all([oldTags.remove(NAMES), oldTags.remove(NAMES)]);
  expect(await oldTags.remove()).toEqual({ removed: false });
  expect((await fs.readdir(backupDir)).length).toBe(1);
});

it('keeps a label that was not made from the tags', () => {
  const names = { a: ['Alpha'], b: ['B, with a comma'] };
  expect(isTagLabel('Alpha, B, with a comma', ['a', 'am-session', 'b'], names)).toBe(true);
  expect(isTagLabel('a', ['a'], names)).toBe(true);
  expect(isTagLabel('Alpha and more', ['a'], names)).toBe(false);
  expect(isTagLabel('Alpha', ['a', 'b'], names)).toBe(false);
  expect(isTagLabel('mine', [], names)).toBe(false);
  expect(withoutDrawingTags({ boxes: [box({ label: 'typed' })] })).toEqual({ boxes: [box({ label: 'typed' })] });
});

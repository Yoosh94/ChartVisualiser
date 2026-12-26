// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { InvalidSave, createBacktests } from './backtests.mjs';
import { createDocIndex } from './docIndex.mjs';
import { createDocStore, safeName } from './docStore.mjs';

let root;
const fileOf = (collection, key) => path.join(root, collection, `${safeName(key)}.json`);
const readJson = async (collection, key) => JSON.parse(await fs.readFile(fileOf(collection, key), 'utf8').catch(() => 'null'));
const quiet = { error() {} };

/** A server started on the folder. `fail` makes writing a file fail, as a stop at that moment would. */
function start(fail = () => false) {
  const store = createDocStore();
  const failing = { ...store, put: (file, ...rest) => fail(file) ? Promise.reject(new Error('stopped')) : store.put(file, ...rest) };
  const trades = createDocIndex(path.join(root, 'trades'));
  return createBacktests({ dir: path.join(root, 'backtests'), fileOf, store: failing, trades, log: quiet });
}
const trade = (uid, over = {}) => ({ uid, backtestUid: 'b1', status: 'active', ...over });
const save = (server, revision, replayTime, tradeChanges = [], over = {}) =>
  server.save('b1', { uid: 'b1', revision, replayTime, tradeChanges, ...over });
const summary = async (server) => {
  const { backtest, trades } = await server.load('b1');
  return [backtest.replayTime, trades.map(t => `${t.uid} ${t.status}`).sort()];
};

beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'backtests-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

it('saves the replay time and the trades together, and gives them back together', async () => {
  const server = start();
  await save(server, undefined, 60, [trade('t1')]);
  const saved = await save(server, 1, 120, [trade('t1', { status: 'closed' }), trade('t2')]);
  expect(saved.doc.revision).toBe(2);
  expect(await summary(server)).toEqual([120, ['t1 closed', 't2 active']]);
  expect(await readJson('trades', 't1')).toMatchObject({ status: 'closed' });
  expect(await server.load('none')).toBeNull();
});

it('gives back the drawings of that backtest only, and none when it never had any', async () => {
  const server = start();
  await save(server, undefined, 60);
  expect((await server.load('b1')).drawings).toBeNull();
  await fs.mkdir(path.join(root, 'backtest-drawings'));
  await fs.writeFile(fileOf('backtest-drawings', 'b2'), '{"lines":[]}');
  expect((await server.load('b1')).drawings).toBeNull();
  await fs.writeFile(fileOf('backtest-drawings', 'b1'), '{"lines":[{"id":"l"}],"revision":3}');
  expect((await server.load('b1')).drawings).toEqual({ lines: [{ id: 'l' }], revision: 3 });
});

it('refuses the replay time and the trades of a save from an older copy', async () => {
  const server = start();
  await save(server, undefined, 60, [trade('t1')]);
  await save(server, 1, 120);
  expect(await save(server, 1, 90, [trade('t1', { status: 'closed' })])).toMatchObject({ refused: true });
  expect(await summary(server)).toEqual([120, ['t1 active']]);
});

it.each([['fill', 'pending', 'active'], ['stop hit', 'active', 'closed']])('has both from one minute when the server stops while saving: %s', async (_, before, after) => {
  for (const stopAt of ['backtests', 'trades']) {
    await fs.rm(root, { recursive: true, force: true });
    await save(start(), undefined, 60, [trade('t1', { status: before })]);
    let saved = false;   // the backtest's own file, which is written before the trades
    const stops = (file) => {
      if (stopAt === 'trades' && !saved) saved = file.includes(`${path.sep}backtests${path.sep}`);
      return saved || stopAt === 'backtests' ? file.includes(`${path.sep}${stopAt}${path.sep}`) : false;
    };
    await save(start(stops), 1, 120, [trade('t1', { status: after })]).catch(() => {});
    const expected = stopAt === 'backtests' ? [60, [`t1 ${before}`]] : [120, [`t1 ${after}`]];
    const restarted = start();
    await restarted.recover();
    expect(await readJson('trades', 't1')).toMatchObject({ status: expected[1][0].slice(3) });
    expect(await summary(restarted)).toEqual(expected);
  }
});

it('does not lose trades that were still to be copied when the next save comes', async () => {
  let broken = true;
  const server = start(file => broken && file.endsWith('t1.json'));
  await save(server, undefined, 60, [trade('t1')]);
  await expect(save(server, 1, 120, [trade('t2')])).rejects.toThrow('stopped');
  broken = false;
  expect(await summary(server)).toEqual([60, ['t1 active']]);
  await save(server, 1, 120, [trade('t2')]);
  expect(await summary(server)).toEqual([120, ['t1 active', 't2 active']]);
});

it('keeps the marker of a deleted trade, and removes its screenshots', async () => {
  const server = start();
  await save(server, undefined, 60, [trade('t1')]);
  await fs.mkdir(path.join(root, 'trade-screenshots'));
  await fs.writeFile(fileOf('trade-screenshots', 't1'), '{}');
  await save(server, 1, 60, [trade('t1', { deletedAt: 'now' })]);
  expect(await summary(server)).toEqual([60, []]);
  expect(await readJson('trades', 't1')).toMatchObject({ deletedAt: 'now' });
  expect(await readJson('trade-screenshots', 't1')).toBeNull();
});

it("takes no trade of another backtest", async () => {
  await expect(save(start(), undefined, 60, [trade('t1', { backtestUid: 'b2' })])).rejects.toThrow(InvalidSave);
  expect(await readJson('backtests', 'b1')).toBeNull();
});

it('never gives a replay time and trades from different saves', async () => {
  const server = start();
  await save(server, undefined, 0, [trade('t1', { status: 0 })]);
  const saving = (async () => { for (let i = 1; i <= 20; i++) await save(server, i, i, [trade('t1', { status: i })]); })();
  for (let i = 0; i < 20; i++) {
    const { backtest, trades } = await server.load('b1');
    expect(trades[0].status).toBe(backtest.replayTime);
  }
  await saving;
});

it("takes a page's last save although the answer to the one before never came, and no other", async () => {
  const server = start();
  await save(server, undefined, 60);
  await save(server, 1, 120, [], { saveId: 'p-1' });
  expect(await save(server, 1, 180, [], { saveId: 'q-2', after: ['q-1'] })).toMatchObject({ refused: true });
  const last = await save(server, 1, 180, [], { saveId: 'p-2', after: ['p-1'] });
  expect(last.doc).toMatchObject({ revision: 3, replayTime: 180 });
  expect(last.doc.after).toBeUndefined();
  expect(await save(server, 1, 120, [], { saveId: 'p-1' })).toMatchObject({ refused: true });
});

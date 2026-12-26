// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BacktestDeleted, InvalidSave, createBacktests } from './backtests.mjs';
import { createDocIndex } from './docIndex.mjs';
import { createDocStore, safeName } from './docStore.mjs';
import { TRADE_FORMAT } from './tradeResults.mjs';

let root;
const fileOf = (collection, key) => path.join(root, collection, `${safeName(key)}.json`);
const readJson = async (collection, key) => JSON.parse(await fs.readFile(fileOf(collection, key), 'utf8').catch(() => 'null'));
const quiet = { error() {} };

/** A server started on the folder. `fail` makes writing or removing a file fail, as a stop at that moment would. */
function start(fail = () => false, underWay = []) {
  const store = createDocStore();
  const unless = (run) => (file, ...rest) => {
    const done = fail(file) ? Promise.reject(new Error('stopped')) : run(file, ...rest);
    underWay.push(done);
    return done;
  };
  const failing = { ...store, put: unless(store.put), remove: unless(store.remove) };
  const trades = createDocIndex(path.join(root, 'trades'));
  return createBacktests({ dir: path.join(root, 'backtests'), fileOf, store: failing, trades, log: quiet });
}
const trade = (uid, over = {}) => ({ uid, backtestUid: 'b1', status: 'active', ...over });
const save = (server, revision, replayTime, tradeChanges = [], over = {}) =>
  server.save('b1', { uid: 'b1', revision, replayTime, tradeChanges, tradeFormat: TRADE_FORMAT, ...over });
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

it('refuses screenshots that arrive after their trade was deleted', async () => {
  const server = start();
  await save(server, undefined, 60, [trade('t1')]);
  await save(server, 1, 120, [trade('t1', { deletedAt: '2026-12-26T00:00:00.000Z' })]);
  await expect(server.saveScreenshots('t1', { chart1m: 'late', backtestUid: 'b1' })).rejects.toThrow(BacktestDeleted);
  expect(await readJson('trade-screenshots', 't1')).toBeNull();
});

it('refuses screenshots that wait behind the delete of their trade', async () => {
  const server = start();
  await save(server, undefined, 60, [trade('t1')]);
  const [, shots] = await Promise.allSettled([
    save(server, 1, 120, [trade('t1', { deletedAt: '2026-12-26T00:00:00.000Z' })]),
    server.saveScreenshots('t1', { chart1m: 'late', backtestUid: 'b1' }),
  ]);
  expect(shots.reason).toBeInstanceOf(BacktestDeleted);
  expect(await readJson('trade-screenshots', 't1')).toBeNull();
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

describe('deleting', () => {
  const DELETED = '2026-12-26T00:00:00.000Z';
  const write = async (collection, key, doc) => {
    await fs.mkdir(path.join(root, collection), { recursive: true });
    await fs.writeFile(fileOf(collection, key), JSON.stringify(doc));
  };
  /** Every file under the data folder, by path. */
  const files = async () => Object.fromEntries(await Promise.all((await fs.readdir(root, { recursive: true, withFileTypes: true }))
    .filter(e => e.isFile()).map(async e => {
      const file = path.join(e.parentPath, e.name);
      return [path.relative(root, file).replaceAll('\\', '/'), (await fs.readFile(file)).toString('base64')];
    })));
  /** b1, to be deleted, next to b2 and what belongs to neither. */
  async function twoBacktests() {
    const server = start();
    await save(server, undefined, 60, [trade('t1'), trade('t2'), trade('gone', { deletedAt: 'before' })]);
    await server.save('b2', { uid: 'b2', replayTime: 60, tradeFormat: TRADE_FORMAT, tradeChanges: [trade('u1', { backtestUid: 'b2' }), trade('u2', { backtestUid: 'b2' })] });
    for (const uid of ['b1', 'b2']) await server.saveDrawings(uid, { lines: [{ id: uid }] });
    for (const uid of ['t1', 't2', 'u1']) await server.saveScreenshots(uid, { chart1m: uid, backtestUid: uid[0] === 't' ? 'b1' : 'b2' });
    // Their trades never arrived.
    await server.saveScreenshots('late1', { chart1m: 'x', backtestUid: 'b1' });
    await server.saveScreenshots('late2', { chart1m: 'x', backtestUid: 'b2' });
    await write('trade-screenshots', 'older', { chart1m: 'x' });
    await write('playbooks', 'pb1', { uid: 'pb1' });
    await write('emas', 'GOLD_DUKA', { emas: [] });
    await write('trades', 'loose', { uid: 'loose' });
    return server;
  }
  const mine = ['backtests/b1.json', 'trades/t1.json', 'trades/t2.json', 'trades/gone.json', 'trade-screenshots/t1.json',
    'trade-screenshots/t2.json', 'trade-screenshots/late1.json', 'backtest-drawings/b1.json'];
  const others = (all) => Object.fromEntries(Object.entries(all).filter(([name]) => !mine.includes(name)));
  const remove = (server) => save(server, 1, 60, [], { deletedAt: DELETED });
  async function expectGone(before) {
    const after = await files();
    expect(Object.keys(after).filter(name => mine.includes(name)).sort()).toEqual(['backtests/b1.json', 'trades/gone.json', 'trades/t1.json', 'trades/t2.json']);
    expect(await readJson('backtests', 'b1')).toMatchObject({ deletedAt: DELETED });
    for (const uid of ['t1', 't2']) expect(await readJson('trades', uid)).toMatchObject({ uid, deletedAt: DELETED, updatedAt: DELETED });
    expect(after['trades/gone.json']).toBe(before['trades/gone.json']);
    expect(others(after)).toEqual(others(before));
  }

  it('removes its trades, screenshots and drawings, and leaves every other file as it was, byte for byte', async () => {
    const server = await twoBacktests();
    const before = await files();
    expect(Object.keys(others(before))).toHaveLength(10);
    await remove(server);
    await expectGone(before);
    expect(await server.load('b1')).toBeNull();
    expect((await server.load('b2')).trades).toHaveLength(2);
  });

  it('is finished at the next start, wherever the server stopped', async () => {
    await twoBacktests();
    const before = await files();
    const prepared = `${root}-prepared`;
    await fs.cp(root, prepared, { recursive: true });
    let stops = 0;   // how often it stopped after the delete was saved
    for (let stopAt = 1, stopped = true; stopped; stopAt++) {
      await fs.rm(root, { recursive: true, force: true });
      await fs.cp(prepared, root, { recursive: true });
      let step = 0;
      const underWay = [];
      await remove(start(() => ++step >= stopAt, underWay)).catch(() => {});
      await Promise.allSettled(underWay);   // a stopped server writes no more
      stopped = step >= stopAt;
      const isDeleted = (await readJson('backtests', 'b1')).deletedAt !== undefined;
      expect(isDeleted || stops === 0).toBe(true);
      await start().recover();
      if (!isDeleted) {
        expect(await files()).toEqual(before);
        continue;
      }
      if (stopped) stops++;
      await expectGone(before);
    }
    expect(stops).toBe(6);   // two trades, three screenshots and the drawings
    await fs.rm(prepared, { recursive: true });
  }, 30_000);

  it('a delete that cannot be finished holds nothing else up, and is tried again', async () => {
    await twoBacktests();
    const before = await files();
    let locked = true;
    const isLocked = (file) => locked && file.endsWith('t1.json') && file.includes('trade-screenshots');
    await remove(start(isLocked));
    const server = start(isLocked);
    expect((await server.save('b2', { uid: 'b2', revision: 1, replayTime: 120 })).doc.replayTime).toBe(120);
    expect(await server.load('b1')).toBeNull();
    await server.settle();   // as the list of trades does: they are all marked, so it can be given
    locked = false;
    await server.settle();
    await expectGone({ ...before, 'backtests/b2.json': (await files())['backtests/b2.json'] });
  });

  it('gives no list of trades while one of a deleted backtest is not marked', async () => {
    await twoBacktests();
    let locked = false;
    const isLocked = (file) => locked && file.endsWith('t1.json') && file.includes(`${path.sep}trades${path.sep}`);
    const server = start(isLocked);
    await server.recover();
    locked = true;
    await remove(server);
    await expect(server.settle()).rejects.toThrow('stopped');
    await expect(start(isLocked).settle()).rejects.toThrow('stopped');
  });

  it('is refused when another window drew in the backtest meanwhile', async () => {
    const server = await twoBacktests();
    const before = await files();
    const removeAt = (drawingsRevision) => save(server, 1, 60, [], { deletedAt: DELETED, drawingsRevision });
    for (const revision of [0, 2]) expect(await removeAt(revision)).toMatchObject({ refused: true, current: { uid: 'b1', revision: 1 } });
    expect(await files()).toEqual(before);
    expect((await removeAt(1)).doc).not.toHaveProperty('drawingsRevision');
    await expectGone(before);
  });

  it('works for a backtest that never had drawings', async () => {
    const server = start();
    await save(server, undefined, 60);
    expect((await save(server, 1, 60, [], { deletedAt: DELETED, drawingsRevision: 0 })).doc.deletedAt).toBe(DELETED);
  });

  it('refuses everything saved to it afterwards, whatever revision it carries, also after a restart', async () => {
    const first = await twoBacktests();
    await remove(first);
    const before = await files();
    for (const server of [first, start()]) {
      for (const revision of [undefined, 1, 2]) {
        await expect(save(server, revision, 120, [trade('t1')], { after: ['x'] })).rejects.toThrow(BacktestDeleted);
        await expect(server.saveDrawings('b1', { lines: [], revision })).rejects.toThrow(BacktestDeleted);
      }
      await expect(save(server, 2, 60, [], { deletedAt: 'again' })).rejects.toThrow(BacktestDeleted);
      await expect(server.saveScreenshots('t1', { chart1m: 'x' })).rejects.toThrow(BacktestDeleted);
      await expect(server.saveScreenshots('new', { chart1m: 'x', backtestUid: 'b1' })).rejects.toThrow(BacktestDeleted);
    }
    expect(await files()).toEqual(before);
  });

  it('leaves nothing behind when saves arrive at the same moment', async () => {
    const server = await twoBacktests();
    const before = await files();
    const saves = ['t1', 't2', 'late1'].flatMap(uid => [server.saveScreenshots(uid, { chart1m: 'new', backtestUid: 'b1' })]);
    await Promise.allSettled([server.saveDrawings('b1', { lines: [], revision: 1 }), remove(server), ...saves,
      server.saveDrawings('b1', { lines: [], revision: 2 }), save(server, 2, 90, [trade('t3')])]);
    await expectGone(before);
  });

  it('is refused when another window changed the backtest meanwhile', async () => {
    const server = await twoBacktests();
    await save(server, 1, 120);
    const before = await files();
    expect(await remove(server)).toMatchObject({ refused: true });
    expect(await files()).toEqual(before);
  });
});

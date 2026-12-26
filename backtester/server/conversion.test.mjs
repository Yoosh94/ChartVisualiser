// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBacktests } from './backtests.mjs';
import { createBackups } from './backup.mjs';
import { createConversion } from './conversion.mjs';
import { createDocIndex } from './docIndex.mjs';
import { createDocStore, safeName } from './docStore.mjs';

let root;
let dataDir;
let backupDir;
const quiet = { log() {}, error() {} };
const fileOf = (collection, key) => path.join(dataDir, collection, `${safeName(key)}.json`);
const read = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const write = async (collection, key, doc) => {
  await fs.mkdir(path.join(dataDir, collection), { recursive: true });
  await fs.writeFile(fileOf(collection, key), JSON.stringify(doc));
};
const backups = () => fs.readdir(backupDir).catch(() => []);

/** A server started on the folder. `stopAfter` lets that many writes through, then fails as a stop would. */
function start(stopAfter = Infinity) {
  const real = createDocStore();
  let writes = 0;
  const store = { ...real, put: (...args) => (writes++ < stopAfter ? real.put(...args) : Promise.reject(new Error('stopped'))) };
  const trades = createDocIndex(path.join(dataDir, 'trades'));
  const backtests = createBacktests({ dir: path.join(dataDir, 'backtests'), fileOf, store: real, trades, log: quiet });
  const conversion = createConversion({
    fileOf, store, trades, backtests, backup: createBackups({ dataDir, backupDir, log: quiet }), write: (run) => run(), log: quiet,
  });
  return { conversion, backtests };
}

const leg = (type, price, size) => ({ type, time: 60, price, size });
const old = (uid, over = {}) => ({
  uid, backtestUid: 'b1', direction: 'long', entryTime: 60, entryPrice: 100, stopLoss: 90, initialStopLoss: 90, takeProfit: 130,
  initialSize: 1, currentSize: 0, weightedEntryPrice: 100, status: 'closed', comment: `note ${uid}`, playbookUid: 'pb1',
  metadata: { patternTags: ['bos'] }, hasScreenshots: true, legs: [leg('entry', 100, 1), leg('final_exit', 120, 1)],
  exitTime: 60, exitPrice: 120, pnl: 20, rMultiple: 2, ...over,
});
const before = [
  old('closed'),
  old('partly', { status: 'active', currentSize: 0.5, exitTime: undefined, exitPrice: undefined, legs: [leg('entry', 100, 1), leg('partial_exit', 110, 0.5)] }),
  old('added', { legs: [leg('entry', 100, 1), leg('partial_exit', 110, 0.5), leg('reentry', 105, 0.5), leg('final_exit', 120, 1)] }),
  old('open', { status: 'active', currentSize: 1, legs: [leg('entry', 100, 1)], exitTime: undefined, exitPrice: undefined }),
  old('waiting', { status: 'pending', currentSize: 1, legs: [], exitTime: undefined, exitPrice: undefined }),
  old('nofirststop', { initialStopLoss: undefined }),
];
const KEPT = ['entryPrice', 'exitPrice', 'stopLoss', 'takeProfit', 'comment', 'playbookUid', 'metadata', 'hasScreenshots', 'status', 'currentSize'];
const kept = (t) => ({ ...Object.fromEntries(KEPT.map((k) => [k, t[k]])), legs: t.legs.map((l) => [l.type, l.time, l.price, l.size]) });

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'convert-'));
  dataDir = path.join(root, 'data');
  backupDir = path.join(root, 'backups');
  for (const trade of before) await write('trades', trade.uid, trade);
  await write('trade-screenshots', 'closed', { chart1m: 'data:1' });
  // The last save still holds its trades, which a restart copies to their own files.
  await write('backtests', 'b1', { uid: 'b1', revision: 3, saveId: 's', tradeChanges: [before[0], before[3]] });
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

async function expectConverted() {
  for (const trade of before) {
    const now = await read(fileOf('trades', trade.uid));
    expect(kept(now), trade.uid).toEqual(kept(trade));
    expect(now.actions.filter((a) => a.type === 'placed'), trade.uid).toHaveLength(1);
  }
  const backtest = await read(fileOf('backtests', 'b1'));
  expect(backtest).toMatchObject({ revision: 3, saveId: 's' });
  expect(backtest.tradeChanges.every((t) => t.actions)).toBe(true);
  expect(await read(fileOf('trade-screenshots', 'closed'))).toEqual({ chart1m: 'data:1' });
}

it('converts every trade after a new backup of them, and nothing the next time', async () => {
  const { conversion } = start();
  await conversion.ensure();
  await expectConverted();
  expect((await read(fileOf('trades', 'added'))).pnl).toBe(22.5);
  expect(await conversion.error()).toBeNull();
  const [folder, ...more] = await backups();
  expect([folder.endsWith('before-converting-trades'), more]).toEqual([true, []]);
  expect(await read(path.join(backupDir, folder, 'trades', 'added.json'))).toEqual(JSON.parse(JSON.stringify(before[2])));

  const again = start();
  await again.conversion.ensure();
  await again.backtests.recover();
  await expectConverted();
  expect(await backups()).toHaveLength(1);
});

it('converts nothing when the backup folder cannot be written, says why, and tries again when asked', async () => {
  await fs.writeFile(backupDir, 'a file where the folder should be');
  const { conversion } = start();
  await expect(conversion.ensure()).rejects.toThrow();
  expect(await conversion.error()).toBeTruthy();
  expect(conversion.changedNothing).toBe(true);
  for (const trade of before) expect(await read(fileOf('trades', trade.uid))).toEqual(JSON.parse(JSON.stringify(trade)));

  await fs.rm(backupDir);
  await conversion.ensure();
  await expectConverted();
  expect(await conversion.error()).toBeNull();
});

it('makes one backup however often a failed conversion is tried again, and says trades may have changed', async () => {
  const { conversion } = start(3);
  await expect(conversion.ensure()).rejects.toThrow('stopped');
  await expect(conversion.ensure()).rejects.toThrow('stopped');
  expect(await backups()).toHaveLength(1);
  expect(conversion.changedNothing).toBe(false);
});

describe('a server stopped part way through converting', () => {
  it.each([0, 1, 3, 5])('converts every trade exactly once after %d writes and a restart', async (writes) => {
    await expect(start(writes).conversion.ensure()).rejects.toThrow('stopped');
    const restarted = start();
    await restarted.conversion.ensure();
    await restarted.backtests.recover();
    await expectConverted();
  });
});

it('refuses a trade saved by a page from before, leaving the saved one as it is', async () => {
  const { conversion, backtests } = start();
  await conversion.ensure();
  const saved = await read(fileOf('trades', 'open'));
  const outcome = await backtests.save('b1', { uid: 'b1', revision: 3, replayTime: 120, tradeChanges: [{ ...before[3], status: 'closed' }] });
  expect(outcome).toEqual({ refused: true, current: {} });
  expect(await read(fileOf('trades', 'open'))).toEqual(saved);
  expect((await read(fileOf('backtests', 'b1'))).revision).toBe(3);
});

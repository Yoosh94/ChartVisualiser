// Gives trades saved before they kept their actions a list of them (tradeResults.mjs), once, after a
// backup. Nothing is changed without one. A conversion that stops part way is finished later: a trade that
// has its list is left alone.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { convertTrade } from './tradeResults.mjs';
import { safeName } from './docStore.mjs';

const isOld = (trade) => Boolean(trade?.uid) && !trade.deletedAt && !trade.actions;

/**
 * @param {{
 *   fileOf: (collection: string, key: string) => string,
 *   store: ReturnType<typeof import('./docStore.mjs').createDocStore>,
 *   trades: ReturnType<typeof import('./docIndex.mjs').createDocIndex>,
 *   backtests: Pick<ReturnType<typeof import('./backtests.mjs').createBacktests>, 'recover'>,
 *   backup: { beforeRemoval: (reason: string) => Promise<string> },
 *   write: <T>(run: () => Promise<T>) => Promise<T>,
 *   log?: Pick<Console, 'log' | 'error'>,
 * }} options `write` keeps changes out of a backup under way
 */
export function createConversion({ fileOf, store, trades, backtests, backup, write, log = console }) {
  let running = null;
  let error = null;
  // One backup serves every attempt: no trade can be saved until one of them succeeds (index.mjs).
  let backedUp = null;
  let backupFailed = false;

  /** The backtests whose last save still holds trades to convert. A restart would copy those over. */
  async function oldBacktests() {
    const found = [];
    let names = [];
    try {
      names = await fsp.readdir(path.dirname(fileOf('backtests', '_')));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    for (const name of names.filter((n) => n.endsWith('.json'))) {
      const file = fileOf('backtests', name.slice(0, -'.json'.length));
      const backtest = await store.read(file, (doc) => doc);
      if (backtest?.tradeChanges?.some(isOld)) found.push({ file, backtest });
    }
    return found;
  }

  async function convert() {
    backupFailed = false;
    await write(() => backtests.recover());
    await trades.ensureLoaded();
    if (!trades.ok) throw new Error('the trades could not be read');
    const old = trades.list().filter(isOld);
    const saves = await oldBacktests();
    if (old.length === 0 && saves.length === 0) return;

    backedUp ??= await backup.beforeRemoval('before-converting-trades').catch((e) => {
      backupFailed = true;
      throw e;
    });
    await write(async () => {
      for (const { file, backtest } of saves) {
        await store.put(file, { ...backtest, tradeChanges: backtest.tradeChanges.map((t) => (isOld(t) ? convertTrade(t) : t)) });
      }
      for (const trade of old) {
        const saved = await store.put(fileOf('trades', trade.uid), convertTrade(trade));
        trades.set(safeName(trade.uid), saved.doc, saved.text);
      }
    });
    log.log(`Converted ${old.length} trades to lists of actions`);
  }

  return {
    /** Convert, unless done. Throws when it could not: then the trades are not to be used. Tries again
     *  when asked again. */
    ensure() {
      running ??= convert().then(
        () => { error = null; },
        (e) => {
          error = String(e?.message || e);
          log.error(`[conversion] failed: ${error}`);
          running = null;
          throw e;
        },
      );
      return running;
    },
    /** Whether the last attempt stopped before anything could be changed: its backup failed. */
    get changedNothing() { return backupFailed; },
    /** Why the trades are not converted, or null. Waits a moment for an attempt under way, but not so long
     *  that the server seems to be down. */
    async error(waitMs = 3000) {
      let timer;
      const late = new Promise((resolve) => { timer = setTimeout(resolve, waitMs); });
      await Promise.race([Promise.resolve(running).catch(() => {}), late]);
      clearTimeout(timer);
      return error;
    },
  };
}

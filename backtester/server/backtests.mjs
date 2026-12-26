// Saves of a backtest. One save holds the replay time and every trade it changed, and they are kept or
// lost together.
//
// The backtest's own file is written first, with the changed trades in `tradeChanges`. That single write
// is the save. The trades are then copied to their own files, where everything else reads them. If the
// server stops in between, the copying is finished when it starts again.
//
// Its drawings are a document of their own, backtest-drawings/<uid>, saved with a plain versioned save.

import fsp from 'node:fs/promises';
import { safeName } from './docStore.mjs';

const COPY_AT_ONCE = 16;

/** The save holds something it may not. */
export class InvalidSave extends Error {}

/**
 * @param {{
 *   dir: string,
 *   fileOf: (collection: string, key: string) => string,
 *   store: ReturnType<typeof import('./docStore.mjs').createDocStore>,
 *   trades: ReturnType<typeof import('./docIndex.mjs').createDocIndex>,
 *   log?: Pick<Console, 'error'>,
 * }} options `dir` is the folder the backtests are in; `trades` is the in-memory copy of all trades
 */
export function createBacktests({ dir, fileOf, store, trades, log = console }) {
  const uncopied = new Map();   // uid -> the saved backtest whose trades may not be in their own files yet
  let recovered = null;

  const fileOfBacktest = (uid) => fileOf('backtests', uid);

  /** Finish copying a backtest's changed trades. Only inside that backtest's turn, so that an older
   *  change never lands after a newer one. */
  async function copyTrades(uid) {
    const backtest = uncopied.get(uid);
    if (!backtest) return;
    const waiting = [...backtest.tradeChanges ?? []];
    const worker = async () => {
      for (let trade = waiting.shift(); trade; trade = waiting.shift()) {
        const saved = await store.put(fileOf('trades', trade.uid), trade);
        trades.set(safeName(trade.uid), saved.doc, saved.text);
        if (trade.deletedAt) await store.remove(fileOf('trade-screenshots', trade.uid));
      }
    };
    await Promise.all(Array.from({ length: COPY_AT_ONCE }, worker));
    uncopied.delete(uid);
  }

  /** Find the saves a stopped server may have left half copied. */
  function recover() {
    recovered ??= (async () => {
      let names;
      try {
        names = await fsp.readdir(dir);
      } catch (e) {
        if (e.code === 'ENOENT') return;   // no backtest saved yet
        throw e;
      }
      for (const name of names.filter((n) => n.endsWith('.json'))) {
        const uid = name.slice(0, -'.json'.length);
        await store.read(fileOfBacktest(uid), async (backtest) => {
          if (!backtest?.tradeChanges?.length) return;
          uncopied.set(uid, backtest);
          await copyTrades(uid);
        });
      }
    })().catch((e) => {
      recovered = null;   // try again on the next request
      throw e;
    });
    return recovered;
  }

  return {
    recover,

    /** Finish any copying left over, so that the trades agree with the backtests. */
    async settle() {
      await recover();
      for (const uid of [...uncopied.keys()]) await store.read(fileOfBacktest(uid), () => copyTrades(uid));
    },

    /** Save a backtest with the trades in its `tradeChanges`. Resolves as a versioned `store.put`. */
    async save(uid, body) {
      for (const trade of body?.tradeChanges ?? []) {
        if (!trade?.uid || trade.backtestUid !== uid) throw new InvalidSave('a trade does not belong to this backtest');
      }
      await recover();
      return store.put(fileOfBacktest(uid), body, {
        versioned: true,
        // This save replaces the last one's `tradeChanges`, so those must have been copied.
        before: () => copyTrades(uid),
        after: (backtest) => {
          uncopied.set(uid, backtest);
          // It is saved already, so a failure here is not a failed save. It is tried again on next use.
          return copyTrades(uid).catch((e) => log.error(`[backtests] copying trades failed: ${e?.message || e}`));
        },
      });
    },

    /** A backtest and its trades, as of the same save, and its drawings (null when it never had any). Null
     *  when there is no such backtest. */
    async load(uid) {
      await recover();
      await trades.ensureLoaded();
      if (!trades.ok) throw new Error('trades could not be read');
      return store.read(fileOfBacktest(uid), async (backtest) => {
        if (!backtest) return null;
        await copyTrades(uid);
        const drawings = await store.read(fileOf('backtest-drawings', uid), (doc) => doc);
        return { backtest, trades: trades.list().filter((t) => t.backtestUid === uid && !t.deletedAt), drawings };
      });
    },
  };
}

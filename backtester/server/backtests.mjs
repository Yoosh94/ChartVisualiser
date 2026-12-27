// Saves of a backtest. One save holds the replay time and every trade it changed, and they are kept or
// lost together.
//
// The backtest's own file is written first, with the changed trades in `tradeChanges`. That single write
// is the save. The trades are then copied to their own files, where everything else reads them. If the
// server stops in between, the copying is finished when it starts again.
//
// Its drawings are a document of their own, backtest-drawings/<uid>.
//
// Deleting works the same way. Saving the backtest with `deletedAt` is the delete; its trades,
// screenshots, tags and drawings go after that, or when the server starts again. The marked file stays, so that
// a page which still has the backtest open cannot save it, or anything in it, back.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { safeName } from './docStore.mjs';
import { TRADE_FORMAT } from './tradeResults.mjs';

const AT_ONCE = 16;
/** The records kept apart from a trade, under its uid. They go when it does. */
const OF_A_TRADE = ['trade-screenshots', 'trade-tags', 'tag-notes'];

const isTagList = (tags) => Array.isArray(tags) && tags.every((t) => typeof t?.tag === 'string'
  && (t.by === 'hand' || t.by === 'ai') && (t.at === undefined || Number.isFinite(t.at))
  && (t.from === undefined || (Array.isArray(t.from) && t.from.every((key) => typeof key === 'string'))));

/**
 * A save that knows of no tags yet, of a trade that only the tagger has tagged (an import does this): both
 * are kept, so that tagging does not get it refused.
 */
function withTheTaggers(current, body) {
  if (!current?.aiOnly || body.revision) return body;
  const has = new Set([...body.tags.map((t) => t.tag), ...body.removed]);
  return { ...body, revision: current.revision, tags: [...body.tags, ...current.tags.filter((t) => !has.has(t.tag))] };
}

/** The save holds something it may not. */
export class InvalidSave extends Error {}

/** The backtest that the save belongs to was deleted. `current` is what is left of it. */
export class BacktestDeleted extends Error {
  constructor(current) {
    super('the backtest was deleted');
    this.current = current;
  }
}

const refuseDeleted = (backtest) => { if (backtest?.deletedAt) throw new BacktestDeleted(backtest); };

/** The names of the documents in a folder, without `.json`. */
async function keysIn(dir) {
  try {
    return (await fsp.readdir(dir)).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -'.json'.length));
  } catch (e) {
    if (e.code === 'ENOENT') return [];   // nothing saved there yet
    throw e;
  }
}

/** Do something for each item, a few at a time. */
async function forEach(items, run) {
  const waiting = [...items];
  const worker = async () => {
    while (waiting.length > 0) await run(waiting.shift());
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}

/**
 * @param {{
 *   dir: string,
 *   fileOf: (collection: string, key: string) => string,
 *   store: ReturnType<typeof import('./docStore.mjs').createDocStore>,
 *   trades: ReturnType<typeof import('./docIndex.mjs').createDocIndex>,
 *   clean?: (trade: object) => object,
 *   log?: Pick<Console, 'error'>,
 * }} options `dir` is the folder the backtests are in; `trades` is the in-memory copy of all trades;
 *   `clean` takes off a trade what may no longer be saved (oldTags.mjs)
 */
export function createBacktests({ dir, fileOf, store, trades, clean = (trade) => trade, log = console }) {
  const unfinished = new Map();   // uid -> the saved backtest, while its trades or its delete may need finishing
  let recovered = null;

  const fileOfBacktest = (uid) => fileOf('backtests', uid);

  async function loadTrades() {
    await trades.ensureLoaded();
    if (!trades.ok) throw new Error('trades could not be read');
  }

  async function putTrade(trade) {
    const saved = await store.put(fileOf('trades', trade.uid), clean(trade));
    trades.set(safeName(trade.uid), saved.doc, saved.text);
  }

  /** Remove what belonged to a deleted backtest. Can be repeated from any point. */
  async function removeContents(uid, deletedAt) {
    await loadTrades();
    const backtestOf = new Map(trades.list().map((t) => [safeName(t.uid), t.backtestUid]));
    // Trades keep a marker too, like one deleted by itself.
    await forEach(trades.list().filter((t) => t.backtestUid === uid && !t.deletedAt),
      (trade) => putTrade({ ...trade, deletedAt, updatedAt: deletedAt }));
    for (const collection of OF_A_TRADE) {
      await forEach(await keysIn(path.dirname(fileOf(collection, '_'))), async (key) => {
        const file = fileOf(collection, key);
        // Screenshots can arrive although their trade never did. Those name the backtest themselves.
        const owner = backtestOf.has(key) ? backtestOf.get(key) : await store.read(file, (doc) => doc?.backtestUid);
        if (owner === uid) await store.remove(file);
      });
    }
    await store.remove(fileOf('backtest-drawings', uid));
  }

  /** Finish copying a backtest's changed trades, or its delete. Only inside that backtest's turn, so that
   *  an older change never lands after a newer one. */
  async function finish(uid) {
    const backtest = unfinished.get(uid);
    if (!backtest) return;
    if (backtest.deletedAt) {
      await removeContents(uid, backtest.deletedAt);
    } else {
      await forEach(backtest.tradeChanges ?? [], async (trade) => {
        await putTrade(trade);
        if (!trade.deletedAt) return;
        for (const collection of OF_A_TRADE) await store.remove(fileOf(collection, trade.uid));
      });
    }
    unfinished.delete(uid);
  }

  /** Find the saves and deletes a stopped server may have left half done. */
  function recover() {
    recovered ??= (async () => {
      for (const uid of await keysIn(dir)) {
        await store.read(fileOfBacktest(uid), async (backtest) => {
          if (!backtest?.deletedAt && !backtest?.tradeChanges?.length) return;
          unfinished.set(uid, backtest);
          // A file of a deleted backtest that cannot be removed now must not hold the others up.
          await finish(uid).catch((e) => {
            if (!backtest.deletedAt) throw e;
            log.error(`[backtests] finishing a delete failed: ${e?.message || e}`);
          });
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

    /** Finish anything left over, so that the trades agree with the backtests. */
    async settle() {
      await recover();
      for (const uid of [...unfinished.keys()]) {
        await store.read(fileOfBacktest(uid), () => finish(uid)).catch((e) => {
          // Once the trades of a deleted backtest are marked, a file that cannot be removed can wait.
          const isMarked = trades.ok && !trades.list().some((t) => t.backtestUid === uid && !t.deletedAt);
          if (!unfinished.get(uid)?.deletedAt || !isMarked) throw e;
          log.error(`[backtests] finishing a delete failed: ${e?.message || e}`);
        });
      }
    },

    /** Save a backtest with the trades in its `tradeChanges`, or delete it with `deletedAt`. A delete names
     *  the `drawingsRevision` it was made from (0 for none), and is refused if there are newer drawings.
     *  Resolves as a versioned `store.put`. Throws BacktestDeleted when it was deleted before. */
    async save(uid, body) {
      for (const trade of body?.tradeChanges ?? []) {
        if (!trade?.uid || trade.backtestUid !== uid) throw new InvalidSave('a trade does not belong to this backtest');
      }
      const { drawingsRevision, tradeFormat, ...backtest } = body;
      if (backtest.tradeChanges) backtest.tradeChanges = backtest.tradeChanges.map(clean);
      // A page opened before trades kept their actions would save one without them. It is told that its
      // copy is out of date, which it shows as a message to reload.
      if (backtest.tradeChanges?.length && tradeFormat !== TRADE_FORMAT) return { refused: true, current: {} };
      await recover();
      return store.put(fileOfBacktest(uid), backtest, {
        versioned: true,
        before: async (current) => {
          refuseDeleted(current);
          // Drawings are saved in the backtest's turn, so none can land between this check and the delete.
          if (backtest.deletedAt && drawingsRevision !== undefined
            && drawingsRevision !== await store.read(fileOf('backtest-drawings', uid), (doc) => doc?.revision ?? 0)) return false;
          await finish(uid);   // this save replaces the last one's `tradeChanges`, so those must have been copied
        },
        after: (saved) => {
          unfinished.set(uid, saved);
          // It is saved already, so a failure here is not a failed save. It is tried again on next use.
          return finish(uid).catch((e) => log.error(`[backtests] finishing a save failed: ${e?.message || e}`));
        },
      });
    },

    /** Save a backtest's drawings. In the backtest's turn, so that none can land after a delete. */
    saveDrawings(uid, body) {
      return store.read(fileOfBacktest(uid), (backtest) => {
        refuseDeleted(backtest);
        return store.put(fileOf('backtest-drawings', uid), body, { versioned: true });
      });
    },

    /** Save a trade's screenshots. They are drawn after the trade closes, so they can come after a delete. */
    async saveScreenshots(tradeUid, body) {
      await loadTrades();
      const find = () => trades.list().find((t) => t.uid === tradeUid);
      // A save still being tried can arrive after its trade was deleted.
      const save = () => {
        const now = find();   // again here, because the delete can have had its turn first
        if (now?.deletedAt) throw new BacktestDeleted(now);
        return store.put(fileOf('trade-screenshots', tradeUid), body);
      };
      const trade = find();
      const backtestUid = trade ? trade.backtestUid : body?.backtestUid;
      if (!backtestUid) return save();
      return store.read(fileOfBacktest(backtestUid), (backtest) => {
        refuseDeleted(backtest);
        return save();
      });
    },

    /** Save the tags of a trade, which must be saved and not deleted. Resolves as a versioned `store.put`. */
    async saveTradeTags(tradeUid, body) {
      if (body?.uid !== tradeUid || !isTagList(body.tags) || !Array.isArray(body.removed)) {
        throw new InvalidSave('not the tags of a trade');
      }
      await recover();
      await loadTrades();
      const find = () => trades.list().find((t) => t.uid === tradeUid);
      const save = () => {
        const trade = find();   // again here, because a delete can have had its turn first
        if (!trade) throw new InvalidSave('there is no such trade');
        if (trade.deletedAt) throw new BacktestDeleted(trade);
        const record = { ...body, backtestUid: trade.backtestUid };
        delete record.aiOnly;
        return store.put(fileOf('trade-tags', tradeUid), record, { versioned: true, rebase: withTheTaggers });
      };
      const backtestUid = find()?.backtestUid;
      if (!backtestUid) return save();
      return store.read(fileOfBacktest(backtestUid), async (backtest) => {
        refuseDeleted(backtest);
        await finish(backtestUid);
        return save();
      });
    },

    /** Use a trade as it is saved now, while no save or delete of its backtest is under way. Resolves to
     *  null, without using it, when it is gone. */
    async withTrade(tradeUid, use) {
      await recover();
      await loadTrades();
      const find = () => trades.list().find((t) => t.uid === tradeUid);
      const run = () => {
        const trade = find();
        return trade && !trade.deletedAt ? use(trade) : null;
      };
      const backtestUid = find()?.backtestUid;
      if (!backtestUid) return run();
      return store.read(fileOfBacktest(backtestUid), async (backtest) => {
        if (backtest?.deletedAt) return null;
        await finish(backtestUid);
        return run();
      });
    },

    /** A backtest and its trades, as of the same save, and its drawings (null when it never had any). Null
     *  when there is no such backtest, or it was deleted. */
    async load(uid) {
      await recover();
      await loadTrades();
      return store.read(fileOfBacktest(uid), async (backtest) => {
        if (!backtest || backtest.deletedAt) return null;
        await finish(uid);
        const drawings = await store.read(fileOf('backtest-drawings', uid), (doc) => doc);
        return { backtest, trades: trades.list().filter((t) => t.backtestUid === uid && !t.deletedAt), drawings };
      });
    },
  };
}

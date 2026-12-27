// Removes the tags from before the shared tag list: on trades, on drawn boxes, and the old tag list.
// Nothing is removed unless a new backup holds it.
//
// `old-tags/removed.json` marks that the removal has started. From then on, whatever is saved has them taken
// off first, so that a page opened before the update, or a half-finished save, cannot bring them back.

import { readFileSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { safeName } from './docStore.mjs';
import {
  hasOldDrawingTags, hasOldTradeTags, tagNames, withoutDrawingTags, withoutTradeTags,
} from './tagRules.mjs';

const DRAWINGS = ['backtest-drawings', 'drawings'];
const OLD_LIST = 'tag-definitions';

/** It could not remove them all. `started` says whether anything may have been removed. */
export class RemovalFailed extends Error {
  constructor(cause, started) {
    super(String(cause?.message || cause), { cause });
    this.started = started;
  }
}

/**
 * @param {{
 *   fileOf: (collection: string, key: string) => string,
 *   store: ReturnType<typeof import('./docStore.mjs').createDocStore>,
 *   trades: ReturnType<typeof import('./docIndex.mjs').createDocIndex>,
 *   settle: () => Promise<void>,
 *   backup: Pick<ReturnType<typeof import('./backup.mjs').createBackups>, 'beforeRemoval'>,
 *   write: <T>(run: () => Promise<T>) => Promise<T>,
 *   log?: Pick<Console, 'log'>,
 * }} options `settle` finishes saves under way (backtests.mjs); `write` keeps changes out of a backup
 */
export function createOldTags({ fileOf, store, trades, settle, backup, write, log = console }) {
  const markerFile = fileOf('old-tags', 'removed');
  let marker = null;
  try {
    marker = JSON.parse(readFileSync(markerFile, 'utf8'));
  } catch {
    // Not removed yet.
  }
  let running = Promise.resolve();

  async function keysOf(collection) {
    try {
      const names = await fsp.readdir(path.dirname(fileOf(collection, '_')));
      return names.filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -'.json'.length));
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
  }

  const read = (collection, key) => store.read(fileOf(collection, key), (doc) => doc);

  /** What still carries old tags. Throws when the trades cannot be read. */
  async function find() {
    await trades.ensureLoaded();
    if (!trades.ok) throw new Error('the trades could not be read');
    const found = { trades: trades.list().filter(hasOldTradeTags), backtests: [], drawings: [], list: await keysOf(OLD_LIST) };
    for (const key of await keysOf('backtests')) {
      if ((await read('backtests', key))?.tradeChanges?.some(hasOldTradeTags)) found.backtests.push(key);
    }
    for (const collection of DRAWINGS) {
      for (const key of await keysOf(collection)) {
        if (hasOldDrawingTags(await read(collection, key))) found.drawings.push([collection, key]);
      }
    }
    return found;
  }

  const isEmpty = (found) => Object.values(found).every((list) => list.length === 0);

  async function mark(names) {
    marker = { at: marker?.at ?? new Date().toISOString(), names };
    await store.put(markerFile, marker);
  }

  async function strip(found) {
    // The backtests first: a restart copies their last saved trades over the trade files.
    for (const key of found.backtests) {
      const backtest = await read('backtests', key);
      await store.put(fileOf('backtests', key), { ...backtest, tradeChanges: backtest.tradeChanges.map(withoutTradeTags) });
    }
    for (const trade of found.trades) {
      const saved = await store.put(fileOf('trades', trade.uid), withoutTradeTags(trade));
      trades.set(safeName(trade.uid), saved.doc, saved.text);
    }
    for (const [collection, key] of found.drawings) {
      await store.put(fileOf(collection, key), withoutDrawingTags(await read(collection, key), marker.names));
    }
    for (const key of found.list) await store.remove(fileOf(OLD_LIST, key));
  }

  async function removeAll(browserNames) {
    let started = false;
    try {
      await write(settle);
      let found = await find();
      const oldList = await Promise.all(found.list.map((key) => read(OLD_LIST, key)));
      const names = tagNames(oldList.filter(Boolean), tagNames([], { ...marker?.names }));
      for (const [id, list] of Object.entries(browserNames ?? {})) names[id] = [...new Set([...(names[id] ?? []), ...list])];
      if (isEmpty(found)) {
        await write(() => mark(names));
        return { removed: false };
      }
      // Within the backup's quiet time, so that nothing is saved between the copy and the removal.
      const folder = await backup.beforeRemoval('before-removing-old-tags', {}, async () => {
        found = await find();
        started = true;
        await mark(names);
        await strip(found);
      });
      log.log(`Removed the old tags from ${found.trades.length} trades and ${found.drawings.length} sets of drawings`);
      return { removed: true, folder };
    } catch (e) {
      throw new RemovalFailed(e, started);
    }
  }

  return {
    /** Remove every old tag on the server. `names` are the old tags' names that the browser knows. */
    remove(names) {
      const result = running.then(() => removeAll(names));
      running = result.catch(() => {});
      return result;
    },
    /** Whether the old list is gone for good, so that saves to it are dropped. */
    get isRemoved() { return marker !== null; },
    /** A trade about to be saved. */
    trade: (trade) => (marker ? withoutTradeTags(trade) : trade),
    /** Drawings about to be saved. */
    drawings: (drawings) => (marker ? withoutDrawingTags(drawings, marker.names) : drawings),
  };
}

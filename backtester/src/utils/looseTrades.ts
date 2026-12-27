// Removes the trades from before backtests, which belong to none, from this browser and the server. Done
// once per browser, because each can hold trades that no other has.
//
// Nothing is deleted until a new backup holds all of it. If anything is uncertain, nothing is deleted at
// all, the user is told why, and the next page load tries again.

import { withOldDatabase } from '../db/database';
import { backUpBeforeRemoval, createRemoval } from './backups';
import { loadBacktests } from './backtestStore';
import { loadPreference, savePreference } from './preferences';
import { checkServer } from './serverStatus';
import { newTradeUid, serverDeleteScreenshots, serverListTrades, serverTombstoneTrade, tradeStamp } from './tradeSync';

const REMOVED_SETTING = 'looseTradesRemoved';
/** A browser runs about this many requests at once; more would wait and could time out. */
const AT_ONCE = 6;

const isLoose = (trade: { backtestUid?: string }) => !trade.backtestUid;

/** Remove them, unless this browser has done so. Callers at the same time share one pass. */
export const removeLooseTrades = createRemoval('removalError', onStart => withOldDatabase(async db => {
  // Done already, unless a tab running the older app has put some in this browser since.
  if (await loadPreference<boolean>(REMOVED_SETTING) && !(db && await db.trades.filter(isLoose).count())) return;
  // An older server has no backup route, and it does not know about backtests. The user is told already.
  if (await checkServer() !== 'ok') return;
  const [backtests, saved] = [await loadBacktests(), await serverListTrades()];
  if (!backtests || !saved) throw new Error('the saved backtests and trades could not be loaded');

  const onServer = saved.filter(t => t.uid && isLoose(t) && !t.deletedAt);
  const here = (db ? await db.trades.filter(isLoose).toArray() : []).map(t => ({ ...t, uid: t.uid ?? newTradeUid() }));
  if (onServer.length > 0 || here.length > 0) {
    const shots = db ? await db.tradeScreenshots.bulkGet(here.map(t => t.id!)) : [];
    await backUpBeforeRemoval('before-removing-loose-trades', {
      trades: Object.fromEntries(here.map(t => [t.uid, t])),
      'trade-screenshots': Object.fromEntries(here.flatMap((t, i) => shots[i] ? [[t.uid, shots[i]]] : [])),
    });
    onStart();
    // The server first: if this stops half way, this browser still knows what is left to do.
    for (let i = 0; i < onServer.length; i += AT_ONCE) {
      const done = await Promise.all(onServer.slice(i, i + AT_ONCE).flatMap(t => [serverTombstoneTrade(t), serverDeleteScreenshots(t.uid!)]));
      if (done.includes(false)) throw new Error('the server stopped answering part way');
    }
    if (db) {
      const backedUp = new Map(here.map(t => [t.id, tradeStamp(t)]));
      await db.transaction('rw', db.trades, db.tradeScreenshots, async () => {
        // Only what the backup holds. An older tab can still be changing trades.
        const ids = (await db.trades.filter(isLoose).toArray()).filter(t => backedUp.get(t.id) === tradeStamp(t)).map(t => t.id!);
        await db.trades.bulkDelete(ids);
        await db.tradeScreenshots.bulkDelete(ids);
      });
      if (await db.trades.filter(isLoose).count() > 0) throw new Error('some were changed in another window meanwhile');
    }
  }
  savePreference(REMOVED_SETTING, true);
}));

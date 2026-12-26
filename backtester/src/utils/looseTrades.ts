// Removes the trades from before backtests, which belong to none, from this browser and the server. Done
// once per browser, because each can hold trades that no other has.
//
// Nothing is deleted until a new backup holds all of it. If anything is uncertain, nothing is deleted at
// all, the user is told why, and the next page load tries again.

import type { Trade } from '../types';
import { db, dbLoadSetting, dbSaveSetting } from '../db/database';
import { backUpBeforeRemoval } from './backups';
import { loadBacktests } from './backtestStore';
import { checkServer, useServerStatus } from './serverStatus';
import { newTradeUid, serverDeleteScreenshots, serverListTrades, serverTombstoneTrade, tradeStamp } from './tradeSync';

const REMOVED_SETTING = 'looseTradesRemoved';
/** A browser runs about this many requests at once; more would wait and could time out. */
const AT_ONCE = 6;

const isLoose = (trade: Trade) => !trade.backtestUid;

async function remove(onStart: () => void): Promise<void> {
  // An older server has no backup route, and it does not know about backtests. The user is told already.
  if (await checkServer() !== 'ok') return;
  const [backtests, saved] = [await loadBacktests(), await serverListTrades()];
  if (!backtests || !saved) throw new Error('the saved backtests and trades could not be loaded');

  const onServer = saved.filter(t => t.uid && isLoose(t) && !t.deletedAt);
  const here = (await db.trades.filter(isLoose).toArray()).map(t => ({ ...t, uid: t.uid ?? newTradeUid() }));
  if (onServer.length > 0 || here.length > 0) {
    const shots = await db.tradeScreenshots.bulkGet(here.map(t => t.id!));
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
    const backedUp = new Map(here.map(t => [t.id, tradeStamp(t)]));
    await db.transaction('rw', db.trades, db.tradeScreenshots, async () => {
      // Only what the backup holds. An older tab can still be changing trades.
      const ids = (await db.trades.filter(isLoose).toArray()).filter(t => backedUp.get(t.id) === tradeStamp(t)).map(t => t.id!);
      await db.trades.bulkDelete(ids);
      await db.tradeScreenshots.bulkDelete(ids);
    });
    if (await db.trades.filter(isLoose).count() > 0) throw new Error('some were changed in another window meanwhile');
  }
  await dbSaveSetting(REMOVED_SETTING, true);
}

let removing: Promise<void> | null = null;

/** Remove them, unless this browser has done so. Callers at the same time share one pass. */
export function removeLooseTrades(): Promise<void> {
  removing ??= (async () => {
    if (await dbLoadSetting<boolean>(REMOVED_SETTING)) return;
    let started = false;
    try {
      await remove(() => { started = true; });
      useServerStatus.setState({ removalError: null });
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      useServerStatus.setState({ removalError: started ? `${why}. The backup holds all of them.` : `${why}. Nothing was deleted.` });
    }
  })().finally(() => { removing = null; });
  return removing;
}

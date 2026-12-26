// This browser's copies of trades in backtests, for the statistics and the Strategy Builder. The server
// holds the saved ones: copies only ever come from there, or from the page that is changing them, and
// none is ever sent back.

import type { Trade } from '../types';
import { db } from '../db/database';
import { isDeletedBacktest, unsavedBacktests, whenBacktestSaved } from './backtestStore';
import { serverListTrades, tradeFromJson } from './tradeSync';

/** Make the copies that `isCovered` picks match `trades`. Returns `trades` with this browser's ids. */
function replaceCopies(trades: Trade[], isCovered: (copy: Trade) => boolean): Promise<Trade[]> {
  return db.transaction('rw', db.trades, db.tradeScreenshots, async () => {
    const copies = await db.trades.filter(t => t.backtestUid !== undefined && isCovered(t)).toArray();
    const idOf = new Map(copies.map(t => [t.uid, t.id!]));
    const wanted = new Set(trades.map(t => t.uid));
    const gone = copies.filter(t => !wanted.has(t.uid)).map(t => t.id!);
    await db.trades.bulkDelete(gone);
    await db.tradeScreenshots.bulkDelete(gone);
    const rows = trades.map(trade => {
      const row = { ...trade };
      delete row.id;   // the id of the browser that saved it
      const id = idOf.get(trade.uid);
      return id === undefined ? row : { ...row, id };
    });
    const ids = await db.trades.bulkPut(rows, { allKeys: true }) as number[];
    return rows.map((row, i) => ({ ...row, id: ids[i] }));
  });
}

/** Copy one backtest's trades, just loaded from the server. */
export function cacheBacktestTrades(backtestUid: string, trades: Trade[]): Promise<Trade[]> {
  return replaceCopies(trades, copy => copy.backtestUid === backtestUid);
}

/**
 * Bring the copies in line with the server. The open backtest is left out, as this page is changing its
 * trades, and so is one with unsaved changes. False when the server cannot say what it holds.
 */
export async function refreshTradeCache(openUid: () => string | undefined): Promise<boolean> {
  const openBefore = openUid();
  const listed = await serverListTrades();
  if (!listed) return false;
  const leaveOut = new Set([openBefore, openUid(), ...unsavedBacktests()]);
  // The list may be from just before a backtest was deleted.
  const inBacktests = listed.filter(t => t.backtestUid && !t.deletedAt && !leaveOut.has(t.backtestUid) && !isDeletedBacktest(t.backtestUid));
  await replaceCopies(inBacktests.map(tradeFromJson), copy => !leaveOut.has(copy.backtestUid));
  return true;
}

/** Every trade that is not deleted, as saved on the server, with those this page has not been able to save.
 *  Null when the server cannot say. */
export async function loadAllTrades(): Promise<Trade[] | null> {
  await Promise.all(unsavedBacktests().map(whenBacktestSaved));
  const listed = await serverListTrades();
  if (!listed) return null;
  const unsaved = new Set(unsavedBacktests());
  const copies = await db.trades.filter(t => t.backtestUid !== undefined && unsaved.has(t.backtestUid)).toArray();
  return [...listed.filter(t => !t.deletedAt), ...copies];
}

/** Remove the copies of trades whose backtest was deleted, so that they no longer count anywhere. */
export async function forgetDeletedBacktests(): Promise<void> {
  await replaceCopies([], copy => isDeletedBacktest(copy.backtestUid));
}

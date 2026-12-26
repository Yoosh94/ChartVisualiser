// Deleting a backtest with everything in it, for the list of backtests.

import { db } from '../db/database';
import { backUpBeforeRemoval } from './backups';
import { deleteBacktest, openBacktest } from './backtestStore';
import { countDrawings } from './drawings';
import { forgetDeletedBacktests } from './tradeCache';
import { serverScreenshotCharts } from './tradeSync';

const AT_ONCE = 6;

const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** What to ask before a backtest is deleted. */
export function deleteQuestion(name: string, trades: number, drawings: number): string {
  return `Delete "${name}" with its ${counted(trades, 'trade')} and ${counted(drawings, 'drawing')}? This cannot be undone.`;
}

/** This browser's records of a backtest, for the backup. Screenshots are large, so only those that the
 *  server does not have: its own go in the backup anyway. */
async function recordsHere(backtestUid: string): Promise<Record<string, Record<string, unknown>>> {
  const trades = await db.trades.filter(t => t.backtestUid === backtestUid).toArray();
  const shots: Record<string, unknown> = {};
  for (let i = 0; i < trades.length; i += AT_ONCE) {
    await Promise.all(trades.slice(i, i + AT_ONCE).map(async trade => {
      const here = await db.tradeScreenshots.get(trade.id!);
      if (!here) return;
      const onServer = await serverScreenshotCharts(trade.uid!);
      if (!onServer) throw new Error('the server could not say which screenshots it has');
      if (onServer.length === 0) shots[trade.uid!] = here;
    }));
  }
  return { trades: Object.fromEntries(trades.map(t => [t.uid, t])), 'trade-screenshots': shots };
}

/** Delete a backtest if `ask` answers yes to the question. Throws when it was not deleted. */
export async function deleteWithContents(uid: string, ask: (question: string) => boolean): Promise<void> {
  const { backtest, trades, drawings } = await openBacktest(uid);
  if (!ask(deleteQuestion(backtest.name, trades.length, countDrawings(drawings, 0).all))) return;
  try {
    await backUpBeforeRemoval('before-deleting-a-backtest', await recordsHere(uid));
  } catch (e) {
    throw new Error(`"${backtest.name}" was not deleted: ${e instanceof Error ? e.message : String(e)}.`, { cause: e });
  }
  await deleteBacktest(uid);
  await forgetDeletedBacktests();
}

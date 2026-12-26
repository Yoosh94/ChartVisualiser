// Deleting a backtest with everything in it, for the list of backtests.

import { backUpBeforeRemoval } from './backups';
import { deleteBacktest, openBacktest } from './backtestStore';
import { countDrawings } from './drawings';

const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** What to ask before a backtest is deleted. */
export function deleteQuestion(name: string, trades: number, drawings: number): string {
  return `Delete "${name}" with its ${counted(trades, 'trade')} and ${counted(drawings, 'drawing')}? This cannot be undone.`;
}

/** Delete a backtest if `ask` answers yes to the question. Throws when it was not deleted. */
export async function deleteWithContents(uid: string, ask: (question: string) => boolean): Promise<void> {
  const { backtest, trades, drawings } = await openBacktest(uid);
  if (!ask(deleteQuestion(backtest.name, trades.length, countDrawings(drawings, 0).all))) return;
  try {
    await backUpBeforeRemoval('before-deleting-a-backtest');
  } catch (e) {
    throw new Error(`"${backtest.name}" was not deleted: ${e instanceof Error ? e.message : String(e)}.`, { cause: e });
  }
  await deleteBacktest(uid);
}

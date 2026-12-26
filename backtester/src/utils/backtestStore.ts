// Backtests. Their only saved copy is on the server.
//
// Each save sends the replay time and the trades that changed with it as one document, in
// `tradeChanges`, and the server keeps or refuses the whole of it (server/backtests.mjs). So the two can
// never come from different minutes. A trade in a backtest is only ever saved this way.

import type { Backtest, Trade } from '../types';
import { checkServer } from './serverStatus';
import {
  hasUnsavedChange, revisionOf, serverList, serverPutVersionedOnce, serverSaveVersioned, setRevision, wasRefused, whenSaved,
} from './serverStore';
import { tradeFromJson } from './tradeSync';

const BACKTESTS = 'backtests';

/** A backtest as the server stores it. */
type SavedBacktest = Backtest & { revision?: number; saveId?: string; tradeChanges?: Trade[] };

/** Each backtest this page has opened or created, as last loaded or changed here. */
const latest = new Map<string, Backtest>();
/** The trades of each backtest that changed since its last finished save, by uid. */
const unsavedTrades = new Map<string, Map<string, Trade>>();

function fromServer(saved: SavedBacktest): Backtest {
  const backtest = { ...saved, createdAt: new Date(saved.createdAt) };
  delete backtest.revision;
  delete backtest.saveId;
  delete backtest.tradeChanges;
  return backtest;
}

/** Every saved backtest, newest first. Null when the server cannot say. */
export async function loadBacktests(): Promise<Backtest[] | null> {
  const listed = await serverList<SavedBacktest>(BACKTESTS);
  if (!listed) return null;
  // The list is only for showing, so it must not count as the copy that later saves are based on.
  return listed
    .map(saved => {
      const mine = latest.get(saved.uid);
      const isNewerHere = hasUnsavedChange(BACKTESTS, saved.uid)
        || (saved.revision ?? 0) < (revisionOf(BACKTESTS, saved.uid) ?? 0);
      return mine && isNewerHere ? mine : fromServer(saved);
    })
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/** A backtest and its trades as of its last save. Throws when the server has not got it to give. */
export async function readBacktest(uid: string): Promise<{ backtest: Backtest; trades: Trade[]; revision: number }> {
  let resp: Response;
  try {
    resp = await fetch(`/api/backtests/${encodeURIComponent(uid)}`);
  } catch {
    void checkServer();
    throw new Error('The server is not running.');
  }
  if (resp.status === 404) throw new Error('This backtest is no longer on the server.');
  if (!resp.ok) throw new Error('The server could not read this backtest.');
  const { backtest, trades } = (await resp.json()) as { backtest: SavedBacktest; trades: Trade[] };
  return { backtest: fromServer(backtest), trades: trades.map(tradeFromJson), revision: backtest.revision ?? 0 };
}

/** Load a backtest to work on. Later saves are based on this copy. Throws when it cannot be opened. */
export async function openBacktest(uid: string): Promise<{ backtest: Backtest; trades: Trade[] }> {
  if (await checkServer() === 'outdated') throw new Error('The server is an older version than the app.');
  if (!(await whenSaved(BACKTESTS, uid))) {
    throw new Error(wasRefused(BACKTESTS, uid)
      ? 'This backtest was changed in another window. Reload the page to get the latest version.'
      : 'Your last changes to this backtest are not saved yet.');
  }
  const { backtest, trades, revision } = await readBacktest(uid);
  setRevision(BACKTESTS, uid, revision);
  latest.set(uid, backtest);
  return { backtest, trades };
}

/** Save a new backtest with its trades. False when the server did not take it. */
export async function createBacktest(backtest: Backtest, trades: Trade[] = []): Promise<boolean> {
  if (await serverPutVersionedOnce(BACKTESTS, backtest.uid, { ...backtest, tradeChanges: trades }) !== 'saved') return false;
  latest.set(backtest.uid, backtest);
  return true;
}

/**
 * Save changes to a backtest that this page opened: its replay time, trades, or both. Resolves to whether
 * they reached the server; if not, they are tried again later, together with any change made since. Give
 * trades whole, and a deleted one with `deletedAt`.
 */
export async function saveBacktest(uid: string, changes: { replayTime?: number; trades?: Trade[] }): Promise<boolean> {
  const known = latest.get(uid);
  if (!known) return false;
  const backtest = { ...known, replayTime: changes.replayTime ?? known.replayTime };
  latest.set(uid, backtest);
  // Only one request runs at a time and a newer one replaces one that waits, so each must hold every trade
  // the server may not have.
  const trades = unsavedTrades.get(uid) ?? new Map<string, Trade>();
  unsavedTrades.set(uid, trades);
  for (const trade of changes.trades ?? []) trades.set(trade.uid!, trade);
  const saved = await serverSaveVersioned(BACKTESTS, uid, { ...backtest, tradeChanges: [...trades.values()] });
  if (saved && !hasUnsavedChange(BACKTESTS, uid)) unsavedTrades.delete(uid);
  return saved;
}

/** Wait for a backtest's changes to be saved. False when they are not. */
export function whenBacktestSaved(uid: string): Promise<boolean> {
  return whenSaved(BACKTESTS, uid);
}

/** The backtests with changes this page has not saved. */
export function unsavedBacktests(): string[] {
  return [...latest.keys()].filter(uid => hasUnsavedChange(BACKTESTS, uid));
}

/** Forget everything about unsaved changes, as a page reload does (tests). */
export function resetBacktestStore(): void {
  latest.clear();
  unsavedTrades.clear();
}

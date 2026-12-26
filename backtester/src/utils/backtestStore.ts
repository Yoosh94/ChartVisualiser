// Backtests and their drawings. Their only saved copy is on the server.
//
// Each save sends the replay time and the trades that changed with it as one document, in
// `tradeChanges`, and the server keeps or refuses the whole of it (server/backtests.mjs). So the two can
// never come from different minutes. A trade in a backtest is only ever saved this way.
//
// Its drawings are one document of their own, under the same uid. So replay in one window and drawing in
// another do not get in each other's way, and a save is refused only if the drawings themselves changed.

import type { Backtest, BacktestDrawings, Trade } from '../types';
import { TRADE_FORMAT } from '../../server/tradeResults.mjs';
import { drawingsIn } from './drawings';
import { checkServer } from './serverStatus';
import {
  hasUnsavedChange, revisionOf, serverList, serverPutVersionedOnce, serverSaveVersioned, setRevision, wasDeleted, wasRefused, whenSaved,
} from './serverStore';
import { serverListTrades, tradeFromJson } from './tradeSync';

const BACKTESTS = 'backtests';
const DRAWINGS = 'backtest-drawings';

/** A backtest as the server stores it. */
type SavedBacktest = Backtest & { revision?: number; saveId?: string; tradeChanges?: Trade[]; deletedAt?: string };

/** Each backtest this page has opened or created, as last loaded or changed here. */
const latest = new Map<string, Backtest>();
/** The trades in each backtest's save under way or still to be tried again, by uid. */
const unsavedTrades = new Map<string, Map<string, Trade>>();
/** The backtests this page knows were deleted, here or in another window. */
const deleted = new Set<string>();

function fromServer(saved: SavedBacktest): Backtest {
  const backtest = { ...saved, createdAt: new Date(saved.createdAt) };
  delete backtest.revision;
  delete backtest.saveId;
  delete backtest.tradeChanges;
  return backtest;
}

/** Every saved backtest, newest first, without the deleted ones. Null when the server cannot say. */
export async function loadBacktests(): Promise<Backtest[] | null> {
  const listed = await serverList<SavedBacktest>(BACKTESTS);
  if (!listed) return null;
  for (const { uid, deletedAt } of listed) if (deletedAt) deleted.add(uid);
  // The list is only for showing, so it must not count as the copy that later saves are based on.
  return listed
    .filter(saved => !saved.deletedAt)
    .map(saved => {
      const mine = latest.get(saved.uid);
      const isNewerHere = hasUnsavedChange(BACKTESTS, saved.uid)
        || (saved.revision ?? 0) < (revisionOf(BACKTESTS, saved.uid) ?? 0);
      return mine && isNewerHere ? mine : fromServer(saved);
    })
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export interface LoadedBacktest { backtest: Backtest; trades: Trade[]; drawings: BacktestDrawings }

/** A backtest, its trades and its drawings as last saved. Throws when the server has not got it to give. */
export async function readBacktest(uid: string): Promise<LoadedBacktest & { revision: number; drawingsRevision: number }> {
  let resp: Response;
  try {
    resp = await fetch(`/api/backtests/${encodeURIComponent(uid)}`);
  } catch {
    void checkServer();
    throw new Error('The server is not running.');
  }
  if (resp.status === 404) {
    deleted.add(uid);
    throw new Error('This backtest was deleted.');
  }
  if (resp.status === 503) void checkServer();   // it says why, in the server notice
  if (!resp.ok) throw new Error('The server could not read this backtest.');
  const { backtest, trades, drawings } = (await resp.json()) as
    { backtest: SavedBacktest; trades: Trade[]; drawings: (BacktestDrawings & { revision?: number }) | null };
  return {
    backtest: fromServer(backtest), trades: trades.map(tradeFromJson), drawings: drawingsIn(drawings),
    revision: backtest.revision ?? 0, drawingsRevision: drawings?.revision ?? 0,
  };
}

/** Whether the server has refused this page's changes to a backtest, so that only a reload can help. */
export function cannotBeSaved(uid: string): boolean {
  return wasRefused(BACKTESTS, uid) || wasDeleted(BACKTESTS, uid);
}

/** What to tell someone who has typed a note that cannot be saved on this page. */
export const COPY_AND_RELOAD = 'This backtest was changed or deleted in another window, so it cannot be saved here. Copy your text, then reload the page.';

/** Load a backtest to work on. Later saves are based on this copy. Throws when it cannot be opened. */
export async function openBacktest(uid: string): Promise<LoadedBacktest> {
  if (await checkServer() === 'outdated') throw new Error('The server is an older version than the app.');
  if (!(await whenBacktestSaved(uid))) {
    throw new Error(wasRefused(BACKTESTS, uid) || wasRefused(DRAWINGS, uid)
      ? 'This backtest was changed in another window. Reload the page to get the latest version.'
      : 'Your last changes to this backtest are not saved yet.');
  }
  const { backtest, trades, drawings, revision, drawingsRevision } = await readBacktest(uid);
  setRevision(BACKTESTS, uid, revision);
  setRevision(DRAWINGS, uid, drawingsRevision);
  latest.set(uid, backtest);
  return { backtest, trades, drawings };
}

/** Save a new backtest with its trades. False when the server did not take it. */
export async function createBacktest(backtest: Backtest, trades: Trade[] = []): Promise<boolean> {
  if (await serverPutVersionedOnce(BACKTESTS, backtest.uid, { ...backtest, tradeChanges: trades, tradeFormat: TRADE_FORMAT }) !== 'saved') return false;
  latest.set(backtest.uid, backtest);
  return true;
}

/**
 * Save changes to a backtest that this page opened: its name, replay time, trades. Resolves to whether
 * they reached the server; if not, they are tried again later, together with any change made since. Give
 * trades whole, and a deleted one with `deletedAt`.
 */
export async function saveBacktest(
  uid: string, changes: { name?: string; replayTime?: number; riskAmount?: number; trades?: Trade[] },
): Promise<boolean> {
  const known = latest.get(uid);
  if (!known) return false;
  const backtest = {
    ...known, name: changes.name ?? known.name, replayTime: changes.replayTime ?? known.replayTime,
    ...(changes.riskAmount !== undefined && { riskAmount: changes.riskAmount }),
  };
  latest.set(uid, backtest);
  // Only one request runs at a time and a newer one replaces one that waits, so each must hold every trade
  // the server may not have. Once a save has got through, by itself or as a retry, they must not be sent
  // again: that could undo what the other profile did to them since.
  if (!hasUnsavedChange(BACKTESTS, uid)) unsavedTrades.delete(uid);
  const trades = unsavedTrades.get(uid) ?? new Map<string, Trade>();
  unsavedTrades.set(uid, trades);
  for (const trade of changes.trades ?? []) trades.set(trade.uid!, trade);
  const saved = await serverSaveVersioned(BACKTESTS, uid, {
    ...backtest, tradeChanges: [...trades.values()], tradeFormat: TRADE_FORMAT,
  });
  if (wasDeleted(BACKTESTS, uid)) deleted.add(uid);
  return saved;
}

/** Every trade that is not deleted, as saved on the server, oldest first. Changes that are not saved are
 *  tried again first. Null when the server cannot say. */
export async function loadSavedTrades(): Promise<Trade[] | null> {
  await Promise.all(unsavedBacktests().map(whenBacktestSaved));
  const listed = await serverListTrades();
  if (!listed) return null;
  return listed.filter(t => !t.deletedAt).map(tradeFromJson)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}

/** The trades this page has not been able to save. */
export function unsavedTradeList(): Trade[] {
  return unsavedBacktests().flatMap(uid => [...(unsavedTrades.get(uid)?.values() ?? [])]).filter(t => !t.deletedAt);
}

/**
 * Mark trades of a backtest that is not open as having screenshots, now that the server has them. Throws
 * when the trades cannot be read; a save that fails is tried again as any other.
 */
export async function flagSavedScreenshots(uid: string, tradeUids: string[]): Promise<void> {
  // With changes still to be saved, this page's copy of a trade is newer than the server's, and the
  // revision they were made from must stay.
  const pending = hasUnsavedChange(BACKTESTS, uid) ? unsavedTrades.get(uid) : undefined;
  const { trades } = pending ? await readBacktest(uid) : await openBacktest(uid);
  const flagged = tradeUids
    .map(tradeUid => pending?.get(tradeUid) ?? trades.find(t => t.uid === tradeUid))
    .filter((t): t is Trade => t !== undefined && !t.deletedAt && !t.hasScreenshots)
    .map(t => ({ ...t, hasScreenshots: true, updatedAt: new Date() }));
  if (flagged.length > 0) await saveBacktest(uid, { trades: flagged });
}

/** Save all drawings of a backtest that this page opened or created, the hidden ones too. Resolves like
 *  saveBacktest. */
export async function saveDrawings(uid: string, drawings: BacktestDrawings): Promise<boolean> {
  const saved = await serverSaveVersioned(DRAWINGS, uid, drawings);
  if (wasDeleted(DRAWINGS, uid)) deleted.add(uid);
  return saved;
}

/**
 * Delete a backtest that this page has just opened, as it and its drawings were then. The server removes
 * its trades, screenshots and drawings with it. Throws when it was not deleted.
 */
export async function deleteBacktest(uid: string): Promise<void> {
  if (!(await whenBacktestSaved(uid))) throw new Error('Your last changes to this backtest are not saved yet, so it was not deleted.');
  const backtest = latest.get(uid);
  latest.delete(uid);   // whatever this page still has under way for it is not to be saved any more
  const outcome = await serverPutVersionedOnce(BACKTESTS, uid, {
    ...backtest, deletedAt: new Date(), drawingsRevision: revisionOf(DRAWINGS, uid),
  });
  // Without an answer it may be deleted all the same. The list tells.
  if (outcome === 'failed') await loadBacktests();
  if (outcome === 'saved' || outcome === 'deleted') deleted.add(uid);
  if (deleted.has(uid)) {
    unsavedTrades.delete(uid);
    return;
  }
  if (backtest) latest.set(uid, backtest);
  throw new Error(outcome === 'refused'
    ? 'This backtest was changed in another window just now, so it was not deleted. Try again.'
    : 'The backtest was not deleted, because the server did not save the change.');
}

/** Whether this page knows that a backtest was deleted. */
export function isDeletedBacktest(uid: string | undefined): boolean {
  return uid !== undefined && deleted.has(uid);
}

/** Wait for a backtest's changes, its drawings included, to be saved. False when they are not. */
export async function whenBacktestSaved(uid: string): Promise<boolean> {
  const saved = await Promise.all([whenSaved(BACKTESTS, uid), whenSaved(DRAWINGS, uid)]);
  return !saved.includes(false);
}

/** The backtests with changes this page has not saved. */
export function unsavedBacktests(): string[] {
  return [...latest.keys()].filter(uid => hasUnsavedChange(BACKTESTS, uid));
}

/** Forget everything about unsaved changes, as a page reload does (tests). */
export function resetBacktestStore(): void {
  latest.clear();
  unsavedTrades.clear();
  deleted.clear();
}

// Playbooks. Their only saved copy is on the server; the app keeps the loaded list in memory.
//
// A trade is linked to its playbook by `playbookUid`, so a rename does not break the link. Trades from
// before that carry only the playbook's name.

import type { Backtest, Playbook, Trade } from '../types';
import { withOldDatabase, clearDeletedPlaybookUids, getDeletedPlaybookUids, type BrowserPlaybook } from '../db/database';
import { backUpBeforeRemoval, createRemoval } from './backups';
import { hasRevision, serverListVersioned, serverPutVersionedOnce, serverSaveVersioned } from './serverStore';

const PLAYBOOKS = 'playbooks';

/** A stable, browser-independent playbook id. */
export function newPlaybookUid(): string {
  try {
    return `pb-${crypto.randomUUID()}`;
  } catch {
    return `pb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/** Trim + collapse whitespace + casefold, so "8:45 Sweep " and "8:45 sweep" are one setup. */
export function normalizePlaybookName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** The uid of a playbook from before uids: derived from its name, so every browser gets the same one. */
export function legacyPlaybookUid(name: string): string {
  const key = normalizePlaybookName(name);
  // FNV-1a, 32-bit. Not a security hash, just a stable spread over a short name.
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `pbl-${h.toString(36)}-${key.length.toString(36)}`;
}

/** Milliseconds since epoch of a playbook's last change. */
function changedAt(p: Pick<Playbook, 'createdAt' | 'updatedAt'>): number {
  const ms = new Date(p.updatedAt ?? p.createdAt).getTime();
  return isFinite(ms) ? ms : 0;
}

const sameName = (a: string, b: string) => normalizePlaybookName(a) === normalizePlaybookName(b);

// ============================================================
// Loading and saving
// ============================================================

/**
 * The playbooks to show: the server's, except that a change it does not have yet stays as it is on
 * screen. Null when the server cannot be reached.
 */
export async function loadPlaybooks(onScreen: () => Playbook[]): Promise<Playbook[] | null> {
  const listed = await serverListVersioned<Playbook>(PLAYBOOKS);
  if (!listed) return null;
  const saved = listed.docs.filter(p => !p.deletedAt && !listed.isUnsaved(p.uid));
  const unsaved = onScreen().filter(p => listed.isUnsaved(p.uid));
  return [...saved, ...unsaved]
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

export function savePlaybook(playbook: Playbook): Promise<boolean> {
  return serverSaveVersioned(PLAYBOOKS, playbook.uid, playbook);
}

/** Delete a playbook. The server keeps it marked as deleted, so no browser copies it up again. */
export function deletePlaybook(playbook: Playbook): Promise<boolean> {
  return serverSaveVersioned(PLAYBOOKS, playbook.uid, { ...playbook, deletedAt: new Date() });
}

/** Why a playbook cannot be deleted, or null. `trades` are those not deleted. Either list is null when the
 *  server could not give it. */
export function playbookInUse(playbook: Playbook, trades: Trade[] | null, backtests: Backtest[] | null): string | null {
  if (!trades || !backtests) return `"${playbook.name}" was not deleted, because the server could not say whether a trade uses it.`;
  const usedIn = new Set(trades.filter(t => playbookOf(t, [playbook])).map(t => t.backtestUid));
  const users = backtests.filter(b => usedIn.has(b.uid)).map(b => `"${b.name}"`);
  if (users.length === 0) return null;
  const names = users.length === 1 ? `the backtest ${users[0]}` : `the backtests ${users.slice(0, -1).join(', ')} and ${users.at(-1)}`;
  return `"${playbook.name}" was not deleted, because trades in ${names} use it.`;
}

/** Apply an edit. A rename keeps the old name, for trades not yet linked by uid. */
export function editedPlaybook(playbook: Playbook, updates: Partial<Playbook>): Playbook {
  const next: Playbook = { ...playbook, ...updates, uid: playbook.uid, updatedAt: updates.updatedAt ?? new Date() };
  if (!sameName(next.name, playbook.name)) {
    next.formerNames = [...new Set([...(playbook.formerNames ?? []), playbook.name])];
  }
  return next;
}

// ============================================================
// Trades and their playbooks
// ============================================================

/** The playbook a trade belongs to: by uid, or by name for a trade that has never been linked. */
export function playbookOf(trade: Pick<Trade, 'playbookUid' | 'playbookName'>, playbooks: Playbook[]): Playbook | undefined {
  if (trade.playbookUid) return playbooks.find(p => p.uid === trade.playbookUid);
  const name = trade.playbookName;
  if (!name) return undefined;
  return playbooks.find(p => sameName(p.name, name))
    ?? playbooks.find(p => p.formerNames?.some(former => sameName(former, name)));
}

/** Why a trade cannot be placed with this playbook, or null. */
export function playbookProblem(uid: string | undefined, playbooks: Playbook[]): string | null {
  if (playbooks.some(p => p.uid === uid)) return null;
  return playbooks.length > 0
    ? 'Choose a playbook. Every trade needs one.'
    : 'Every trade needs a playbook. Add one first, with the Playbook button above.';
}

/** The fields that put a trade in a playbook. */
export const inPlaybook = ({ uid, name }: Playbook) => ({ playbookUid: uid, playbookName: name });

/** The playbook name to show for a trade. One whose playbook was deleted keeps the name it had. */
export function playbookNameOf(trade: Pick<Trade, 'playbookUid' | 'playbookName'>, playbooks: Playbook[]): string | undefined {
  return playbookOf(trade, playbooks)?.name ?? trade.playbookName;
}

// ============================================================
// Moving playbooks out of the browser
// ============================================================

const toPlaybook = (row: BrowserPlaybook): Playbook => {
  const playbook = { ...row, uid: row.uid ?? legacyPlaybookUid(row.name) };
  delete playbook.id;
  return playbook;
};

/** The old app rebuilt a playbook when a trade still used a name it had before a rename. That copy has the
 *  same uid as the renamed one and a later date, but nothing the user entered. */
const isRebuilt = (p: Playbook) => p.description === 'Recovered from trades that referenced it' && !p.rules;

/** Which copy of one playbook to keep, given the browser's and the server's. */
function mergedPlaybook(mine: Playbook, theirs: Playbook): Playbook {
  const keepMine = isRebuilt(mine) === isRebuilt(theirs) ? changedAt(mine) > changedAt(theirs) : isRebuilt(theirs);
  if (keepMine) return editedPlaybook(theirs, { ...mine, description: mine.description, rules: mine.rules });
  const known = [theirs.name, ...(theirs.formerNames ?? [])].some(name => sameName(name, mine.name));
  // Trades may still carry this browser's name for it.
  return known ? theirs : { ...theirs, formerNames: [...(theirs.formerNames ?? []), mine.name] };
}

/**
 * Copy up what this browser still holds from when it kept its own playbooks: any the server is missing,
 * and any changed here more recently. Playbooks the user deleted are not copied. All of them go in a backup
 * first, and each one leaves the browser once the server has it, so this has nothing to do after it has
 * finished, and can be repeated until it has.
 */
export const movePlaybooksToServer = createRemoval('playbookMoveError', onStart => withOldDatabase(async db => {
  if (!db) return;
  const [rows, deletedHere] = await Promise.all([db.playbooks.toArray(), getDeletedPlaybookUids(db)]);
  if (rows.length === 0 && deletedHere.size === 0) return;
  const listDocs = async () => {
    const listed = await serverListVersioned<Playbook>(PLAYBOOKS);
    if (!listed) throw new Error('the server could not be reached');
    return new Map(listed.docs.map(p => [p.uid, p]));
  };
  let docs = await listDocs();
  const records: Record<string, unknown> = {};
  for (const row of rows) {
    const { uid } = toPlaybook(row);
    records[uid in records ? `${uid}-${row.id}` : uid] = row;
  }
  await backUpBeforeRemoval('before-removing-browser-playbooks', {
    playbooks: records,
    'deleted-playbook-uids': Object.fromEntries([...deletedHere].map(uid => [uid, { uid }])),
  });
  // Save what `change` makes of the server's copies, if anything. A refusal can mean another tab saved the
  // same one first, so look again, once.
  const save = async (change: () => Playbook | null) => {
    for (let again = false; ; again = true) {
      const next = change();
      if (!next) return;
      const outcome = await serverPutVersionedOnce(PLAYBOOKS, next.uid, next);
      if (outcome === 'saved') {
        docs.set(next.uid, next);
        return;
      }
      if (outcome !== 'refused' || again) throw new Error('the server did not save every playbook');
      docs = await listDocs();
    }
  };

  // A delete that never reached the server. A playbook saved since then was kept on purpose.
  for (const uid of deletedHere) {
    await save(() => {
      const doc = docs.get(uid);
      return !doc || doc.deletedAt || hasRevision(PLAYBOOKS, uid) ? null : { ...doc, deletedAt: new Date() };
    });
  }

  for (const row of rows) {
    const mine = toPlaybook(row);
    await save(() => {
      if (deletedHere.has(mine.uid) || docs.get(mine.uid)?.deletedAt) return null;
      const theirs = docs.get(mine.uid)
        ?? [...docs.values()].find(p => !p.deletedAt && sameName(p.name, mine.name));
      const next = theirs ? mergedPlaybook(mine, theirs) : mine;
      return next === theirs ? null : next;
    });
    // Only what the backup holds. A tab still running the older app can be changing them.
    if (JSON.stringify(await db.playbooks.get(row.id!)) !== JSON.stringify(row)) continue;
    onStart();
    await db.playbooks.delete(row.id!);
  }
  if (await db.playbooks.count() > 0) throw new Error('some were changed in another window meanwhile');
  await clearDeletedPlaybookUids(db);
}));

// ============================================================
// Import
// ============================================================

/**
 * Add an export's playbooks to the server. One that is already there keeps the server's version, and one
 * that was deleted comes back. Returns the uid each of the file's playbooks now has, by its uid and by
 * its old browser id. Throws when the server does not take one; importing again then finishes the rest.
 */
export async function importPlaybooks(rows: BrowserPlaybook[]): Promise<Map<string | number, string>> {
  const listed = await serverListVersioned<Playbook>(PLAYBOOKS);
  if (!listed) throw new Error('the server is not running.');
  const docs = new Map(listed.docs.map(p => [p.uid, p]));
  const uids = new Map<string | number, string>();
  for (const row of rows) {
    const mine = toPlaybook(row);
    delete mine.deletedAt;
    const same = docs.get(mine.uid);
    const theirs = same && !same.deletedAt
      ? same
      : [...docs.values()].find(p => !p.deletedAt && sameName(p.name, mine.name));
    if (!theirs) {
      if (await serverPutVersionedOnce(PLAYBOOKS, mine.uid, mine) !== 'saved') {
        throw new Error('the server did not save every playbook. Import the file again to finish.');
      }
      docs.set(mine.uid, mine);
    }
    const uid = theirs?.uid ?? mine.uid;
    uids.set(mine.uid, uid);
    if (row.id != null) uids.set(row.id, uid);
  }
  return uids;
}

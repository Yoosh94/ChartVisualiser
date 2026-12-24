// Server-side mirror of playbooks, so a setup created in one browser is usable in every browser
// that can reach the Node server — the same guarantee tradeSync.ts already gives trades.
//
// Before this existed, trades synced but playbooks did not. A playbook lived only in the
// IndexedDB of the browser that created it, while every trade carried a denormalized
// `playbookName`. Open the app in a second browser profile and you would see "raja banks" printed
// on eleven trades with no way to pick it from the dropdown, because the local `playbooks` table
// had no row with that id.
//
// All calls are fail-soft (serverStore returns null/false/[] when the server is down) → the app
// keeps working off the local cache.

import type { Playbook } from '../types';
import { serverSave, serverList, serverDelete } from './serverStore';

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

/**
 * Deterministic uid for a playbook that predates syncing, derived from its name.
 *
 * `++id` restarts at 1 in every browser profile, so the same setup holds a different id in each
 * one — and worse, the same id means different setups (id 3 was "8:45 sweep" in one profile and
 * "15 min IFVG" in another). Legacy rows therefore cannot be matched on id; the name is the only
 * thing that identifies them.
 *
 * Deriving the uid from the name means each profile independently computes the SAME uid for
 * "8:45 sweep", so the two converge on the first sync instead of producing one duplicate per
 * profile. Playbooks created from here on get a random uid (newPlaybookUid) — identity then
 * survives a rename, which a name-derived uid would not.
 */
export function legacyPlaybookUid(name: string): string {
  const key = normalizePlaybookName(name);
  // FNV-1a, 32-bit. Not a security hash — just a stable spread over a short name.
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `pbl-${h.toString(36)}-${key.length.toString(36)}`;
}

export function serverSavePlaybook(playbook: Playbook): Promise<boolean> {
  if (!playbook.uid) return Promise.resolve(false);
  return serverSave(PLAYBOOKS, playbook.uid, playbook);
}

/**
 * Mark a playbook deleted for every browser.
 *
 * Deleting the server document is not enough: any other browser still holding the row locally
 * would push it straight back up on its next sync, so the setup would reappear. Writing a
 * tombstone instead lets each browser see the delete and drop its own copy.
 */
export function serverTombstonePlaybook(playbook: Playbook): Promise<boolean> {
  if (!playbook.uid) return Promise.resolve(false);
  return serverSave(PLAYBOOKS, playbook.uid, { ...playbook, deletedAt: new Date() });
}

/** Remove the server record outright. Only for a tombstone being purged, never a live playbook. */
export function serverDeletePlaybook(uid: string): Promise<boolean> {
  return serverDelete(PLAYBOOKS, uid);
}

/** Local record of playbooks deleted elsewhere, so reconcile does not recreate them from trades. */
export const DELETED_PLAYBOOKS_SETTING = 'deletedPlaybookUids';

export function serverListPlaybooks(): Promise<Playbook[]> {
  return serverList<Playbook>(PLAYBOOKS);
}

/** Milliseconds since epoch for a playbook's last change (deletion counts as a change). */
export function playbookStamp(p: Playbook): number {
  const d = p.deletedAt ?? p.updatedAt ?? p.createdAt;
  const ms = d ? new Date(d).getTime() : 0;
  return isFinite(ms) ? ms : 0;
}

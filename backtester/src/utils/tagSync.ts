// Server-side mirror of tag definitions, so a tag created in one browser profile — or written to
// the Node server by a script — is defined in every browser, the same guarantee tradeSync.ts
// gives trades.
//
// Before this existed, trades synced but tag definitions did not. A trade stores tag IDS in its
// metadata (e.g. "sweep-reclaim"); the name and colour live only in the definition, which sat in the
// IndexedDB of the browser that created it. Open a synced trade in the other Chrome profile and its
// tags came out as bare ids, and could not be picked or filtered on there.
//
// A tag's id is its slugified name, so the same tag already has the same id in every browser and
// needs no separate uid. The catch is that deleting a tag and later re-creating it yields the SAME
// id — so, unlike a playbook tombstone, a delete cannot simply win forever, or a deleted tag could
// never come back. Each side's latest change (add, edit or delete) is compared by time instead; see
// tagSyncDirection().
//
// While the server is down the app keeps working off the local cache, and serverStore keeps trying the
// saves that failed.

import type { TagDefinition } from '../types';
import { serverSave, serverList } from './serverStore';

const TAGS = 'tag-definitions';

/**
 * Local record of tags deleted in this browser, keyed by id. Without it, a delete made while the
 * server was unreachable would be undone on the next sync by the server's still-live copy.
 */
export const DELETED_TAGS_SETTING = 'deletedTagDefinitions';

/**
 * Write a tag to the server — a live definition, or a tombstone (one carrying `deletedAt`).
 *
 * A delete is written as a tombstone rather than by removing the server document: any other browser
 * still holding the tag locally would otherwise push it straight back up on its next sync.
 */
export function serverSaveTagDefinition(tag: TagDefinition): Promise<boolean> {
  if (!tag.id) return Promise.resolve(false);
  return serverSave(TAGS, tag.id, tag);
}

/** Every tag on the server, or null when it cannot be reached. */
export function serverListTagDefinitions(): Promise<TagDefinition[] | null> {
  return serverList<TagDefinition>(TAGS);
}

/**
 * Milliseconds since epoch of a tag's last change (deletion counts as a change). Tags from before
 * syncing — including the seeded defaults — carry no timestamp and count as 0, older than any
 * change made since.
 */
export function tagStamp(t: TagDefinition): number {
  const d = t.deletedAt ?? t.updatedAt;
  const ms = d ? new Date(d).getTime() : 0;
  return isFinite(ms) ? ms : 0;
}

/**
 * Which way one tag travels in a sync: 'pull' the server's copy, 'push' ours, or 'none'.
 *
 * `mine` is the local definition — or this browser's tombstone for it, if it was deleted here —
 * and `theirs` is the server document (possibly a tombstone). The newest change wins. On an exact
 * tie a delete beats a live copy, while two live copies that both predate syncing (no timestamp,
 * same slugified name, so at most the colour differs) are left as each browser has them. Either
 * way no two browsers can keep handing the same tag back and forth.
 */
export function tagSyncDirection(
  mine: TagDefinition | undefined,
  theirs: TagDefinition | undefined,
): 'pull' | 'push' | 'none' {
  if (!mine) return theirs && !theirs.deletedAt ? 'pull' : 'none';
  if (!theirs) return 'push';
  const ours = tagStamp(mine);
  const server = tagStamp(theirs);
  if (ours !== server) return ours > server ? 'push' : 'pull';
  if (!mine.deletedAt === !theirs.deletedAt) return 'none';
  return theirs.deletedAt ? 'pull' : 'push';
}

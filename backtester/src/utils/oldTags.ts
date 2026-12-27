// Removes the tags from before the shared tag list: on trades and drawn boxes, the old tag list on the
// server, and whatever this browser holds of them. Run on every load, so a browser that opens later has its
// own removed too.
//
// Nothing is deleted until a new backup holds it. If anything goes wrong, the rest stays, the user is told
// why, and the next page load tries again. The shared tag list is not touched.

import { withOldDatabase, DELETED_TAGS_SETTING, OLD_DEFAULT_TAGS, type OldTagDefinition } from '../db/database';
import { hasOldDrawingTags, hasOldTradeTags, tagNames, withoutDrawingTags, withoutTradeTags } from '../../server/tagRules.mjs';
import { backUpBeforeRemoval, createRemoval, RemovalUnknown } from './backups';
import { checkServer } from './serverStatus';

async function removeOnServer(names: Record<string, string[]>, onStart: () => void): Promise<void> {
  let resp: Response;
  try {
    resp = await fetch('/api/old-tags/remove', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ names }),
    });
  } catch (e) {
    throw new RemovalUnknown(e instanceof Error ? e.message : String(e));
  }
  if (resp.ok) return;
  const reply = (await resp.json().catch(() => ({}))) as { error?: string; started?: boolean };
  if (reply.started) onStart();
  const why = reply.error ?? 'the server did not remove them';
  // A 503 means the saved trades are not converted yet, so the removal never ran.
  throw reply.started === false || resp.status === 503 ? new Error(why) : new RemovalUnknown(why);
}

const byKey = <T>(records: T[], key: (record: T) => unknown) =>
  Object.fromEntries(records.map(record => [String(key(record)), record]));

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Callers at the same time share one pass. */
export const removeOldTags = createRemoval('oldTagsError', (onStart) => withOldDatabase(async db => {
  // An older server cannot remove them. The user is told already.
  if (await checkServer() !== 'ok') return;
  const definitions = db ? await db.tagDefinitions.toArray() : [];
  const categories = db ? await db.tagCategories.toArray() : [];
  const deleted = db ? (await db.settings.get(DELETED_TAGS_SETTING))?.value as Record<string, OldTagDefinition> | undefined : undefined;
  const trades = db ? (await db.trades.toArray()).filter(hasOldTradeTags) : [];
  const drawings = db ? (await db.drawings.toArray()).filter(d => hasOldDrawingTags(d.data)) : [];
  const names = tagNames([...OLD_DEFAULT_TAGS, ...definitions, ...Object.values(deleted ?? {})]);
  const hasHere = definitions.length + categories.length + trades.length + drawings.length > 0 || deleted !== undefined;

  if (hasHere) {
    await backUpBeforeRemoval('before-removing-old-tags', {
      'tag-definitions': byKey(definitions, d => d.id),
      'tag-categories': byKey(categories, c => c.id),
      'deleted-tag-definitions': deleted ?? {},
      trades: byKey(trades, t => t.uid ?? `local-${t.id}`),
      drawings: byKey(drawings.map(d => d.data), (data) => drawings.find(d => d.data === data)!.symbol),
    });
  }
  await removeOnServer(names, onStart);
  if (!db || !hasHere) return;

  onStart();
  // Only what the backup holds. A tab still running the older app can be changing these.
  await db.transaction('rw', [db.tagDefinitions, db.tagCategories, db.settings, db.trades, db.drawings], async () => {
    for (const d of definitions) if (same(await db.tagDefinitions.get(d.id), d)) await db.tagDefinitions.delete(d.id);
    for (const c of categories) if (same(await db.tagCategories.get(c.id), c)) await db.tagCategories.delete(c.id);
    if (deleted && same((await db.settings.get(DELETED_TAGS_SETTING))?.value, deleted)) await db.settings.delete(DELETED_TAGS_SETTING);
    for (const t of trades) {
      if (same(await db.trades.get(t.id!), t)) await db.trades.put(withoutTradeTags(t));
    }
    for (const d of drawings) {
      if (same(await db.drawings.get(d.symbol), d)) await db.drawings.put({ ...d, data: withoutDrawingTags(d.data, names) });
    }
  });
}));

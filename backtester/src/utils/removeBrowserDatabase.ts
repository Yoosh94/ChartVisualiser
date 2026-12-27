// Removes this browser's old database, once nothing in it is still to be moved or backed up. It is the last
// step of a load, after the steps that move playbooks and EMAs and remove the other records
// (playbookStore.ts, looseDrawings.ts, looseTrades.ts, browserCopies.ts, oldTags.ts). Some of those give up
// quietly, so nothing is taken for done: every table is read again here. If anything is left, the database
// stays, the user is told why, and the next page load tries again.
//
// The display choices are copied to localStorage first (preferences.ts), and every setting goes in a backup.
// A tab still running the older app lets go of the database and, on its next save, makes a new one; the next
// load here deals with that one in the same way.

import {
  DELETED_PLAYBOOKS_SETTING, DELETED_TAGS_SETTING, checkNotHeldOpen, deleteOldDatabase, hasOldDatabase, withOldDatabase,
  type BacktesterDB,
} from '../db/database';
import { backUpBeforeRemoval, createRemoval } from './backups';
import { keepPreferences } from './preferences';
import { checkServer } from './serverStatus';

/** What is still to be moved or backed up, in words. */
async function unhandled(db: BacktesterDB): Promise<string[]> {
  const left: string[] = [];
  for (const table of db.tables) {
    if (table.name === 'settings') continue;   // below
    const count = await table.count();
    if (count > 0) left.push(`${count} in "${table.name}"`);
  }
  const deletedPlaybooks = (await db.settings.get(DELETED_PLAYBOOKS_SETTING))?.value as string[] | undefined;
  if (deletedPlaybooks?.length) left.push('deleted playbooks');
  if (await db.settings.get(DELETED_TAGS_SETTING)) left.push('deleted tags');
  return left;
}

async function check(db: BacktesterDB): Promise<void> {
  const left = await unhandled(db);
  if (left.length > 0) throw new Error(`it still holds records that were not moved or backed up (${left.join(', ')})`);
}

async function remove(db: BacktesterDB | null, onStart: () => void): Promise<void> {
  checkNotHeldOpen();
  if (!db) return;
  if (await checkServer() !== 'ok') throw new Error('the server could not be reached');
  await check(db);
  await keepPreferences(db);
  const settings = await db.settings.toArray();
  if (settings.length > 0) {
    await backUpBeforeRemoval('before-removing-browser-database', {
      'browser-settings': Object.fromEntries(settings.map(s => [s.key, s])),
    });
  }
  // Read again: a tab running the older app can have saved something meanwhile.
  await check(db);
  if (JSON.stringify(await db.settings.toArray()) !== JSON.stringify(settings)) {
    throw new Error('it was changed in another window meanwhile');
  }
  onStart();
  await deleteOldDatabase(db);
}

/** Callers at the same time share one pass. */
export const removeBrowserDatabase = createRemoval('databaseError', async onStart => {
  try {
    await withOldDatabase(db => remove(db, onStart));
  } catch (e) {
    if (await hasOldDatabase()) throw e;   // else another tab has removed it, which is as good
  }
});

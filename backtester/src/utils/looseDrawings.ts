// Removes the drawings from before each backtest kept its own. They were saved per instrument, on the
// server and in each browser, and nothing saves there any more, so whatever is found there goes.

import { withOldDatabase } from '../db/database';
import { backUpBeforeRemoval, createRemoval } from './backups';
import { OLD_DRAWINGS, type OldDrawings, carryOverEmasIn } from './emaStore';
import { checkServer } from './serverStatus';
import { serverDelete, serverListByKey } from './serverStore';

async function listOnServer(): Promise<Record<string, OldDrawings>> {
  const listed = await serverListByKey<OldDrawings>(OLD_DRAWINGS);
  if (!listed) throw new Error('the saved drawings could not be loaded');
  return listed;
}

/** Remove them from the server and this browser. Callers at the same time share one pass. */
export const removeLooseDrawings = createRemoval('drawingRemovalError', onStart => withOldDatabase(async db => {
  // An older server still saves drawings there. The user is told already.
  if (await checkServer() !== 'ok') return;
  const [onServer, here] = [await listOnServer(), db ? await db.drawings.toArray() : []];
  if (Object.keys(onServer).length === 0 && here.length === 0) return;

  await carryOverEmasIn(onServer, here);   // on every pass: an older tab can have saved some since the last
  await backUpBeforeRemoval('before-removing-loose-drawings', { [OLD_DRAWINGS]: Object.fromEntries(here.map(d => [d.symbol, d.data])) });
  // Only what the backup holds. A tab still running the older app can be changing them.
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const changed = new Error('some were changed in another window meanwhile');
  const left = await listOnServer();   // the other profile may have removed some
  if (Object.entries(left).some(([symbol, drawings]) => !same(drawings, onServer[symbol]))) throw changed;
  onStart();
  for (const symbol of Object.keys(left)) {
    if (!(await serverDelete(OLD_DRAWINGS, symbol))) throw new Error('the server stopped answering part way');
  }
  if (!db) return;
  await db.transaction('rw', db.drawings, async () => {
    for (const { symbol, data } of here) {
      const now = await db.drawings.get(symbol);
      if (now && same(now.data, data)) await db.drawings.delete(symbol);
    }
  });
  if (await db.drawings.count() > 0) throw changed;
}));

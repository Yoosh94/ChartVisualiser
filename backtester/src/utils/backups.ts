// Extra backups, made on the server before records are removed (POST /api/backups in server/index.mjs),
// and what every such removal has in common.

import { useServerStatus } from './serverStatus';

/**
 * Back up all of the server's saved data now, with this browser's own copies of what is to be removed, as
 * { collection: { key: record } }. Throws when it could not be made: then nothing may be removed.
 */
export async function backUpBeforeRemoval(reason: string, browserRecords: Record<string, Record<string, unknown>> = {}): Promise<void> {
  let error = 'the server did not answer';
  try {
    const resp = await fetch('/api/backups', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason, records: browserRecords }),
    });
    const reply = (await resp.json()) as { folder?: string; error?: string };
    if (resp.ok && reply.folder) return;
    error = reply.error ?? error;
  } catch (e) {
    if (e instanceof RangeError) error = 'there is too much to back up at once';
  }
  throw new Error(`the backup failed (${error})`);
}

/** A removal failed with no way to know whether anything was deleted. */
export class RemovalUnknown extends Error {}

/**
 * A removal that callers at the same time share, and that reports what went wrong in `errorField`.
 * `remove` calls `onStart` once the backup is made, just before the first deletion.
 */
export function createRemoval<A extends unknown[] = []>(
  errorField: 'removalError' | 'drawingRemovalError' | 'copiesError' | 'oldTagsError' | 'playbookMoveError' | 'databaseError',
  remove: (onStart: () => void, ...args: A) => Promise<void>,
): (...args: A) => Promise<void> {
  let removing: Promise<void> | null = null;
  return (...args) => {
    removing ??= (async () => {
      let started = false;
      let error: string | null = null;
      try {
        await remove(() => { started = true; }, ...args);
      } catch (e) {
        const why = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '');
        if (started) error = `${why}. The backup holds all of them.`;
        else if (e instanceof RemovalUnknown) error = `${why}. Some may have been removed, only after a backup.`;
        else error = `${why}. Nothing was deleted.`;
      }
      useServerStatus.setState({ [errorField]: error });
    })().finally(() => { removing = null; });
    return removing;
  };
}

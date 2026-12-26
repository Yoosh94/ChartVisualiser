// Extra backups, made on the server before records are removed (POST /api/backups in server/index.mjs).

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

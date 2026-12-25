// Writes documents to disk so that an interrupted save never leaves a half-written file, and refuses a
// save made from an outdated copy.
//
// A write goes to `<file>.tmp` and is then renamed over the document, so a reader (or a restart) sees
// the old version or the new one. Writes to one document run one at a time.

import fsp from 'node:fs/promises';
import path from 'node:path';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Rename, trying again while Windows reports the target as in use (a reader or a virus scan). */
export async function renameWithRetry(from, to, { tries = 10, delayMs = 20 } = {}) {
  for (let left = tries; ; left--) {
    try {
      return await fsp.rename(from, to);
    } catch (e) {
      if (left <= 1 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
      await wait(delayMs);
    }
  }
}

async function writeAtomic(file, text) {
  const tmp = `${file}.tmp`;
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const handle = await fsp.open(tmp, 'w');
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await renameWithRetry(tmp, file);
}

/** The document on disk, or null when there is none that can be read. */
async function readDoc(file) {
  let text;
  try {
    text = await fsp.readFile(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const revisionOf = (doc) => Number(doc?.revision ?? 0);

export function createDocStore() {
  const queues = new Map();   // file -> the last operation queued for it

  function inTurn(file, run) {
    const result = (queues.get(file) ?? Promise.resolve()).then(run);
    const tail = result.catch(() => {}).then(() => {
      if (queues.get(file) === tail) queues.delete(file);
    });
    queues.set(file, tail);
    return result;
  }

  return {
    /**
     * Save a document. Resolves to `{ doc, text }` as written.
     *
     * With `versioned`, the save must carry the revision the document has on disk (none counts as 0),
     * and the document is written with the next one. Any other save changes nothing and resolves to
     * `{ refused: true, current }`.
     */
    put(file, body, { versioned = false } = {}) {
      return inTurn(file, async () => {
        let doc = body ?? null;
        if (versioned) {
          const current = await readDoc(file);
          if (current && revisionOf(current) !== revisionOf(doc)) return { refused: true, current };
          doc = { ...doc, revision: revisionOf(current) + 1 };
        }
        const text = JSON.stringify(doc);
        await writeAtomic(file, text);
        return { doc: JSON.parse(text), text };
      });
    },

    /** Delete a document. One that is already gone is fine. */
    remove(file) {
      return inTurn(file, () => fsp.rm(file, { force: true }));
    },
  };
}

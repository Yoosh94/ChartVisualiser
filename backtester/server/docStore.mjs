// Writes documents to disk so that an interrupted save never leaves a half-written file, and refuses a
// save made from an outdated copy.
//
// A write goes to `<file>.tmp` and is then renamed over the document, so a reader (or a restart) sees
// the old version or the new one. Writes to one document run one at a time.

import fsp from 'node:fs/promises';
import path from 'node:path';

/** A document's key or collection as a file name. */
export const safeName = (s) => String(s).replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 128) || '_';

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
     *
     * `rebase` can bring the body up to date with the document on disk before anything is checked.
     * `before` runs ahead of the save, with the document on disk; if it throws, nothing is saved, and if
     * it resolves to false, the save is refused in the same way.
     * `after` runs once the document is saved. No other save of the document runs in between.
     */
    put(file, body, { versioned = false, rebase, before, after } = {}) {
      return inTurn(file, async () => {
        let doc = body ?? null;
        const current = versioned || before ? await readDoc(file) : null;
        if (rebase) doc = rebase(current, doc);
        if (await before?.(current) === false) return { refused: true, current };
        if (versioned) {
          // `after` names saves the page had sent without an answer. If the last save is one of them, this
          // one follows it.
          const { after: follows, ...rest } = doc;
          const isNext = !current || revisionOf(current) === revisionOf(doc)
            || (current.saveId !== undefined && Array.isArray(follows) && follows.includes(current.saveId));
          if (!isNext) return { refused: true, current };
          doc = { ...rest, revision: revisionOf(current) + 1 };
        }
        const text = JSON.stringify(doc);
        await writeAtomic(file, text);
        const saved = { doc: JSON.parse(text), text };
        await after?.(saved.doc);
        return saved;
      });
    },

    /**
     * Change a document from what is on disk, with no other save in between, and give it the next revision.
     * `change` gets the document (null when there is none) and returns the new one, or undefined to leave
     * it. Resolves to the document written, or null.
     */
    update(file, change) {
      return inTurn(file, async () => {
        const current = await readDoc(file);
        const next = change(current);
        if (next === undefined) return null;
        const doc = { ...next, revision: revisionOf(current) + 1 };
        await writeAtomic(file, JSON.stringify(doc));
        return doc;
      });
    },

    /** Use a document (null when there is none) while no save of it is under way. */
    read(file, use) {
      return inTurn(file, async () => use(await readDoc(file)));
    },

    /** Delete a document. One that is already gone is fine. */
    remove(file) {
      return inTurn(file, () => fsp.rm(file, { force: true }));
    },
  };
}

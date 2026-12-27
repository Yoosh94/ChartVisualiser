// Dated copies of all saved data: one per calendar day of this computer, and one before anything is
// removed in bulk.
//
// A copy is built as `<name>.partial` and renamed when it is complete, so a folder without `.partial`
// is always a whole backup. Backups are never deleted.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { renameWithRetry, safeName } from './docStore.mjs';

const CHECK_EVERY_MS = 60_000;

/** The computer's own calendar day, YYYY-MM-DD. */
export function localDay(date) {
  const two = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/**
 * Where backups go. The live data folder is backed up beside the repo; any other data folder (a scratch
 * one, for trying a change) gets its own folder next to it, so it never mixes with the live backups.
 */
export function backupFolderFor(dataDir, { liveDataDir, repoDir }) {
  if (path.resolve(dataDir) === path.resolve(liveDataDir)) {
    return path.join(path.dirname(path.resolve(repoDir)), `${path.basename(repoDir)}-backups`);
  }
  return `${path.resolve(dataDir)}-backups`;
}

async function exists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
}

/** Copy a folder. Files the server deletes meanwhile are left out, and so are unfinished writes. */
async function copyFolder(from, to) {
  await fsp.mkdir(to, { recursive: true });
  const entries = await fsp.readdir(from, { withFileTypes: true });
  for (const entry of entries.filter((e) => e.isDirectory())) {
    await copyFolder(path.join(from, entry.name), path.join(to, entry.name));
  }
  const files = entries.filter((e) => e.isFile() && !e.name.endsWith('.tmp'));
  let next = 0;
  const worker = async () => {
    while (next < files.length) {
      const { name } = files[next++];
      try {
        await fsp.copyFile(path.join(from, name), path.join(to, name));
      } catch (e) {
        if (e.code !== 'ENOENT' || await exists(path.join(from, name))) throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: 16 }, worker));
}

/** Where a backup keeps a browser's copy of a record that the server also has. */
const BROWSER_COPIES = 'browser-copies';

/** A folder name made of plain words, so nothing can be written outside the backup. */
function plainName(name) {
  if (!/^[a-z][a-z-]*$/.test(name)) throw new Error(`not a valid name: ${name}`);
  return name;
}

/**
 * Lets saves run together, but never during a backup: a backtest and its trades are separate files, and
 * a copy made between them would not agree with itself.
 */
export function createGate() {
  const writing = new Set();
  let quiet = null;
  return {
    async write(run) {
      while (quiet) await quiet;
      const result = run();
      writing.add(result);
      try {
        return await result;
      } finally {
        writing.delete(result);
      }
    },
    async quietly(run) {
      while (quiet) await quiet;
      let release;
      quiet = new Promise((resolve) => { release = resolve; });
      try {
        await Promise.allSettled([...writing]);
        return await run();
      } finally {
        quiet = null;
        release();
      }
    },
  };
}

/**
 * @param {{ dataDir: string, backupDir: string, now?: () => Date, log?: Pick<Console, 'log' | 'error'>,
 *   quietly?: <T>(run: () => Promise<T>) => Promise<T> }} options `quietly` runs a copy with no saves under way
 */
export function createBackups({ dataDir, backupDir, now = () => new Date(), log = console, quietly = (run) => run() }) {
  let error = null;
  let running = null;
  let doneDay = null;
  let timer = null;

  async function backUp() {
    const day = localDay(now());
    if (day === doneDay) return;
    try {
      const target = path.join(backupDir, `server-data-${day}`);
      if (!(await exists(target))) {
        if (!(await exists(dataDir))) return;   // nothing saved yet
        const partial = `${target}.partial`;
        await fsp.rm(partial, { recursive: true, force: true });
        await quietly(() => copyFolder(dataDir, partial));
        await renameWithRetry(partial, target);
        log.log(`Backed up saved data to ${target}`);
      }
      doneDay = day;
      error = null;
    } catch (e) {
      if (!error) log.error(`[backup] failed: ${e?.message || e}`);
      error = String(e?.message || e);
    }
  }

  /** A free folder name for a backup made at this moment. */
  async function newFolder(reason) {
    const at = now();
    const clock = at.toTimeString().slice(0, 8).replaceAll(':', '');
    const name = path.join(backupDir, `server-data-${localDay(at)}-${clock}-${plainName(reason)}`);
    for (let n = 1; ; n++) {
      const folder = n === 1 ? name : `${name}-${n}`;
      if (!(await exists(folder)) && !(await exists(`${folder}.partial`))) return folder;
    }
  }

  return {
    /**
     * Make an extra backup now, before records are removed. `browserRecords` holds what the browser is
     * about to remove, as { collection: { key: record } }. A record the server does not have goes in with
     * the server's own, so a server started on the backup shows it. Resolves to the new folder, and
     * throws when any of it could not be written. `then` runs once the backup is whole, before any other
     * save is let in.
     */
    beforeRemoval(reason, browserRecords = {}, then) {
      return quietly(async () => {
        const folder = await newFolder(reason);
        const partial = `${folder}.partial`;
        await fsp.mkdir(partial, { recursive: true });
        if (await exists(dataDir)) await copyFolder(dataDir, partial);
        for (const [collection, records] of Object.entries(browserRecords)) {
          for (const [key, record] of Object.entries(records)) {
            const file = path.join(plainName(collection), `${safeName(key)}.json`);
            const place = await exists(path.join(partial, file)) ? path.join(BROWSER_COPIES, file) : file;
            await fsp.mkdir(path.dirname(path.join(partial, place)), { recursive: true });
            await fsp.writeFile(path.join(partial, place), JSON.stringify(record), { flag: 'wx' });
          }
        }
        await renameWithRetry(partial, folder);
        log.log(`Backed up saved data to ${folder}`);
        await then?.();
        return folder;
      });
    },
    /** Why today's backup is missing, or null. */
    get error() { return error; },
    /** Make today's backup if there is none yet. */
    run() {
      running ??= backUp().finally(() => { running = null; });
      return running;
    },
    /** Back up now, and again when the day changes or after a failure. */
    start() {
      timer ??= setInterval(() => { void this.run(); }, CHECK_EVERY_MS);
      return this.run();
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
  };
}

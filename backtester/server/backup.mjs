// A dated copy of all saved data, once per calendar day of this computer.
//
// The copy is built as `server-data-<date>.partial` and renamed when it is complete, so a folder named
// `server-data-<date>` is always a whole backup. Backups are never deleted.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { renameWithRetry } from './docStore.mjs';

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

/**
 * @param {{ dataDir: string, backupDir: string, now?: () => Date, log?: Pick<Console, 'log' | 'error'> }} options
 */
export function createDailyBackup({ dataDir, backupDir, now = () => new Date(), log = console }) {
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
        await copyFolder(dataDir, partial);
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

  return {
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

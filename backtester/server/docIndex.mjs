// In-memory copy of one document-store collection (server/data/<collection>/*.json).
//
// GET /api/store/trades used to read and parse every file on each call — 1.5-1.8 s with ~2.5k
// trades, paid by every page load in both Chrome profiles (syncTradesFromServer). The collection is
// now read once at startup and kept current by the store's own PUT/DELETE routes, plus a watch on
// the directory for files written by anything else (import_trades.py --mode files, or a script
// writing server/data directly), so the list still matches what is on disk.
//
// Nothing here changes what the list returns: the same parsed documents, tombstones included,
// corrupt or half-written files skipped, in the order a directory read returned them (NTFS sorts
// names case-insensitively).

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const byName = (a, b) => {
  const A = a.toUpperCase();
  const B = b.toUpperCase();
  return A < B ? -1 : A > B ? 1 : a < b ? -1 : a > b ? 1 : 0;
};

/**
 * @param {string} dir the collection's directory
 * @param {{ debounceMs?: number, log?: Pick<Console, 'warn' | 'error'> }} [options]
 */
export function createDocIndex(dir, { debounceMs = 50, log = console } = {}) {
  const docs = new Map();    // key (file name without .json) -> parsed document
  const texts = new Map();   // key -> file text, to tell a real change from the echo of our own write
  const gens = new Map();    // key -> bumped on every change, so a slow re-read can't undo a newer write
  const timers = new Map();  // key -> pending debounced re-read
  const instance = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  let version = 0;
  let sorted = null;
  let json = null;
  let ok = false;
  let loading = null;
  let watcher = null;
  let rescanTimer = null;
  let rescanning = null;
  let closed = false;

  const fileOf = (key) => path.join(dir, `${key}.json`);
  const keyOf = (name) => (name.endsWith('.json') ? name.slice(0, -5) : null);
  const gen = (key) => gens.get(key) ?? 0;

  function changed() {
    version++;
    sorted = null;
    json = null;
  }

  function store(key, doc, text) {
    docs.set(key, doc);
    texts.set(key, text);
    gens.set(key, gen(key) + 1);
    changed();
  }

  function drop(key) {
    gens.set(key, gen(key) + 1);
    if (!docs.has(key)) return;
    docs.delete(key);
    texts.delete(key);
    changed();
  }

  /** Every *.json file in the directory: its keys, and the text + document of each that parses. */
  async function readAll() {
    let names;
    try {
      names = await fsp.readdir(dir);
    } catch (e) {
      if (e.code === 'ENOENT') names = [];   // no document written yet
      else throw e;
    }
    const keys = names.map(keyOf).filter(Boolean);
    const read = new Map();
    let next = 0;
    const worker = async () => {
      while (next < keys.length) {
        const key = keys[next++];
        try {
          const text = await fsp.readFile(fileOf(key), 'utf8');
          read.set(key, { text, doc: JSON.parse(text) });
        } catch { /* a corrupt/partial file is skipped, as the per-request read always did */ }
      }
    };
    await Promise.all(Array.from({ length: 16 }, worker));
    return { keys: new Set(keys), read };
  }

  /** Bring the index in line with the directory. A key written through set()/remove() while the
   *  directory was being read keeps that newer state. */
  async function syncWithDisk() {
    const before = new Map([...gens]);
    const { keys, read } = await readAll();
    const untouched = (key) => gen(key) === (before.get(key) ?? 0);
    for (const [key, { text, doc }] of read) {
      if (untouched(key) && texts.get(key) !== text) store(key, doc, text);
    }
    for (const key of [...docs.keys()]) {
      if (!keys.has(key) && untouched(key)) drop(key);
    }
  }

  function load() {
    if (!loading) {
      loading = syncWithDisk()
        .then(() => {
          ok = true;
          arm();
        })
        .catch((e) => {
          log.error(`[store] could not read ${dir}: ${e?.message || e}`);
        })
        .finally(() => {
          loading = null;
        });
    }
    return loading;
  }

  async function refresh(key) {
    const g = gen(key);
    let text;
    try {
      text = await fsp.readFile(fileOf(key), 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT' && gen(key) === g) drop(key);
      return;
    }
    if (gen(key) !== g || texts.get(key) === text) return;
    let doc;
    try {
      doc = JSON.parse(text);
    } catch {
      return;   // caught mid-write: the rest of the write fires another change event
    }
    store(key, doc, text);
  }

  function schedule(key) {
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => {
      timers.delete(key);
      refresh(key).catch((e) => log.error(`[store] re-read ${key} failed: ${e?.message || e}`));
    }, debounceMs));
  }

  function scheduleRescan() {
    clearTimeout(rescanTimer);
    rescanTimer = setTimeout(() => {
      rescanTimer = null;
      if (rescanning || closed) return;
      rescanning = syncWithDisk()
        .catch((e) => log.error(`[store] re-reading ${dir} failed: ${e?.message || e}`))
        .finally(() => { rescanning = null; });
    }, debounceMs * 4);
  }

  function arm() {
    if (watcher || closed) return;
    try {
      watcher = fs.watch(dir, { persistent: false }, (_event, filename) => {
        // No filename means the OS dropped events (its buffer overflowed) — re-read everything.
        if (!filename) return scheduleRescan();
        const key = keyOf(String(filename));
        if (key) schedule(key);
      });
      watcher.on('error', (e) => {
        log.warn(`[store] watching ${dir} failed (${e?.message || e}); re-reading it`);
        watcher?.close();
        watcher = null;
        scheduleRescan();
        setTimeout(arm, 1000).unref?.();
      });
    } catch (e) {
      // ENOENT: the directory doesn't exist yet — set() arms the watch once a write creates it.
      if (e.code !== 'ENOENT') log.warn(`[store] cannot watch ${dir}: ${e?.message || e}`);
      watcher = null;
    }
  }

  const ready = load();

  return {
    /** Resolves once the first read of the directory has finished (check `ok`). */
    ready,
    /** True once the collection has been read; until then callers should read the disk directly. */
    get ok() { return ok; },
    /** Changes whenever any document does. */
    get version() { return version; },
    /** A validator for the list as it stands — distinct across server restarts. */
    get etag() { return `W/"${instance}-${version}"`; },
    /** Retry the initial read if it failed. */
    ensureLoaded() { return ok ? Promise.resolve() : load(); },
    /** Every document, in file-name order. Treat as read-only: the objects are shared. */
    list() {
      if (!sorted) sorted = [...docs.keys()].sort(byName).map((k) => docs.get(k));
      return sorted;
    },
    /** JSON.stringify(list()), cached until the next change. */
    listJson() {
      if (json == null) json = JSON.stringify(this.list());
      return json;
    },
    /** Record a document the caller has just written to disk as `text`. */
    set(key, doc, text) {
      store(key, doc, text);
      arm();
    },
    /** Record a document the caller has just deleted from disk. */
    remove(key) {
      drop(key);
    },
    close() {
      closed = true;
      watcher?.close();
      watcher = null;
      for (const t of timers.values()) clearTimeout(t);
      timers.clear();
      clearTimeout(rescanTimer);
    },
  };
}

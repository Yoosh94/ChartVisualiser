// Trade screenshots served as images, for GET /api/screenshots/:uid[/:chart].
//
// A screenshot document (server/data/trade-screenshots/<uid>.json, ~180 KB) holds up to three charts
// as base64 data URLs. Expanding a trade used to download that whole document and hand the data URLs
// straight to <img>, on every expand. Serving each chart as its own decoded image, with a validator,
// lets the browser fetch it once, keep it in its HTTP cache, and load only the charts on screen.

import fsp from 'node:fs/promises';

/** The charts a document can hold, in the order the trade list shows them. */
export const CHARTS = ['chart15m', 'chart3m', 'chart1m'];

// Raster formats only: an SVG served from this origin could carry script.
const DATA_URL = /^data:(image\/(?:png|webp|jpeg|gif|avif))((?:;[^;,]*)*);base64,/i;

/** `{ contentType, data }` for a base64 image data URL, or null for anything else. */
export function decodeDataUrl(value) {
  if (typeof value !== 'string') return null;
  const m = DATA_URL.exec(value.slice(0, 200));
  if (!m) return null;
  const data = Buffer.from(value.slice(m[0].length), 'base64');
  return data.length ? { contentType: m[1].toLowerCase(), data } : null;
}

/** A validator for a document's current version, from its size and mtime — no read needed. */
export function versionTag(stat) {
  return `${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}`;
}

/**
 * @param {(uid: string) => string} fileOf path of a uid's screenshot document
 * @param {{ cacheSize?: number }} [options] decoded documents kept in memory (LRU)
 */
export function createScreenshotStore(fileOf, { cacheSize = 24 } = {}) {
  const cache = new Map();     // uid -> { tag, charts: Map<chart, { contentType, data }> }
  const inflight = new Map();  // `${uid}|${tag}` -> Promise of the same

  function remember(uid, entry) {
    cache.delete(uid);
    cache.set(uid, entry);
    while (cache.size > cacheSize) cache.delete(cache.keys().next().value);
  }

  return {
    /** fs.Stats of a uid's document, or null when it has none. */
    async stat(uid) {
      try {
        const st = await fsp.stat(fileOf(uid));
        return st.isFile() ? st : null;
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    },

    /** The decoded charts of a uid's document as of `stat`. Concurrent calls share one read. */
    async load(uid, stat) {
      const tag = versionTag(stat);
      const hit = cache.get(uid);
      if (hit?.tag === tag) {
        remember(uid, hit);
        return hit;
      }
      const key = `${uid}|${tag}`;
      if (!inflight.has(key)) {
        inflight.set(key, (async () => {
          const doc = JSON.parse(await fsp.readFile(fileOf(uid), 'utf8'));
          const charts = new Map();
          for (const chart of CHARTS) {
            const img = decodeDataUrl(doc?.[chart]);
            if (img) charts.set(chart, img);
          }
          const entry = { tag, charts };
          remember(uid, entry);
          return entry;
        })().finally(() => inflight.delete(key)));
      }
      return inflight.get(key);
    },
  };
}

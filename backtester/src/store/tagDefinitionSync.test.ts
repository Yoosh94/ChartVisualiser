import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from './useStore';
import { db, addDeletedTagDefinition, getDeletedTagDefinitions } from '../db/database';
import { tagSyncDirection } from '../utils/tagSync';
import type { TagDefinition } from '../types';

// ---------------------------------------------------------------------------
// In-memory stand-in for the Node document store (server/index.mjs), behind a stubbed fetch
// ---------------------------------------------------------------------------

const TAGS = 'tag-definitions';

/** collection -> key -> document, as server/data/<collection>/<key>.json would hold them. */
const server = new Map<string, Map<string, unknown>>();
/** "collection/key" of every PUT the app made, in order. */
const puts: string[] = [];
let serverDown = false;

function reply(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (serverDown) throw new TypeError('fetch failed');
  const match = String(input).match(/^\/api\/store\/([^/]+)(?:\/([^/]+))?$/);
  if (!match) return reply({ error: 'not found' }, 404);
  const collection = decodeURIComponent(match[1]);
  const docs = server.get(collection) ?? new Map<string, unknown>();
  server.set(collection, docs);
  if (match[2] === undefined) return reply([...docs.values()]);
  const key = decodeURIComponent(match[2]);
  if (init?.method === 'PUT') {
    docs.set(key, JSON.parse(String(init.body)));
    puts.push(`${collection}/${key}`);
    return reply({ ok: true });
  }
  if (init?.method === 'DELETE') {
    docs.delete(key);
    return reply({ ok: true });
  }
  return reply(docs.get(key) ?? null);
}

/** A tag document as another browser (or an importer script) would have written it. */
function putServerTag(doc: Record<string, unknown>) {
  const docs = server.get(TAGS) ?? new Map<string, unknown>();
  docs.set(String(doc.id), doc);
  server.set(TAGS, docs);
}

function serverTag(id: string): TagDefinition | undefined {
  return server.get(TAGS)?.get(id) as TagDefinition | undefined;
}

/** Let fire-and-forget server writes finish. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const sync = () => useStore.getState().syncTagDefinitionsFromServer();

beforeEach(async () => {
  server.clear();
  puts.length = 0;
  serverDown = false;
  vi.stubGlobal('fetch', fakeFetch);
  await Promise.all([db.tagDefinitions.clear(), db.settings.clear()]);
  useStore.setState({ tagDefinitions: [], zoneTags: [], patternTags: [], interactionTags: [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Tag definitions travel between browser profiles through the server
// ---------------------------------------------------------------------------

describe('tag definition sync', () => {
  it('seeds the defaults on load and publishes them for the other profile', async () => {
    await useStore.getState().loadTagDefinitions();

    const local = await db.tagDefinitions.toArray();
    expect(local.length).toBeGreaterThan(0);
    expect([...(server.get(TAGS)?.keys() ?? [])].sort()).toEqual(local.map(t => t.id).sort());
  });

  it('pulls a tag created in another browser, keeping its timestamp', async () => {
    // e.g. written by the other profile, or by an importer script straight to the server.
    putServerTag({
      id: '10ema-fixed', name: '10EMA fixed', type: 'pattern', color: '#4a9eff',
      updatedAt: '2026-09-27T00:00:00.000Z',
    });

    await useStore.getState().loadTagDefinitions();

    expect(useStore.getState().patternTags.map(t => t.name)).toContain('10EMA fixed');
    expect((await db.tagDefinitions.get('10ema-fixed'))?.updatedAt)
      .toEqual(new Date('2026-09-27T00:00:00.000Z'));
    // Stamping "now" on the pulled row would make it look newer and push it straight back up.
    puts.length = 0;
    await sync();
    expect(puts).toEqual([]);
  });

  it('pushes a new tag as soon as it is added', async () => {
    await useStore.getState().addTagDefinition('Asia H', 'zone', '#38bdf8');
    await settle();

    expect(serverTag('asia-h')).toMatchObject({ id: 'asia-h', name: 'Asia H', type: 'zone', color: '#38bdf8' });
    expect(serverTag('asia-h')?.updatedAt).toBeDefined();
  });

  it('tombstones a deleted tag instead of removing the server document', async () => {
    await useStore.getState().addTagDefinition('Sweep', 'interaction');

    await useStore.getState().removeTagDefinition('sweep');
    await settle();

    expect(await db.tagDefinitions.get('sweep')).toBeUndefined();
    expect(serverTag('sweep')?.deletedAt).toBeDefined();
  });

  it('drops a tag that was deleted in another browser, and does not push it back', async () => {
    await db.tagDefinitions.add({ id: 'sweep', name: 'Sweep', type: 'interaction' });   // predates syncing
    putServerTag({ id: 'sweep', name: 'Sweep', type: 'interaction', deletedAt: '2026-09-20T00:00:00.000Z' });

    await sync();

    expect(await db.tagDefinitions.get('sweep')).toBeUndefined();
    expect(useStore.getState().interactionTags.map(t => t.id)).not.toContain('sweep');
    expect(serverTag('sweep')?.deletedAt).toBeDefined();
    expect(puts).toEqual([]);
  });

  it('keeps a delete made while the server was down, and publishes it once the server is back', async () => {
    putServerTag({ id: 'pdh', name: 'PDH', type: 'zone', updatedAt: '2026-09-01T00:00:00.000Z' });
    await useStore.getState().loadTagDefinitions();

    serverDown = true;
    await useStore.getState().removeTagDefinition('pdh');
    serverDown = false;
    await sync();

    // The server's still-live copy must not resurrect it; the delete reaches the server instead.
    expect(await db.tagDefinitions.get('pdh')).toBeUndefined();
    expect(serverTag('pdh')?.deletedAt).toBeDefined();
  });

  it('lets a deleted tag be re-created here, overriding the old tombstone', async () => {
    // Re-creating a tag yields the same slugified id, so a delete must not win forever.
    putServerTag({ id: 'pdh', name: 'PDH', type: 'zone', deletedAt: '2026-09-01T00:00:00.000Z' });

    await useStore.getState().addTagDefinition('PDH', 'zone');
    await sync();

    expect(await db.tagDefinitions.get('pdh')).toBeDefined();
    expect(serverTag('pdh')?.deletedAt).toBeUndefined();
  });

  it('pulls a tag re-created in another browser after this browser deleted it', async () => {
    await addDeletedTagDefinition({ id: 'pdh', name: 'PDH', type: 'zone', deletedAt: new Date('2026-09-01T00:00:00Z') });
    putServerTag({ id: 'pdh', name: 'PDH', type: 'zone', updatedAt: '2026-09-10T00:00:00.000Z' });

    await sync();

    expect(await db.tagDefinitions.get('pdh')).toBeDefined();
    expect((await getDeletedTagDefinitions()).has('pdh')).toBe(false);
  });

  it('takes whichever copy of a tag was changed most recently', async () => {
    await db.tagDefinitions.bulkAdd([
      { id: 'pdh', name: 'PDH', type: 'zone', color: '#111111', updatedAt: new Date('2026-09-01T00:00:00Z') },
      { id: 'pdl', name: 'PDL', type: 'zone', color: '#333333', updatedAt: new Date('2026-09-05T00:00:00Z') },
    ]);
    putServerTag({ id: 'pdh', name: 'PDH', type: 'zone', color: '#222222', updatedAt: '2026-09-02T00:00:00.000Z' });
    putServerTag({ id: 'pdl', name: 'PDL', type: 'zone', color: '#444444', updatedAt: '2026-09-04T00:00:00.000Z' });

    await sync();

    expect((await db.tagDefinitions.get('pdh'))?.color).toBe('#222222');   // server newer → pulled
    expect(serverTag('pdl')?.color).toBe('#333333');                     // local newer → pushed
  });

  it('leaves two copies that both predate syncing as each browser has them', async () => {
    // Same slugified name in both profiles, neither stamped — no way to tell which is newer, so
    // neither overwrites the other (and the pair cannot ping-pong).
    await db.tagDefinitions.add({ id: 'pdh', name: 'PDH', type: 'zone', color: '#111111' });
    putServerTag({ id: 'pdh', name: 'pdh', type: 'zone', color: '#222222' });

    await sync();

    expect((await db.tagDefinitions.get('pdh'))?.color).toBe('#111111');
    expect(puts).toEqual([]);
  });

  it('skips a server document that is not a usable definition', async () => {
    putServerTag({ id: 'broken' });   // no name or type

    await sync();

    expect(await db.tagDefinitions.get('broken')).toBeUndefined();
  });

  it('keeps working off the local cache when the server is down', async () => {
    serverDown = true;

    await useStore.getState().loadTagDefinitions();
    await useStore.getState().addTagDefinition('PWH', 'zone');

    expect(useStore.getState().zoneTags.length).toBeGreaterThan(1);
    expect(useStore.getState().zoneTags.map(t => t.id)).toContain('pwh');
    expect(await db.tagDefinitions.get('pwh')).toBeDefined();
  });

  it('shares one pass between concurrent syncs', async () => {
    // React StrictMode mounts the app twice in dev, so two loads can race.
    await db.tagDefinitions.add({ id: 'pdh', name: 'PDH', type: 'zone' });

    await Promise.all([sync(), sync()]);

    expect(puts.filter(p => p === `${TAGS}/pdh`)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// tagSyncDirection
// ---------------------------------------------------------------------------

describe('tagSyncDirection', () => {
  const live = (updatedAt?: string): TagDefinition =>
    ({ id: 'x', name: 'X', type: 'zone', updatedAt: updatedAt ? new Date(updatedAt) : undefined });
  const dead = (deletedAt: string): TagDefinition =>
    ({ id: 'x', name: 'X', type: 'zone', deletedAt: new Date(deletedAt) });

  it('moves the newer side, whichever it is', () => {
    expect(tagSyncDirection(live('2026-09-02'), live('2026-09-01'))).toBe('push');
    expect(tagSyncDirection(live('2026-09-01'), dead('2026-09-02'))).toBe('pull');
    expect(tagSyncDirection(dead('2026-09-02'), live('2026-09-01'))).toBe('push');
  });

  it('lets a delete win an exact tie', () => {
    expect(tagSyncDirection(live('2026-09-01'), dead('2026-09-01'))).toBe('pull');
    expect(tagSyncDirection(dead('2026-09-01'), live('2026-09-01'))).toBe('push');
  });

  it('pulls only live tags this browser does not have', () => {
    expect(tagSyncDirection(undefined, live('2026-09-01'))).toBe('pull');
    expect(tagSyncDirection(undefined, dead('2026-09-01'))).toBe('none');
    expect(tagSyncDirection(live(), undefined)).toBe('push');
  });
});

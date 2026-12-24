import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from './useStore';
import { db, getDeletedTradeUids, addDeletedTradeUids } from '../db/database';
import type { Trade } from '../types';

// ---------------------------------------------------------------------------
// In-memory stand-in for the Node document store (server/index.mjs), behind a stubbed fetch
// ---------------------------------------------------------------------------

const TRADES = 'trades';
const SHOTS = 'trade-screenshots';

/** collection -> key -> document, as server/data/<collection>/<key>.json would hold them. */
const server = new Map<string, Map<string, unknown>>();
/** "METHOD collection/key" of every write the app made, in order. */
const writes: string[] = [];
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
    writes.push(`PUT ${collection}/${key}`);
    return reply({ ok: true });
  }
  if (init?.method === 'DELETE') {
    docs.delete(key);
    writes.push(`DELETE ${collection}/${key}`);
    return reply({ ok: true });
  }
  return reply(docs.get(key) ?? null);
}

/** A document as another browser (or the importer) would have written it. */
function putServer(collection: string, key: string, doc: unknown) {
  const docs = server.get(collection) ?? new Map<string, unknown>();
  docs.set(key, JSON.parse(JSON.stringify(doc)));
  server.set(collection, docs);
}

function serverTrade(uid: string): Trade | undefined {
  return server.get(TRADES)?.get(uid) as Trade | undefined;
}

/** A closed trade as it is stored locally and on the server. */
function makeTrade(uid: string, updatedAt = '2026-09-20T10:00:00.000Z', extra: Partial<Trade> = {}): Trade {
  return {
    uid,
    datasetName: 'GOLD_DUKA',
    symbol: 'GOLD_DUKA',
    entryTime: 1767693780,
    entryPrice: 4443.9,
    stopLoss: 4448.28,
    initialStopLoss: 4448.28,
    weightedEntryPrice: 4443.9,
    initialSize: 1,
    currentSize: 0,
    direction: 'short',
    legs: [],
    status: 'closed',
    playbookName: 'raja banks',
    backtestDate: '2026-01-06',
    createdAt: new Date('2026-09-20T09:00:00.000Z'),
    updatedAt: new Date(updatedAt),
    ...extra,
  };
}

const localTrade = (uid: string) => db.trades.where('uid').equals(uid).first();

/** Let fire-and-forget server writes finish. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

const sync = () => useStore.getState().syncTradesFromServer();

beforeEach(async () => {
  server.clear();
  writes.length = 0;
  serverDown = false;
  vi.stubGlobal('fetch', fakeFetch);
  await Promise.all([db.trades.clear(), db.playbooks.clear(), db.settings.clear(), db.tradeScreenshots.clear()]);
  useStore.setState({ trades: [], currentDayTrades: [], playbooks: [], activeTrade: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Trade deletes travel between browser profiles as tombstones
// ---------------------------------------------------------------------------

describe('trade tombstones', () => {
  it('drops the local copy, and its screenshots, when the server holds a tombstone for that uid', async () => {
    const id = await db.trades.add(makeTrade('t1'));
    await db.tradeScreenshots.put({ tradeId: id as number, chart1m: 'data:', entryTime: 1, createdAt: new Date() });
    putServer(TRADES, 't1', { ...makeTrade('t1'), deletedAt: '2026-09-21T00:00:00.000Z' });

    await sync();

    expect(await localTrade('t1')).toBeUndefined();
    expect(await db.tradeScreenshots.get(id as number)).toBeUndefined();
    expect(useStore.getState().trades).toEqual([]);
  });

  it('never pushes a tombstoned uid back up, even from a newer local copy', async () => {
    // A tombstone beats a live copy whatever the timestamps: an edit made after the delete must
    // not bring the trade back.
    await db.trades.add(makeTrade('t1', '2099-01-01T00:00:00.000Z'));
    putServer(TRADES, 't1', { ...makeTrade('t1'), deletedAt: '2026-09-21T00:00:00.000Z' });

    await sync();
    await sync();

    expect(writes.filter(w => w.endsWith(`${TRADES}/t1`))).toEqual([]);
    expect(serverTrade('t1')?.deletedAt).toBeDefined();
    expect((await getDeletedTradeUids()).has('t1')).toBe(true);
  });

  it('still pushes a trade the server has never seen — a missing document is not a delete', async () => {
    // New here, or made while the server was down: it must keep syncing up, never be dropped.
    await db.trades.add(makeTrade('local-only'));
    putServer(TRADES, 'other', { ...makeTrade('other'), deletedAt: '2026-09-21T00:00:00.000Z' });

    await sync();

    expect(await localTrade('local-only')).toBeDefined();
    expect(serverTrade('local-only')?.deletedAt).toBeUndefined();
    expect(serverTrade('local-only')?.entryPrice).toBe(4443.9);
  });

  it('deletes nothing locally when the server is unreachable', async () => {
    await db.trades.add(makeTrade('t1'));
    serverDown = true;

    await sync();

    expect(await localTrade('t1')).toBeDefined();
  });

  it('still pulls a live server trade that is newer than the local copy', async () => {
    await db.trades.add(makeTrade('t1', '2026-09-20T10:00:00.000Z', { comment: 'old' }));
    putServer(TRADES, 't1', makeTrade('t1', '2026-09-22T10:00:00.000Z', { comment: 'edited in the other profile' }));

    await sync();

    expect((await localTrade('t1'))?.comment).toBe('edited in the other profile');
  });

  it('never inserts a tombstone into a profile that did not have the trade', async () => {
    putServer(TRADES, 't1', { ...makeTrade('t1'), deletedAt: '2026-09-21T00:00:00.000Z' });

    await sync();

    expect(await db.trades.count()).toBe(0);
  });

  it('removeTradeById writes a tombstone carrying the whole trade, and drops the screenshots', async () => {
    const trade = makeTrade('t1');
    trade.id = await db.trades.add(trade) as number;
    useStore.setState({ trades: [trade] });
    putServer(TRADES, 't1', trade);
    putServer(SHOTS, 't1', { chart1m: 'data:' });

    await useStore.getState().removeTradeById(trade.id);
    await settle();

    const tombstone = serverTrade('t1');
    expect(tombstone?.deletedAt).toBeDefined();
    // The whole last document, so a browser still on pre-tombstone code upserts a real trade, not a stub.
    expect(tombstone).toMatchObject({ uid: 't1', entryPrice: 4443.9, backtestDate: '2026-01-06', symbol: 'GOLD_DUKA' });
    expect(server.get(SHOTS)?.has('t1')).toBe(false);
    expect(await db.trades.count()).toBe(0);
    expect((await getDeletedTradeUids()).has('t1')).toBe(true);
  });

  it('tombstones a trade deleted here while the server was down, once it is back', async () => {
    // The server still holds the live copy; without this, the other profile would keep it forever.
    putServer(TRADES, 't1', makeTrade('t1'));
    await addDeletedTradeUids(['t1']);

    await sync();

    expect(serverTrade('t1')?.deletedAt).toBeDefined();
    expect(serverTrade('t1')?.entryPrice).toBe(4443.9);
    expect(await db.trades.count()).toBe(0);
  });

  it('drops an open position deleted in another browser, so its next candle cannot re-push it', async () => {
    const open = makeTrade('t1', '2026-09-20T10:00:00.000Z', { status: 'active', currentSize: 1 });
    open.id = await db.trades.add(open) as number;
    useStore.setState({ activeTrade: open });
    putServer(TRADES, 't1', { ...open, deletedAt: '2026-09-21T00:00:00.000Z' });

    await sync();

    expect(useStore.getState().activeTrade).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// A trade sync also brings the tag definitions those trades use
// ---------------------------------------------------------------------------

describe('trade sync pulls tag definitions', () => {
  it('defines tags that reached the server after page load, so they can be filtered on', async () => {
    // As the research importer writes them: trades naming tag ids, plus the definitions.
    await db.tagDefinitions.clear();
    putServer(TRADES, 't1', makeTrade('t1', '2026-09-20T10:00:00.000Z', {
      playbookName: '10ema',
      metadata: { patternTags: ['10ema-trail'], entryZoneTags: ['pdl'], exitZoneTags: [], interactionTags: ['open-air'] },
    }));
    putServer('tag-definitions', '10ema-trail', { id: '10ema-trail', name: '10EMA trail', type: 'pattern', color: '#4a9eff', updatedAt: '2026-09-26T15:33:16.000Z' });
    putServer('tag-definitions', 'pdl', { id: 'pdl', name: 'PDL', type: 'zone', color: '#2dd4bf', updatedAt: '2026-09-26T15:33:16.000Z' });
    putServer('tag-definitions', 'open-air', { id: 'open-air', name: 'Open air', type: 'interaction', color: '#f472b6', updatedAt: '2026-09-26T15:33:16.000Z' });

    await sync();

    const s = useStore.getState();
    expect(s.patternTags.map(t => t.name)).toContain('10EMA trail');
    expect(s.zoneTags.map(t => t.name)).toContain('PDL');
    expect(s.interactionTags.map(t => t.name)).toContain('Open air');
    expect((await db.tagDefinitions.get('pdl'))?.name).toBe('PDL');
  });
});

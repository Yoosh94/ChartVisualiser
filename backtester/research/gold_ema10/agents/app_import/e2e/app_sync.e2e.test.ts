import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { useStore } from '../../../../../src/store/useStore';
import { db, getTradesByDate } from '../../../../../src/db/database';

// ---------------------------------------------------------------------------
// The app's own sync code, on an empty profile, against the scratch store run_e2e.py imported into.
// ---------------------------------------------------------------------------

const SERVER = process.env.E2E_SERVER!;
const manifest = JSON.parse(readFileSync(process.env.E2E_MANIFEST!, 'utf8'));
const imported: string[] = Object.keys(manifest.trades);

let realFetch: typeof fetch;

async function serverDocs(collection: string): Promise<unknown[]> {
  return (await realFetch(`${SERVER}/api/store/${collection}`)).json();
}

async function wholeStore(): Promise<string> {
  return JSON.stringify(await Promise.all(['trades', 'playbooks', 'tag-definitions'].map(serverDocs)));
}

/** What a page load does (App.tsx mount + loadManifest's sync), minus the chart data. */
async function openProfile() {
  await Promise.all([db.trades.clear(), db.playbooks.clear(), db.tagDefinitions.clear(), db.settings.clear()]);
  useStore.setState({ trades: [], playbooks: [], tagDefinitions: [], symbol: 'GOLD_DUKA' });
  const s = useStore.getState();
  await s.loadPlaybooks();
  await s.loadTrades();
  await s.loadTagDefinitions();
  await s.syncPlaybooksFromServer();
  await s.syncTradesFromServer();
}

beforeAll(() => {
  realFetch = globalThis.fetch;
  // serverStore.ts fetches relative /api/store/... URLs (the Vite proxy); send them to the scratch server.
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => realFetch(new URL(String(input), SERVER), init));
});

describe('a Chrome profile opening the app after the import', () => {
  it('pulls the playbook and every trade, and re-points the trades to its own playbook row', async () => {
    await openProfile();

    const playbook = (await db.playbooks.toArray()).find(p => p.name === '10ema');
    expect(playbook?.uid).toBe(manifest.playbook.uid);
    expect(playbook?.description).toMatch(/^Gold \(XAU\/USD\)/);
    for (const uid of imported) {
      const trade = await db.trades.where('uid').equals(uid).first();
      expect(trade?.status).toBe('closed');
      expect(trade?.playbookId).toBe(playbook!.id);
    }
  });

  it("files every trade under its London day — what loadTradesForDate shows when that day is opened", async () => {
    for (const uid of imported) {
      const day = await getTradesByDate('GOLD_DUKA', manifest.trades[uid].backtestDate);
      expect(day.map(t => t.uid)).toContain(uid);
    }
  });

  it('resolves every tag id to a definition of the right type, so the trade list shows names', async () => {
    const { zoneTags, patternTags, interactionTags } = useStore.getState();
    const ids = (defs: { id: string }[]) => new Set(defs.map(d => d.id));
    const zones = ids(zoneTags), patterns = ids(patternTags), interactions = ids(interactionTags);
    for (const uid of imported) {
      const meta = (await db.trades.where('uid').equals(uid).first())!.metadata!;
      expect(meta.entryZoneTags.filter(id => !zones.has(id))).toEqual([]);
      expect(meta.patternTags.filter(id => !patterns.has(id))).toEqual([]);
      expect(meta.interactionTags.filter(id => !interactions.has(id))).toEqual([]);
    }
  });

  it('counts the trades under the playbook in the Playbook stats', async () => {
    await useStore.getState().refreshPlaybookStats();

    const stats = useStore.getState().playbookStats.find(s => s.playbookName === '10ema');
    const trades = await db.trades.where('uid').anyOf(imported).toArray();
    expect(stats?.totalTrades).toBe(imported.length);
    expect(stats?.expectancy).toBeCloseTo(trades.reduce((a, t) => a + t.rMultiple!, 0) / trades.length, 9);
  });

  it('writes nothing back on the next load, nor from the second profile (no sync ping-pong)', async () => {
    const before = await wholeStore();

    const s = useStore.getState();
    await s.syncTagDefinitionsFromServer();
    await s.syncPlaybooksFromServer();
    await s.syncTradesFromServer();
    await openProfile();   // the other Chrome profile: its own, empty IndexedDB

    expect(await wholeStore()).toBe(before);
  });
});

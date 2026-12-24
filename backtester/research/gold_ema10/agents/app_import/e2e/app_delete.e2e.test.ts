import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { useStore } from '../../../../../src/store/useStore';
import { db } from '../../../../../src/db/database';

// ---------------------------------------------------------------------------
// --delete after a profile has already pulled the import: the tombstones must win.
// ---------------------------------------------------------------------------

const SERVER = process.env.E2E_SERVER!;
const manifest = JSON.parse(readFileSync(process.env.E2E_MANIFEST!, 'utf8'));
const imported: string[] = Object.keys(manifest.trades);
const createdTags = Object.entries(manifest.tags as Record<string, { created: boolean }>)
  .filter(([, e]) => e.created).map(([id]) => id);

let realFetch: typeof fetch;

async function serverTrades(): Promise<{ uid: string; deletedAt?: string }[]> {
  return (await realFetch(`${SERVER}/api/store/trades`)).json();
}

async function liveImportedOnServer(): Promise<number> {
  return (await serverTrades()).filter(t => imported.includes(t.uid) && !t.deletedAt).length;
}

beforeAll(() => {
  realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => realFetch(new URL(String(input), SERVER), init));
});

describe('--delete after a profile has synced', () => {
  it('sticks: the profile drops the trades, playbook and tags on its next load, and pushes nothing back', async () => {
    expect(imported.length).toBeGreaterThan(0);
    expect(createdTags.length).toBeGreaterThan(0);
    await Promise.all([db.trades.clear(), db.playbooks.clear(), db.tagDefinitions.clear(), db.settings.clear()]);
    const s = useStore.getState();
    await s.loadTagDefinitions();
    await s.syncPlaybooksFromServer();
    await s.syncTradesFromServer();
    expect(await db.trades.where('uid').anyOf(imported).count()).toBe(imported.length);

    execFileSync(process.env.E2E_PYTHON!, [process.env.E2E_IMPORTER!, '--delete', '--server', SERVER,
      '--data-dir', process.env.E2E_DATA!, '--manifest', process.env.E2E_MANIFEST!]);
    expect(await liveImportedOnServer()).toBe(0);

    // That profile's next page load.
    await s.loadTagDefinitions();
    await s.syncPlaybooksFromServer();
    await s.syncTradesFromServer();

    expect(await db.trades.where('uid').anyOf(imported).count()).toBe(0);
    expect(useStore.getState().trades.filter(t => imported.includes(t.uid!))).toEqual([]);
    expect((await db.playbooks.toArray()).some(p => p.name === '10ema')).toBe(false);
    expect(await db.tagDefinitions.where('id').anyOf(createdTags).count()).toBe(0);
    expect(await liveImportedOnServer()).toBe(0);

    // ...and every later load leaves the tombstones exactly as they are.
    const before = JSON.stringify(await serverTrades());
    await s.syncTradesFromServer();
    expect(JSON.stringify(await serverTrades())).toBe(before);
  });
});

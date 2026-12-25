import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeServer } from '../test/fakeServer';
import { useServerStatus } from './serverStatus';
import {
  resetServerStore, retryUnsaved, serverDelete, serverList, serverListVersioned, serverSave, serverSaveVersioned, watchServer,
} from './serverStore';

let server: FakeServer;
const status = () => useServerStatus.getState();
beforeEach(() => { resetServerStore(); server = new FakeServer(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('failed saves', () => {
  it.each(['trades', 'tag-definitions', 'drawings', 'trade-screenshots'])('counts a failed %s save until it is saved', async (collection) => {
    server.down = true;
    expect(await serverSave(collection, 'a', { n: 1 })).toBe(false);
    expect(status().unsaved).toBe(1);
    await retryUnsaved();
    expect(status().unsaved).toBe(1);
    server.down = false;
    await retryUnsaved();
    expect(status().unsaved).toBe(0);
    expect(server.get(`${collection}/a`)).toEqual({ n: 1 });
  });

  it('counts a failed delete', async () => {
    server.put('trades/a', {});
    server.down = true;
    await serverDelete('trades', 'a');
    expect(status().unsaved).toBe(1);
    server.down = false;
    await retryUnsaved();
    expect(server.get('trades/a')).toBeUndefined();
    expect(status().unsaved).toBe(0);
  });

  it('sends only the latest of several changes to one record', async () => {
    server.down = true;
    await serverSave('trades', 'a', { n: 1 });
    await serverSave('trades', 'a', { n: 2 });
    expect(status().unsaved).toBe(1);
    server.down = false;
    await retryUnsaved();
    expect(server.writes).toEqual(['trades/a']);
    expect(server.get('trades/a')).toEqual({ n: 2 });
  });

  it('says a list is unknown, not empty, when the server is down', async () => {
    server.down = true;
    expect(await serverList('trades')).toBeNull();
  });
});

describe('versioned saves', () => {
  it('saves quick changes one after the other, each on the revision before', async () => {
    const saves = [1, 2, 3].map(n => serverSaveVersioned('playbooks', 'a', { uid: 'a', n }));
    expect(await Promise.all(saves)).toEqual([true, true, true]);
    expect(server.get('playbooks/a')).toMatchObject({ n: 3 });
    expect(status()).toMatchObject({ unsaved: 0, refused: 0 });
  });

  it('is refused when another window saved first, and is not sent again', async () => {
    server.put('playbooks/a', { uid: 'a', n: 1, revision: 1 });
    await serverListVersioned('playbooks');
    server.put('playbooks/a', { uid: 'a', n: 2, revision: 2 });
    expect(await serverSaveVersioned('playbooks', 'a', { uid: 'a', n: 9 })).toBe(false);
    expect(await serverSaveVersioned('playbooks', 'a', { uid: 'a', n: 10 })).toBe(false);
    await serverListVersioned('playbooks');
    await retryUnsaved();
    expect(status()).toMatchObject({ unsaved: 0, refused: 1 });
    expect(server.get('playbooks/a')).toMatchObject({ n: 2 });
  });

  it('is not refused because of its own save whose answer was lost', async () => {
    server.loseNextAnswer = true;
    expect(await serverSaveVersioned('playbooks', 'a', { uid: 'a', n: 1 })).toBe(false);
    expect(await serverSaveVersioned('playbooks', 'a', { uid: 'a', n: 2 })).toBe(true);
    expect(server.get('playbooks/a')).toMatchObject({ n: 2 });
    expect(status()).toMatchObject({ unsaved: 0, refused: 0 });
  });

  it('a list loaded while a change is unsaved does not turn it into a newer one', async () => {
    server.put('playbooks/a', { uid: 'a', n: 1, revision: 1 });
    await serverListVersioned('playbooks');
    server.down = true;
    await serverSaveVersioned('playbooks', 'a', { uid: 'a', n: 9 });
    server.down = false;
    server.put('playbooks/a', { uid: 'a', n: 2, revision: 2 });
    await serverListVersioned('playbooks');
    await retryUnsaved();
    expect(status().refused).toBe(1);
    expect(server.get('playbooks/a')).toMatchObject({ n: 2 });
  });

  it('never sends a versioned save to an older server, which would not check it', async () => {
    server.outdated = true;
    expect(await serverSaveVersioned('playbooks', 'a', { uid: 'a' })).toBe(false);
    expect(await serverSave('trades', 't', {})).toBe(true);
    expect(server.writes).toEqual(['trades/t']);
    expect(status()).toMatchObject({ connection: 'outdated', unsaved: 1 });
  });
});

describe('watching the server', () => {
  it('reports it down at the start, then saves what is waiting and calls back when it is up', async () => {
    vi.useFakeTimers();
    server.down = true;
    const onBack = vi.fn();
    const stop = watchServer(onBack);
    await vi.advanceTimersByTimeAsync(10);
    expect(status().connection).toBe('down');
    await serverSave('trades', 'a', {});
    server.down = false;
    await vi.advanceTimersByTimeAsync(6000);
    expect(status()).toMatchObject({ connection: 'ok', unsaved: 0 });
    expect(onBack).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onBack).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('leaving the page', () => {
  it('asks first only while a change is not saved', async () => {
    const stop = watchServer(() => {});
    const leaves = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(leaves()).toBe(true);
    server.down = true;
    await serverSave('trades', 'a', {});
    expect(leaves()).toBe(false);
    server.down = false;
    await retryUnsaved();
    expect(leaves()).toBe(true);
    stop();
  });
});

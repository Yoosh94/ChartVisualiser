// @vitest-environment node
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDocStore } from './docStore.mjs';

let dir;
let file;
beforeEach(async () => {
  dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'docstore-'));
  file = path.join(dir, 'playbooks', 'a.json');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fsp.rm(dir, { recursive: true, force: true });
});
const onDisk = async () => JSON.parse(await fsp.readFile(file, 'utf8'));

describe('saving a document', () => {
  it('keeps the old record readable when the save is cut off before it finishes', async () => {
    const store = createDocStore();
    await store.put(file, { name: 'old' });
    vi.spyOn(fsp, 'rename').mockRejectedValueOnce(Object.assign(new Error('stopped'), { code: 'EIO' }));
    await expect(store.put(file, { name: 'new' })).rejects.toThrow('stopped');
    expect(await onDisk()).toEqual({ name: 'old' });
    await store.put(file, { name: 'new' });
    expect(await onDisk()).toEqual({ name: 'new' });
  });

  it('tries again while Windows reports the file as in use', async () => {
    const busy = Object.assign(new Error('in use'), { code: 'EPERM' });
    vi.spyOn(fsp, 'rename').mockRejectedValueOnce(busy).mockRejectedValueOnce(busy);
    await createDocStore().put(file, { name: 'x' });
    expect(await onDisk()).toEqual({ name: 'x' });
  });

  it('removes a document, and one that is already gone', async () => {
    const store = createDocStore();
    await store.put(file, {});
    await store.remove(file);
    await store.remove(file);
    await expect(onDisk()).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('versioned documents', () => {
  const versioned = { versioned: true };

  it('numbers each save, starting from a document that has no number yet', async () => {
    const store = createDocStore();
    await store.put(file, { name: 'legacy' });
    expect((await store.put(file, { name: 'a' }, versioned)).doc.revision).toBe(1);
    expect((await store.put(file, { name: 'b', revision: 1 }, versioned)).doc.revision).toBe(2);
  });

  it('refuses a save from an older copy and changes nothing', async () => {
    const store = createDocStore();
    await store.put(file, { name: 'a' }, versioned);
    await store.put(file, { name: 'b', revision: 1 }, versioned);
    for (const outdated of [{ name: 'c', revision: 1 }, { name: 'c' }]) {
      expect(await store.put(file, outdated, versioned)).toEqual({ refused: true, current: { name: 'b', revision: 2 } });
    }
    expect(await onDisk()).toEqual({ name: 'b', revision: 2 });
  });

  it('lets only one of two simultaneous saves of the same copy through', async () => {
    const store = createDocStore();
    const results = await Promise.all(['a', 'b'].map((name) => store.put(file, { name }, versioned)));
    expect(results.map((r) => !!r.refused)).toEqual([false, true]);
    expect((await onDisk()).name).toBe('a');
  });
});

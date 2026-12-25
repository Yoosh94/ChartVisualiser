// @vitest-environment node
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backupFolderFor, createDailyBackup } from './backup.mjs';

let root;
let dataDir;
let backupDir;
let today;
const log = { log: () => {}, error: () => {} };
const make = () => createDailyBackup({ dataDir, backupDir, now: () => today, log });
const read = (day, name) => fsp.readFile(path.join(backupDir, `server-data-${day}`, name), 'utf8');

beforeEach(async () => {
  root = await fsp.mkdtemp(path.join(os.tmpdir(), 'backup-'));
  dataDir = path.join(root, 'data');
  backupDir = path.join(root, 'backups');
  today = new Date(2026, 11, 26, 23, 59);
  await fsp.mkdir(path.join(dataDir, 'playbooks'), { recursive: true });
  await fsp.writeFile(path.join(dataDir, 'playbooks', 'a.json'), 'one');
  await fsp.writeFile(path.join(dataDir, 'playbooks', 'b.json.tmp'), 'unfinished');
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  await fsp.rm(root, { recursive: true, force: true });
});

describe('daily backup', () => {
  it('copies saved data once a day, even when the server starts twice', async () => {
    await make().run();
    await fsp.writeFile(path.join(dataDir, 'playbooks', 'a.json'), 'two');
    await make().run();
    expect(await fsp.readdir(backupDir)).toEqual(['server-data-2026-12-26']);
    expect(await read('2026-12-26', 'playbooks/a.json')).toBe('one');
    expect(await fsp.readdir(path.join(backupDir, 'server-data-2026-12-26', 'playbooks'))).toEqual(['a.json']);
  });

  it('makes a new one after midnight without a restart', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const backup = make();
    await backup.start();
    today = new Date(2026, 11, 27, 0, 0, 30);
    vi.advanceTimersByTime(60_000);
    await backup.run();
    backup.stop();
    expect(await fsp.readdir(backupDir)).toEqual(['server-data-2026-12-26', 'server-data-2026-12-27']);
  });

  it('does not count a backup that was cut off, and redoes it the same day', async () => {
    const partial = path.join(backupDir, 'server-data-2026-12-26.partial');
    await fsp.mkdir(partial, { recursive: true });
    await fsp.writeFile(path.join(partial, 'half.json'), '');
    await make().run();
    expect(await fsp.readdir(backupDir)).toEqual(['server-data-2026-12-26']);
    expect(await fsp.readdir(path.join(backupDir, 'server-data-2026-12-26'))).toEqual(['playbooks']);
  });

  it('reports a failure until a later try works', async () => {
    const backup = make();
    vi.spyOn(fsp, 'copyFile').mockRejectedValueOnce(Object.assign(new Error('disk full'), { code: 'ENOSPC' }));
    await backup.run();
    expect(backup.error).toContain('disk full');
    await backup.run();
    expect(backup.error).toBeNull();
    expect(await read('2026-12-26', 'playbooks/a.json')).toBe('one');
  });
});

describe('where backups go', () => {
  const repoDir = path.join(path.resolve('/'), 'dev', 'ChartVisualiser');
  const liveDataDir = path.join(repoDir, 'backtester', 'server', 'data');

  it('puts live data beside the repo and scratch data beside itself', () => {
    expect(backupFolderFor(liveDataDir, { liveDataDir, repoDir })).toBe(`${repoDir}-backups`);
    const scratch = path.join(path.resolve('/'), 'tmp', 'scratch');
    expect(backupFolderFor(scratch, { liveDataDir, repoDir })).toBe(`${scratch}-backups`);
  });
});

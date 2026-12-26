// @vitest-environment node
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backupFolderFor, createBackups, createGate } from './backup.mjs';

let root;
let dataDir;
let backupDir;
let today;
const log = { log: () => {}, error: () => {} };
const make = () => createBackups({ dataDir, backupDir, now: () => today, log });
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

describe('a backup before records are removed', () => {
  const folder = 'server-data-2026-12-26-235900-before-test';

  it('is made even when there is one from today, and holds what only the browser has', async () => {
    await make().run();
    await fsp.writeFile(path.join(dataDir, 'playbooks', 'a.json'), 'two');
    expect(await make().beforeRemoval('before-test', { playbooks: { a: { from: 'browser' } }, trades: { 't/1': { uid: 't/1' } } }))
      .toBe(path.join(backupDir, folder));
    const file = (name) => fsp.readFile(path.join(backupDir, folder, name), 'utf8');
    expect(await file('playbooks/a.json')).toBe('two');
    expect(await file('browser-copies/playbooks/a.json')).toBe('{"from":"browser"}');
    expect(await file('trades/t_1.json')).toBe('{"uid":"t/1"}');
  });

  it('never replaces another one', async () => {
    await make().beforeRemoval('before-test');
    await make().beforeRemoval('before-test');
    expect(await fsp.readdir(backupDir)).toEqual([folder, `${folder}-2`]);
  });

  it('fails when it cannot be written, and writes nothing outside its folder', async () => {
    await expect(make().beforeRemoval('../x')).rejects.toThrow('not a valid name');
    await expect(make().beforeRemoval('before-test', { '../x': { a: {} } })).rejects.toThrow('not a valid name');
    backupDir = path.join(dataDir, 'playbooks', 'a.json');   // a file, so no folder can be made in it
    await expect(make().beforeRemoval('before-test')).rejects.toThrow();
  });
});

it('no save runs during a backup, and none is lost', async () => {
  const gate = createGate();
  const steps = [];
  const step = (name) => async () => { steps.push(`${name} starts`); await new Promise(r => setTimeout(r, 5)); steps.push(`${name} ends`); };
  await Promise.all([gate.write(step('first')), gate.quietly(step('backup')), gate.write(step('second')), gate.quietly(step('backup 2'))]);
  expect(steps.filter((_, i) => i % 2 === 0).map(s => s.replace(' starts', ''))).toEqual(steps.filter((_, i) => i % 2 === 1).map(s => s.replace(' ends', '')));
  expect(steps).toHaveLength(8);
});

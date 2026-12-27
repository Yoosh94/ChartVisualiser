import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeServer } from '../test/fakeServer';
import type { Trade } from '../types';
import { resetServerStore } from './serverStore';
import { useTags } from './tagStore';

const initial = useTags.getState();
const t = () => useTags.getState();
const trade = { uid: 't1' } as Trade;
let server: FakeServer;

beforeEach(() => {
  resetServerStore();
  useTags.setState(initial, true);
  server = new FakeServer();
  server.put('trades/t1', trade);
});
afterEach(() => vi.unstubAllGlobals());

const tagUid = () => t().tags[0].uid;
/** What another Chrome profile would show after a reload. */
async function reloaded() {
  resetServerStore();
  useTags.setState(initial, true);
  await t().load();
  return { names: t().tags.map(tag => tag.name), record: t().tradeTags.t1 };
}

describe('the shared tags', () => {
  it('are created, put on a trade, renamed and deleted, and the other window sees it', async () => {
    expect(await t().createTag('entry', ' Supply ')).toBe(true);
    const uid = tagUid();
    expect(await t().changeTradeTags(trade, { add: { tag: uid } })).toBe(true);
    expect(await reloaded()).toMatchObject({ names: ['Supply'], record: { tags: [{ tag: uid, by: 'hand' }] } });
    expect(await t().renameTag(uid, 'Supply zone')).toBe(true);
    expect((await reloaded()).names).toEqual(['Supply zone']);
    expect(await t().changeTradeTags(trade, { remove: uid })).toBe(true);
    expect((await reloaded()).record).toMatchObject({ tags: [], removed: [uid] });
    expect(await t().deleteTag(uid)).toBe(true);
    expect((await reloaded()).names).toEqual([]);
    expect(server.get(`tags/${uid}`)).toHaveProperty('deletedAt');
  });

  it('show nothing as changed when the server cannot save it', async () => {
    await t().createTag('entry', 'Supply');
    await t().load();
    server.down = true;
    expect(await t().createTag('exit', 'Target')).toBe(false);
    expect(t().error).toContain('not saved');
    expect(await t().renameTag(tagUid(), 'Other')).toBe(false);
    expect(await t().changeTradeTags(trade, { add: { tag: tagUid() } })).toBe(false);
    expect(await t().deleteTag(tagUid())).toBe(false);
    expect(t().tags.map(tag => tag.name)).toEqual(['Supply']);
    expect(t().tradeTags).toEqual({});
    server.down = false;
    expect(await reloaded()).toMatchObject({ names: ['Supply'], record: undefined });
  });

  it('keep a tag created while the trades\' tags are still loading', async () => {
    let created: Promise<boolean> | undefined;
    server.delay = async (url) => {
      if (url === '/api/store/trade-tags' && !created) await (created = t().createTag('entry', 'Supply'));
    };
    await t().load();
    expect(t().tags.map(tag => tag.name)).toEqual(['Supply']);
  });

  it('keep what something else saved on the trade meanwhile', async () => {
    server.put('trade-tags/t1', { uid: 't1', tags: [{ tag: 'old', by: 'ai' }], removed: [], revision: 1 });
    await t().load();
    server.put('trade-tags/t1', { uid: 't1', tags: [{ tag: 'old', by: 'ai' }, { tag: 'newer', by: 'ai' }], removed: [], revision: 2 });
    expect(await t().changeTradeTags(trade, { add: { tag: 'mine' } })).toBe(true);
    expect(server.get('trade-tags/t1')).toMatchObject({ tags: [{ tag: 'old' }, { tag: 'newer' }, { tag: 'mine' }], revision: 3 });
  });

  it('keep what was saved on the trade while the change was about to be sent', async () => {
    server.put('tags/x', { uid: 'x', side: 'entry', name: 'x', revision: 1 });
    server.put('trade-tags/t1', { uid: 't1', tags: [], removed: [], revision: 1 });
    let done = false;
    server.delay = async (url) => {
      // The list is loaded between reading the record and saving it.
      if (done || url !== '/api/health') return;
      done = true;
      server.put('trade-tags/t1', { uid: 't1', tags: [{ tag: 'ai', by: 'ai' }], removed: [], revision: 2 });
      await t().load();
    };
    expect(await t().changeTradeTags(trade, { add: { tag: 'mine' } })).toBe(true);
    expect(done).toBe(true);
    expect(server.get('trade-tags/t1')).toMatchObject({ tags: [{ tag: 'ai' }, { tag: 'mine' }] });
  });

  it('use the tag of that name that was just made elsewhere', async () => {
    server.put('tags/theirs', { uid: 'theirs', side: 'entry', name: 'supply', revision: 1 });
    expect(await t().createTag('entry', 'Supply')).toBe(true);
    expect(t().error).toBeNull();
    expect(t().tags.map(tag => tag.uid)).toEqual(['theirs']);
  });

  it('refuse a rename made from an older copy', async () => {
    await t().createTag('entry', 'Supply');
    const uid = tagUid();
    server.put(`tags/${uid}`, { ...server.get(`tags/${uid}`), name: 'Theirs', revision: 2 });
    expect(await t().renameTag(uid, 'Mine')).toBe(false);
    expect(t().error).toContain('another window');
    expect(t().tags.map(tag => tag.name)).toEqual(['Theirs']);
  });

  it('say that a deleted trade takes none', async () => {
    server.put('trades/t1', { ...trade, deletedAt: new Date() });
    expect(await t().changeTradeTags(trade, { add: { tag: 'a' } })).toBe(false);
    expect(t().error).toContain('deleted');
  });
});

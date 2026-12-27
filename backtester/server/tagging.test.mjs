// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keywordReply, startFakeOllama } from '../src/test/fakeOllama.mjs';
import { noteParts } from '../src/utils/tradeNotes';
import { createBacktests } from './backtests.mjs';
import { createDocIndex } from './docIndex.mjs';
import { createDocStore, safeName } from './docStore.mjs';
import { isCloudName, localAddress, settingsProblem } from './ollama.mjs';
import { notesOf, readReply } from './tagNotes.mjs';
import { withTagChange } from './tagRules.mjs';
import { createTagging } from './tagging.mjs';
import { createTags } from './tags.mjs';
import { TRADE_FORMAT } from './tradeResults.mjs';

let root;
let ollama;
const fileOf = (collection, key) => path.join(root, collection, `${safeName(key)}.json`);
const readJson = async (collection, key) => JSON.parse(await fs.readFile(fileOf(collection, key), 'utf8').catch(() => 'null'));
const quiet = { log() {}, warn() {}, error() {} };

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'tagging-'));
  ollama = await startFakeOllama();
});
afterEach(async () => {
  await ollama.stop().catch(() => {});
  await fs.rm(root, { recursive: true, force: true });
});

function start(env = {}, options = {}) {
  const store = createDocStore();
  const trades = createDocIndex(path.join(root, 'trades'));
  const backtests = createBacktests({ dir: path.join(root, 'backtests'), fileOf, store, trades, log: quiet });
  const tags = createTags({ fileOf, store });
  const tagging = createTagging({
    fileOf, store, trades, backtests, tags, write: (run) => run(), ready: async () => {},
    env: { TAGGING_OLLAMA_URL: ollama.url, ...env }, log: quiet, ...options,
  });
  let revision = 0;
  return {
    store, backtests, tags, tagging,
    async save(...changes) {
      const saved = await backtests.save('b1', { uid: 'b1', revision, replayTime: 60, tradeChanges: changes, tradeFormat: TRADE_FORMAT });
      expect(saved.refused).toBeUndefined();
      revision = saved.doc.revision;
    },
    async accept(model = 'qwen3.5:4b') {
      await tagging.startCheck(model);
      await vi.waitFor(async () => expect((await tagging.check()).running).toBe(false));
      ollama.requests.length = 0;
      await tagging.accept(model);
      await tagging.pass();
    },
    /** The trade's tags as `side:name(by)`. */
    async shown(uid) {
      const list = await tags.list();
      return ((await readJson('trade-tags', uid))?.tags ?? [])
        .map((t) => { const tag = list.find((d) => d.uid === t.tag); return `${tag.side}:${tag.name}(${t.by})`; }).sort();
    },
  };
}

const ENTRY = 'traded a 15-minute breakdown into a 30-minute supply area';
const trade = (uid, over = {}) => ({
  uid, backtestUid: 'b1', status: 'active', direction: 'short', comment: ENTRY, createdAt: '2026-12-27T00:00:00.000Z',
  actions: [{ type: 'filled', time: 60, price: 100, size: 1, stop: 110, risk: 1 }], ...over,
});
const closed = (uid, over = {}) => trade(uid, {
  status: 'closed', pnl: 12345, closeReason: 'take_profit',
  actions: [
    { type: 'filled', time: 60, price: 100, size: 1, stop: 110, risk: 1 },
    { type: 'added', time: 120, price: 99, size: 1, stop: 110, risk: 1, comment: 'added on the sweep' },
    { type: 'closed', time: 600, price: 80, size: 2, comment: 'reached the demand zone, closed early' },
  ],
  ...over,
});
const userContent = (request) => request.messages.at(-1).content;

describe('before the check is accepted', () => {
  it('tags no trade and leaves the tag list alone, also while the check runs', async () => {
    const server = start();
    await server.save(closed('t1'));
    await server.tagging.pass();
    expect(ollama.requests).toHaveLength(0);
    await server.tagging.startCheck('qwen3.5:4b');
    await vi.waitFor(async () => expect((await server.tagging.check()).running).toBe(false));
    const [run] = (await server.tagging.check()).runs;
    expect(run).toMatchObject({ total: 20, done: 20, problem: null });
    expect(run.items.filter((i) => !i.sample)).toHaveLength(3);
    expect(run.items[0]).toMatchObject({ side: 'entry' });
    expect(run.items.every((i) => Array.isArray(i.tags))).toBe(true);
    await server.tagging.pass();
    expect(await server.tags.list()).toEqual([]);
    expect(await readJson('trade-tags', 't1')).toBeNull();
    expect((await server.tagging.status()).accepted).toBe(false);
  });

  it('can compare two models, and takes no model that has not been checked', async () => {
    ollama.models = ['qwen3.5:4b', 'llama3.1:latest'];
    ollama.remote = ['big:latest'];
    const server = start();
    expect((await server.tagging.check()).models).toEqual(['qwen3.5:4b', 'llama3.1:latest']);
    await expect(server.tagging.accept('llama3.1')).rejects.toThrow('Run the check');
    for (const model of ['qwen3.5:4b', 'llama3.1']) {
      await server.tagging.startCheck(model);
      await vi.waitFor(async () => expect((await server.tagging.check()).running).toBe(false));
    }
    expect((await server.tagging.check()).runs.map((r) => r.model)).toEqual(['qwen3.5:4b', 'llama3.1']);
    await server.tagging.accept('llama3.1');
    expect((await server.tagging.status()).model).toBe('llama3.1');
    expect((await start().tagging.status())).toMatchObject({ accepted: true, model: 'llama3.1' });
  });

  it('keeps to TAGGING_MODEL when it is set', async () => {
    ollama.models = ['qwen3.5:4b', 'llama3.1:latest'];
    const server = start({ TAGGING_MODEL: 'qwen3.5:4b' });
    await server.tagging.startCheck('llama3.1');
    await vi.waitFor(async () => expect((await server.tagging.check()).running).toBe(false));
    await expect(server.tagging.accept('llama3.1')).rejects.toThrow('TAGGING_MODEL');
  });
});

describe('tagging from notes', () => {
  it('tags old trades once accepted, each note by itself, with no hindsight in the entry requests', async () => {
    const server = start();
    await server.save(closed('t1'));
    await server.accept();
    expect(await server.shown('t1')).toEqual(['entry:supply(ai)', 'entry:sweep(ai)', 'exit:demand(ai)', 'exit:early(ai)']);
    const record = await readJson('trade-tags', 't1');
    expect(record.tags.map((t) => t.at).sort()).toEqual([120, 600, 600, undefined]);
    const entry = ollama.requests.filter((r) => userContent(r).includes('Entry note:'));
    expect(entry).toHaveLength(2);
    for (const request of entry) {
      const text = JSON.stringify(request);
      for (const secret of ['reached the demand zone', 'closed early', 'exit tags', '12345', 'take_profit', 'short']) {
        expect(userContent(request)).not.toContain(secret);
      }
      expect(text).not.toContain('reached the demand');
    }
    expect(userContent(entry[0])).toBe(`Existing entry tags: []\nEntry note: ${JSON.stringify(ENTRY)}`);
    expect(entry[0]).toMatchObject({ model: 'qwen3.5:4b', stream: false, think: false, format: { required: ['tags'] } });
  });

  it('uses an existing tag that the model names, whatever its case and hyphens', async () => {
    const server = start();
    await server.tags.save('a', { uid: 'a', side: 'entry', name: 'Closed Early', createdAt: '2026-12-27' });
    ollama.reply = () => JSON.stringify({ tags: ['closed-early', 'CLOSED EARLY'] });
    await server.save(trade('t1'));
    await server.accept();
    expect((await server.tags.list()).map((t) => t.name)).toEqual(['Closed Early']);
    expect((await readJson('trade-tags', 't1')).tags).toEqual([{ tag: 'a', by: 'ai', from: ['entry:'] }]);
    expect(userContent(ollama.requests[0])).toContain('["Closed Early"]');
  });

  it('tags a note again when it changes, keeping hand tags and hand removals', async () => {
    const server = start();
    await server.save(trade('t1'));
    await server.accept();
    const [supply] = await server.tags.list();
    await server.tags.save('h', { uid: 'h', side: 'entry', name: 'by me', createdAt: '2026-12-27' });
    let record = await readJson('trade-tags', 't1');
    record = withTagChange(withTagChange(record, { remove: supply.uid }), { add: { tag: 'h' } });
    expect((await server.backtests.saveTradeTags('t1', record)).refused).toBeUndefined();
    await server.save(trade('t1', { comment: 'supply again, after a breakout' }));
    await server.tagging.pass();
    expect(await server.shown('t1')).toEqual(['entry:breakout(ai)', 'entry:by me(hand)']);
    expect((await readJson('trade-tags', 't1')).removed).toEqual([supply.uid]);
  });

  it('removes the tags made from an emptied note, without asking the model', async () => {
    const server = start();
    await server.save(closed('t1'));
    await server.accept();
    await ollama.stop();
    const emptied = closed('t1');
    delete emptied.actions[2].comment;
    await server.save(emptied);
    await server.tagging.pass();
    expect(await server.shown('t1')).toEqual(['entry:supply(ai)', 'entry:sweep(ai)']);
  });

  it('waits while Ollama is off, saying so, and tags once it runs', async () => {
    const server = start();
    await server.accept();
    await ollama.stop();
    await server.save(trade('t1'));   // the save does not wait for Ollama
    for (let i = 0; i < 4; i++) await server.tagging.pass();
    expect(await server.tagging.status()).toMatchObject({ waiting: 1, failed: {}, problem: { kind: 'not-running', message: expect.stringContaining('ollama serve') } });
    await ollama.start();
    await server.tagging.pass();
    expect(await server.shown('t1')).toEqual(['entry:supply(ai)']);
    expect(await server.tagging.status()).toMatchObject({ waiting: 0, problem: null });
  });

  it('names a model that is not installed and how to install it, and tags once it is', async () => {
    const server = start();
    await server.accept();
    ollama.models = [];
    await server.save(trade('t1'));
    for (let i = 0; i < 4; i++) await server.tagging.pass();
    expect((await server.tagging.status()).problem.message).toBe('The model "qwen3.5:4b" is not installed. Run "ollama pull qwen3.5:4b".');
    ollama.models = ['qwen3.5:4b'];
    await server.tagging.pass();
    expect(await server.shown('t1')).toEqual(['entry:supply(ai)']);
  });

  it('gives a note three tries, then waits for the user to retry', async () => {
    const server = start();
    await server.accept();
    for (const bad of ['Sure! supply', JSON.stringify({ tags: [1] }), { status: 500 }]) {
      ollama.reply = (note) => (note === ENTRY ? bad : keywordReply(note));
      if (typeof bad === 'string' && bad.startsWith('Sure')) await server.save(trade('t1'));
      await server.tagging.pass();
      expect(await server.shown('t1')).toEqual([]);
    }
    ollama.reply = keywordReply;
    await server.tagging.pass();
    expect(ollama.requests.filter((r) => userContent(r).includes(ENTRY))).toHaveLength(3);
    expect(await server.tagging.status()).toMatchObject({ waiting: 0, failed: { t1: [{ side: 'entry', error: expect.stringContaining('500') }] } });
    // Also after a restart.
    expect((await start().tagging.status()).failed).toMatchObject({ t1: [{ side: 'entry' }] });
    await server.tagging.retry('t1');
    await server.tagging.pass();
    expect(await server.shown('t1')).toEqual(['entry:supply(ai)']);
  });

  it.each(['changed', 'deleted'])('discards a reply about a note that was %s meanwhile', async (what) => {
    const server = start();
    await server.accept();
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    ollama.reply = async (note) => {
      if (note === ENTRY) await held;
      return keywordReply(note);
    };
    await server.save(trade('t1'));
    const passing = server.tagging.pass();
    await vi.waitFor(() => expect(ollama.requests).toHaveLength(1));
    await server.save(what === 'changed' ? trade('t1', { comment: 'a breakout' }) : trade('t1', { deletedAt: '2026-12-27T01:00:00.000Z' }));
    release();
    await passing;
    if (what === 'changed') {
      expect(await server.shown('t1')).toEqual(['entry:breakout(ai)']);
      expect((await server.tags.list()).map((t) => t.name)).toEqual(['breakout']);
    } else {
      expect(await readJson('trade-tags', 't1')).toBeNull();
      expect(await readJson('tag-notes', 't1')).toBeNull();
      expect(await server.tags.list()).toEqual([]);
    }
  });

  it('refuses no save of the user: a hand edit meanwhile, a page from before tagging, an import', async () => {
    const server = start();
    await server.accept();
    await server.tags.save('h', { uid: 'h', side: 'entry', name: 'by me', createdAt: '2026-12-27' });
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    ollama.reply = async (note) => { await held; return keywordReply(note); };
    await server.save(trade('t1'), trade('t2'));
    const passing = server.tagging.pass();
    await vi.waitFor(() => expect(ollama.requests).toHaveLength(1));
    // While the model answers, the user tags the trade and edits it.
    const hand = { uid: 't1', tags: [{ tag: 'h', by: 'hand' }], removed: [] };
    expect((await server.backtests.saveTradeTags('t1', hand)).refused).toBeUndefined();
    await server.save(trade('t1', { playbookName: 'x' }));
    release();
    await passing;
    expect(await server.shown('t1')).toEqual(['entry:by me(hand)', 'entry:supply(ai)']);
    // A record only the tagger wrote does not refuse a save that knows of none.
    const other = { uid: 't2', tags: [{ tag: 'h', by: 'hand' }], removed: [] };
    expect((await server.backtests.saveTradeTags('t2', other)).refused).toBeUndefined();
    expect(await server.shown('t2')).toEqual(['entry:by me(hand)', 'entry:supply(ai)']);
    expect(await readJson('trade-tags', 't2')).not.toHaveProperty('aiOnly');
    // A stale hand edit is still refused, and the app reads the record again.
    expect((await server.backtests.saveTradeTags('t2', other)).refused).toBe(true);
  });

  it('removes what it keeps about a trade along with the trade', async () => {
    const server = start();
    await server.save(trade('t1'));
    await server.accept();
    expect(await readJson('tag-notes', 't1')).not.toBeNull();
    await server.save(trade('t1', { deletedAt: '2026-12-27T01:00:00.000Z' }));
    expect(await readJson('tag-notes', 't1')).toBeNull();
    expect(await readJson('trade-tags', 't1')).toBeNull();
  });
});

describe('when the model cannot answer', () => {
  it.each([503, 500])('counts no try when every request is answered %i, and says why', async (status) => {
    const server = start();
    await server.accept();
    ollama.reply = () => ({ status });
    await server.save(trade('t1'), trade('t2'));
    for (let i = 0; i < 4; i++) await server.tagging.pass();
    expect(await server.tagging.status()).toMatchObject({ waiting: 2, failed: {}, problem: { message: expect.stringContaining(String(status)) } });
    ollama.reply = keywordReply;
    await server.tagging.pass();
    expect(await server.shown('t1')).toEqual(['entry:supply(ai)']);
    expect((await server.tagging.status()).problem).toBeNull();
  });

  it('counts no try when a reply does not come in time', async () => {
    const server = start({}, { replyMs: 100 });
    await server.accept();
    ollama.reply = () => new Promise(() => {});
    await server.save(trade('t1'));
    for (let i = 0; i < 3; i++) await server.tagging.pass();
    expect(await server.tagging.status()).toMatchObject({ waiting: 1, failed: {}, problem: { kind: 'timeout' } });
  });

  it.each(['an error', 'no answer'])('gives up on one note that always gets %s, and tags the others', async (what) => {
    const server = start({}, { replyMs: 100 });
    await server.accept();
    ollama.reply = (note) => {
      if (note !== 'poison') return keywordReply(note);
      return what === 'an error' ? { status: 500 } : new Promise(() => {});
    };
    await server.save(trade('t1', { comment: 'poison', updatedAt: '2026-12-27T02:00:00.000Z' }), trade('t2'));
    for (let i = 0; i < 3; i++) await server.tagging.pass();
    expect(await server.shown('t2')).toEqual(['entry:supply(ai)']);
    expect(await server.tagging.status()).toMatchObject({ waiting: 0, failed: { t1: [{ side: 'entry', error: expect.any(String) }] } });
  });

  it('tags nothing with a model other than the one accepted', async () => {
    const first = start();
    await first.accept();
    ollama.models = ['qwen3.5:4b', 'llama3.1:latest'];
    const server = start({ TAGGING_MODEL: 'llama3.1' });
    await server.save(trade('t1'));
    await server.tagging.pass();
    expect(ollama.requests).toHaveLength(0);
    expect((await server.tagging.status()).problem).toMatchObject({ kind: 'unchecked', message: expect.stringContaining('llama3.1') });
    await server.accept('llama3.1');
    expect(await server.shown('t1')).toEqual(['entry:supply(ai)']);
  });
});

describe('tags of notes that are gone', () => {
  it('go while a long pass is still under way', async () => {
    const server = start();
    await server.save(trade('t1'));
    await server.accept();
    ollama.requests.length = 0;
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    let releaseLast;
    const heldLast = new Promise((resolve) => { releaseLast = resolve; });
    ollama.reply = async (note) => {
      await (note === 'first' ? held : heldLast);
      return keywordReply(note);
    };
    await server.save(trade('t2', { comment: 'first', updatedAt: '2026-12-27T03:00:00.000Z' }), trade('t3', { comment: 'last' }));
    const passing = server.tagging.pass();
    await vi.waitFor(() => expect(ollama.requests).toHaveLength(1));
    await server.save(trade('t1', { comment: '' }));
    release();
    await vi.waitFor(() => expect(ollama.requests).toHaveLength(2));
    expect(await server.shown('t1')).toEqual([]);
    releaseLast();
    await passing;
  });

  it('go also when this server never tagged the note, as after an import', async () => {
    const server = start();
    await server.accept();
    await server.tags.save('a', { uid: 'a', side: 'entry', name: 'Supply', createdAt: '2026-12-27' });
    await server.tags.save('h', { uid: 'h', side: 'entry', name: 'by me', createdAt: '2026-12-27' });
    await server.save(trade('t1', { comment: '' }));
    await server.backtests.saveTradeTags('t1', { uid: 't1', tags: [{ tag: 'a', by: 'ai', from: ['entry:'] }, { tag: 'h', by: 'hand' }], removed: [] });
    await server.tagging.pass();
    expect(await server.shown('t1')).toEqual(['entry:by me(hand)']);
  });
});

describe('only Ollama on this computer', () => {
  it('refuses cloud models and other addresses', () => {
    expect(['gpt-oss:120b-cloud', 'gemma4:cloud', 'a/b:Cloud'].map(isCloudName)).toEqual([true, true, true]);
    expect(['qwen3.5:4b', 'llama3.1', 'cloud-model:8b'].map(isCloudName)).toEqual([false, false, false]);
    expect(localAddress('http://localhost:11434/')).toBe('http://127.0.0.1:11434');
    expect(localAddress('http://[::1]:11434')).toBe('http://[::1]:11434');
    for (const url of ['https://ollama.com', 'http://192.168.0.5:11434', 'http://127.0.0.1.example.com', 'http://user@127.0.0.1', 'ftp://127.0.0.1', 'nonsense']) {
      expect(settingsProblem(url, 'llama3.1')?.kind).toBe('address');
    }
  });

  it('sends nothing for a cloud model name, a model that stands for one, or another computer', async () => {
    for (const env of [{ TAGGING_MODEL: 'gemma4:cloud' }, { TAGGING_OLLAMA_URL: 'http://10.0.0.1:11434' }]) {
      const server = start(env);
      await expect(server.tagging.startCheck()).rejects.toThrow(/refused/);
      expect((await server.tagging.status()).problem.message).toMatch(/refused/);
    }
    ollama.remote = ['sneaky:latest'];
    await expect(start().tagging.startCheck('sneaky:latest')).rejects.toThrow('cloud model');
    expect(ollama.requests).toHaveLength(0);
  });
});

describe('notes and replies', () => {
  it('finds the same note parts as the app does', () => {
    const trades = [
      closed('a'), trade('b', { status: 'pending' }), trade('c', { comment: '' }),
      closed('d', { actions: [
        { type: 'filled', time: 60, comment: 'filled note' }, { type: 'filled', time: 60, comment: 'filled note' },
        { type: 'partlyClosed', time: 300, comment: 'half' }, { type: 'closed', time: 600, comment: 'rest' }, { type: 'closed', time: 600 },
      ] }),
    ];
    for (const t of trades) {
      const app = noteParts({ ...t, entryTime: 60 }).filter((p) => p.text).map((p) => [p.side, p.text]);
      expect(notesOf(t).map((n) => [n.side, n.text])).toEqual(app);
    }
  });

  it('reads only a list of tag names', () => {
    expect(readReply('{"tags":[" supply  zone ","Supply zone"]}')).toEqual(['Supply zone']);
    expect(readReply('{"tags":[]}')).toEqual([]);
    expect(readReply('```json\n{"tags":["supply"]}\n```')).toEqual(['supply']);
    for (const bad of ['supply', '{"tag":"supply"}', '{"tags":"supply"}', '{"tags":[""]}', `{"tags":["${'x'.repeat(61)}"]}`, '{"tags":[{}]}']) {
      expect(() => readReply(bad)).toThrow('not a list');
    }
  });
});

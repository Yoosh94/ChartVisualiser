// Tags trades from their notes with a model in Ollama (ollama.mjs), apart from any save by the user.
//
// What is to be tagged is worked out from the saved trades: a note whose text is not the one last tagged.
// So a note saved while Ollama is off, or before the server stopped, is tagged later.
//
// Nothing is tagged until the user accepts the check of 20 notes (`tagging/accepted.json`). What was tagged
// of each trade is kept in `tag-notes/<trade uid>`, which only the server writes.

import { readFileSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_URL, REPLY_MS, Unavailable, chat, checkModel, localModels, settingsProblem } from './ollama.mjs';
import { safeName } from './docStore.mjs';
import { REPLY_FORMAT, notesOf, readReply, tagRequest, withAiTags } from './tagNotes.mjs';
import { SAMPLE_NOTES } from './sampleNotes.mjs';

export const DEFAULT_MODEL = 'qwen3.5:4b';
export const ATTEMPTS = 3;
const CHECK_NOTES = 20;
/** Asked after a failed request, to tell a model that cannot answer from a note that cannot be answered. */
const PROBE_NOTE = 'test';

/** The request cannot be met as things are. `status` is the HTTP answer. */
export class Refused extends Error {
  constructor(message, status = 409) {
    super(message);
    this.status = status;
  }
}

/**
 * @param {{
 *   fileOf: (collection: string, key: string) => string,
 *   store: ReturnType<typeof import('./docStore.mjs').createDocStore>,
 *   trades: ReturnType<typeof import('./docIndex.mjs').createDocIndex>,
 *   backtests: Pick<ReturnType<typeof import('./backtests.mjs').createBacktests>, 'withTrade'>,
 *   tags: Pick<ReturnType<typeof import('./tags.mjs').createTags>, 'list' | 'ensure'>,
 *   write: <T>(run: () => Promise<T>) => Promise<T>,
 *   ready: () => Promise<unknown>,
 *   env?: Record<string, string | undefined>,
 *   log?: Pick<Console, 'log' | 'warn'>,
 * }} options `ready` resolves once the saved trades can be read as they are; `write` keeps changes out of a
 *   backup under way; `replyMs` is how long a reply is waited for
 */
export function createTagging({ fileOf, store, trades, backtests, tags, write, ready, env = process.env, log = console, replyMs = REPLY_MS }) {
  const url = env.TAGGING_OLLAMA_URL?.trim() || DEFAULT_URL;
  const envModel = env.TAGGING_MODEL?.trim() || null;
  const acceptedFile = fileOf('tagging', 'accepted');
  let accepted = null;
  try {
    accepted = JSON.parse(readFileSync(acceptedFile, 'utf8'));
  } catch {
    // Not accepted yet.
  }
  const model = () => envModel ?? accepted?.model ?? DEFAULT_MODEL;
  const bare = (name) => name.replace(/:latest$/, '');
  /** Why the model in use may not tag although tagging was accepted, or null. */
  const unchecked = () => (accepted && bare(accepted.model) !== bare(model())
    ? { kind: 'unchecked', message: `The model "${model()}" has not been checked, so no note is tagged. Run the check with it and accept its tags.` }
    : null);
  const ask = (name, side, text, existing) => chat(url, name, tagRequest(side, text, existing), REPLY_FORMAT, replyMs);

  let states = null;       // trade uid -> { parts: { key: { hash } | { tried, attempts } } }
  let loading = null;
  let running = null;
  let problem = null;      // why Ollama could not be used at the last try
  let changes = 0;
  const instance = Date.now().toString(36);
  const runs = new Map();  // model -> a check of 20 notes, held in memory only
  let checking = false;
  let lastWarned = '';

  async function load() {
    await ready();
    await trades.ensureLoaded();
    if (!trades.ok) throw new Error('the trades could not be read');
    loading ??= (async () => {
      const found = new Map();
      let names = [];
      try {
        names = await fsp.readdir(path.dirname(fileOf('tag-notes', '_')));
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
      for (const name of names.filter((n) => n.endsWith('.json'))) {
        const state = await store.read(fileOf('tag-notes', name.slice(0, -'.json'.length)), (doc) => doc);
        if (state?.uid) found.set(state.uid, state);
      }
      states = found;
    })().catch((e) => {
      loading = null;
      throw e;
    });
    await loading;
  }

  const live = () => trades.list().filter((t) => t.uid && !t.deletedAt && safeName(t.uid) === t.uid);
  const changedAt = (trade) => Date.parse(trade.updatedAt ?? trade.createdAt ?? 0) || 0;
  const hasFailed = (part, note) => part?.tried === note.hash && part.attempts >= ATTEMPTS;

  /** What is left to do: notes to tag (newest trade first), notes that are gone, and notes given up on. */
  function work() {
    const pending = [];
    const gone = [];
    const failed = {};
    for (const trade of live().sort((a, b) => changedAt(b) - changedAt(a))) {
      const notes = notesOf(trade);
      const parts = states.get(trade.uid)?.parts ?? {};
      for (const key of Object.keys(parts)) {
        if (!notes.some((n) => n.key === key)) gone.push({ uid: trade.uid, key });
      }
      for (const note of notes) {
        const part = parts[note.key];
        if (part?.hash === note.hash) continue;
        if (hasFailed(part, note)) (failed[trade.uid] ??= []).push({ side: note.side, ...(note.at !== undefined && { at: note.at }), error: part.error });
        else pending.push({ uid: trade.uid, ...note });
      }
    }
    return { pending, gone, failed };
  }

  /** Change the tags a trade has from one note. Only inside the trade's turn (withTrade). */
  async function setTags(trade, key, uids) {
    const saved = await store.update(fileOf('trade-tags', trade.uid), (current) => {
      const next = withAiTags(current ?? { uid: trade.uid, backtestUid: trade.backtestUid, tags: [], removed: [], aiOnly: true }, key, uids);
      return next ?? undefined;
    });
    if (saved) changes++;
  }

  async function setState(trade, key, part) {
    const state = { uid: trade.uid, backtestUid: trade.backtestUid, parts: { ...states.get(trade.uid)?.parts } };
    if (part) state.parts[key] = part;
    else delete state.parts[key];
    await store.put(fileOf('tag-notes', trade.uid), state);
    states.set(trade.uid, state);
  }

  const inTurnOf = (uid, run) => write(() => backtests.withTrade(uid, run));

  async function drop({ uid, key }) {
    await inTurnOf(uid, async (trade) => {
      if (notesOf(trade).some((n) => n.key === key)) return;
      await setTags(trade, key, []);
      await setState(trade, key, null);
    });
  }

  /** AI tags from notes a trade no longer has, also where this server never tagged them (an import). */
  async function dropStrays() {
    for (const trade of live()) {
      const from = await store.read(fileOf('trade-tags', trade.uid), (record) => record?.tags.flatMap((t) => t.from ?? []) ?? []);
      const notes = new Set(notesOf(trade).map((n) => n.key));
      for (const key of new Set(from)) if (!notes.has(key)) await drop({ uid: trade.uid, key });
    }
  }

  /** Keep what came of one note: its tag names, or why a try failed. A reply about a note that
   *  has changed or gone meanwhile is left alone. */
  async function keep(job, { names, error }) {
    await inTurnOf(job.uid, async (trade) => {
      if (notesOf(trade).find((n) => n.key === job.key)?.hash !== job.hash) return;
      const part = states.get(trade.uid)?.parts[job.key];
      if (error !== undefined) {
        await setTags(trade, job.key, []);   // tags of the text before do not describe this one
        await setState(trade, job.key, { tried: job.hash, attempts: (part?.tried === job.hash ? part.attempts : 0) + 1, error });
        return;
      }
      const { uids, created } = await tags.ensure(job.side, names);
      if (created) changes++;
      await setTags(trade, job.key, uids);
      await setState(trade, job.key, { hash: job.hash });
    });
  }

  const namesOfSide = async (side) => (await tags.list()).filter((t) => !t.deletedAt && t.side === side).map((t) => t.name);

  function report(e) {
    problem = { kind: e.kind ?? 'error', message: e.message };
    if (problem.message !== lastWarned) log.warn(`[tagging] ${problem.message}`);
    lastWarned = problem.message;
  }

  async function doPass() {
    if (!accepted) return;
    await load();
    await dropStrays();
    const tried = new Set();   // one try each a pass, so that a failing note does not hold up the rest
    for (;;) {
      // Looked at again after each reply, so that tags of an emptied note do not wait for the pass to end.
      for (const gone of work().gone) await drop(gone);
      if (unchecked()) return;
      const job = work().pending.find((j) => !tried.has(`${j.uid}/${j.key}/${j.hash}`));
      if (!job) break;
      tried.add(`${job.uid}/${job.key}/${job.hash}`);
      const current = model();
      let result;
      try {
        await checkModel(url, current);
        result = { names: readReply(await ask(current, job.side, job.text, await namesOfSide(job.side))) };
      } catch (e) {
        if (e instanceof Unavailable) {
          if (e.kind === 'busy') return report(e);
          // A try only counts while the model still answers something else.
          try {
            await checkModel(url, current);
            await ask(current, 'entry', PROBE_NOTE, []);
          } catch (away) {
            return report(away);
          }
        }
        log.warn(`[tagging] a note was not tagged: ${e.message}`);
        result = { error: e.message };
      }
      problem = null;
      lastWarned = '';
      await keep(job, result);
    }
    if (work().pending.length === 0) problem = null;
  }

  /** Tag what is waiting. One pass runs at a time. */
  function pass() {
    running ??= doPass().catch((e) => report(e)).finally(() => { running = null; });
    return running;
  }

  /** Up to 20 notes to judge a model by: the newest of the saved ones, entry and exit in turn, made up
   *  with samples. */
  function checkNotes() {
    const bySide = { entry: [], exit: [] };
    for (const trade of live().sort((a, b) => changedAt(b) - changedAt(a))) {
      for (const note of notesOf(trade)) bySide[note.side].push({ side: note.side, text: note.text, sample: false });
    }
    const chosen = [];
    for (let i = 0; chosen.length < CHECK_NOTES && (i < bySide.entry.length || i < bySide.exit.length); i++) {
      for (const side of ['entry', 'exit']) if (bySide[side][i] && chosen.length < CHECK_NOTES) chosen.push(bySide[side][i]);
    }
    const samples = SAMPLE_NOTES.map((s) => ({ ...s, sample: true }));
    return [...chosen, ...samples.slice(0, CHECK_NOTES - chosen.length)];
  }

  async function runCheck(run) {
    // Names proposed earlier in the run are offered for later notes, as saved tags would be.
    const offered = { entry: await namesOfSide('entry'), exit: await namesOfSide('exit') };
    for (const item of run.items) {
      try {
        await checkModel(url, run.model);
        item.tags = readReply(await ask(run.model, item.side, item.text, offered[item.side]));
        for (const name of item.tags) {
          if (!offered[item.side].some((n) => n.toLowerCase() === name.toLowerCase())) offered[item.side].push(name);
        }
      } catch (e) {
        try {
          await checkModel(url, run.model);
        } catch (away) {
          run.problem = away.message;
          return;
        }
        item.error = e.message;
      }
      run.done++;
    }
  }

  return {
    pass,

    /** Why the address or model set may not be used, or null. */
    refusedSetting: settingsProblem(url, model()),

    /** Start the check of 20 notes with a model. Its tags are only held for reading. */
    async startCheck(name) {
      const chosen = String(name ?? '').trim() || model();
      if (checking) throw new Refused('A check is already running.');
      checking = true;
      try {
        await checkModel(url, chosen);
        await load();
        const items = checkNotes();
        const run = { model: chosen, total: items.length, done: 0, problem: null, items };
        runs.delete(chosen);
        runs.set(chosen, run);
        void runCheck(run).catch((e) => { run.problem = e.message; }).finally(() => { checking = false; });
      } catch (e) {
        checking = false;
        throw e.kind ? new Refused(e.message) : e;
      }
    },

    /** The checks made since the server started, and the models that can be checked. */
    async check() {
      let models = [];
      let modelsProblem = null;
      try {
        models = await localModels(url);
      } catch (e) {
        modelsProblem = e.message;
      }
      return { running: checking, models, problem: modelsProblem, runs: [...runs.values()] };
    },

    /** The user has read the check of a model and takes its tags as good enough. */
    async accept(name) {
      const run = runs.get(name);
      if (!run || run.done < run.total || !run.items.some((i) => i.tags)) {
        throw new Refused(`Run the check with "${name}" and read its tags first.`);
      }
      if (envModel && envModel !== name) {
        throw new Refused(`TAGGING_MODEL is set to "${envModel}" in backtester/.env, so that model would be used. Remove the setting, or set it to "${name}", and restart.`);
      }
      const record = { at: new Date().toISOString(), model: name };
      await write(() => store.put(acceptedFile, record));
      accepted = record;
      void pass();
    },

    /** Try again the notes given up on, of one trade or of all. */
    async retry(tradeUid) {
      await load();
      for (const [uid, state] of states) {
        if (tradeUid && uid !== tradeUid) continue;
        const trade = live().find((t) => t.uid === uid);
        if (!trade) continue;
        for (const note of notesOf(trade)) {
          if (hasFailed(state.parts[note.key], note)) await inTurnOf(uid, (now) => setState(now, note.key, { tried: note.hash, attempts: 0 }));
        }
      }
      void pass();
    },

    async status() {
      let waiting = 0;
      let failed = {};
      if (accepted) {
        await load();
        const left = work();
        waiting = left.pending.length;
        failed = left.failed;
      }
      return {
        accepted: accepted !== null, model: model(), envModel,
        // A refused setting is said at once. Anything else only matters while notes wait.
        problem: settingsProblem(url, model()) ?? unchecked() ?? (waiting > 0 ? problem : null),
        waiting, failed, version: `${instance}-${changes}`,
      };
    },
  };
}

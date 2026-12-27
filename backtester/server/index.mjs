// Local, provider-agnostic AI proxy for the backtester's "AI Analyze" button.
// Holds your AI key server-side so it's never shipped to the browser.
// The Vite dev server proxies /api -> here (see vite.config.ts).
//
// Provider is auto-detected from whichever key is set (override with AI_PROVIDER):
//   ANTHROPIC_API_KEY  -> Anthropic (default model claude-opus-4-8)
//   OPENAI_API_KEY     -> OpenAI    (default model gpt-4o)
// Override the model with AI_MODEL. Run: set a key in backtester/.env, then `npm start`.
import express from 'express';
import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BacktestDeleted, InvalidSave, createBacktests } from './backtests.mjs';
import { backupFolderFor, createBackups, createGate } from './backup.mjs';
import { createConversion } from './conversion.mjs';
import { createDocIndex } from './docIndex.mjs';
import { createDocStore, safeName } from './docStore.mjs';
import { RemovalFailed, createOldTags } from './oldTags.mjs';
import { createTagging, Refused } from './tagging.mjs';
import { createTags } from './tags.mjs';
import { parseTradeQuery, queryTrades } from './tradeQuery.mjs';
import { CHARTS, createScreenshotStore, versionTag } from './screenshots.mjs';

const PORT = process.env.AI_PROXY_PORT || 8787;

// ---- Server-side document store ------------------------------------------
// A durable on-disk JSON store so drawings (and later trades/playbooks) live on the
// server, not only in the browser's IndexedDB. Files: server/data/<collection>/<key>.json
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LIVE_DATA_DIR = path.join(__dirname, 'data');
const DATA_DIR = process.env.DATA_DIR || LIVE_DATA_DIR;
const docPath = (collection, key) => path.join(DATA_DIR, safeName(collection), safeName(key) + '.json');

// Collections whose only saved copy is here. Each document carries a revision number, and a save made
// from an older revision is refused (409).
const VERSIONED = new Set(['playbooks', 'backtests', 'backtest-drawings', 'emas', 'reminders', 'tags', 'trade-tags']);
/** Written by the server only (tagging.mjs). */
const SERVER_ONLY = new Set(['tag-notes', 'tagging']);
/** How often waiting notes are looked for, besides after each save of a backtest. */
const TAGGING_EVERY_MS = 5_000;
const store = createDocStore();
/** Every change to saved data goes through `gate.write`, so that none is made during a backup. */
const gate = createGate();
const backup = createBackups({
  dataDir: DATA_DIR,
  quietly: gate.quietly,
  backupDir: backupFolderFor(DATA_DIR, {
    liveDataDir: LIVE_DATA_DIR,
    repoDir: path.join(__dirname, '..', '..'),
  }),
});

/** Raised when the app depends on something new here, so it can say that an older server is running. */
const STORE_VERSION = 11;   // keep in step with src/utils/serverStatus.ts

// Trades are listed on every page load and paged through by the trade list, so that collection is
// held in memory (docIndex.mjs). Every other collection is still read from disk per request.
const tradesIndex = createDocIndex(path.join(DATA_DIR, 'trades'));
const indexFor = (collection) => (safeName(collection) === 'trades' ? tradesIndex : null);
const backtests = createBacktests({
  dir: path.join(DATA_DIR, 'backtests'), fileOf: docPath, store, trades: tradesIndex,
  clean: (trade) => oldTags.trade(trade),
});
const oldTags = createOldTags({
  fileOf: docPath, store, trades: tradesIndex, settle: () => backtests.settle(), backup, write: (run) => gate.write(run),
});
const tags = createTags({ fileOf: docPath, store });
const screenshots = createScreenshotStore((uid) => docPath('trade-screenshots', uid));
const conversion = createConversion({
  fileOf: docPath, store, trades: tradesIndex, backtests, backup, write: (run) => gate.write(run),
});

const tagging = createTagging({
  fileOf: docPath, store, trades: tradesIndex, backtests, tags, write: (run) => gate.write(run),
  ready: async () => {
    await conversion.ensure();
    await gate.write(() => backtests.settle());
  },
});

// ---- Provider resolution -------------------------------------------------
function resolveProvider() {
  const explicit = (process.env.AI_PROVIDER || '').toLowerCase();
  if (explicit === 'openai' || explicit === 'anthropic') return explicit;
  if (process.env.OPENAI_API_KEY) return 'openai';
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  return null;
}
const PROVIDER = resolveProvider();
const MODEL = process.env.AI_MODEL || (PROVIDER === 'openai' ? 'gpt-4o' : 'claude-opus-4-8');
const keyEnv = PROVIDER === 'openai' ? 'OPENAI_API_KEY' : 'ANTHROPIC_API_KEY';
const hasKey = PROVIDER ? Boolean(process.env[keyEnv]) : false;

// Lazy clients so only the SDK actually in use is loaded.
let _anthropic, _openai;
async function anthropicClient() {
  if (!_anthropic) { const { default: Anthropic } = await import('@anthropic-ai/sdk'); _anthropic = new Anthropic(); }
  return _anthropic;
}
async function openaiClient() {
  if (!_openai) { const { default: OpenAI } = await import('openai'); _openai = new OpenAI(); }
  return _openai;
}

/** Provider-agnostic single-shot completion: (system, user, model) -> text. */
async function complete(system, user, model) {
  if (PROVIDER === 'openai') {
    const client = await openaiClient();
    const r = await client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    });
    return (r.choices?.[0]?.message?.content ?? '').trim();
  }
  // Anthropic (default)
  const client = await anthropicClient();
  const m = await client.messages.create({
    model,
    max_tokens: 6000,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium' },
    system,
    messages: [{ role: 'user', content: user }],
  });
  return m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

/** List chat-capable models for the configured provider/key (for the UI picker). */
async function listModels() {
  if (PROVIDER === 'openai') {
    const client = await openaiClient();
    const ids = [];
    for await (const m of await client.models.list()) ids.push(m.id);
    const chat = ids
      .filter((id) => /^(gpt-|o[0-9]|chatgpt)/i.test(id))
      .filter((id) => !/(audio|realtime|transcribe|tts|image|embedding|moderation|dall-e|whisper|search|instruct)/i.test(id))
      .sort();
    return chat.length ? chat : [MODEL];
  }
  const client = await anthropicClient();
  const ids = [];
  for await (const m of await client.models.list()) ids.push(m.id);
  return ids.length ? ids : [MODEL];
}

// ---- Prompt building (provider-agnostic) ---------------------------------
const SYSTEM = `You are an expert intraday price-action analyst reviewing a chart at a
specific moment during a backtest replay. You are given the recent candle window, any user-drawn zones, the active trade if one is open, and the trader's historical stats.

Analyse the CURRENT setup at this point in time and respond in concise markdown with:
1. **Bias** — long / short / neutral, and why (1-2 sentences).
2. **Key levels** — the most relevant nearby levels (user-drawn zones, swing highs/lows) with prices.
3. **Strategy criteria** — concrete, checkable IF/THEN entry conditions that fit THIS context
   (e.g. "IF price reclaims the swing low at X after sweeping it, THEN long toward the swing high at Y").
4. **Invalidation** — what would make the idea wrong.
5. **Confidence** — low / medium / high.

Only use the data provided. Do not invent levels. Be specific with numbers. Keep it under ~250 words.`;

function fmt(n) { return n == null ? '?' : Number(n).toFixed(1); }

function buildPrompt(ctx) {
  const lines = [];
  lines.push(`Symbol: ${ctx.symbol ?? '?'}   Backtest date: ${ctx.date ?? '?'}   Display TZ: ${ctx.tz ?? '?'}`);
  if (ctx.now) lines.push(`Replay cursor (last revealed bar): ${ctx.now}`);
  if (ctx.lastPrice != null) lines.push(`Current price: ${fmt(ctx.lastPrice)}`);

  if (ctx.window?.length) {
    const w = ctx.window;
    const hi = Math.max(...w.map((c) => c.h)), lo = Math.min(...w.map((c) => c.l));
    lines.push(`\nRecent window (${w.length} bars, oldest→newest), high ${fmt(hi)} / low ${fmt(lo)}:`);
    const tail = w.slice(-40).map((c) => `${c.t} O${fmt(c.o)} H${fmt(c.h)} L${fmt(c.l)} C${fmt(c.c)}${c.v != null ? ` V${c.v}` : ''}`);
    lines.push(tail.join('\n'));
  }

  if (ctx.zones?.length) lines.push(`\nUser-drawn zones:\n` + ctx.zones.join('\n'));
  if (ctx.activeTrade) lines.push(`\nActive trade: ${ctx.activeTrade}`);
  if (ctx.stats) lines.push(`\nTrader stats: ${ctx.stats}`);
  lines.push(`\nGive your analysis of the setup right now.`);
  return lines.join('\n');
}

// ---- Routes --------------------------------------------------------------
const app = express();
app.use('/api/backups', express.json({ limit: '512mb' }));   // may hold every screenshot a browser has
app.use(express.json({ limit: '32mb' }));   // trade screenshots (base64 PNGs, wide for long trades)

// Until the saved trades are converted (conversion.mjs), none is given out or changed: these answer 503.
const holdsTrades = (req) => /^\/api\/(trades|backtests\/|old-tags\/|store\/trades(\/|$))/i.test(req.path)
  || (req.method !== 'GET' && /^\/api\/store\/backtests\//i.test(req.path));
app.use(async (req, res, next) => {
  if (!holdsTrades(req)) return next();
  try {
    await conversion.ensure();
    next();
  } catch (e) {
    res.status(503).json({ error: `saved trades could not be converted: ${e?.message || e}` });
  }
});

app.get('/api/health', async (_req, res) => {
  res.json({
    ok: true, storeVersion: STORE_VERSION, backupError: backup.error, conversionError: await conversion.error(),
    conversionChangedNothing: conversion.changedNothing,
    provider: PROVIDER, model: PROVIDER ? MODEL : null, hasKey,
  });
});

// List the models the configured key can actually use (populates the UI picker).
app.get('/api/models', async (_req, res) => {
  if (!PROVIDER || !hasKey) return res.json({ provider: PROVIDER, current: null, models: [] });
  try {
    const models = await listModels();
    res.json({ provider: PROVIDER, current: MODEL, models });
  } catch (e) {
    console.error('models error:', e?.message || e);
    res.json({ provider: PROVIDER, current: MODEL, models: [MODEL], error: String(e?.message || e) });
  }
});

app.post('/api/analyze', async (req, res) => {
  if (!PROVIDER || !hasKey) {
    return res.status(400).json({
      error: 'No AI key configured. Set ANTHROPIC_API_KEY or OPENAI_API_KEY in backtester/.env, then restart the app with `npm start`.',
    });
  }
  try {
    const model = (typeof req.body?.model === 'string' && req.body.model.trim()) ? req.body.model.trim() : MODEL;
    const analysis = await complete(SYSTEM, buildPrompt(req.body ?? {}), model);
    res.json({ analysis, provider: PROVIDER, model });
  } catch (e) {
    console.error('analyze error:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

// ---- Document store routes -----------------------------------------------
// GET  /api/store/:collection/:key  -> the stored JSON (or null if absent)
// PUT  /api/store/:collection/:key  -> writes the request body as the stored JSON. A versioned
//                                      collection answers { revision }, or 409 { current } when the
//                                      body's revision is not the stored one
//      A trade that belongs to a backtest is only changed by saving that backtest (`tradeChanges`, see
//      backtests.mjs); changing it here answers 409
//      A backtest save with trades but without `tradeFormat` comes from an older page, and answers 409
//      A tag (`tags/<uid>`) and the tags of a trade (`trade-tags/<trade uid>`) are versioned too. Tags
//      are deleted by saving them with `deletedAt`; DELETE answers 409
//      Once the old tags are removed (oldTags.mjs), saved trades and drawings have them taken off, and
//      saves to the old tag list are dropped
//      Anything saved to a deleted backtest answers 409 { error: 'deleted' }. A backtest is deleted by
//      saving it with `deletedAt` (and `drawingsRevision`, see backtests.mjs); DELETE answers 409, because
//      the marked file must stay
// GET  /api/store/:collection            -> array of every document in the collection
// GET  /api/store/:collection?by=key     -> the same as { key: document }
class InBacktest extends Error {}

/** For store.put: refuses to change a trade on its own when it belongs to a backtest. */
const looseTradeOnly = (req) => (current) => {
  if (current?.backtestUid || req.body?.backtestUid) throw new InBacktest();
};

const isTrades = (collection) => safeName(collection) === 'trades';

app.get('/api/store/:collection', async (req, res) => {
  try {
    const byKey = req.query.by === 'key';
    const index = indexFor(req.params.collection);
    if (index && !byKey) {
      await gate.write(() => backtests.settle());
      await index.ensureLoaded();
      if (index.ok) {
        res.set('ETag', index.etag);
        return res.type('application/json').send(index.listJson());
      }
      // The collection could not be read into memory — fall through to reading the disk.
    }
    const dir = path.join(DATA_DIR, safeName(req.params.collection));
    let files;
    try {
      files = await fs.readdir(dir);
    } catch (e) {
      if (e.code === 'ENOENT') return res.json(byKey ? {} : []);
      throw e;
    }
    const out = [];
    for (const f of files) {
      if (!f.endsWith('.json')) continue;
      try {
        out.push([f.slice(0, -'.json'.length), JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'))]);
      } catch { /* skip a corrupt/partial file */ }
    }
    res.json(byKey ? Object.fromEntries(out) : out.map(([, doc]) => doc));
  } catch (e) {
    console.error('store list error:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

app.get('/api/store/:collection/:key', async (req, res) => {
  try {
    const txt = await fs.readFile(docPath(req.params.collection, req.params.key), 'utf8');
    res.type('application/json').send(txt);
  } catch (e) {
    if (e.code === 'ENOENT') return res.json(null);
    console.error('store read error:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

app.delete('/api/store/:collection/:key', async (req, res) => {
  const { collection, key } = req.params;
  if (SERVER_ONLY.has(safeName(collection).toLowerCase())) return res.status(409).json({ error: 'only the server writes this' });
  if (['backtests', 'tags'].includes(safeName(collection))) return res.status(409).json({ error: 'save it with deletedAt instead' });
  try {
    await gate.write(async () => {
      if (isTrades(collection)) await store.read(docPath(collection, key), looseTradeOnly(req));
      await store.remove(docPath(collection, key));
      indexFor(collection)?.remove(safeName(key));
      if (isTrades(collection)) {
        await store.remove(docPath('trade-tags', key));
        await store.remove(docPath('tag-notes', key));
      }
    });
    res.json({ ok: true });
  } catch (e) {
    if (e instanceof InBacktest) return res.status(409).json({ error: 'belongs to a backtest' });
    console.error('store delete error:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

app.put('/api/store/:collection/:key', async (req, res) => {
  const { collection, key } = req.params;
  if (SERVER_ONLY.has(safeName(collection).toLowerCase())) return res.status(409).json({ error: 'only the server writes this' });
  try {
    const versioned = VERSIONED.has(safeName(collection));
    const saved = await gate.write(async () => {
      if (safeName(collection) === 'backtests') return backtests.save(key, req.body);
      if (safeName(collection) === 'backtest-drawings') return backtests.saveDrawings(key, oldTags.drawings(req.body));
      if (safeName(collection) === 'trade-screenshots') return backtests.saveScreenshots(key, req.body);
      if (safeName(collection) === 'trade-tags') return backtests.saveTradeTags(key, req.body);
      if (safeName(collection) === 'tags') return tags.save(key, req.body);
      // A page opened before the update still saves its old tag list. It is told all is well.
      if (safeName(collection) === 'tag-definitions' && oldTags.isRemoved) return {};
      const before = isTrades(collection) ? looseTradeOnly(req) : undefined;
      let body = req.body;
      if (isTrades(collection)) body = oldTags.trade(body);
      if (safeName(collection) === 'drawings') body = oldTags.drawings(body);
      const result = await store.put(docPath(collection, key), body, { versioned, before });
      // Only once it is on disk, so the in-memory copy never holds a write that failed.
      if (!result.refused) indexFor(collection)?.set(safeName(key), result.doc, result.text);
      return result;
    });
    if (saved.refused) return res.status(409).json({ error: 'outdated', current: saved.current });
    if (safeName(collection) === 'backtests') void tagging.pass();   // after the answer: saving comes first
    res.json(versioned ? { ok: true, revision: saved.doc.revision } : { ok: true });
  } catch (e) {
    if (e instanceof InBacktest) return res.status(409).json({ error: 'belongs to a backtest' });
    if (e instanceof BacktestDeleted) return res.status(409).json({ error: 'deleted', current: e.current });
    if (e instanceof InvalidSave) return res.status(400).json({ error: e.message });
    console.error('store write error:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

// ---- Tagging routes ------------------------------------------------------
// GET  /api/tagging                 -> { accepted, model, envModel, problem, waiting, failed, version }
// GET  /api/tagging/check           -> { running, models, problem, runs }: the checks of 20 notes so far
// POST /api/tagging/check { model } -> start a check. Its tags are added to no list and no trade
// POST /api/tagging/accept { model } -> from now on, tag every trade with that model
// POST /api/tagging/retry { tradeUid? } -> try again the notes given up on
const taggingRoute = (run) => async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json((await run(req.body ?? {})) ?? { ok: true });
  } catch (e) {
    if (e instanceof Refused) return res.status(e.status).json({ error: e.message });
    console.error('tagging error:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e) });
  }
};
app.get('/api/tagging', taggingRoute(() => tagging.status()));
app.get('/api/tagging/check', taggingRoute(() => tagging.check()));
app.post('/api/tagging/check', taggingRoute(({ model }) => tagging.startCheck(model)));
app.post('/api/tagging/accept', taggingRoute(({ model }) => tagging.accept(model)));
app.post('/api/tagging/retry', taggingRoute(({ tradeUid }) => tagging.retry(tradeUid)));

// ---- Backtest + backup routes --------------------------------------------
// GET  /api/backtests/:uid -> { backtest, trades } as of the same save, with its { drawings }, or 404.
//                             They are saved with PUT /api/store/backtests/:uid and
//                             PUT /api/store/backtest-drawings/:uid
// POST /api/backups { reason, records } -> { folder }: an extra backup, to make before removing
//      records. `records` holds the browser's own copies, as { collection: { key: record } }. Any
//      other answer means there is no backup
app.get('/api/backtests/:uid', async (req, res) => {
  try {
    const loaded = await gate.write(() => backtests.load(req.params.uid));
    if (!loaded) return res.status(404).json({ error: 'no such backtest' });
    res.set('Cache-Control', 'no-store');
    res.json(loaded);
  } catch (e) {
    console.error('backtest load error:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

// POST /api/old-tags/remove { names } -> { removed, folder? }: take the old tags off everything saved here,
//      after a backup. `names` are the old tags' names that the browser knows. On failure, 500
//      { error, started }, where `started` says whether anything may have been removed
app.post('/api/old-tags/remove', async (req, res) => {
  try {
    res.json(await oldTags.remove(req.body?.names));
  } catch (e) {
    console.error('[old tags] not removed:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e), started: e instanceof RemovalFailed && e.started });
  }
});

app.post('/api/backups', async (req, res) => {
  try {
    const { reason, records } = req.body ?? {};
    res.json({ folder: await backup.beforeRemoval(String(reason), records) });
  } catch (e) {
    console.error('[backup] failed:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

// ---- Trade list + screenshot routes --------------------------------------
// GET /api/trades?status=&playbook=&symbol=&direction=&result=&from=&to=
//                &sort=&dir=&page=&pageSize=
//   -> { total, page, pageSize, items, summary } over the live (non-tombstoned) trades. `playbook`
//      is a playbook NAME (or 'none'): playbookId is per-browser. See tradeQuery.mjs.
app.get('/api/trades', async (req, res) => {
  try {
    await tradesIndex.ensureLoaded();
    if (!tradesIndex.ok) return res.status(503).json({ error: 'trades could not be read' });
    res.set('Cache-Control', 'no-store');
    res.json(queryTrades(tradesIndex.list(), parseTradeQuery(req.query)));
  } catch (e) {
    console.error('trades query error:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

// GET /api/screenshots/:uid         -> { uid, charts: ['chart15m', 'chart3m', 'chart1m'] } — which
//                                      charts the trade has, without the image data
// GET /api/screenshots/:uid/:chart  -> that chart as an image (image/webp or image/png)
// The ETag comes from the document's size + mtime and the Cache-Control is `no-cache`: the browser
// keeps the image and revalidates it on reuse, which costs a stat and a 304 — never the 180 KB read —
// yet a re-captured screenshot still shows up straight away.
app.get('/api/screenshots/:uid', async (req, res) => {
  try {
    const { uid } = req.params;
    res.set('Cache-Control', 'private, no-cache');
    const st = await screenshots.stat(uid);
    if (!st) return res.json({ uid, charts: [] });
    res.set('ETag', `W/"${versionTag(st)}"`);
    if (req.fresh) return res.status(304).end();
    const { charts } = await screenshots.load(uid, st);
    res.json({ uid, charts: [...charts.keys()] });
  } catch (e) {
    console.error('screenshots error:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

app.get('/api/screenshots/:uid/:chart', async (req, res) => {
  try {
    const { uid, chart } = req.params;
    res.set('Cache-Control', 'private, no-cache');
    if (!CHARTS.includes(chart)) return res.status(404).json({ error: `unknown chart "${chart}"` });
    const st = await screenshots.stat(uid);
    if (!st) return res.status(404).json({ error: 'no screenshots for this trade' });
    res.set('ETag', `W/"${versionTag(st)}-${chart}"`);
    res.set('Last-Modified', st.mtime.toUTCString());
    if (req.fresh) return res.status(304).end();
    const img = (await screenshots.load(uid, st)).charts.get(chart);
    if (!img) return res.status(404).json({ error: `no ${chart} screenshot for this trade` });
    res.type(img.contentType).send(img.data);
  } catch (e) {
    console.error('screenshot error:', e?.message || e);
    res.status(500).json({ error: String(e?.message || e) });
  }
});

app.listen(PORT, (e) => {
  if (e) {
    console.error(e.code === 'EADDRINUSE'
      ? `Port ${PORT} is already in use. Is the server already running?`
      : `The server could not start: ${e.message}`);
    process.exit(1);
  }
  void backup.start();
  conversion.ensure().catch(() => {});   // recovers unfinished saves first; says itself what went wrong
  if (tagging.refusedSetting) console.warn(`[tagging] ${tagging.refusedSetting.message}`);
  setInterval(() => void tagging.pass(), TAGGING_EVERY_MS).unref();
  void tagging.pass();
  console.log(`AI proxy listening on http://localhost:${PORT}`);
  console.log(`Document store at ${DATA_DIR}`);
  tradesIndex.ready.then(() => {
    if (tradesIndex.ok) console.log(`Trades in memory: ${tradesIndex.list().length}`);
  });
  if (!PROVIDER) {
    console.warn('⚠  No AI key set. Add ANTHROPIC_API_KEY or OPENAI_API_KEY to backtester/.env, then restart.');
  } else {
    console.log(`Provider: ${PROVIDER}   Model: ${MODEL}   Key: ${hasKey ? 'set' : 'MISSING'}`);
  }
});

// Client for the local Node server's document store (server/data/*.json), proxied via /api/store.
//
// Every save and delete goes through here. One that fails is kept and tried again until it reaches the
// server or the page is reloaded, and useServerStatus counts it so the user is told meanwhile.
//
// Versioned collections (playbooks, backtests, backtest-drawings, emas, reminders) have their only saved copy on the server. Their saves
// carry the revision they were made from, and the server refuses one made from an older copy. A refused
// change is not sent again: the user has to reload to get the newer copy. Nor is a change to a backtest
// that was deleted, or to anything in it.

import { checkServer, useServerStatus } from './serverStatus';

const base = (collection: string, key: string) =>
  `/api/store/${encodeURIComponent(collection)}/${encodeURIComponent(key)}`;
const idOf = (collection: string, key: string) => `${collection}/${key}`;

/** A server that stops answering must count as a failed save, not one that is still under way. */
const TIMEOUT_MS = 15_000;
const RETRY_MS = 5_000;
const CHECK_MS = 30_000;

const PAGE_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
let lastSaveId = 0;
const newSaveId = () => `${PAGE_ID}-${++lastSaveId}`;

type Outcome = 'saved' | 'failed' | 'refused' | 'deleted';
type Doc = Record<string, unknown>;

interface Change {
  method: 'PUT' | 'DELETE';
  /** The document as JSON, without its revision. */
  body?: string;
  versioned: boolean;
  /** The body was built from no saved copy, whatever this page has listed since. */
  isNew?: boolean;
  /** Runs once the change has reached the server, also after being tried again. */
  onSaved?: () => void;
}

/** The latest unsaved change to one document. Only one request per document is under way at a time. */
interface Slot {
  collection: string;
  key: string;
  change: Change;
  problem: 'failed' | 'refused' | 'deleted' | null;
  running: Promise<boolean> | null;
  /** The `saveId` of each versioned save sent without getting an answer yet. The server may hold one. */
  unanswered: Set<string>;
}

const slots = new Map<string, Slot>();
/** Revision of each versioned document as this page last saw it. */
const revisions = new Map<string, number>();
/** Counts versioned saves per collection, so that a list requested before a save finished is not taken
 *  as current. */
const saves = new Map<string, number>();
const countSave = (collection: string) => saves.set(collection, (saves.get(collection) ?? 0) + 1);

function publish() {
  let unsaved = 0;
  let refused = 0;
  let deleted = 0;
  for (const slot of slots.values()) {
    if (slot.problem === 'failed') unsaved++;
    if (slot.problem === 'refused') refused++;
    if (slot.problem === 'deleted') deleted++;
  }
  const shown = useServerStatus.getState();
  if (shown.unsaved !== unsaved || shown.refused !== refused || shown.deleted !== deleted) {
    useServerStatus.setState({ unsaved, refused, deleted });
  }
}

function withoutRevision(doc: unknown): Doc {
  const rest = { ...(doc as Doc) };
  delete rest.revision;
  return rest;
}

type Reply = { outcome: 'saved'; revision?: number } | { outcome: 'refused'; current: Doc } | { outcome: 'deleted' | 'failed' };

/** What only a versioned save carries. `saveId` names the save; `after` names earlier ones of this page
 *  that it may follow, because their answers had not arrived. */
interface SaveInfo { revision?: number; saveId?: string; after?: string[] }

const versionedBody = (change: Change, info: SaveInfo) => JSON.stringify({ ...(JSON.parse(change.body!) as Doc), ...info });

async function send(collection: string, key: string, change: Change, info: SaveInfo = {}): Promise<Reply> {
  const body = change.versioned ? versionedBody(change, info) : change.body;
  try {
    const resp = await fetch(base(collection, key), {
      method: change.method,
      ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (resp.status === 409) {
      const { error, current } = (await resp.json()) as { error: string; current: Doc };
      if (error === 'deleted') return { outcome: 'deleted' };
      if (change.versioned) return { outcome: 'refused', current };
    }
    if (!resp.ok) return { outcome: 'failed' };
    return { outcome: 'saved', revision: change.versioned ? ((await resp.json()) as { revision: number }).revision : undefined };
  } catch {
    return { outcome: 'failed' };
  }
}

async function attempt(slot: Slot, change: Change): Promise<Outcome> {
  const { collection, key } = slot;
  const id = idOf(collection, key);
  // An older server would take a versioned save without checking its revision.
  if (change.versioned && useServerStatus.getState().connection !== 'ok' && await checkServer() !== 'ok') return 'failed';

  if (!change.versioned) return (await send(collection, key, change)).outcome;
  const saveId = newSaveId();
  slot.unanswered.add(saveId);
  let reply = await send(collection, key, change, { revision: change.isNew ? undefined : revisions.get(id), saveId });
  if (reply.outcome === 'refused' && slot.unanswered.has(String(reply.current.saveId))) {
    // The newer copy is our own: an earlier try was saved, but its answer never arrived.
    revisions.set(id, Number(reply.current.revision));
    reply = await send(collection, key, change, { revision: revisions.get(id), saveId });
  }
  if (reply.outcome !== 'failed') slot.unanswered.delete(saveId);
  if (reply.outcome === 'saved' && reply.revision !== undefined) revisions.set(id, reply.revision);
  return reply.outcome;
}

async function run(slot: Slot): Promise<boolean> {
  for (;;) {
    const change = slot.change;
    const outcome = await attempt(slot, change);
    if (change.versioned) countSave(slot.collection);
    if (outcome !== 'refused' && outcome !== 'deleted' && slot.change !== change) continue;   // changed again meanwhile
    slot.running = null;
    slot.problem = outcome === 'saved' ? null : outcome;
    // Late screenshots of a deleted backtest are just dropped: the save of the trade itself tells the user.
    if (outcome === 'saved' || (outcome === 'deleted' && !change.versioned)) slots.delete(idOf(slot.collection, slot.key));
    publish();
    if (outcome === 'saved') change.onSaved?.();
    if (outcome === 'failed') void checkServer();
    return outcome === 'saved';
  }
}

function submit(collection: string, key: string, change: Change): Promise<boolean> {
  const id = idOf(collection, key);
  const slot = slots.get(id) ?? { collection, key, change, problem: null, running: null, unanswered: new Set<string>() };
  slots.set(id, slot);
  slot.change = change;
  if (change.versioned) countSave(collection);
  if (slot.problem === 'refused' || slot.problem === 'deleted') return Promise.resolve(false);
  slot.running ??= run(slot);
  return slot.running;
}

/** Save a document. Resolves to whether it reached the server; if not, it is tried again later. `onSaved`
 *  runs when it gets there, now or later. */
export function serverSave(collection: string, key: string, data: unknown, onSaved?: () => void): Promise<boolean> {
  return submit(collection, key, { method: 'PUT', body: JSON.stringify(data), versioned: false, onSaved });
}

/** Save a document once, leaving any failure to the caller. 'deleted' when what it belongs to is gone. */
export async function serverPutOnce(collection: string, key: string, data: unknown): Promise<Outcome> {
  return (await send(collection, key, { method: 'PUT', body: JSON.stringify(data), versioned: false })).outcome;
}

/** Delete a document. Resolves like serverSave. */
export function serverDelete(collection: string, key: string): Promise<boolean> {
  return submit(collection, key, { method: 'DELETE', versioned: false });
}

/** Save a document of a versioned collection, based on the copy this page last loaded or saved, or with
 *  `isNew` on none. */
export function serverSaveVersioned(collection: string, key: string, data: object, isNew = false): Promise<boolean> {
  return submit(collection, key, { method: 'PUT', body: JSON.stringify(withoutRevision(data)), versioned: true, isNew });
}

/**
 * Save a versioned document once, based on the listed copy, leaving any failure to the caller. For work
 * that is itself repeated until it is done. A caller that built `data` from a copy it read gives that copy's
 * revision as `basedOn`, because a list may be loaded before this is sent.
 */
export async function serverPutVersionedOnce(collection: string, key: string, data: object, basedOn?: number): Promise<Outcome> {
  const id = idOf(collection, key);
  if (slots.has(id) || await checkServer() !== 'ok') return 'failed';
  const reply = await send(collection, key, { method: 'PUT', body: JSON.stringify(withoutRevision(data)), versioned: true }, { revision: basedOn ?? revisions.get(id) });
  countSave(collection);
  if (reply.outcome === 'saved' && reply.revision !== undefined) revisions.set(id, reply.revision);
  return reply.outcome;
}

/** Try every failed change again, one at a time. Stops when the server is down; an outdated one still takes
 *  what is not versioned. */
export async function retryUnsaved(): Promise<void> {
  for (const slot of [...slots.values()]) {
    if (slot.problem !== 'failed' || slot.running) continue;
    if (slot.change.versioned && useServerStatus.getState().connection === 'outdated') continue;
    slot.running = run(slot);
    if (!(await slot.running) && await checkServer() === 'down') return;
  }
}

/**
 * Send every versioned change once more as the page closes, because a request under way may be cut off and
 * a newer change may still be waiting for it. The browser finishes these after the page is gone.
 */
function sendLast(): void {
  if (useServerStatus.getState().connection !== 'ok') return;   // an older server must not get these
  for (const { collection, key, change, problem, unanswered } of slots.values()) {
    if (!change.versioned || problem === 'refused' || problem === 'deleted') continue;
    void fetch(base(collection, key), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: versionedBody(change, { revision: change.isNew ? undefined : revisions.get(idOf(collection, key)), saveId: newSaveId(), after: [...unanswered] }),
      keepalive: true,
    }).catch(() => {});
  }
}

/** The Back button can show a closed page again as it was, without the answers to its last saves. */
const reloadIfKept = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };

/** Wait until the server has a document's latest change. Tries a failed one again. False when it is not
 *  saved. A deleted document has nothing left to save. */
export async function whenSaved(collection: string, key: string): Promise<boolean> {
  const slot = slots.get(idOf(collection, key));
  if (!slot || slot.problem === 'deleted') return true;
  if (slot.problem === 'refused') return false;
  slot.running ??= run(slot);
  return slot.running;
}

/** Whether the server refused a change to this document. Only a reload gets its newer copy. */
export function wasRefused(collection: string, key: string): boolean {
  return slots.get(idOf(collection, key))?.problem === 'refused';
}

/** Whether the server refused a change to this document because what it belongs to was deleted. */
export function wasDeleted(collection: string, key: string): boolean {
  return slots.get(idOf(collection, key))?.problem === 'deleted';
}

/** The revision this page's copy of a document has. */
export function revisionOf(collection: string, key: string): number | undefined {
  return revisions.get(idOf(collection, key));
}

/** Base later saves of a document on a copy just loaded. It must have no unsaved change. */
export function setRevision(collection: string, key: string, revision: number): void {
  revisions.set(idOf(collection, key), revision);
}

/** Whether this page holds a change to a document that the server does not have. */
export function hasUnsavedChange(collection: string, key: string): boolean {
  return slots.has(idOf(collection, key));
}

/** Read a document from the server. Null when there is none; throws when the server cannot say. */
export async function serverRead<T>(collection: string, key: string): Promise<T | null> {
  const resp = await fetch(base(collection, key));
  if (!resp.ok) throw new Error('the server could not read saved data');
  return (await resp.json()) as T | null;
}

/** Read a versioned document and base later saves of it on this copy. It must have no unsaved change. Null
 *  when there is none; throws when the server cannot say. */
export async function serverLoadVersioned<T>(collection: string, key: string): Promise<T | null> {
  let doc: (T & { revision?: number }) | null;
  try {
    const resp = await fetch(base(collection, key));
    if (!resp.ok) throw new Error();
    doc = (await resp.json()) as typeof doc;
  } catch {
    void checkServer();
    throw new Error('The server could not read saved data.');
  }
  setRevision(collection, key, doc?.revision ?? 0);
  return doc;
}

async function list(url: string): Promise<unknown> {
  try {
    const resp = await fetch(url);
    if (resp.ok) return await resp.json();
  } catch {
    // Reported below.
  }
  void checkServer();
  return null;
}

/** List every document in a collection. Null when the server cannot say, which is not the same as empty. */
export async function serverList<T>(collection: string): Promise<T[] | null> {
  const data = await list(`/api/store/${encodeURIComponent(collection)}`);
  return Array.isArray(data) ? data as T[] : null;
}

/** The same, by key, for documents that do not hold their own. */
export async function serverListByKey<T>(collection: string): Promise<Record<string, T> | null> {
  const data = await list(`/api/store/${encodeURIComponent(collection)}?by=key`);
  return data && !Array.isArray(data) ? data as Record<string, T> : null;
}

export interface VersionedList<T> {
  /** Every document, deleted ones included. */
  docs: T[];
  /** Whether this page holds a change to the document that the server does not have. */
  isUnsaved: (key: string) => boolean;
}

/** List a versioned collection and remember each revision for later saves. Null when the server cannot say. */
export async function serverListVersioned<T extends { uid: string }>(collection: string): Promise<VersionedList<T> | null> {
  for (;;) {
    const before = saves.get(collection);
    const docs = await serverList<T & { revision?: number; saveId?: string }>(collection);
    if (!docs) return null;
    if (saves.get(collection) !== before) continue;   // a save finished meanwhile, so this list may predate it
    const isUnsaved = (key: string) => hasUnsavedChange(collection, key);
    for (const doc of docs) {
      const id = idOf(collection, doc.uid);
      if (isUnsaved(doc.uid)) continue;   // a pending change must be judged by the copy it was made from
      if (doc.revision === undefined) revisions.delete(id);
      else revisions.set(id, doc.revision);
      delete doc.saveId;   // only for this module and the server
    }
    return { docs, isUnsaved };
  }
}

/** Whether a listed document has been saved since revisions were introduced. */
export function hasRevision(collection: string, key: string): boolean {
  return revisions.has(idOf(collection, key));
}

/**
 * Keep an eye on the server and retry failed changes. `onBack` runs when a server that was down (or too
 * old) answers again. The browser asks before leaving a page with unsaved changes. Returns a function that stops it.
 */
export function watchServer(onBack: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let wasAway = false;
  const tick = async () => {
    timer = undefined;
    const connection = await checkServer();
    if (stopped) return;
    if (connection !== 'down') await retryUnsaved();
    if (stopped) return;
    if (connection === 'ok' && wasAway) onBack();
    wasAway = connection !== 'ok';
    const waiting = wasAway || useServerStatus.getState().unsaved > 0;
    timer = setTimeout(tick, waiting ? RETRY_MS : CHECK_MS);
  };
  // A failure between two checks should be followed up soon, not at the next slow check.
  const unsubscribe = useServerStatus.subscribe((now, before) => {
    if (now.connection !== 'ok') wasAway = true;
    if (now.unsaved > before.unsaved && before.unsaved === 0 && timer) {
      clearTimeout(timer);
      timer = setTimeout(tick, RETRY_MS);
    }
  });
  // Vite reloads the page by itself when it comes back after a stop, before a waiting change is saved.
  const askFirst = (e: BeforeUnloadEvent) => {
    if (useServerStatus.getState().unsaved > 0) e.preventDefault();
  };
  window.addEventListener('beforeunload', askFirst);
  window.addEventListener('pagehide', sendLast);
  window.addEventListener('pageshow', reloadIfKept);
  void tick();
  return () => {
    stopped = true;
    window.removeEventListener('beforeunload', askFirst);
    window.removeEventListener('pagehide', sendLast);
    window.removeEventListener('pageshow', reloadIfKept);
    clearTimeout(timer);
    unsubscribe();
  };
}

/** Forget everything about unsaved changes and revisions, as a page reload does (tests). */
export function resetServerStore(): void {
  slots.clear();
  revisions.clear();
  useServerStatus.setState({ connection: 'unknown', backupError: null, conversionError: null, unsaved: 0, refused: 0, deleted: 0, removalError: null, drawingRemovalError: null, copiesError: null, oldTagsError: null, playbookMoveError: null, databaseError: null });
}

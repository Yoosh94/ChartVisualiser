// Client for the local Node server's document store (server/data/*.json), proxied via /api/store.
//
// Every save and delete goes through here. One that fails is kept and tried again until it reaches the
// server or the page is reloaded, and useServerStatus counts it so the user is told meanwhile.
//
// Versioned collections (playbooks) have their only saved copy on the server. Their saves carry the
// revision they were made from, and the server refuses one made from an older copy. A refused change is
// not sent again: the user has to reload to get the newer copy.

import { checkServer, useServerStatus } from './serverStatus';

const base = (collection: string, key: string) =>
  `/api/store/${encodeURIComponent(collection)}/${encodeURIComponent(key)}`;
const idOf = (collection: string, key: string) => `${collection}/${key}`;

/** A server that stops answering must count as a failed save, not one that is still under way. */
const TIMEOUT_MS = 15_000;
const RETRY_MS = 5_000;
const CHECK_MS = 30_000;

type Outcome = 'saved' | 'failed' | 'refused';
type Doc = Record<string, unknown>;

interface Change {
  method: 'PUT' | 'DELETE';
  /** The document as JSON, without its revision. */
  body?: string;
  versioned: boolean;
}

/** The latest unsaved change to one document. Only one request per document is under way at a time. */
interface Slot {
  collection: string;
  key: string;
  change: Change;
  problem: 'failed' | 'refused' | null;
  running: Promise<boolean> | null;
  /** Versions sent without getting an answer. The server may hold one of them. */
  unanswered: Set<string>;
}

const slots = new Map<string, Slot>();
/** Revision of each versioned document as this page last saw it. */
const revisions = new Map<string, number>();
/** Counts versioned saves, so that a list requested before a save finished is not taken as current. */
let saves = 0;

function publish() {
  let unsaved = 0;
  let refused = 0;
  for (const slot of slots.values()) {
    if (slot.problem === 'failed') unsaved++;
    if (slot.problem === 'refused') refused++;
  }
  useServerStatus.setState({ unsaved, refused });
}

function withoutRevision(doc: unknown): Doc {
  const rest = { ...(doc as Doc) };
  delete rest.revision;
  return rest;
}

type Reply = { outcome: 'saved'; revision?: number } | { outcome: 'refused'; current: Doc } | { outcome: 'failed' };

async function send(collection: string, key: string, change: Change, revision?: number): Promise<Reply> {
  const body = change.versioned && revision !== undefined
    ? JSON.stringify({ ...(JSON.parse(change.body!) as Doc), revision })
    : change.body;
  try {
    const resp = await fetch(base(collection, key), {
      method: change.method,
      ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (change.versioned && resp.status === 409) {
      return { outcome: 'refused', current: ((await resp.json()) as { current: Doc }).current };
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

  let reply = await send(collection, key, change, revisions.get(id));
  if (reply.outcome === 'refused' && slot.unanswered.has(JSON.stringify(withoutRevision(reply.current)))) {
    // The newer copy is our own: an earlier try was saved, but its answer never arrived.
    revisions.set(id, Number(reply.current.revision));
    reply = await send(collection, key, change, revisions.get(id));
  }
  if (reply.outcome === 'saved' && reply.revision !== undefined) revisions.set(id, reply.revision);
  if (reply.outcome === 'failed' && change.body !== undefined) slot.unanswered.add(change.body);
  return reply.outcome;
}

async function run(slot: Slot): Promise<boolean> {
  for (;;) {
    const change = slot.change;
    const outcome = await attempt(slot, change);
    if (change.versioned) saves++;
    if (outcome !== 'refused' && slot.change !== change) continue;   // changed again meanwhile
    slot.running = null;
    slot.problem = outcome === 'saved' ? null : outcome;
    if (outcome === 'saved') slots.delete(idOf(slot.collection, slot.key));
    publish();
    if (outcome === 'failed') void checkServer();
    return outcome === 'saved';
  }
}

function submit(collection: string, key: string, change: Change): Promise<boolean> {
  const id = idOf(collection, key);
  const slot = slots.get(id) ?? { collection, key, change, problem: null, running: null, unanswered: new Set<string>() };
  slots.set(id, slot);
  slot.change = change;
  if (change.versioned) saves++;
  if (slot.problem === 'refused') return Promise.resolve(false);
  slot.running ??= run(slot);
  return slot.running;
}

/** Save a document. Resolves to whether it reached the server; if not, it is tried again later. */
export function serverSave(collection: string, key: string, data: unknown): Promise<boolean> {
  return submit(collection, key, { method: 'PUT', body: JSON.stringify(data), versioned: false });
}

/** Delete a document. Resolves like serverSave. */
export function serverDelete(collection: string, key: string): Promise<boolean> {
  return submit(collection, key, { method: 'DELETE', versioned: false });
}

/** Save a document of a versioned collection, based on the copy this page last loaded or saved. */
export function serverSaveVersioned(collection: string, key: string, data: object): Promise<boolean> {
  return submit(collection, key, { method: 'PUT', body: JSON.stringify(withoutRevision(data)), versioned: true });
}

/**
 * Save a versioned document once, based on the listed copy, leaving any failure to the caller. For work
 * that is itself repeated until it is done.
 */
export async function serverPutVersionedOnce(collection: string, key: string, data: object): Promise<Outcome> {
  const id = idOf(collection, key);
  if (slots.has(id) || await checkServer() !== 'ok') return 'failed';
  const reply = await send(collection, key, { method: 'PUT', body: JSON.stringify(withoutRevision(data)), versioned: true }, revisions.get(id));
  saves++;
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

/** Whether this page holds a change to a document that the server does not have. */
export function hasUnsavedChange(collection: string, key: string): boolean {
  return slots.has(idOf(collection, key));
}

/** Read a document from the server. Returns null if absent or the server is unreachable. */
export async function serverLoad<T>(collection: string, key: string): Promise<T | null> {
  try {
    const resp = await fetch(base(collection, key));
    if (!resp.ok) return null;
    return (await resp.json()) as T | null;
  } catch {
    return null;
  }
}

/** List every document in a collection. Null when the server cannot say, which is not the same as empty. */
export async function serverList<T>(collection: string): Promise<T[] | null> {
  try {
    const resp = await fetch(`/api/store/${encodeURIComponent(collection)}`);
    const data: unknown = resp.ok ? await resp.json() : null;
    if (Array.isArray(data)) return data as T[];
  } catch {
    // Reported below.
  }
  void checkServer();
  return null;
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
    const before = saves;
    const docs = await serverList<T & { revision?: number }>(collection);
    if (!docs) return null;
    if (saves !== before) continue;   // a save finished meanwhile, so this list may predate it
    const isUnsaved = (key: string) => hasUnsavedChange(collection, key);
    for (const doc of docs) {
      const id = idOf(collection, doc.uid);
      if (isUnsaved(doc.uid)) continue;   // a pending change must be judged by the copy it was made from
      if (doc.revision === undefined) revisions.delete(id);
      else revisions.set(id, doc.revision);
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
  void tick();
  return () => {
    stopped = true;
    window.removeEventListener('beforeunload', askFirst);
    clearTimeout(timer);
    unsubscribe();
  };
}

/** Forget everything about unsaved changes and revisions, as a page reload does (tests). */
export function resetServerStore(): void {
  slots.clear();
  revisions.clear();
  useServerStatus.setState({ connection: 'unknown', backupError: null, unsaved: 0, refused: 0 });
}

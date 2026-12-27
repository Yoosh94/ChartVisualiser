import { vi } from 'vitest';

type Doc = Record<string, unknown>;
type Backup = { reason: string; records: Record<string, Record<string, Doc>>; docs: Map<string, Doc> };

/** In-memory stand-in for the Node server's document store, behind a stubbed fetch. */
export class FakeServer {
  readonly docs = new Map<string, Doc>();   // "collection/key" -> document
  readonly writes: string[] = [];
  /** Price files, by url. */
  readonly files = new Map<string, string>();
  /** Extra backups made, each with what the server held then. */
  readonly backups: Backup[] = [];
  down = false;
  /** Take the next save but lose the answer. */
  loseNextAnswer = false;
  /** Handle saves, but do not answer them until this resolves. */
  holdAnswers: Promise<void> | null = null;
  outdated = false;
  backupFails = false;
  /** The names sent with each request to remove the old tags, and how many extra backups there were then. */
  readonly oldTagRemovals: { names: Record<string, string[]>; backups: number }[] = [];
  oldTagsFail = false;
  /** Collections that cannot be listed. */
  readonly unreadable = new Set<string>();
  /** Runs before a request is handled, to hold it up. */
  delay: ((url: string, init?: RequestInit) => Promise<void> | undefined) | null = null;

  constructor() {
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => this.handle(url, init));
  }

  get(id: string): Doc | undefined { return this.docs.get(id); }

  /** A document as another browser would have saved it. */
  put(id: string, doc: object) { this.docs.set(id, JSON.parse(JSON.stringify(doc)) as Doc); }

  /** Everything in a collection. */
  all(collection: string): Doc[] {
    return [...this.docs].filter(([id]) => id.startsWith(`${collection}/`)).map(([, doc]) => doc);
  }

  /** Delete a backtest as another window would. */
  deleteBacktest(uid: string) {
    const backtest = this.docs.get(`backtests/${uid}`)!;
    const deletedAt = new Date().toISOString();
    this.put(`backtests/${uid}`, { ...backtest, revision: Number(backtest.revision) + 1, saveId: undefined, deletedAt });
    this.removeContents(uid, deletedAt);
  }

  private removeContents(backtestUid: string, deletedAt: unknown) {
    for (const trade of this.all('trades').filter(t => t.backtestUid === backtestUid)) {
      if (!trade.deletedAt) this.docs.set(`trades/${trade.uid}`, { ...trade, deletedAt, updatedAt: deletedAt });
      this.docs.delete(`trade-screenshots/${trade.uid}`);
      this.docs.delete(`trade-tags/${trade.uid}`);
    }
    this.docs.delete(`backtest-drawings/${backtestUid}`);
  }

  private async handle(url: string, init?: RequestInit) {
    const file = this.files.get(url);
    if (file !== undefined) return new Response(file);
    await this.delay?.(url, init);
    if (this.down) throw new TypeError('fetch failed');
    const reply = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => JSON.parse(JSON.stringify(body)) });
    if (url === '/api/health') return reply(this.outdated ? { ok: true, storeVersion: 6 } : { ok: true, storeVersion: 11, backupError: null });
    if (url === '/api/old-tags/remove') {
      if (this.oldTagsFail) return reply({ error: 'the backup failed (no space)', started: false }, 500);
      this.oldTagRemovals.push({ ...JSON.parse(String(init!.body)) as { names: Record<string, string[]> }, backups: this.backups.length });
      return reply({ removed: false });
    }
    if (url === '/api/backups') {
      if (this.outdated) return reply({}, 404);
      if (this.backupFails) return reply({ error: 'no space' }, 500);
      this.backups.push({ ...JSON.parse(String(init!.body)) as Backup, docs: new Map(this.docs) });
      return reply({ folder: 'backup' });
    }
    const shots = url.match(/^\/api\/screenshots\/([^/]+)$/)?.[1];
    if (shots) return reply({ charts: Object.keys(this.docs.get(`trade-screenshots/${decodeURIComponent(shots)}`) ?? {}).filter(k => k.startsWith('chart')) });
    const opened = url.match(/^\/api\/backtests\/([^/]+)$/)?.[1];
    if (opened) {
      const backtest = this.docs.get(`backtests/${decodeURIComponent(opened)}`);
      if (!backtest || backtest.deletedAt) return reply({}, 404);
      return reply({ backtest, trades: this.all('trades').filter(t => t.backtestUid === backtest.uid && !t.deletedAt),
        drawings: this.docs.get(`backtest-drawings/${backtest.uid}`) ?? null });
    }
    const path = url.match(/^\/api\/store\/([^/?]+)(?:\/([^/]+))?(\?by=key)?$/);
    if (!path) return reply({ error: 'not found' }, 404);
    const [, collection, key, byKey] = path;
    if (!key) {
      if (this.unreadable.has(collection)) return reply({}, 500);
      return reply(byKey ? Object.fromEntries([...this.docs].flatMap(([id, d]) => id.startsWith(`${collection}/`) ? [[id.slice(collection.length + 1), d]] : [])) : this.all(collection));
    }
    const id = `${collection}/${decodeURIComponent(key)}`;
    if (init?.method !== 'PUT' && init?.method !== 'DELETE') return this.unreadable.has(collection) ? reply({}, 500) : reply(this.docs.get(id) ?? null);
    const doc = init.method === 'PUT' ? JSON.parse(String(init.body)) as Doc : null;
    const current = this.docs.get(id);
    if (collection === 'trades' && (current?.backtestUid || doc?.backtestUid)) return reply({ error: 'belongs to a backtest' }, 409);
    if (!doc && collection === 'backtests') return reply({}, 409);
    if (doc && collection === 'trade-tags' && this.docs.get(`trades/${decodeURIComponent(key)}`)?.deletedAt) {
      return reply({ error: 'deleted', current: this.docs.get(`trades/${decodeURIComponent(key)}`) }, 409);
    }
    if (doc && collection === 'trade-screenshots' && this.docs.get(`trades/${decodeURIComponent(key)}`)?.deletedAt) {
      return reply({ error: 'deleted', current: this.docs.get(`trades/${decodeURIComponent(key)}`) }, 409);
    }
    if (doc && !this.outdated) {
      const name = decodeURIComponent(key);
      const owner = collection === 'trade-screenshots' ? this.docs.get(`trades/${name}`)?.backtestUid ?? doc.backtestUid : name;
      const backtest = ['backtests', 'backtest-drawings', 'trade-screenshots'].includes(collection) && this.docs.get(`backtests/${owner}`);
      if (backtest && backtest.deletedAt) return reply({ error: 'deleted', current: backtest }, 409);
    }
    if (doc && collection === 'tags' && !doc.deletedAt && this.all('tags').some(t => t.uid !== doc.uid && !t.deletedAt
      && t.side === doc.side && String(t.name).toLowerCase() === String(doc.name).toLowerCase())) {
      return reply({ error: 'there is a tag with that name' }, 400);
    }
    if (!doc) {
      this.docs.delete(id);
      return reply({ ok: true });
    }
    if (['playbooks', 'backtests', 'backtest-drawings', 'emas', 'reminders', 'tags', 'trade-tags'].includes(collection)) {
      const revision = Number(current?.revision ?? 0);
      // As backtests.mjs merges a save that knows of none with what only the tagger wrote.
      if (collection === 'trade-tags' && current?.aiOnly && !doc.revision) {
        const has = new Set([...(doc.tags as Doc[]).map(t => t.tag), ...(doc.removed as unknown[])]);
        doc.tags = [...(doc.tags as Doc[]), ...(current.tags as Doc[]).filter(t => !has.has(t.tag))];
        doc.revision = revision;
      }
      const follows = current?.saveId !== undefined && ((doc.after ?? []) as unknown[]).includes(current.saveId);
      if (current && Number(doc.revision ?? 0) !== revision && !follows) return reply({ error: 'outdated', current }, 409);
      if (collection === 'backtests') {
        const drawings = Number(this.docs.get(`backtest-drawings/${decodeURIComponent(key)}`)?.revision ?? 0);
        if (doc.deletedAt && doc.drawingsRevision !== undefined && doc.drawingsRevision !== drawings) return reply({ error: 'outdated', current }, 409);
        delete doc.drawingsRevision;
      }
      delete doc.after;
      delete doc.tradeFormat;
      doc.revision = revision + 1;
    }
    this.docs.set(id, doc);
    this.writes.push(id);
    for (const trade of (doc.tradeChanges ?? []) as Doc[]) {
      this.docs.set(`trades/${trade.uid}`, trade);
      if (trade.deletedAt) {
        this.docs.delete(`trade-screenshots/${trade.uid}`);
        this.docs.delete(`trade-tags/${trade.uid}`);
      }
    }
    if (collection === 'backtests' && doc.deletedAt) this.removeContents(decodeURIComponent(key), doc.deletedAt);
    if (!init.keepalive) await this.holdAnswers;
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      throw new TypeError('connection lost');
    }
    return reply({ ok: true, revision: doc.revision });
  }
}

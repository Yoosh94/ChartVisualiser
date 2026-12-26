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

  private async handle(url: string, init?: RequestInit) {
    const file = this.files.get(url);
    if (file !== undefined) return new Response(file);
    await this.delay?.(url, init);
    if (this.down) throw new TypeError('fetch failed');
    const reply = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => JSON.parse(JSON.stringify(body)) });
    if (url === '/api/health') return reply(this.outdated ? { ok: true, storeVersion: 3 } : { ok: true, storeVersion: 4, backupError: null });
    if (url === '/api/backups') {
      if (this.outdated) return reply({}, 404);
      if (this.backupFails) return reply({ error: 'no space' }, 500);
      this.backups.push({ ...JSON.parse(String(init!.body)) as Backup, docs: new Map(this.docs) });
      return reply({ folder: 'backup' });
    }
    const opened = url.match(/^\/api\/backtests\/([^/]+)$/)?.[1];
    if (opened) {
      const backtest = this.docs.get(`backtests/${decodeURIComponent(opened)}`);
      if (!backtest) return reply({}, 404);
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
    if (!doc) {
      this.docs.delete(id);
      return reply({ ok: true });
    }
    if (['playbooks', 'backtests', 'backtest-drawings', 'emas'].includes(collection)) {
      const revision = Number(current?.revision ?? 0);
      const follows = current?.saveId !== undefined && ((doc.after ?? []) as unknown[]).includes(current.saveId);
      if (current && Number(doc.revision ?? 0) !== revision && !follows) return reply({ error: 'outdated', current }, 409);
      delete doc.after;
      doc.revision = revision + 1;
    }
    this.docs.set(id, doc);
    this.writes.push(id);
    for (const trade of (doc.tradeChanges ?? []) as Doc[]) {
      this.docs.set(`trades/${trade.uid}`, trade);
      if (trade.deletedAt) this.docs.delete(`trade-screenshots/${trade.uid}`);
    }
    if (!init.keepalive) await this.holdAnswers;
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      throw new TypeError('connection lost');
    }
    return reply({ ok: true, revision: doc.revision });
  }
}

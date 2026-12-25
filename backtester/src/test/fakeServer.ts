import { vi } from 'vitest';

type Doc = Record<string, unknown>;

/** In-memory stand-in for the Node server's document store, behind a stubbed fetch. */
export class FakeServer {
  readonly docs = new Map<string, Doc>();   // "collection/key" -> document
  readonly writes: string[] = [];
  down = false;
  /** Take the next save but lose the answer. */
  loseNextAnswer = false;
  outdated = false;

  constructor() {
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => this.handle(url, init));
  }

  get(id: string): Doc | undefined { return this.docs.get(id); }

  /** A document as another browser would have saved it. */
  put(id: string, doc: object) { this.docs.set(id, JSON.parse(JSON.stringify(doc)) as Doc); }

  private async handle(url: string, init?: RequestInit) {
    if (this.down) throw new TypeError('fetch failed');
    const reply = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body });
    if (url === '/api/health') return reply(this.outdated ? { ok: true } : { ok: true, storeVersion: 2, backupError: null });
    const [, collection, key] = url.match(/^\/api\/store\/([^/]+)(?:\/([^/]+))?$/)!;
    if (!key) return reply([...this.docs].filter(([id]) => id.startsWith(`${collection}/`)).map(([, doc]) => ({ ...doc })));
    const id = `${collection}/${decodeURIComponent(key)}`;
    if (init?.method === 'DELETE') this.docs.delete(id);
    if (init?.method !== 'PUT') return reply(this.docs.get(id) ?? null);
    const doc = JSON.parse(String(init.body)) as Doc;
    const current = this.docs.get(id);
    if (collection === 'playbooks') {
      const revision = Number(current?.revision ?? 0);
      if (current && Number(doc.revision ?? 0) !== revision) return reply({ error: 'outdated', current }, 409);
      doc.revision = revision + 1;
    }
    this.docs.set(id, doc);
    this.writes.push(id);
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      throw new TypeError('connection lost');
    }
    return reply({ ok: true, revision: doc.revision });
  }
}

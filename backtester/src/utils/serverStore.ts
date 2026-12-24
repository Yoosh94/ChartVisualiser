// Thin client for the local Node server's durable document store (server/data/*.json),
// proxied via /api/store. Used so drawings persist server-side, not only in the browser.
// Both helpers fail soft: if the server is down they return null / false so the app keeps
// working off the IndexedDB cache.

const base = (collection: string, key: string) =>
  `/api/store/${encodeURIComponent(collection)}/${encodeURIComponent(key)}`;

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

/** Write a document to the server. Returns true on success, false if the server is unreachable. */
export async function serverSave(collection: string, key: string, data: unknown): Promise<boolean> {
  try {
    const resp = await fetch(base(collection, key), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

/** List every document in a collection. Returns [] if empty or the server is unreachable. */
export async function serverList<T>(collection: string): Promise<T[]> {
  try {
    const resp = await fetch(`/api/store/${encodeURIComponent(collection)}`);
    if (!resp.ok) return [];
    const data = await resp.json();
    return Array.isArray(data) ? (data as T[]) : [];
  } catch {
    return [];
  }
}

/** Delete a document. Returns true on success (or if already absent), false if unreachable. */
export async function serverDelete(collection: string, key: string): Promise<boolean> {
  try {
    const resp = await fetch(base(collection, key), { method: 'DELETE' });
    return resp.ok;
  } catch {
    return false;
  }
}

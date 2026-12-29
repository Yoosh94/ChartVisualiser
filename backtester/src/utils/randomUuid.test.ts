import { describe, expect, it } from 'vitest';
import { ensureRandomUUID } from './randomUuid';

describe('ensureRandomUUID', () => {
  it('makes version 4 ids where the browser has none', () => {
    const insecure = { getRandomValues: crypto.getRandomValues.bind(crypto) } as unknown as Crypto;
    ensureRandomUUID(insecure);
    const ids = Array.from({ length: 50 }, () => insecure.randomUUID());
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(new Set(ids).size).toBe(50);
  });

  it('leaves the browser’s own in place', () => {
    const own = () => 'own';
    const secure = { randomUUID: own } as unknown as Crypto;
    ensureRandomUUID(secure);
    expect(secure.randomUUID).toBe(own);
  });
});

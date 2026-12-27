// The tag list: one versioned record for each tag, `tags/<uid>`. A deleted tag keeps its record, marked
// with `deletedAt`, so that nothing saves it back.
//
// The tags of a trade are saved by backtests.mjs, which knows whether the trade still exists.

import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { safeName } from './docStore.mjs';
import { InvalidSave } from './backtests.mjs';
import { TAG_SIDES, cleanTagName, tagNameProblem } from './tagRules.mjs';

/**
 * @param {{ fileOf: (collection: string, key: string) => string,
 *   store: ReturnType<typeof import('./docStore.mjs').createDocStore> }} options
 */
export function createTags({ fileOf, store }) {
  let last = Promise.resolve();   // one save at a time, so that two cannot take the same name

  async function list() {
    const dir = path.dirname(fileOf('tags', '_'));
    let names;
    try {
      names = await fsp.readdir(dir);
    } catch (e) {
      if (e.code === 'ENOENT') return [];
      throw e;
    }
    const keys = names.filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -'.json'.length));
    return (await Promise.all(keys.map((key) => store.read(fileOf('tags', key), (doc) => doc)))).filter(Boolean);
  }

  async function put(uid, body) {
    if (!body || body.uid !== uid || safeName(uid) !== uid || !TAG_SIDES.includes(body.side)) throw new InvalidSave('not a tag');
    const tag = { ...body, name: cleanTagName(body.name) };
    if (!tag.deletedAt) {
      const problem = tagNameProblem(await list(), tag.side, tag.name, uid);
      if (problem) throw new InvalidSave(problem);
    }
    return store.put(fileOf('tags', uid), tag, {
      versioned: true,
      before: (current) => !current || (!current.deletedAt && current.side === tag.side),
    });
  }

  /** The uids of the live tags of a side with these names, made where there is none. A name matches
   *  whatever its letter case and hyphens. */
  async function findOrCreate(side, names) {
    const loose = (name) => cleanTagName(name.replace(/[-_]+/g, ' ')).toLowerCase();
    const here = (await list()).filter((t) => !t.deletedAt && t.side === side);
    const uids = [];
    let created = false;
    for (const name of names) {
      let tag = here.find((t) => loose(t.name) === loose(name));
      if (!tag) {
        tag = { uid: randomUUID(), side, name: cleanTagName(name), createdAt: new Date().toISOString() };
        await put(tag.uid, tag);
        here.push(tag);
        created = true;
      }
      uids.push(tag.uid);
    }
    return { uids: [...new Set(uids)], created };
  }

  return {
    list,
    /** In turn with `save`, so that the two cannot make the same tag twice. Resolves to `{ uids, created }`. */
    ensure(side, names) {
      const result = last.then(() => findOrCreate(side, names));
      last = result.catch(() => {});
      return result;
    },
    /** Create, rename or delete a tag. Resolves as a versioned `store.put`. */
    save(uid, body) {
      const result = last.then(() => put(uid, body));
      last = result.catch(() => {});
      return result;
    },
  };
}

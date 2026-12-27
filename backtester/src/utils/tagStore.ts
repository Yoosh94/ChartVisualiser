// The shared tag list and the tags of each trade. Their only saved copy is on the server, and nothing is
// shown as changed until the server has saved it. A failed change says why in `error` and is not kept to be
// tried later.

import { create } from 'zustand';
import type { Tag, TagSide, Trade, TradeTags } from '../types';
import { cleanTagName, tagNameProblem, tagNamed, withTagChange } from '../../server/tagRules.mjs';
import { whenBacktestSaved } from './backtestStore';
import { serverListVersioned, serverLoadVersioned, serverPutVersionedOnce } from './serverStore';
import type { TradeTagsByTrade } from './tags';

export const TAGS = 'tags';
export const TRADE_TAGS = 'trade-tags';

const NOT_SAVED = 'The tag change was not saved, because the server could not save it. Try again.';
const CHANGED_ELSEWHERE = 'This tag was changed in another window, so your change was not saved. Check the list and try again.';
const TRADE_GONE = 'This trade was deleted, so its tags cannot be changed.';
/** How often a change to a trade's tags is made again when something else saved them meanwhile. */
const TRIES = 5;

export const newTagUid = () => crypto.randomUUID();

export interface TagChange { add?: { tag: string; at?: number }; remove?: string }

interface TagState {
  /** Live tags, in name order. */
  tags: Tag[];
  tradeTags: TradeTagsByTrade;
  /** Why the last change was not saved, or null. */
  error: string | null;
  managerOpen: boolean;
  setManagerOpen: (open: boolean) => void;
  /** Read both from the server. False when it cannot be reached; what is here then stays. */
  load: () => Promise<boolean>;
  /** Each resolves to whether the server saved it. */
  createTag: (side: TagSide, name: string) => Promise<boolean>;
  renameTag: (uid: string, name: string) => Promise<boolean>;
  deleteTag: (uid: string) => Promise<boolean>;
  changeTradeTags: (trade: Trade, change: TagChange) => Promise<boolean>;
}

const byName = (a: Tag, b: Tag) => a.name.localeCompare(b.name);

export const useTags = create<TagState>((set, get) => {
  const fail = async (error: string) => {
    await get().load();   // the answer may have been lost, so show what is really saved
    set({ error });
    return false;
  };

  /** Save one tag, from the copy last loaded. `others` are the live tags it must not share a name with. */
  async function saveTag(tag: Tag): Promise<boolean> {
    set({ error: null });
    const outcome = await serverPutVersionedOnce(TAGS, tag.uid, tag);
    if (outcome !== 'saved') return fail(outcome === 'refused' ? CHANGED_ELSEWHERE : NOT_SAVED);
    const others = get().tags.filter(t => t.uid !== tag.uid);
    set({ tags: tag.deletedAt ? others : [...others, tag].sort(byName) });
    return true;
  }

  return {
    tags: [],
    tradeTags: {},
    error: null,
    managerOpen: false,
    setManagerOpen: (managerOpen) => set({ managerOpen, error: null }),

    load: async () => {
      // Each is set as it arrives: a change made while the other loads must not be overwritten.
      const tags = await serverListVersioned<Tag & { revision?: number }>(TAGS);
      if (tags) set({ tags: tags.docs.filter(t => !t.deletedAt).sort(byName) });
      const records = await serverListVersioned<TradeTags & { revision?: number }>(TRADE_TAGS);
      if (records) set({ tradeTags: Object.fromEntries(records.docs.map(r => [r.uid, r])) });
      return tags !== null && records !== null;
    },

    createTag: async (side, name) => {
      const problem = tagNameProblem(get().tags, side, name);
      if (problem) {
        set({ error: problem });
        return false;
      }
      if (await saveTag({ uid: newTagUid(), side, name: cleanTagName(name), createdAt: new Date() })) return true;
      // The tagger may have just made it. The failed save loaded the list, so it is here then.
      if (!tagNamed(get().tags, side, name)) return false;
      set({ error: null });
      return true;
    },

    renameTag: async (uid, name) => {
      const tag = get().tags.find(t => t.uid === uid);
      if (!tag) return false;
      const problem = tagNameProblem(get().tags, tag.side, name, uid);
      if (problem) {
        set({ error: problem });
        return false;
      }
      return saveTag({ ...tag, name: cleanTagName(name) });
    },

    deleteTag: async (uid) => {
      const tag = get().tags.find(t => t.uid === uid);
      return tag ? saveTag({ ...tag, deletedAt: new Date() }) : false;
    },

    changeTradeTags: async (trade, change) => {
      set({ error: null });
      // The server must have the trade first.
      if (trade.backtestUid && !(await whenBacktestSaved(trade.backtestUid))) return fail(NOT_SAVED);
      for (let tries = 0; tries < TRIES; tries++) {
        let current: (TradeTags & { revision?: number }) | null;
        try {
          current = await serverLoadVersioned<TradeTags & { revision?: number }>(TRADE_TAGS, trade.uid);
        } catch {
          break;
        }
        const record = withTagChange(
          current ?? { uid: trade.uid, backtestUid: trade.backtestUid, tags: [], removed: [] }, change);
        const outcome = await serverPutVersionedOnce(TRADE_TAGS, trade.uid, record, current?.revision ?? 0);
        if (outcome === 'deleted') return fail(TRADE_GONE);
        if (outcome === 'failed') break;
        if (outcome === 'saved') {
          set({ tradeTags: { ...get().tradeTags, [trade.uid]: record } });
          return true;
        }
      }
      return fail(NOT_SAVED);
    },
  };
});

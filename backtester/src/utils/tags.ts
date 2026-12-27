// What a trade's tags show and how results break down by them. Saving them is tagStore.ts.

import type { Tag, TagSide, Trade, TradeTag, TradeTags } from '../types';
import { hasHappened } from './tradeAsOf';

export type TradeTagsByTrade = Record<string, TradeTags>;

export interface ShownTag extends TradeTag {
  name: string;
}

/**
 * The tags of one side that a trade shows, in name order. Deleted tags show nowhere. With a replay time,
 * one about an exit or addition that replay has not reached is left out.
 */
export function tagsShown(record: TradeTags | undefined, tags: Tag[], side: TagSide, replayTime?: number): ShownTag[] {
  return (record?.tags ?? [])
    .flatMap((t): ShownTag[] => {
      const tag = tags.find(d => d.uid === t.tag && d.side === side && !d.deletedAt);
      if (!tag || (replayTime !== undefined && t.at !== undefined && !hasHappened(t.at, replayTime))) return [];
      return [{ ...t, name: tag.name }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The time of a trade's latest exit, which an exit tag added by hand is about. Undefined before any exit. */
export function exitTagTime(trade: Trade): number | undefined {
  return (trade.actions ?? []).findLast(a => a.type === 'partlyClosed' || a.type === 'closed')?.time;
}

const idsOf = (record: TradeTags | undefined) => new Set(record?.tags.map(t => t.tag));

/** The trades that carry every one of the chosen tags. */
export function filterByTags(trades: Trade[], tradeTags: TradeTagsByTrade, chosen: string[]): Trade[] {
  if (chosen.length === 0) return trades;
  return trades.filter((t) => {
    const has = idsOf(tradeTags[t.uid]);
    return chosen.every(uid => has.has(uid));
  });
}

export interface TagResult {
  tag: Tag;
  count: number;
  /** 0 to 100 */
  winRate: number;
  avgRR: number;
}

/** The results of the closed trades under each tag of one side, the most used first. */
export function breakdownByTag(trades: Trade[], tradeTags: TradeTagsByTrade, tags: Tag[], side: TagSide): TagResult[] {
  const closed = trades.filter(t => t.status === 'closed').map(t => ({ trade: t, has: idsOf(tradeTags[t.uid]) }));
  return tags
    .filter(tag => tag.side === side && !tag.deletedAt)
    .flatMap((tag): TagResult[] => {
      const under = closed.filter(c => c.has.has(tag.uid)).map(c => c.trade);
      if (under.length === 0) return [];
      return [{
        tag,
        count: under.length,
        winRate: (under.filter(t => (t.pnl || 0) > 0).length / under.length) * 100,
        avgRR: under.reduce((sum, t) => sum + (t.riskReward || 0), 0) / under.length,
      }];
    })
    .sort((a, b) => b.count - a.count || a.tag.name.localeCompare(b.tag.name));
}

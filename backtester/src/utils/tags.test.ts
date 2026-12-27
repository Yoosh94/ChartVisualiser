import { describe, expect, it } from 'vitest';
import type { Tag, Trade, TradeTags } from '../types';
import { breakdownByTag, exitTagTime, filterByTags, tagsShown } from './tags';

const tag = (uid: string, side: Tag['side'] = 'entry', over: Partial<Tag> = {}): Tag =>
  ({ uid, side, name: uid.toUpperCase(), createdAt: new Date(), ...over });
const tags = [tag('a'), tag('add'), tag('x', 'exit'), tag('gone', 'entry', { deletedAt: new Date() })];
const record = (uid: string, ...list: TradeTags['tags']): TradeTags => ({ uid, tags: list, removed: [] });
const trade = (uid: string, pnl: number, over: Partial<Trade> = {}) => ({ uid, status: 'closed', pnl, riskReward: pnl, ...over }) as Trade;

const uids = (r: TradeTags, side: Tag['side'], at?: number) => tagsShown(r, tags, side, at).map(t => t.tag);

describe('the tags a trade shows', () => {
  const r = record('t', { tag: 'a', by: 'hand' }, { tag: 'add', by: 'ai', at: 600 }, { tag: 'x', by: 'ai', at: 1200 }, { tag: 'gone', by: 'hand' });

  it('are those of the side, without deleted ones', () => {
    expect(uids(r, 'entry')).toEqual(['a', 'add']);
    expect(uids(r, 'exit')).toEqual(['x']);
  });

  it('leave out an addition or exit that replay has not reached', () => {
    expect(uids(r, 'entry', 659)).toEqual(['a']);
    expect(uids(r, 'entry', 660)).toEqual(['a', 'add']);
    expect(uids(r, 'exit', 1259)).toEqual([]);
    expect(uids(r, 'exit', 1260)).toEqual(['x']);
  });

  it('take a new name from the list, on every trade', () => {
    expect(tagsShown(r, [tag('a', 'entry', { name: 'Renamed' })], 'entry')[0].name).toBe('Renamed');
  });
});

it('gives an exit tag the time of the latest exit', () => {
  const actions = [{ type: 'filled', time: 60 }, { type: 'partlyClosed', time: 120 }, { type: 'closed', time: 300 }] as Trade['actions'];
  expect(exitTagTime({ actions } as Trade)).toBe(300);
  expect(exitTagTime({ actions: actions!.slice(0, 1) } as Trade)).toBeUndefined();
});

describe('results by tag', () => {
  const trades = [trade('1', 2), trade('2', -1), trade('3', 4), trade('4', 1, { status: 'active' })];
  const tradeTags = {
    1: record('1', { tag: 'a', by: 'hand' }, { tag: 'x', by: 'hand' }),
    2: record('2', { tag: 'a', by: 'hand' }),
    4: record('4', { tag: 'a', by: 'hand' }),
  };

  it('filter to the trades that have every chosen tag', () => {
    expect(filterByTags(trades, tradeTags, []).length).toBe(4);
    expect(filterByTags(trades, tradeTags, ['a']).map(t => t.uid)).toEqual(['1', '2', '4']);
    expect(filterByTags(trades, tradeTags, ['a', 'x']).map(t => t.uid)).toEqual(['1']);
  });

  it('break down the closed trades of one side', () => {
    expect(breakdownByTag(trades, tradeTags, tags, 'entry')).toEqual([{ tag: tags[0], count: 2, winRate: 50, avgRR: 0.5 }]);
    expect(breakdownByTag(trades, tradeTags, tags, 'exit')).toMatchObject([{ tag: { uid: 'x' }, count: 1, winRate: 100, avgRR: 2 }]);
  });
});

import { describe, expect, it } from 'vitest';
import { buildTagFilterOptions } from './tagOptions';
import type { TagDefinition, Trade } from '../types';

const defs: TagDefinition[] = [
  { id: '15m-demand', name: '15m Demand', type: 'zone', color: '#16a34a' },
  { id: 'pdl', name: 'PDL', type: 'zone', color: '#2dd4bf' },
  { id: 'engulfing', name: 'Engulfing', type: 'pattern' },
  { id: '1st-touch', name: '1st Touch', type: 'interaction' },
];

function trade(meta: Partial<NonNullable<Trade['metadata']>>): Trade {
  return {
    datasetName: 'GOLD_DUKA', symbol: 'GOLD_DUKA', entryTime: 0, entryPrice: 1, stopLoss: 0,
    weightedEntryPrice: 1, initialSize: 1, currentSize: 0, direction: 'long', legs: [], status: 'closed',
    backtestDate: '2026-01-02', createdAt: new Date(0),
    metadata: { patternTags: [], entryZoneTags: [], exitZoneTags: [], interactionTags: [], ...meta },
  };
}

describe('buildTagFilterOptions', () => {
  it('offers every defined tag of each type', () => {
    const o = buildTagFilterOptions([], defs);
    expect(o.entryZone.map(t => t.id)).toEqual(['15m-demand', 'pdl']);
    expect(o.exitZone.map(t => t.id)).toEqual(['15m-demand', 'pdl']);
    expect(o.pattern.map(t => t.id)).toEqual(['engulfing']);
    expect(o.interaction.map(t => t.id)).toEqual(['1st-touch']);
  });

  it('offers a retired tag only while a trade carries it', () => {
    const withGap: TagDefinition[] = [...defs, { id: 'gap-context', name: 'Gap Context', type: 'zone' }];
    expect(buildTagFilterOptions([], withGap).entryZone.map(t => t.id)).toEqual(['15m-demand', 'pdl']);

    const used = buildTagFilterOptions([trade({ entryZoneTags: ['gap-context'] })], withGap);
    expect(used.entryZone.map(t => t.name)).toEqual(['15m Demand', 'PDL', 'Gap Context']);
    expect(used.exitZone.map(t => t.id)).toEqual(['15m-demand', 'pdl']);
  });

  it('adds tags the trades carry that have no definition, so they can still be filtered on', () => {
    const o = buildTagFilterOptions([
      trade({ entryZoneTags: ['pdl', 'asia-h'], patternTags: ['10ema-trail'], interactionTags: ['open-air'], exitZoneTags: ['pdh'] }),
    ], defs);
    expect(o.entryZone.map(t => t.id)).toEqual(['15m-demand', 'pdl', 'asia-h']);
    expect(o.exitZone.map(t => t.id)).toEqual(['15m-demand', 'pdl', 'pdh']);
    expect(o.pattern.map(t => t.id)).toEqual(['engulfing', '10ema-trail']);
    expect(o.interaction.map(t => t.id)).toEqual(['1st-touch', 'open-air']);
    expect(o.pattern.find(t => t.id === '10ema-trail')?.name).toBe('10ema-trail');
  });

  it('uses the definition of a tag filed under another group, and never lists a tag twice', () => {
    const o = buildTagFilterOptions([
      trade({ interactionTags: ['pdl', '1st-touch'] }),
      trade({ interactionTags: ['pdl'] }),
    ], defs);
    expect(o.interaction.map(t => t.name)).toEqual(['1st Touch', 'PDL']);
  });
});

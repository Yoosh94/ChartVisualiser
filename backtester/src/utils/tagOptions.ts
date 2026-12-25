// Which tags a tag filter offers.
//
// A trade stores tag IDS; names, types and colours live in the tag definitions. The two can drift
// apart: a trade synced from the other Chrome profile, or written to the server by a script, can
// arrive before its tags' definitions do. The Strategy Builder's breakdown lists tags straight from
// the trades, so without this a tag could appear there and still be impossible to pick as a filter.
// Every filter group therefore offers its defined tags PLUS any tag id the trades carry in that
// group, named by its definition when one exists (of any type) and by its id otherwise.

import { RETIRED_TAG_IDS } from './tradeCalculations';
import type { TagDefinition, TagDefinitionType, Trade } from '../types';

export interface TagFilterOptions {
  entryZone: TagDefinition[];
  exitZone: TagDefinition[];
  pattern: TagDefinition[];
  interaction: TagDefinition[];
}

export function buildTagFilterOptions(trades: Trade[], definitions: TagDefinition[]): TagFilterOptions {
  const used = { entryZone: new Set<string>(), exitZone: new Set<string>(), pattern: new Set<string>(), interaction: new Set<string>() };
  for (const t of trades) {
    const m = t.metadata;
    if (!m) continue;
    m.entryZoneTags?.forEach(id => used.entryZone.add(id));
    m.exitZoneTags?.forEach(id => used.exitZone.add(id));
    m.patternTags?.forEach(id => used.pattern.add(id));
    m.interactionTags?.forEach(id => used.interaction.add(id));
  }
  const byId = new Map(definitions.map(d => [d.id, d]));
  const merge = (type: TagDefinitionType, ids: Set<string>): TagDefinition[] => {
    const defined = definitions.filter(d => d.type === type && !RETIRED_TAG_IDS.includes(d.id));
    const known = new Set(defined.map(d => d.id));
    const extra = [...ids]
      .filter(id => id && !known.has(id))
      .map(id => byId.get(id) ?? { id, name: id, type })
      .sort((a, b) => a.name.localeCompare(b.name));
    return [...defined, ...extra];
  };
  return {
    entryZone: merge('zone', used.entryZone),
    exitZone: merge('zone', used.exitZone),
    pattern: merge('pattern', used.pattern),
    interaction: merge('interaction', used.interaction),
  };
}

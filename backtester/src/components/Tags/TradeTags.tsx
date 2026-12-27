// The entry and exit tags of one trade, added and removed by hand.

import { useState } from 'react';
import type { CSSProperties } from 'react';
import { useStore } from '../../store/useStore';
import { useTags, type TagChange } from '../../utils/tagStore';
import { useTagging } from '../../utils/tagging';
import { hasHappened } from '../../utils/tradeAsOf';
import { exitTagTime, tagsShown } from '../../utils/tags';
import type { TagSide, Trade } from '../../types';

const COLOURS: Record<TagSide, string> = { entry: '#4ade80', exit: '#f87171' };

const row: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginBottom: 4, fontSize: 11 };

/** `trade` is the trade as it may be shown at the replay time. */
export default function TradeTags({ trade }: { trade: Trade }) {
  const tags = useTags(s => s.tags);
  const record = useTags(s => s.tradeTags[trade.uid]);
  const stored = useStore(s => s.trades.find(t => t.uid === trade.uid)) ?? trade;
  const replayTime = useStore(s => s.replayTime);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const exitAt = exitTagTime(trade);
  const failed = useTagging(s => s.status?.failed[trade.uid]);
  // A note that replay has not reached is not mentioned.
  const notTagged = failed?.find(n => n.at === undefined || replayTime === undefined || hasHappened(n.at, replayTime));

  const change = async (what: TagChange) => {
    setSaving(true);
    setProblem(null);
    const saved = await useTags.getState().changeTradeTags(stored, what);
    if (!saved) setProblem(useTags.getState().error);
    setSaving(false);
  };

  return (
    <div style={{ margin: '6px 0' }}>
      {(['entry', 'exit'] as const).filter(side => side === 'entry' || exitAt !== undefined).map(side => {
        const shown = tagsShown(record, tags, side, replayTime);
        const others = tags.filter(t => t.side === side && !shown.some(s => s.tag === t.uid));
        return (
          <div key={side} role="group" aria-label={`${side === 'entry' ? 'Entry' : 'Exit'} tags`} style={row}>
            <span style={{ color: COLOURS[side], fontWeight: 600 }}>{side === 'entry' ? 'Entry tags:' : 'Exit tags:'}</span>
            {shown.map(t => (
              <span key={t.tag} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '1px 3px 1px 6px', background: COLOURS[side], color: '#000', borderRadius: 3, fontWeight: 600 }}>
                {t.name}
                <button onClick={() => void change({ remove: t.tag })} disabled={saving} aria-label={`Remove tag ${t.name}`}
                  style={{ background: 'none', border: 'none', color: '#000', cursor: 'pointer', padding: '0 2px', fontSize: 11 }}>
                  &times;
                </button>
              </span>
            ))}
            <select value="" disabled={saving || others.length === 0} aria-label={`Add ${side} tag`}
              onChange={e => void change({ add: { tag: e.target.value, ...(side === 'exit' && { at: exitAt }) } })}
              style={{ background: '#2a2a3e', color: '#e0e0e0', border: '1px solid #444', borderRadius: 3, fontSize: 11, padding: '1px 2px' }}>
              <option value="">+ add</option>
              {others.map(t => <option key={t.uid} value={t.uid}>{t.name}</option>)}
            </select>
          </div>
        );
      })}
      {notTagged && (
        <div style={{ color: '#fbbf24', fontSize: 11, marginBottom: 4 }}>
          A note on this trade was not tagged{notTagged.error ? `: ${notTagged.error}` : ''}.{' '}
          <button onClick={() => void useTagging.getState().retry(trade.uid)}
            style={{ background: 'none', border: 'none', color: '#4a9eff', cursor: 'pointer', fontSize: 11, padding: 0 }}>
            Retry
          </button>
        </div>
      )}
      <button onClick={() => useTags.getState().setManagerOpen(true)}
        style={{ background: 'none', border: 'none', color: '#4a9eff', cursor: 'pointer', fontSize: 10, padding: 0 }}>
        Manage tags
      </button>
      {problem && <div role="alert" style={{ color: '#f87171', fontSize: 12 }}>{problem}</div>}
    </div>
  );
}

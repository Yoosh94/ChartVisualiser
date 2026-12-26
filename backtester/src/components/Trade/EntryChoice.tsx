// New trade or averaging in: asked of an entry being placed while there is an open trade it could add to.
// The same choice shows in the side panel and in the draft's controls on a chart.

import type { CSSProperties } from 'react';
import { useStore } from '../../store/useStore';
import { useTradeName } from './useTradeName';
import { addCandidates } from '../../utils/tradeEntries';

const option = (chosen: boolean): CSSProperties => ({
  border: `1px solid ${chosen ? '#4a9eff' : '#444'}`, borderRadius: 4, background: chosen ? '#1d3a5f' : 'transparent',
  color: chosen ? '#fff' : '#bbb', fontSize: 11, fontWeight: chosen ? 700 : 500, padding: '3px 6px', cursor: 'pointer',
  textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0,
});

export default function EntryChoice() {
  const trades = useStore(s => s.trades);
  const step = useStore(s => s.placement.step);
  const direction = useStore(s => s.placement.direction);
  const addTo = useStore(s => s.placement.addTo);
  const chooseAddTo = useStore(s => s.chooseAddTo);
  const nameOf = useTradeName();
  const candidates = addCandidates(trades, direction);
  if (step === 'idle' || !candidates.length) return null;
  return (
    <div role="group" aria-label="New trade or adding" style={{ display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 8 }}>
      <button aria-pressed={addTo === null} onClick={() => chooseAddTo(null)} style={option(addTo === null)}>
        New trade
      </button>
      {candidates.map(trade => (
        <button key={trade.uid} aria-pressed={addTo === trade.uid} onClick={() => chooseAddTo(trade.uid)} style={option(addTo === trade.uid)}>
          Add to {nameOf(trade)}
        </button>
      ))}
    </div>
  );
}

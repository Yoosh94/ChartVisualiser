// Closing part of an open trade: how much, at what price, and from which entries. Used in the side panel
// and beside the trade's label on a chart.

import { useState, type CSSProperties } from 'react';
import { useStore } from '../../store/useStore';
import type { Trade } from '../../types';
import { LOT_STEP, roundDownLots } from '../../utils/lots';
import { lastEnded } from '../../utils/replay';
import { openEntries, partialProblem } from '../../utils/tradeEntries';

const field: CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: '#0d0d0d', border: '1px solid #333', borderRadius: 3,
  color: '#e0e0e0', padding: '3px 6px', fontSize: 12, marginBottom: 6,
};
const button: CSSProperties = {
  flex: 1, border: 'none', borderRadius: 4, padding: '5px 6px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
};

/** Half of a size in whole lot steps, or the smallest size when half is less. */
const halfOf = (size: number) => Math.min(Math.max(roundDownLots(size / 2), LOT_STEP), roundDownLots(size));

export default function PartialForm({ trade, onDone }: { trade: Trade; onDone: () => void }) {
  const last = useStore(s => lastEnded(s.candles, s.replayTime));
  const [price, setPrice] = useState<string | null>(null);
  const [size, setSize] = useState(() => String(halfOf(trade.currentSize)));
  const [chosen, setChosen] = useState<number[]>([]);
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const entries = openEntries(trade);
  // One can have closed since it was ticked.
  const from = chosen.filter(index => entries.some(e => e.index === index));
  const priceText = price ?? String(last?.close ?? '');
  // What was wrong no longer says anything once something is changed.
  const edit = <T,>(set: (value: T) => void) => (value: T) => { setProblem(null); set(value); };
  const changeSize = edit(setSize);
  const changeChosen = edit(setChosen);

  const confirm = () => {
    const at = Number(priceText);
    const lots = Number(size);
    if (!last || !(at > 0) || !Number.isFinite(lots)) return;
    // Nothing ticked means oldest first, which is not what was asked when the ticked ones have closed.
    const gone = chosen.length > 0 && from.length === 0;
    if (gone) setChosen([]);
    const wrong = gone ? 'Nothing was closed. The entries ticked have closed.' : partialProblem(trade, lots, from);
    setProblem(wrong);
    if (wrong) return;
    void useStore.getState().partialExitTrade(at, last.time, lots, comment || undefined, trade.uid, from.length ? from : undefined);
    onDone();
  };

  return (
    <div role="group" aria-label="Partial exit" onKeyDown={e => { if (e.key === 'Escape') onDone(); }}>
      <label style={{ display: 'block' }}>
        Exit Price
        <input aria-label="Exit price of the part" type="number" step="any" value={priceText} onChange={e => setPrice(e.target.value)} style={field} />
      </label>
      <label style={{ display: 'block' }}>
        Size to Exit (current: {trade.currentSize.toFixed(2)})
        <input aria-label="Size to exit" type="number" step="0.01" min="0.01" value={size} onChange={e => changeSize(e.target.value)} style={field} />
      </label>
      <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
        {[0.25, 0.33, 0.5, 0.75].map(fraction => (
          <button key={fraction} onClick={() => changeSize(roundDownLots(fraction * trade.currentSize).toFixed(2))}
            style={{ ...button, background: '#2a2a2a', color: '#e0e0e0', fontSize: 11 }}>
            {Math.round(fraction * 100)}%
          </button>
        ))}
      </div>
      {entries.length > 1 && (
        <fieldset style={{ border: 'none', padding: 0, margin: '0 0 6px' }}>
          <legend style={{ padding: 0 }}>Take from (none ticked: oldest first)</legend>
          {entries.map(entry => (
            <label key={entry.index} style={{ display: 'block' }}>
              <input type="checkbox" checked={from.includes(entry.index)}
                onChange={e => changeChosen(e.target.checked ? [...from, entry.index] : from.filter(i => i !== entry.index))} />
              {' '}Entry {entry.index + 1}: {entry.open.toFixed(2)} @ {entry.price}, stop {entry.stop}
            </label>
          ))}
        </fieldset>
      )}
      <label style={{ display: 'block' }}>
        Comment (optional)
        <input aria-label="Comment on the exit" type="text" value={comment} onChange={e => setComment(e.target.value)} style={field} />
      </label>
      {problem && <div role="alert" style={{ color: '#f87171', marginBottom: 6 }}>{problem}</div>}
      <div style={{ display: 'flex', gap: 6 }}>
        <button onClick={confirm} style={{ ...button, background: '#fb923c', color: '#000' }}>Confirm Exit</button>
        <button onClick={onDone} style={{ ...button, background: '#2a2a2a', color: '#e0e0e0' }}>Cancel</button>
      </div>
    </div>
  );
}

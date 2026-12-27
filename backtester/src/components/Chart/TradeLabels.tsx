// A label for each open trade and waiting order, on every chart, beside its entry: which trade it is, and
// closing it or cancelling its order there. Labels of entries close together are stacked, not overlaid.

import { useMemo, useState, type CSSProperties } from 'react';
import { useStore } from '../../store/useStore';
import type { Trade } from '../../types';
import PartialForm from '../Trade/PartialForm';
import { openTrades, stackTops, tradeLabel } from '../../utils/openTrades';
import { playbookNameOf } from '../../utils/playbookStore';
import { lastEnded } from '../../utils/replay';
import { leaveTypedBox, useSpot, type ChartRefs } from './levelDrag';

const HEIGHT = 22;
/** A label of a narrow plot puts the exit price under the trade's name. */
const CLOSING_HEIGHT = 40;
/** A plot narrower than this has no room for the name and the exit price side by side. */
const ONE_ROW = 280;
/** Under the instrument's name, in the chart's top left corner. */
const TOP = 26;
/** A plot narrower than this has short buttons, so that a label still says which trade it is. */
const NARROW = 260;
/** Left clear beside a label, so that a level behind a long one can still be dragged. */
const GRAB = 36;

const box = {
  position: 'absolute', left: 6, boxSizing: 'border-box', height: HEIGHT - 2, display: 'flex', alignItems: 'center', gap: 4,
  padding: '0 3px 0 6px', borderRadius: 4, background: 'rgba(14,14,14,0.94)', color: '#e0e0e0',
  fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap',
} satisfies CSSProperties;
const button: CSSProperties = {
  border: '1px solid #555', borderRadius: 3, background: '#222', color: '#ddd', fontSize: 10, fontWeight: 700,
  padding: '0 5px', height: 16, cursor: 'pointer', flexShrink: 0,
};

export default function TradeLabels(refs: ChartRefs & { chartId?: string }) {
  const trades = useStore(s => s.trades);
  const chosenUid = useStore(s => s.activeTrade?.uid);
  const preview = useStore(s => s.levelPreview);
  const playbooks = useStore(s => s.playbooks);
  const lastPrice = useStore(s => lastEnded(s.candles, s.replayTime)?.close);
  const drawingMode = useStore(s => s.drawingMode);
  const picking = useStore(s => s.placement.step === 'entry');
  const open = useMemo(() => openTrades(trades), [trades]);
  const spot = useSpot(refs, open.map(t => (preview?.uid === t.uid ? preview.entryPrice : undefined) ?? t.entryPrice));
  /** The trade whose exit price is being asked, and what has been typed. */
  const [closing, setClosing] = useState<{ uid: string; typed: string | null } | null>(null);
  const [partial, setPartial] = useState<string | null>(null);

  if (!spot || !open.length) return null;
  const tops = stackTops(spot.ys, HEIGHT, TOP, spot.plot);
  // A drawing tool, or a click that places a new trade, goes through to the chart.
  const pointerEvents = drawingMode || picking ? 'none' : 'auto';

  // The trade whose part is being closed from this chart, while it is still open.
  const parted = open.findIndex(t => t.uid === partial && t.status === 'active');
  const FORM_HEIGHT = 270;
  const narrow = spot.width < NARROW;
  // While an exit price is being asked, the labels stand over a draft's figures, so that the trade stays named.
  const closingShown = open.some(t => t.uid === closing?.uid && t.status === 'active');

  const confirmClose = (trade: Trade) => {
    const state = useStore.getState();
    const last = lastEnded(state.candles, state.replayTime);
    const price = closing?.typed === null ? last?.close : Number(closing?.typed);
    if (!last || !price || !(price > 0)) return;
    setClosing(null);
    void state.manualCloseTrade(price, last.time, trade.uid);
  };

  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: spot.width, height: spot.plot, overflow: 'hidden', pointerEvents: 'none', zIndex: closingShown ? 13 : 10 }}>
      {open.map((trade, i) => {
        const pending = trade.status === 'pending';
        const color = trade.direction === 'long' ? '#4ade80' : '#f87171';
        const asking = closing?.uid === trade.uid && !pending;
        const twoRows = asking && spot.width < ONE_ROW;
        const text = tradeLabel(trade, playbookNameOf(trade, playbooks), open.length > 1 ? i + 1 : undefined);
        const name = `${trade.direction} ${pending ? 'order' : 'trade'}`;
        return (
          <div
            key={trade.uid} role="group" aria-label={text} data-label={trade.uid}
            // Kept from the chart, which would pan or draw under it.
            onMouseDown={e => {
              e.stopPropagation();
              leaveTypedBox(e.currentTarget);
              useStore.getState().chooseTrade(trade.uid);
            }}
            style={{
              ...box, maxWidth: spot.width - (asking ? 2 * box.left : GRAB), top: tops[i], pointerEvents, border: `1px ${pending ? 'dashed' : 'solid'} ${color}`,
              // Held inside the plot, which its second row could otherwise run past.
              ...(twoRows && {
                flexWrap: 'wrap', height: CLOSING_HEIGHT - 2, alignContent: 'center', gap: '0 4px',
                top: Math.max(0, Math.min(tops[i], spot.plot - CLOSING_HEIGHT)),
              }),
              ...(open.length > 1 && trade.uid === chosenUid && { boxShadow: `0 0 0 1px ${color}` }),
              // The one being closed is over any it has grown onto.
              zIndex: asking ? 1 : 0,
            }}
          >
            <span style={{ color, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', ...(twoRows && { width: '100%' }) }} title={text}>{text}</span>
            {asking ? (
              <>
                <input
                  aria-label="Exit price" type="number" step="any" autoFocus
                  value={closing.typed ?? String(lastPrice ?? '')}
                  onChange={e => setClosing({ uid: trade.uid, typed: e.target.value })}
                  onKeyDown={e => {
                    if (e.key === 'Enter') confirmClose(trade);
                    if (e.key === 'Escape') setClosing(null);
                  }}
                  style={{ ...(twoRows ? { flex: '1 1 40px', width: 40, minWidth: 0 } : { width: 86, flexShrink: 0 }), height: 14, background: '#0d0d0d', border: '1px solid #555', borderRadius: 3, color: '#e0e0e0', fontSize: 11 }}
                />
                <button onClick={() => confirmClose(trade)} style={{ ...button, background: '#dc2626', color: '#fff' }}>
                  Confirm
                </button>
                <button onClick={() => setClosing(null)} style={button}>Back</button>
              </>
            ) : (
              <>
                {!pending && (
                  <>
                    <button aria-label={`Add to ${name}`} title={`Add to ${name}`} style={button}
                      onClick={() => { setPartial(null); useStore.getState().startAddition(trade.uid, refs.chartId); }}>
                      {narrow ? '+' : 'Add'}
                    </button>
                    <button title={`Partly close ${name}`} aria-label={`Partly close ${name}`} aria-expanded={partial === trade.uid} style={button}
                      onClick={() => setPartial(partial === trade.uid ? null : trade.uid)}>
                      {narrow ? '−' : 'Part'}
                    </button>
                  </>
                )}
                <button
                  aria-label={pending ? `Cancel ${name}` : `Close ${name}`}
                  title={pending ? `Cancel ${name}` : `Close ${name}`}
                  onClick={() => {
                    setPartial(null);
                    if (pending) void useStore.getState().cancelOrder(trade.uid);
                    else setClosing({ uid: trade.uid, typed: null });
                  }}
                  style={button}
                >
                  {narrow ? '×' : pending ? 'Cancel' : 'Close'}
                </button>
              </>
            )}
          </div>
        );
      })}
      {parted >= 0 && (
        <div
          onMouseDown={e => e.stopPropagation()}
          style={{
            position: 'absolute', left: box.left, width: Math.min(240, spot.width - 2 * box.left), boxSizing: 'border-box',
            // Under its label, held inside the pane, and scrolled when the pane is too short for it.
            top: Math.max(2, Math.min(tops[parted] + HEIGHT, spot.plot - FORM_HEIGHT)), maxHeight: Math.max(0, spot.plot - 4),
            overflowY: 'auto', padding: 8, borderRadius: 6, border: '1px solid #444', background: 'rgba(14,14,14,0.97)',
            color: '#bbb', fontSize: 11, pointerEvents, zIndex: 2,
          }}
        >
          <PartialForm key={open[parted].uid} trade={open[parted]} onDone={() => setPartial(null)} />
        </div>
      )}
    </div>
  );
}

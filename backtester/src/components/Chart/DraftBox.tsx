// The draft trade on one chart: a box between its levels, each level draggable, its figures beside it,
// and on one chart the controls that confirm it. Every chart draws the same draft from the store.
// The box holds levels only, so it shows no price past the replay time.

import { useEffect, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react';
import { moneyOf, useStore } from '../../store/useStore';
import { pricePrecision } from '../../utils/pips';
import { lastEnded } from '../../utils/replay';
import { atLastPrice, draftFigures, roundPrice, shiftLevels } from '../../utils/tradeDraft';
import PlaybookSelect from '../Playbook/PlaybookSelect';
import EntryChoice from '../Trade/EntryChoice';
import { useTradeName } from '../Trade/useTradeName';
import { addCandidates } from '../../utils/tradeEntries';
import { dragPrice, useSpot, type ChartRefs } from './levelDrag';

const GREEN = '#4ade80';
const RED = '#f87171';
const BOX_WIDTH = 90;
const CARD_WIDTH = 256;

interface Props extends ChartRefs {
  chartId: string;
  /** Shows the controls when the draft was not drawn by a click on some chart. */
  isPrimary: boolean;
}

/** A number the user can type. It shows the text as typed until the box is left. */
function NumberField({ label, value, onValue, step }: {
  label: string; value: string; onValue: (value: number) => void; step: string;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <label style={{ display: 'block', minWidth: 0 }}>
      {label}
      <input
        aria-label={label} type="number" step={step} value={typed ?? value}
        onChange={e => {
          setTyped(e.target.value);
          const number = Number(e.target.value);
          if (e.target.value.trim() && Number.isFinite(number) && number > 0) onValue(number);
        }}
        onBlur={() => setTyped(null)}
        style={field}
      />
    </label>
  );
}

const field: CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: '#0d0d0d', border: '1px solid #333', borderRadius: 3,
  color: '#e0e0e0', padding: '2px 4px', fontSize: 12,
};
const button: CSSProperties = {
  flex: 1, border: 'none', borderRadius: 4, padding: '5px 6px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
};
const panel: CSSProperties = {
  position: 'absolute', background: 'rgba(14,14,14,0.96)', border: '1px solid #333', borderRadius: 6,
  color: '#bbb', fontSize: 11, zIndex: 12,
};

export default function DraftBox(props: Props) {
  const { chartId, isPrimary } = props;
  const placement = useStore(s => s.placement);
  const symbol = useStore(s => s.openBacktest?.symbol) ?? '';
  const replayYear = useStore(s => new Date(s.replayTime * 1000).getUTCFullYear());
  const lastPrice = useStore(s => lastEnded(s.candles, s.replayTime)?.close);
  // Each part by itself, so that the selector gives the same values until one changes.
  const usdPerQuote = useStore(s => moneyOf(s).usdPerQuote);
  const riskAmount = useStore(s => s.openBacktest?.riskAmount);
  const contractSize = useStore(s => moneyOf(s).contract.size);
  const quote = useStore(s => moneyOf(s).contract.quote);
  const { updateDraft, confirmPlacement, cancelPlacement, setRiskAmount, ensureRate } = useStore.getState();
  const { entryPrice, stopLoss, takeProfit, direction } = placement;
  const prices = entryPrice === undefined || stopLoss === undefined || takeProfit === undefined
    ? [] : [entryPrice, stopLoss, takeProfit];
  const spot = useSpot(props, prices);
  const trades = useStore(s => s.trades);
  const nameOf = useTradeName();
  const drawingMode = useStore(s => s.drawingMode);

  useEffect(() => { void ensureRate(); }, [ensureRate, symbol, replayYear]);

  if (!spot || entryPrice === undefined || stopLoss === undefined || takeProfit === undefined) return null;
  const levels = { entryPrice, stopLoss, takeProfit };
  const [entryY, stopY, targetY] = spot.ys;
  const figures = draftFigures(placement, levels, {
    contract: { size: contractSize, quote }, usdPerQuote, riskAmount,
  });
  const precision = pricePrecision(symbol);
  const size = figures.size === null ? '--' : figures.size.toFixed(2);
  const risk = figures.risk === null ? '--' : figures.risk.toFixed(2);
  const summary = `Risk ${figures.riskPoints.toFixed(precision)} pts · Target ${figures.targetPoints.toFixed(precision)} pts · R:R ${figures.rr.toFixed(2)} · ${risk}R · ${size} lots`;

  // A drawing tool goes through the box and its levels to the chart. The controls still take the pointer.
  const pointerEvents = drawingMode ? 'none' : 'auto';

  const drag = (event: ReactMouseEvent, move: (price: number, from: number) => void) => {
    if (event.button === 0) updateDraft({ chartId });
    dragPrice(event, props, move);
  };

  const left = Math.max(0, spot.width - BOX_WIDTH - 4);
  const zone = (from: number, to: number, color: string, name: string) => (
    <div
      data-draft={name} title="Drag to move the whole trade"
      onMouseDown={e => drag(e, (price, start) => {
        const moved = shiftLevels(levels, price - start, symbol);
        // An addition's target is the whole trade's, so dragging the addition leaves it.
        updateDraft(adding ? { ...moved, takeProfit } : moved);
      })}
      style={{
        position: 'absolute', left, width: BOX_WIDTH, top: Math.min(from, to), height: Math.abs(to - from),
        background: color, cursor: 'move', pointerEvents,
      }}
    />
  );
  const handle = (key: 'entryPrice' | 'stopLoss' | 'takeProfit', y: number, name: string) => (
    <div
      data-draft={name} title={`Drag to move the ${name}`}
      onMouseDown={e => drag(e, price => updateDraft({ [key]: roundPrice(price, symbol) }))}
      style={{ position: 'absolute', left: 0, width: spot.width, top: y - 4, height: 8, cursor: 'ns-resize', pointerEvents }}
    />
  );

  const hasControls = placement.chartId === chartId || (placement.chartId === undefined && isPrimary);
  const cardLeft = Math.max(4, left - CARD_WIDTH - 8);
  const atLast = lastPrice !== undefined && atLastPrice(entryPrice, lastPrice, symbol);
  const verb = direction === 'long' ? 'Buy' : 'Sell';
  const color = direction === 'long' ? GREEN : RED;
  // Adding to a trade: it happens now, at the draft's entry, in the trade's playbook and to its target.
  const candidates = addCandidates(trades, direction);
  const adding = candidates.find(t => t.uid === placement.addTo);
  const isNew = placement.addTo === null && candidates.length > 0;

  return (
    <>
      {/* Cut off at the scales, as the price lines are. */}
      <div style={{ position: 'absolute', left: 0, top: 0, width: spot.width, height: spot.plot, overflow: 'hidden', pointerEvents: 'none', zIndex: 11 }}>
        {zone(entryY, targetY, 'rgba(74,222,128,0.22)', 'profit zone')}
        {zone(entryY, stopY, 'rgba(248,113,113,0.22)', 'loss zone')}
        {handle('takeProfit', targetY, 'target')}
        {handle('stopLoss', stopY, 'stop')}
        {handle('entryPrice', entryY, 'entry')}
      </div>

      {!hasControls && (
        <button
          onClick={() => updateDraft({ chartId })} title="Show the draft's controls on this chart"
          style={{ ...panel, left: cardLeft, top: Math.max(4, entryY - 24), maxWidth: CARD_WIDTH, padding: '3px 6px', cursor: 'pointer', textAlign: 'left' }}
        >
          {summary}
        </button>
      )}

      {hasControls && (
        <div
          role="group" aria-label="Draft trade"
          onKeyDown={e => { if (e.key === 'Escape') cancelPlacement(); }}
          style={{
            ...panel, left: cardLeft, width: CARD_WIDTH, padding: 8, boxSizing: 'border-box',
            // Held inside the pane, and scrolled when the pane is too short for it.
            top: Math.max(4, Math.min(entryY - 120, spot.height - (candidates.length ? 340 : 270))), maxHeight: Math.max(0, spot.height - 32), overflowY: 'auto',
          }}
        >
          <div style={{ fontWeight: 700, color, marginBottom: 4 }}>{direction.toUpperCase()} {adding ? 'addition' : 'draft'}</div>
          <EntryChoice />
          {adding && <div style={{ marginBottom: 6 }}>The target is the whole trade's.</div>}
          <div style={{ marginBottom: 6, lineHeight: 1.4 }}>{summary}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4, marginBottom: 4 }}>
            <NumberField label="Entry" step="any" value={String(entryPrice)} onValue={v => updateDraft({ entryPrice: v })} />
            <NumberField label="Stop" step="any" value={String(stopLoss)} onValue={v => updateDraft({ stopLoss: v })} />
            <NumberField label="Target" step="any" value={String(takeProfit)} onValue={v => updateDraft({ takeProfit: v })} />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4, marginBottom: 6 }}>
            <NumberField label="R" step="0.1" value={placement.size === undefined ? String(placement.risk ?? 1) : risk}
              onValue={v => updateDraft({ risk: v })} />
            <NumberField label="Size (lots)" step="0.01"
              value={placement.size !== undefined ? String(placement.size) : figures.size === null ? '' : size}
              onValue={v => updateDraft({ size: v })} />
            {!riskAmount && <SetRiskAmount onSet={setRiskAmount} />}
          </div>
          {!adding && (
            <PlaybookSelect value={placement.playbookUid} onChange={playbookUid => updateDraft({ playbookUid })}
              style={{ ...field, marginBottom: 6, ...(placement.problem && { border: `1px solid ${RED}` }) }} />
          )}
          {placement.problem && <div role="alert" style={{ color: RED, marginBottom: 6 }}>{placement.problem}</div>}
          <div style={{ display: 'flex', gap: 4 }}>
            {adding ? (
              <button onClick={() => void confirmPlacement()} style={{ ...button, flex: 3, background: color, color: '#000' }}>
                Add to {nameOf(adding)}
              </button>
            ) : (
              <>
                {/* Each keeps its place, so that neither moves under the pointer as the price changes. */}
                <button onClick={() => void confirmPlacement({ atMarket: true })}
                  title={lastPrice === undefined ? undefined : `Fill at ${lastPrice}`}
                  style={{ ...button, background: color, color: '#000' }}>
                  {verb} now{isNew && ' (new trade)'}
                </button>
                <button onClick={() => void confirmPlacement()}
                  style={{ ...button, background: 'transparent', color, border: `1px solid ${color}`, ...(atLast && { visibility: 'hidden' }) }}>
                  Place order{isNew && ' (new trade)'}
                </button>
              </>
            )}
            <button onClick={cancelPlacement} style={{ ...button, background: '#222', color: '#ddd' }}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );
}

/** Asked of a backtest from before it was asked at the start. */
function SetRiskAmount({ onSet }: { onSet: (amount: number) => void }) {
  const [typed, setTyped] = useState('');
  return (
    <label style={{ display: 'block', minWidth: 0, color: RED }}>
      1R (USD)
      <input
        aria-label="1R (US dollars)" type="number" step="any" value={typed} onChange={e => setTyped(e.target.value)}
        onBlur={() => onSet(Number(typed))} onKeyDown={e => { if (e.key === 'Enter') onSet(Number(typed)); }}
        style={field}
      />
    </label>
  );
}

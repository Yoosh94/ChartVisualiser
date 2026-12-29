// The draft trade on one chart: a box between its levels, each level draggable, its figures beside it,
// and on one chart the controls that confirm it. Every chart draws the same draft from the store.
// The box holds levels only, so it shows no price past the replay time.

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { moneyOf, useStore } from '../../store/useStore';
import { pricePrecision } from '../../utils/pips';
import { lastEnded } from '../../utils/replay';
import { atLastPrice, draftFigures, roundPrice, shiftLevels } from '../../utils/tradeDraft';
import PlaybookSelect from '../Playbook/PlaybookSelect';
import EntryChoice from '../Trade/EntryChoice';
import { useTradeName } from '../Trade/useTradeName';
import { addCandidates } from '../../utils/tradeEntries';
import { coarsePointer, grabReach, TAB_WIDTH } from '../../utils/screen';
import LevelTab from './LevelTab';
import { dragPrice, useSpot, type ChartRefs } from './levelDrag';

const GREEN = '#4ade80';
const RED = '#f87171';
const BOX_WIDTH = 90;
const CARD_WIDTH = 256;
/** A plot narrower than this has no room for the controls beside the box. */
const ROOM_BESIDE = CARD_WIDTH + BOX_WIDTH + 16;
/** A pane shorter than this shows only the top of the controls, so the figures go above the choice of trade. */
const SHORT = 340;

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
  color: '#e0e0e0', padding: '2px 1px', fontSize: 12,
};
const button: CSSProperties = {
  flex: 1, border: 'none', borderRadius: 4, padding: '5px 6px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
};
const small: CSSProperties = {
  border: 'none', borderRadius: 4, padding: 'var(--draft-button-padding, 2px 4px)', fontSize: 11, fontWeight: 700, cursor: 'pointer', flexShrink: 0,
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
  /** Whether the controls of a narrow chart are unfolded. */
  const [unfolded, setUnfolded] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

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

  // The figures of a narrow chart, short enough to stand beside the box.
  const shortFigures = (
    <div style={{ lineHeight: 1.25, color: '#ddd' }}>
      <div>{size} lots</div>
      <div style={{ color: RED }}>Risk {figures.riskPoints.toFixed(precision)}</div>
      <div style={{ color: GREEN }}>Target {figures.targetPoints.toFixed(precision)}</div>
      <div>{risk}R · RR {figures.rr.toFixed(2)}</div>
    </div>
  );

  const figureLine = <div style={{ marginBottom: 6, lineHeight: 1.4 }}>{summary}</div>;
  const short = spot.height < SHORT;
  /** What a narrow chart shows stands at its foot. */
  const foot = Math.max(4, spot.height - spot.plot + 4);

  // A drawing tool goes through the box and its levels to the chart. The controls still take the pointer.
  const pointerEvents = drawingMode ? 'none' : 'auto';

  const drag = (event: ReactPointerEvent, move: (price: number, from: number) => void) => {
    if (event.button === 0) updateDraft({ chartId });
    // Taken over by the browser or a second finger, it goes back to where it was.
    dragPrice(event, props, move, undefined, () => updateDraft(levels));
  };

  const left = Math.max(0, spot.width - BOX_WIDTH - 4);
  const zone = (from: number, to: number, color: string, name: string) => (
    <div
      data-draft={name} title="Drag to move the whole trade"
      onPointerDown={e => drag(e, (price, start) => {
        const moved = shiftLevels(levels, price - start, symbol);
        // An addition's target is the whole trade's, so dragging the addition leaves it.
        updateDraft(adding ? { ...moved, takeProfit } : moved);
      })}
      style={{
        position: 'absolute', left, width: BOX_WIDTH, top: Math.min(from, to), height: Math.abs(to - from),
        background: color, cursor: 'move', pointerEvents, touchAction: 'none',
      }}
    />
  );
  const tab = coarsePointer();
  const handleWidth = tab ? Math.min(TAB_WIDTH, spot.width) : spot.width;
  const handle = (key: 'entryPrice' | 'stopLoss' | 'takeProfit', y: number, name: string, color: string) => (
    <div
      data-draft={name} title={`Drag to move the ${name}`}
      onPointerDown={e => drag(e, (price, from) => updateDraft({ [key]: roundPrice(levels[key] + price - from, symbol) }))}
      style={{ position: 'absolute', left: spot.width - handleWidth, width: handleWidth, top: y - grabReach(), height: 2 * grabReach(), cursor: 'ns-resize', pointerEvents, touchAction: 'none' }}
    >
      {tab && <LevelTab name={name} color={color} />}
    </div>
  );

  const hasControls = placement.chartId === chartId || (placement.chartId === undefined && isPrimary);
  // On a narrow chart the controls are folded to a few buttons left of the box, so that the levels can be
  // dragged, and unfold over the chart.
  const narrow = spot.width < ROOM_BESIDE;
  const folded = narrow && !unfolded;
  const cardLeft = narrow ? 4 : left - CARD_WIDTH - 8;
  /** Room left of the box. */
  const beside = Math.max(90, left - 8);
  // What stops a draft being confirmed is shown with the rest of the controls, so a refusal unfolds them.
  const confirm = async (how?: { atMarket: boolean }) => {
    await confirmPlacement(how);
    if (!useStore.getState().placement.problem) return;
    setUnfolded(true);
    // On a narrow chart the reason is at the top of the controls, which may be scrolled down to the buttons.
    if (narrow && cardRef.current) cardRef.current.scrollTop = 0;
  };
  const atLast = lastPrice !== undefined && atLastPrice(entryPrice, lastPrice, symbol);
  const verb = direction === 'long' ? 'Buy' : 'Sell';
  const color = direction === 'long' ? GREEN : RED;
  const fillTitle = lastPrice === undefined ? undefined : `Fill at ${lastPrice}`;
  const problem = placement.problem && (
    <div role="alert" style={{ color: RED, marginBottom: 6 }}>{placement.problem}</div>
  );
  const orderStyle: CSSProperties = {
    background: 'transparent', color, border: `1px solid ${color}`, ...(atLast && { visibility: 'hidden' }),
  };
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
        {handle('takeProfit', targetY, 'target', GREEN)}
        {handle('stopLoss', stopY, 'stop', RED)}
        {handle('entryPrice', entryY, 'entry', '#fb923c')}
      </div>

      {!hasControls && (
        <button
          onClick={() => updateDraft({ chartId })} title="Show the draft's controls on this chart"
          style={{
            ...panel, left: cardLeft, maxWidth: narrow ? beside : CARD_WIDTH, padding: '3px 6px', cursor: 'pointer', textAlign: 'left',
            ...(narrow ? { bottom: foot } : { top: Math.max(4, entryY - 24) }),
          }}
        >
          {narrow ? <><div style={{ fontWeight: 700 }}>Controls here</div>{shortFigures}</> : summary}
        </button>
      )}

      {hasControls && folded && (
        <div
          role="group" aria-label="Draft trade" data-folded
          onKeyDown={e => { if (e.key === 'Escape') cancelPlacement(); }}
          style={{
            ...panel, left: cardLeft, bottom: foot, width: beside, padding: 4,
            boxSizing: 'border-box', maxHeight: Math.max(0, spot.plot - 8), overflowY: 'auto',
            display: 'flex', flexDirection: 'column', gap: 2,
          }}
        >
          {/* "New" is said here, so that each order button keeps to one line and Cancel and More stay in view. */}
          <div style={{ fontWeight: 700, color }}>
            {isNew ? `New ${direction.toUpperCase()}` : `${direction.toUpperCase()} ${adding ? 'addition' : 'draft'}`}
          </div>
          {shortFigures}
          {adding ? (
            <button onClick={() => void confirm()} title={`Add to ${nameOf(adding)}`}
              style={{ ...small, background: color, color: '#000', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Add to {nameOf(adding)}
            </button>
          ) : (
            <>
              <button onClick={() => void confirm({ atMarket: true })} title={fillTitle}
                style={{ ...small, background: color, color: '#000' }}>
                {verb} now
              </button>
              <button onClick={() => void confirm()} style={{ ...small, ...orderStyle }}>
                Place order
              </button>
            </>
          )}
          <div style={{ display: 'flex', gap: 3 }}>
            <button onClick={cancelPlacement} style={{ ...small, flex: 1, background: '#222', color: '#ddd' }}>Cancel</button>
            <button onClick={() => setUnfolded(true)} aria-expanded={false}
              style={{ ...small, flex: 1, background: '#222', color: '#ddd' }}>
              More
            </button>
          </div>
        </div>
      )}

      {hasControls && !folded && (
        <div
          ref={cardRef} role="group" aria-label="Draft trade"
          onKeyDown={e => { if (e.key === 'Escape') cancelPlacement(); }}
          style={{
            ...panel, left: cardLeft, width: narrow ? Math.min(CARD_WIDTH, spot.width - 8) : CARD_WIDTH, padding: 8,
            boxSizing: 'border-box',
            // Held inside the pane, and scrolled when the pane is too short for it.
            top: narrow ? 4 : Math.max(4, Math.min(entryY - 120, spot.height - (candidates.length ? 340 : 270))),
            maxHeight: Math.max(0, narrow ? spot.plot - 8 : spot.height - 32), overflowY: 'auto',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <span style={{ fontWeight: 700, color }}>{direction.toUpperCase()} {adding ? 'addition' : 'draft'}</span>
            {narrow && (
              <button onClick={() => setUnfolded(false)} aria-expanded={true} title="Fold the controls, to drag the levels"
                style={{ ...small, background: '#222', color: '#ddd' }}>
                Less
              </button>
            )}
          </div>
          {/* A short chart shows only the top of the controls without scrolling. */}
          {narrow && problem}
          {short && figureLine}
          <EntryChoice />
          {adding && <div style={{ marginBottom: 6 }}>The target is the whole trade's.</div>}
          {!short && figureLine}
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
          {!narrow && problem}
          <div style={{ display: 'flex', gap: 4 }}>
            {adding ? (
              <button onClick={() => void confirm()} style={{ ...button, flex: 3, background: color, color: '#000' }}>
                Add to {nameOf(adding)}
              </button>
            ) : (
              <>
                {/* Each keeps its place, so that neither moves under the pointer as the price changes. */}
                <button onClick={() => void confirm({ atMarket: true })} title={fillTitle}
                  style={{ ...button, background: color, color: '#000' }}>
                  {verb} now{isNew && ' (new trade)'}
                </button>
                <button onClick={() => void confirm()} style={{ ...button, ...orderStyle }}>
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

// The grab strips over the price lines of the open trades and waiting orders, on every chart. A dragged
// level is only drawn until it is released, so that replay keeps checking the one before.

import { useMemo, useState } from 'react';
import { useStore } from '../../store/useStore';
import { openTrades } from '../../utils/openTrades';
import { roundPrice } from '../../utils/tradeDraft';
import type { TradeLevels } from '../../utils/tradeLevels';
import { dragPrice, leaveTypedBox, useSpot, type ChartRefs } from './levelDrag';

const LEVELS = [
  { key: 'takeProfit', name: 'target', color: '#22c55e' },
  { key: 'stopLoss', name: 'stop', color: '#ef4444' },
  { key: 'entryPrice', name: 'entry', color: '#fb923c' },
] as const;

export default function TradeHandles(refs: ChartRefs) {
  const trades = useStore(s => s.trades);
  const chosenUid = useStore(s => s.activeTrade?.uid);
  const preview = useStore(s => s.levelPreview);
  const symbol = useStore(s => s.openBacktest?.symbol) ?? '';
  const drawingMode = useStore(s => s.drawingMode);
  const picking = useStore(s => s.placement.step === 'entry');
  const { chooseTrade, previewTradeLevels, adjustActiveTradeLevels } = useStore.getState();
  const [dragged, setDragged] = useState<string | null>(null);

  // The chosen trade's strips come last, on top, where levels of two trades lie on each other.
  const ordered = useMemo(
    () => openTrades(trades).sort((a, b) => Number(a.uid === chosenUid) - Number(b.uid === chosenUid)),
    [trades, chosenUid],
  );
  // A filled order's entry stays where it filled.
  const shown = ordered.flatMap(trade => LEVELS.flatMap(level => {
    const price = (preview?.uid === trade.uid ? preview[level.key] : undefined) ?? trade[level.key];
    return price && (level.key !== 'entryPrice' || trade.status === 'pending')
      ? [{ ...level, price, uid: trade.uid, id: `${trade.uid} ${level.key}` }] : [];
  }));
  const spot = useSpot(refs, shown.map(level => level.price));
  // A drawing tool, or a click that places a new trade, has the pointer, so that it does not move a trade.
  if (drawingMode || picking || !spot || !shown.length) return null;

  return (
    // Cut off at the scales, as the price lines are, so that the price scale can still be dragged.
    <div style={{ position: 'absolute', left: 0, top: 0, width: spot.width, height: spot.plot, overflow: 'hidden', pointerEvents: 'none', zIndex: 9 }}>
      {shown.map(({ key, name, color, uid, id }, i) => (
        <div
          key={id} data-level={name} data-trade={uid} title={`Drag to move the ${name}`}
          onMouseDown={event => {
            let levels: TradeLevels | null = null;
            if (event.button === 0) {
              setDragged(id);
              leaveTypedBox(event.currentTarget);
              chooseTrade(uid);
            }
            dragPrice(event, refs, price => {
              levels = { [key]: roundPrice(price, symbol) };
              previewTradeLevels(levels, uid);
            }, () => {
              setDragged(null);
              if (levels) void adjustActiveTradeLevels(levels, uid);
            });
          }}
          style={{
            position: 'absolute', left: 0, width: spot.width, top: spot.ys[i] - 4, height: 8,
            cursor: 'ns-resize', pointerEvents: 'auto', background: dragged === id ? `${color}33` : 'transparent',
          }}
        />
      ))}
    </div>
  );
}

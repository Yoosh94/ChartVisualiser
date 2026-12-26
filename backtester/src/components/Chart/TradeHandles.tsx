// The grab strips over the open trade's or waiting order's price lines, on every chart. A dragged level is
// only drawn until it is released, so that replay keeps checking the one before.

import { useState } from 'react';
import { useStore } from '../../store/useStore';
import { roundPrice } from '../../utils/tradeDraft';
import type { TradeLevels } from '../../utils/tradeLevels';
import { dragPrice, useSpot, type ChartRefs } from './levelDrag';

const LEVELS = [
  { key: 'takeProfit', name: 'target', color: '#22c55e' },
  { key: 'stopLoss', name: 'stop', color: '#ef4444' },
  { key: 'entryPrice', name: 'entry', color: '#fb923c' },
] as const;

export default function TradeHandles(refs: ChartRefs) {
  const trade = useStore(s => s.activeTrade);
  const preview = useStore(s => s.levelPreview);
  const symbol = useStore(s => s.openBacktest?.symbol) ?? '';
  const drawingMode = useStore(s => s.drawingMode);
  const { previewTradeLevels, adjustActiveTradeLevels } = useStore.getState();
  const [dragged, setDragged] = useState<string | null>(null);

  // A filled order's entry stays where it filled.
  const shown = trade && (trade.status === 'active' || trade.status === 'pending')
    ? LEVELS.flatMap(level => {
      const price = preview?.[level.key] ?? trade[level.key];
      return price && (level.key !== 'entryPrice' || trade.status === 'pending') ? [{ ...level, price }] : [];
    })
    : [];
  const spot = useSpot(refs, shown.map(level => level.price));
  // A drawing tool has the pointer, so that drawing over a level does not move the trade.
  if (drawingMode || !spot || !shown.length) return null;

  return (
    // Cut off at the scales, as the price lines are, so that the price scale can still be dragged.
    <div style={{ position: 'absolute', left: 0, top: 0, width: spot.width, height: spot.plot, overflow: 'hidden', pointerEvents: 'none', zIndex: 9 }}>
      {shown.map(({ key, name, color }, i) => (
        <div
          key={key} data-level={name} title={`Drag to move the ${name}`}
          onMouseDown={event => {
            let levels: TradeLevels | null = null;
            if (event.button === 0) setDragged(key);
            dragPrice(event, refs, price => {
              levels = { [key]: roundPrice(price, symbol) };
              previewTradeLevels(levels);
            }, () => {
              setDragged(null);
              if (levels) void adjustActiveTradeLevels(levels);
            });
          }}
          style={{
            position: 'absolute', left: 0, width: spot.width, top: spot.ys[i] - 4, height: 8,
            cursor: 'ns-resize', pointerEvents: 'auto', background: dragged === key ? `${color}33` : 'transparent',
          }}
        />
      ))}
    </div>
  );
}

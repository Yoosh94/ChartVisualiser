// The grab strips (for a finger, tabs) over the price lines of the open trades and waiting orders, on every chart. A dragged
// level is only drawn until it is released, so that replay keeps checking the one before.

import { useMemo, useState } from 'react';
import { useStore } from '../../store/useStore';
import { openTrades } from '../../utils/openTrades';
import { stopLevels } from '../../utils/tradeEntries';
import { roundPrice } from '../../utils/tradeDraft';
import type { TradeLevels } from '../../utils/tradeLevels';
import { coarsePointer, grabReach, TAB_WIDTH } from '../../utils/screen';
import LevelTab from './LevelTab';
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
  // A filled order's entry stays where it filled. With several entries, each has a stop to drag.
  const shown = ordered.flatMap(trade => LEVELS.flatMap(level => {
    const dragged = preview?.uid === trade.uid ? preview[level.key] : undefined;
    const prices = level.key === 'stopLoss' ? stopLevels(trade, preview) : [{ price: dragged ?? trade[level.key], entry: undefined }];
    return prices.flatMap(({ price, entry }) => (price && (level.key !== 'entryPrice' || trade.status === 'pending')
      ? [{
        ...level, price, entry, uid: trade.uid, id: `${trade.uid} ${level.key} ${entry ?? ''}`,
        name: entry === undefined ? level.name : `stop of entry ${entry + 1}`, level: level.name,
      }] : []));
  }));
  const spot = useSpot(refs, shown.map(level => level.price));
  // A drawing tool, or a click that places a new trade, has the pointer, so that it does not move a trade.
  if (drawingMode || picking || !spot || !shown.length) return null;
  const tab = coarsePointer();
  const width = tab ? Math.min(TAB_WIDTH, spot.width) : spot.width;

  return (
    // Cut off at the scales, as the price lines are, so that the price scale can still be dragged.
    <div style={{ position: 'absolute', left: 0, top: 0, width: spot.width, height: spot.plot, overflow: 'hidden', pointerEvents: 'none', zIndex: 9 }}>
      {shown.map(({ key, name, level, color, price: held, uid, entry, id }, i) => (
        <div
          key={id} data-level={level} data-trade={uid} data-entry={entry} title={`Drag to move the ${name}`}
          onPointerDown={event => {
            let levels: TradeLevels | null = null;
            if (event.button === 0) {
              setDragged(id);
              leaveTypedBox(event.currentTarget);
              chooseTrade(uid);
            }
            dragPrice(event, refs, (price, from) => {
              levels = { [key]: roundPrice(held + price - from, symbol) };
              previewTradeLevels(levels, uid, entry);
            }, () => {
              setDragged(null);
              if (levels) void adjustActiveTradeLevels(levels, uid, entry);
            }, () => {
              setDragged(null);
              useStore.setState({ levelPreview: null });
            });
          }}
          style={{
            position: 'absolute', left: spot.width - width, width, top: spot.ys[i] - grabReach(), height: 2 * grabReach(), touchAction: 'none',
            cursor: 'ns-resize', pointerEvents: 'auto', background: dragged === id ? `${color}33` : 'transparent',
          }}
        >
          {tab && <LevelTab name={entry === undefined ? level : `${level} ${entry + 1}`} color={color} />}
        </div>
      ))}
    </div>
  );
}

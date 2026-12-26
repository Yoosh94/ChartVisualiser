import { useStore } from '../store/useStore';
import type { TradeDirection } from '../types';
import { contractOf } from '../utils/lots';
import { calculateTakeProfit } from '../utils/tradeCalculations';

interface Draw {
  direction?: TradeDirection;
  /** Left out, the trade is bought or sold at the last price shown. */
  entry?: number;
  stop: number;
  /** Left out, it is at the default R:R. */
  target?: number;
  playbook?: string;
  /** Typed, so that results in points are easy to follow. */
  size?: number;
}

/** Draw a draft in the store, ready to confirm. 1R is set so that the size given risks exactly 1R. */
export function drawTrade({ direction = 'long', entry, stop, target, playbook, size = 1 }: Draw): void {
  const s = () => useStore.getState();
  if (entry === undefined) s().startMarketPlacement(direction);
  else {
    s().startPlacement(direction);
    s().placeDraft(entry, 1);
  }
  const price = s().placement.entryPrice!;
  s().updateDraft({
    stopLoss: stop, takeProfit: target ?? calculateTakeProfit(price, stop, direction, s().defaultRR),
    size, addTo: null, ...(playbook && { playbookUid: playbook }),
  });
  const open = s().openBacktest!;
  useStore.setState({ openBacktest: { ...open, riskAmount: Math.abs(price - stop) * contractOf(open.symbol).size * size } });
}

export async function placeTrade(draw: Draw): Promise<void> {
  drawTrade({ playbook: 'pb1', ...draw });
  await useStore.getState().confirmPlacement({ atMarket: draw.entry === undefined });
}

/** Add to the trade the side panel shows, at a typed price and size. Its stop is the trade's unless given. */
export async function addToTrade(price: number, size: number, stop?: number): Promise<void> {
  const s = () => useStore.getState();
  const trade = s().activeTrade;
  if (!trade) return;
  s().startAddition(trade.uid);
  if (s().placement.step !== 'draft') return;
  s().updateDraft({ entryPrice: price, stopLoss: stop ?? trade.stopLoss, takeProfit: trade.takeProfit, size });
  const open = s().openBacktest!;
  if (!open.riskAmount) useStore.setState({ openBacktest: { ...open, riskAmount: 100 } });
  await s().confirmPlacement();
}

/** Close each note pop-up as soon as it is asked for, for tests that are not about notes. Replay does not
 *  move while one is asked for. */
export function closeNotesAtOnce(): void {
  useStore.subscribe(({ notePrompts, dismissNote }) => {
    if (notePrompts.length) dismissNote(notePrompts[0].id);
  });
}

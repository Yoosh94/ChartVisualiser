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
  comment?: string;
  /** Typed, so that results in points are easy to follow. */
  size?: number;
}

/** Draw a draft in the store, ready to confirm. 1R is set so that the size given risks exactly 1R. */
export function drawTrade({ direction = 'long', entry, stop, target, playbook, comment, size = 1 }: Draw): void {
  const s = () => useStore.getState();
  if (entry === undefined) s().startMarketPlacement(direction);
  else {
    s().startPlacement(direction);
    s().placeDraft(entry, 1);
  }
  const price = s().placement.entryPrice!;
  s().updateDraft({
    stopLoss: stop, takeProfit: target ?? calculateTakeProfit(price, stop, direction, s().defaultRR),
    size, ...(playbook && { playbookUid: playbook }), ...(comment !== undefined && { comment }),
  });
  const open = s().openBacktest!;
  useStore.setState({ openBacktest: { ...open, riskAmount: Math.abs(price - stop) * contractOf(open.symbol).size * size } });
}

export async function placeTrade(draw: Draw): Promise<void> {
  drawTrade({ playbook: 'pb1', ...draw });
  await useStore.getState().confirmPlacement({ atMarket: draw.entry === undefined });
}

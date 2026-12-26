// Keeping the levels of a trade or draft inside each chart's price range, so that every chart shows them
// and they can be dragged there.

import type { AutoscaleInfo } from 'lightweight-charts';
import type { Trade, TradePlacement } from '../types';
import { isOpen } from './openTrades';

/** The levels a price scale must hold: the open trades' and waiting orders', and the draft's. */
export function levelsToShow(trades: Trade[], placement: TradePlacement): number[] {
  const draft = placement.step === 'draft' ? [placement] : [];
  return [...trades.filter(isOpen), ...draft]
    .flatMap(t => [t.entryPrice, t.stopLoss, t.takeProfit])
    .filter((price): price is number => !!price);
}

/** What the chart worked out from its candles, widened to hold the prices too. */
export function widenRange(info: AutoscaleInfo | null, prices: number[]): AutoscaleInfo | null {
  if (!info?.priceRange || !prices.length) return info;
  const { minValue, maxValue } = info.priceRange;
  return { ...info, priceRange: { minValue: Math.min(minValue, ...prices), maxValue: Math.max(maxValue, ...prices) } };
}

// The trade being drawn: an entry, a stop and a target that are not yet placed. Nothing here is saved.

import type { TradeDirection, TradePlacement } from '../types';
import { sizeEntry, sizeProblem, type Contract } from './lots';
import { pricePrecision } from './pips';
import { calculateTakeProfit } from './tradeCalculations';

export type DraftLevels = Required<Pick<TradePlacement, 'entryPrice' | 'stopLoss' | 'takeProfit'>>;

/** A price as the instrument quotes it, for levels taken from the pointer. */
export function roundPrice(price: number, symbol: string): number {
  return Number(price.toFixed(pricePrecision(symbol)));
}

/** Whether a price is the last one shown. Price files can have more decimals than the instrument quotes. */
export function atLastPrice(price: number, lastClose: number, symbol: string): boolean {
  return roundPrice(price, symbol) === roundPrice(lastClose, symbol);
}

/** The levels of a new draft: the stop `distance` away on the losing side, the target at the default R:R. */
export function newLevels(
  entry: number, distance: number, direction: TradeDirection, rr: number, symbol: string,
): DraftLevels {
  const entryPrice = roundPrice(entry, symbol);
  const away = Math.max(roundPrice(Math.abs(distance), symbol), 10 ** -pricePrecision(symbol));
  const stopLoss = roundPrice(direction === 'long' ? entryPrice - away : entryPrice + away, symbol);
  return { entryPrice, stopLoss, takeProfit: roundPrice(calculateTakeProfit(entryPrice, stopLoss, direction, rr), symbol) };
}

/** All three levels moved together. */
export function shiftLevels(levels: DraftLevels, delta: number, symbol: string): DraftLevels {
  return {
    entryPrice: roundPrice(levels.entryPrice + delta, symbol),
    stopLoss: roundPrice(levels.stopLoss + delta, symbol),
    takeProfit: roundPrice(levels.takeProfit + delta, symbol),
  };
}

/** What to correct in the levels of a trade, or null. */
export function levelProblem(direction: TradeDirection, entry: number, stop: number, target: number): string | null {
  const long = direction === 'long';
  if (long ? stop >= entry : stop <= entry) {
    return `Move the stop ${long ? 'below' : 'above'} the entry: a ${direction} trade stops out on that side.`;
  }
  if (long ? target <= entry : target >= entry) {
    return `Move the target ${long ? 'above' : 'below'} the entry: a ${direction} trade profits on that side.`;
  }
  return null;
}

export interface Money {
  contract: Contract;
  /** Null when there is no rate at the replay time. */
  usdPerQuote: number | null;
  /** What 1R is worth in US dollars, if the backtest says. */
  riskAmount: number | undefined;
}

export const NO_RISK_AMOUNT = 'Set what 1R is worth in US dollars for this backtest first.';
export const noRate = (quote: string) =>
  `There is no ${quote} to US dollar price at the replay time, so the size cannot be worked out. Download USD/${quote} prices for this date.`;

/** The figures shown beside the draft. Size and risk are null when they cannot be worked out. */
export function draftFigures(draft: TradePlacement, levels: DraftLevels, money: Money) {
  const riskPoints = Math.abs(levels.entryPrice - levels.stopLoss);
  const targetPoints = Math.abs(levels.takeProfit - levels.entryPrice);
  const sizing = money.usdPerQuote !== null && money.riskAmount
    ? sizeEntry({
      entry: levels.entryPrice, stop: levels.stopLoss, contract: money.contract, usdPerQuote: money.usdPerQuote,
      riskAmount: money.riskAmount, chosenRisk: draft.risk ?? 1, size: draft.size,
    })
    : null;
  return {
    riskPoints, targetPoints,
    rr: riskPoints > 0 ? targetPoints / riskPoints : 0,
    size: sizing?.size ?? draft.size ?? null,
    risk: sizing?.risk ?? (draft.size === undefined ? draft.risk ?? 1 : null),
    sizing,
  };
}

/** Why a draft at these levels cannot be placed, or what to place it with. */
export function checkDraft(
  draft: TradePlacement, levels: DraftLevels, money: Money,
): { problem: string } | { size: number; risk: number; chosenRisk: number; riskAmount: number } {
  const wrong = levelProblem(draft.direction, levels.entryPrice, levels.stopLoss, levels.takeProfit);
  if (wrong) return { problem: wrong };
  if (!money.riskAmount) return { problem: NO_RISK_AMOUNT };
  if (money.usdPerQuote === null) return { problem: noRate(money.contract.quote) };
  const { sizing } = draftFigures(draft, levels, money);
  if (!sizing) return { problem: 'Choose how many R to risk, or a size.' };
  const small = sizeProblem(sizing.size);
  if (small) return { problem: small };
  // A typed size sets the R that later changes of the stop keep to.
  const chosenRisk = draft.size === undefined ? draft.risk ?? 1 : sizing.risk;
  return { ...sizing, chosenRisk, riskAmount: money.riskAmount };
}

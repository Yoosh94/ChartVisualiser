import type { Trade, TradeAction } from '../src/types';

export const MAX_RR_CAP: number;
export const TRADE_FORMAT: number;

export interface EntryPart extends TradeAction {
  price: number;
  size: number;
  stop: number;
  risk: number;
  /** How much of it is not closed yet. */
  open: number;
  /** The R that one point of price is worth on one unit of its size. */
  rPerPoint: number;
}
export interface ExitPart extends TradeAction {
  price: number;
  size: number;
  pnl: number;
  r: number;
}

export function partsOf(trade: Trade): { entries: EntryPart[]; exits: ExitPart[] };
export function riskOfEntry(trade: Trade, price: number, stop: number, size: number): number;
export function openR(trade: Trade, price: number): number;
export function withResults(trade: Trade): Trade;
export function convertTrade(trade: Trade): Trade;

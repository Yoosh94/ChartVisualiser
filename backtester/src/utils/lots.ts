// What a lot of each instrument is, and sizes worked out from the R an entry risks.
//
// The contract sizes are common CFD ones, taken as an assumption. To change one, change the table.

import type { Candle } from '../types';
import { baseSymbol, isForexPair } from './pips';
import { lastEnded } from './replay';

export interface Contract {
  /** Units of the instrument in one lot: one point of price on one lot is worth this much of `quote`. */
  size: number;
  /** The currency the price is in. */
  quote: string;
}

const CONTRACTS: { names: string[]; size: number; quote: string }[] = [
  { names: ['GOLD', 'XAU', 'XAUUSD'], size: 100, quote: 'USD' },
  { names: ['SILVER', 'XAG', 'XAGUSD'], size: 5000, quote: 'USD' },
  { names: ['OIL', 'WTI', 'BRENT', 'USOIL', 'UKOIL'], size: 1000, quote: 'USD' },
  { names: ['SPX500', 'SPX', 'NAS100', 'NDX', 'DOW30', 'DJI', 'US30'], size: 1, quote: 'USD' },
  { names: ['JP225', 'N225'], size: 1, quote: 'JPY' },
  { names: ['GER40'], size: 1, quote: 'EUR' },
  { names: ['UK100'], size: 1, quote: 'GBP' },
];
const FOREX_LOT = 100_000;

/** Anything not listed, a share for one, is taken as one unit per lot, priced in US dollars. */
export function contractOf(symbol: string): Contract {
  const base = baseSymbol(symbol);
  const listed = CONTRACTS.find(c => c.names.includes(base));
  if (listed) return { size: listed.size, quote: listed.quote };
  if (isForexPair(symbol)) return { size: FOREX_LOT, quote: base.slice(3) };
  return { size: 1, quote: 'USD' };
}

/** Sizes go up in steps of this many lots, and no entry or partial close is smaller. */
export const LOT_STEP = 0.01;

const round = (x: number) => Math.round(x * 1e8) / 1e8;

/** The whole steps in a size. The margin keeps float dust from costing a step. */
export function roundDownLots(size: number): number {
  return Math.floor(size / LOT_STEP + 1e-6) / (1 / LOT_STEP);
}

/** Why a size cannot be traded, or null. */
export function sizeProblem(size: number): string | null {
  if (!(size >= LOT_STEP - 1e-9)) return `${LOT_STEP} lots is the smallest size.`;
  if (Math.abs(size - roundDownLots(size)) > 1e-9) return `Sizes go up in steps of ${LOT_STEP} lots.`;
  return null;
}

/** What a loss at the stop is in US dollars for one lot. */
export function lossPerLot(entry: number, stop: number, contract: Contract, usdPerQuote: number): number {
  return round(Math.abs(entry - stop)) * contract.size * usdPerQuote;
}

export interface Sizing {
  /** Lots. */
  size: number;
  /** The R that size really risks. */
  risk: number;
}

/**
 * The size of an entry. With a typed size, its R follows; without one, the size is the largest that risks
 * no more than `chosenRisk` times 1R (`riskAmount`, in US dollars). Null when the stop is at the entry.
 */
export function sizeEntry({ entry, stop, contract, usdPerQuote, riskAmount, chosenRisk, size }: {
  entry: number; stop: number; contract: Contract; usdPerQuote: number; riskAmount: number; chosenRisk: number; size?: number;
}): Sizing | null {
  const perLot = lossPerLot(entry, stop, contract, usdPerQuote);
  if (!(perLot > 0) || !(riskAmount > 0)) return null;
  const lots = size ?? roundDownLots(chosenRisk * riskAmount / perLot);
  return { size: lots, risk: round(lots * perLot / riskAmount) };
}

// ============================================================
// Conversion to US dollars
// ============================================================

/** A rate older than this is no rate: the pair's prices do not reach the replay time. */
const STALE_SECONDS = 7 * 86400;

export interface RatePair {
  symbol: string;
  /** True for USD/XXX, whose price is units of XXX per dollar. */
  invert: boolean;
}

/** The instrument among `symbols` that prices `quote` in US dollars, from the same source if it can. */
export function ratePairFor(quote: string, symbol: string, symbols: string[]): RatePair | null {
  const source = symbol.split('_')[1] ?? '';
  const preferred = [source, 'DUKA'];
  const rank = (s: string) => {
    const i = preferred.indexOf(s.split('_')[1] ?? '');
    return i < 0 ? preferred.length : i;
  };
  const sorted = [...symbols].sort((a, b) => rank(a) - rank(b));
  for (const candidate of sorted) {
    if (baseSymbol(candidate) === `USD${quote}`) return { symbol: candidate, invert: true };
    if (baseSymbol(candidate) === `${quote}USD`) return { symbol: candidate, invert: false };
  }
  return null;
}

/** The close of the last candle that had ended by the replay time, never a later one. Null when too old. */
function priceAt(candles: Candle[], replayTime: number): number | null {
  const last = lastEnded(candles, replayTime);
  return last && replayTime - last.time <= STALE_SECONDS && last.close > 0 ? last.close : null;
}

/**
 * US dollars for one unit of the currency `symbol` is priced in, at the replay time. `own` are the
 * instrument's candles, which give the rate of a USD/XXX pair; `pair` those of any other pair needed.
 */
export function usdPerQuoteAt(
  symbol: string, replayTime: number, own: Candle[], pair: { invert: boolean; candles: Candle[] } | null,
): number | null {
  const { quote } = contractOf(symbol);
  if (quote === 'USD') return 1;
  if (isForexPair(symbol) && baseSymbol(symbol) === `USD${quote}`) {
    const price = priceAt(own, replayTime);
    return price === null ? null : 1 / price;
  }
  const price = pair && priceAt(pair.candles, replayTime);
  return price ? (pair!.invert ? 1 / price : price) : null;
}

// Shared shape for "slice these trades some way and score each slice" — used by the entry-hour
// breakdown and the per-ticker breakdown, so both report the same numbers the same way.

import type { Trade } from '../types';

export interface TradeBucket {
  trades: number;
  wins: number;
  losses: number;
  breakeven: number;
  /** Percent, 0-100. */
  winRate: number;
  totalR: number;
  avgR: number;
  totalPnl: number;
}

/**
 * Score one slice of closed trades.
 *
 * Win/loss follows the same `pnl` sign rule as calculatePlaybookStats, so a breakdown always
 * reconciles with the summary above it.
 */
export function summarizeTrades(list: Trade[]): TradeBucket {
  const wins = list.filter(t => (t.pnl || 0) > 0).length;
  const losses = list.filter(t => (t.pnl || 0) < 0).length;
  const totalR = list.reduce((sum, t) => sum + (t.rMultiple || 0), 0);
  return {
    trades: list.length,
    wins,
    losses,
    breakeven: list.length - wins - losses,
    winRate: list.length ? (wins / list.length) * 100 : 0,
    totalR,
    avgR: list.length ? totalR / list.length : 0,
    totalPnl: list.reduce((sum, t) => sum + (t.pnl || 0), 0),
  };
}

export interface SymbolBucket extends TradeBucket {
  symbol: string;
}

/**
 * Closed trades grouped by the instrument they were taken on.
 *
 * One playbook is often run across several instruments — a setup can be a money-maker on one and
 * a leak on another, which the combined number hides entirely. Only closed trades count, for the
 * same reason as everywhere else: an unfilled or still-open trade has no result to attribute.
 *
 * Sorted by trade count descending, so the instrument you have the most evidence for leads.
 */
export function groupTradesBySymbol(trades: Trade[]): SymbolBucket[] {
  const bySymbol = new Map<string, Trade[]>();

  for (const t of trades) {
    if (t.status !== 'closed') continue;
    const symbol = (t.symbol || t.datasetName || '').trim();
    if (!symbol) continue;
    const list = bySymbol.get(symbol);
    if (list) list.push(t); else bySymbol.set(symbol, [t]);
  }

  return [...bySymbol.entries()]
    .map(([symbol, list]) => ({ symbol, ...summarizeTrades(list) }))
    .sort((a, b) => b.trades - a.trades || a.symbol.localeCompare(b.symbol));
}

/** Every instrument present in a trade list, for a filter dropdown. Ascending, deduplicated. */
export function symbolsIn(trades: Trade[]): string[] {
  const seen = new Set<string>();
  for (const t of trades) {
    const symbol = (t.symbol || t.datasetName || '').trim();
    if (symbol) seen.add(symbol);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

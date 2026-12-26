// A backtest can hold several open trades and waiting orders at once. Which they are, which one the side
// panel shows, how each is named, and where their labels go on a chart.

import type { Trade } from '../types';

export const isOpen = (trade: Trade): boolean => trade.status === 'active' || trade.status === 'pending';

const createdAt = (trade: Trade) => Number(new Date(trade.createdAt)) || 0;

/** The open trades and waiting orders, in the order they were placed, the same in every browser. */
export function openTrades(trades: Trade[]): Trade[] {
  return trades.filter(isOpen).sort((a, b) => createdAt(a) - createdAt(b));
}

/** The open trade with this uid, or the last one placed when that one is not open. */
export function chosenTrade(trades: Trade[], uid: string | undefined): Trade | null {
  const open = openTrades(trades);
  return open.find(t => t.uid === uid) ?? open.at(-1) ?? null;
}

/** The trades of `before` that have since closed. An order closed by hand never traded, so it is not one. */
export function justClosed(before: Trade[], trades: Trade[]): Trade[] {
  return before.flatMap((was) => {
    const now = trades.find(t => t.uid === was.uid);
    return now?.status === 'closed' && (was.status === 'active' || now.closeReason !== 'manual') ? [now] : [];
  });
}

/** Direction, open size and playbook. `number` tells apart trades that have all three alike. */
export function tradeLabel(trade: Trade, playbook: string | undefined, number?: number): string {
  return [
    `${number === undefined ? '' : `${number} · `}${trade.direction.toUpperCase()} ${trade.currentSize.toFixed(2)}`,
    ...(trade.status === 'pending' ? ['order'] : []),
    playbook ?? 'No playbook',
  ].join(' · ');
}

/**
 * Where to put labels of `height` pixels wanted at `ys`, between `from` and `to`, so that none covers
 * another. Each stays as near its level as the others let it. Returns their tops in the order of `ys`.
 * When they cannot all fit, they start at `from` and run past `to`.
 */
export function stackTops(ys: number[], height: number, from: number, to: number): number[] {
  const order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b]);
  const tops = ys.map(y => y - height / 2);
  let next = from;
  for (const i of order) {
    tops[i] = Math.max(tops[i], next);
    next = tops[i] + height;
  }
  let limit = to;
  for (const i of [...order].reverse()) {
    tops[i] = Math.max(from, Math.min(tops[i], limit - height));
    limit = tops[i];
  }
  // Pushing up can run out of room at the top: stack downwards again from there.
  next = from;
  for (const i of order) {
    tops[i] = Math.max(tops[i], next);
    next = tops[i] + height;
  }
  return tops;
}

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { summarizeTrades, groupTradesBySymbol, symbolsIn } from './tradeBuckets';
import type { Trade } from '../types';

// ---------------------------------------------------------------------------
// Test data helpers
// ---------------------------------------------------------------------------

function makeTrade(
  symbol: string,
  pnl: number,
  rMultiple: number,
  status: Trade['status'] = 'closed',
  overrides?: Partial<Trade>,
): Trade {
  return {
    symbol,
    datasetName: symbol,
    direction: 'long',
    pnl,
    rMultiple,
    status,
    backtestDate: '2026-05-26',
    createdAt: new Date('2026-05-26T00:00:00Z'),
    ...overrides,
  } as Trade;
}

// ---------------------------------------------------------------------------
// summarizeTrades
// ---------------------------------------------------------------------------

describe('summarizeTrades', () => {
  it('scores wins, losses and R', () => {
    const summary = summarizeTrades([
      makeTrade('JP225_DUKA', 100, 2),
      makeTrade('JP225_DUKA', -50, -1),
      makeTrade('JP225_DUKA', 200, 3),
    ]);

    expect(summary).toMatchObject({
      trades: 3, wins: 2, losses: 1, breakeven: 0, totalR: 4, totalPnl: 250,
    });
    expect(summary.winRate).toBeCloseTo(66.67, 1);
    expect(summary.avgR).toBeCloseTo(1.333, 2);
  });

  it('counts a zero-P&L trade as breakeven, not a win', () => {
    expect(summarizeTrades([makeTrade('GOLD_DUKA', 0, 0)]))
      .toMatchObject({ trades: 1, wins: 0, losses: 0, breakeven: 1, winRate: 0 });
  });

  it('returns zeroes rather than NaN for an empty slice', () => {
    expect(summarizeTrades([])).toMatchObject({ trades: 0, winRate: 0, avgR: 0, totalR: 0 });
  });
});

// ---------------------------------------------------------------------------
// groupTradesBySymbol
// ---------------------------------------------------------------------------

describe('groupTradesBySymbol', () => {
  it('splits one playbook across the instruments it was traded on', () => {
    // The case this exists for: a setup that prints on one instrument and bleeds on another.
    const buckets = groupTradesBySymbol([
      makeTrade('JP225_DUKA', 100, 2),
      makeTrade('JP225_DUKA', 100, 1),
      makeTrade('JP225_DUKA', -50, -1),
      makeTrade('GOLD_DUKA', -50, -1),
      makeTrade('GOLD_DUKA', -50, -1),
    ]);

    expect(buckets.map(b => b.symbol)).toEqual(['JP225_DUKA', 'GOLD_DUKA']);
    expect(buckets[0]).toMatchObject({ trades: 3, wins: 2, losses: 1, totalR: 2 });
    expect(buckets[1]).toMatchObject({ trades: 2, wins: 0, losses: 2, totalR: -2, winRate: 0 });
  });

  it('orders by trade count, so the best-evidenced instrument leads', () => {
    const buckets = groupTradesBySymbol([
      makeTrade('GOLD_DUKA', 10, 1),
      makeTrade('JP225_DUKA', 10, 1),
      makeTrade('JP225_DUKA', 10, 1),
    ]);

    expect(buckets.map(b => b.symbol)).toEqual(['JP225_DUKA', 'GOLD_DUKA']);
  });

  it('breaks a count tie by name, so the order never flickers between renders', () => {
    const buckets = groupTradesBySymbol([makeTrade('SPX500_DUKA', 10, 1), makeTrade('GOLD_DUKA', 10, 1)]);

    expect(buckets.map(b => b.symbol)).toEqual(['GOLD_DUKA', 'SPX500_DUKA']);
  });

  it('ignores pending and active trades, which have no result to attribute', () => {
    const buckets = groupTradesBySymbol([
      makeTrade('JP225_DUKA', 100, 2, 'closed'),
      makeTrade('JP225_DUKA', 0, 0, 'pending'),
      makeTrade('GOLD_DUKA', 0, 0, 'active'),
    ]);

    expect(buckets).toHaveLength(1);
    expect(buckets[0]).toMatchObject({ symbol: 'JP225_DUKA', trades: 1 });
  });

  it('falls back to datasetName when symbol is missing', () => {
    const orphan = makeTrade('', 100, 2, 'closed', { datasetName: 'NAS100_DUKA' });

    expect(groupTradesBySymbol([orphan]).map(b => b.symbol)).toEqual(['NAS100_DUKA']);
  });

  it('skips a trade with no instrument at all', () => {
    const orphan = makeTrade('', 100, 2, 'closed', { datasetName: '' });

    expect(groupTradesBySymbol([orphan])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// symbolsIn
// ---------------------------------------------------------------------------

describe('symbolsIn', () => {
  it('lists every instrument once, ascending, including open trades', () => {
    // The picker should offer an instrument even if its only trade is still running.
    const symbols = symbolsIn([
      makeTrade('JP225_DUKA', 100, 2),
      makeTrade('JP225_DUKA', -50, -1),
      makeTrade('GOLD_DUKA', 0, 0, 'active'),
    ]);

    expect(symbols).toEqual(['GOLD_DUKA', 'JP225_DUKA']);
  });

  it('returns nothing for no trades', () => {
    expect(symbolsIn([])).toEqual([]);
  });
});

import {
  calculateRisk,
  calculateTakeProfit,
  calculatePnL,
  weightedAveragePrice,
  calculateLegPnL,
  calculateLegRMultiple,
  recalculateTradeTotals,
  createPartialExit,
  createReentry,
  updateTradeExcursions,
  checkTradeHit,
  closeTrade,
  calculatePlaybookStats,
} from './tradeCalculations';
import type { Trade, TradeLeg, Candle } from '../types';

// ============================================================
// Helper: build a mock Trade with sensible defaults
// ============================================================

function makeTrade(overrides: Partial<Trade> = {}): Trade {
  const direction = overrides.direction ?? 'long';
  const entryPrice = overrides.entryPrice ?? 100;
  const stopLoss = overrides.stopLoss ?? (direction === 'long' ? 95 : 105);
  const initialSize = overrides.initialSize ?? 1;
  const currentSize = overrides.currentSize ?? initialSize;

  const entryLeg: TradeLeg = {
    tradeId: 1,
    type: 'entry',
    time: overrides.entryTime ?? 1000,
    price: entryPrice,
    size: initialSize,
  };

  return {
    id: 1,
    datasetName: 'test-dataset',
    symbol: 'TEST',
    entryTime: 1000,
    entryPrice,
    stopLoss,
    direction,
    initialSize,
    currentSize,
    weightedEntryPrice: entryPrice,
    legs: [entryLeg],
    status: 'active',
    backtestDate: '2026-01-01',
    createdAt: new Date('2026-01-01'),
    ...overrides,
    // Ensure legs override replaces the default; if caller provides legs, use them
    ...(overrides.legs ? { legs: overrides.legs } : {}),
  };
}

function makeCandle(overrides: Partial<Candle> = {}): Candle {
  return {
    time: 2000,
    open: 100,
    high: 105,
    low: 95,
    close: 102,
    ...overrides,
  };
}

// ============================================================
// 1. calculateRisk
// ============================================================

describe('calculateRisk', () => {
  it('returns positive risk for a long trade', () => {
    expect(calculateRisk(100, 95, 'long')).toBe(5);
  });

  it('returns positive risk for a short trade', () => {
    expect(calculateRisk(100, 105, 'short')).toBe(5);
  });

  it('returns 0 when entry equals stop loss', () => {
    expect(calculateRisk(100, 100, 'long')).toBe(0);
    expect(calculateRisk(100, 100, 'short')).toBe(0);
  });

  it('returns negative value when SL is on wrong side (inverted)', () => {
    // Long with SL above entry
    expect(calculateRisk(100, 105, 'long')).toBe(-5);
    // Short with SL below entry
    expect(calculateRisk(100, 95, 'short')).toBe(-5);
  });
});

// ============================================================
// 2. calculateTakeProfit
// ============================================================

describe('calculateTakeProfit', () => {
  it('calculates TP for long at 1:1 R:R', () => {
    expect(calculateTakeProfit(100, 95, 'long', 1)).toBe(105);
  });

  it('calculates TP for long at 1:2 R:R', () => {
    expect(calculateTakeProfit(100, 95, 'long', 2)).toBe(110);
  });

  it('calculates TP for long at 1:3 R:R', () => {
    expect(calculateTakeProfit(100, 95, 'long', 3)).toBe(115);
  });

  it('calculates TP for short at 1:1 R:R', () => {
    expect(calculateTakeProfit(100, 105, 'short', 1)).toBe(95);
  });

  it('calculates TP for short at 1:2 R:R', () => {
    expect(calculateTakeProfit(100, 105, 'short', 2)).toBe(90);
  });

  it('calculates TP for short at 1:3 R:R', () => {
    expect(calculateTakeProfit(100, 105, 'short', 3)).toBe(85);
  });

  it('returns entry price when risk is 0 (SL = entry)', () => {
    expect(calculateTakeProfit(100, 100, 'long', 2)).toBe(100);
  });
});

// ============================================================
// 3. calculatePnL
// ============================================================

describe('calculatePnL', () => {
  it('returns positive P&L for long winning trade', () => {
    expect(calculatePnL(100, 110, 'long')).toBe(10);
  });

  it('returns negative P&L for long losing trade', () => {
    expect(calculatePnL(100, 90, 'long')).toBe(-10);
  });

  it('returns positive P&L for short winning trade', () => {
    expect(calculatePnL(100, 90, 'short')).toBe(10);
  });

  it('returns negative P&L for short losing trade', () => {
    expect(calculatePnL(100, 110, 'short')).toBe(-10);
  });

  it('returns 0 for breakeven', () => {
    expect(calculatePnL(100, 100, 'long')).toBe(0);
    expect(calculatePnL(100, 100, 'short')).toBe(0);
  });
});

// ============================================================
// 4. weightedAveragePrice
// ============================================================

describe('weightedAveragePrice', () => {
  it('returns the price when there is a single leg', () => {
    const legs: TradeLeg[] = [
      { tradeId: 1, type: 'entry', time: 1000, price: 100, size: 1 },
    ];
    expect(weightedAveragePrice(legs)).toBe(100);
  });

  it('calculates weighted average for two legs of equal size', () => {
    const legs: TradeLeg[] = [
      { tradeId: 1, type: 'entry', time: 1000, price: 100, size: 0.5 },
      { tradeId: 1, type: 'reentry', time: 2000, price: 110, size: 0.5 },
    ];
    expect(weightedAveragePrice(legs)).toBe(105);
  });

  it('weighs larger legs more heavily', () => {
    const legs: TradeLeg[] = [
      { tradeId: 1, type: 'entry', time: 1000, price: 100, size: 0.75 },
      { tradeId: 1, type: 'reentry', time: 2000, price: 120, size: 0.25 },
    ];
    // (100 * 0.75 + 120 * 0.25) / (0.75 + 0.25) = (75 + 30) / 1 = 105
    expect(weightedAveragePrice(legs)).toBe(105);
  });

  it('returns 0 for an empty array', () => {
    expect(weightedAveragePrice([])).toBe(0);
  });

  it('returns 0 when total size is 0', () => {
    const legs: TradeLeg[] = [
      { tradeId: 1, type: 'entry', time: 1000, price: 100, size: 0 },
    ];
    expect(weightedAveragePrice(legs)).toBe(0);
  });
});

// ============================================================
// 5. calculateLegPnL
// ============================================================

describe('calculateLegPnL', () => {
  it('calculates partial exit P&L for long (win)', () => {
    // Exit half at 110, entry was 100 => (110 - 100) * 0.5 = 5
    expect(calculateLegPnL(100, 110, 0.5, 'long')).toBe(5);
  });

  it('calculates partial exit P&L for long (loss)', () => {
    // Exit half at 90, entry was 100 => (90 - 100) * 0.5 = -5
    expect(calculateLegPnL(100, 90, 0.5, 'long')).toBe(-5);
  });

  it('calculates partial exit P&L for short (win)', () => {
    // Exit half at 90, entry was 100 => (100 - 90) * 0.5 = 5
    expect(calculateLegPnL(100, 90, 0.5, 'short')).toBe(5);
  });

  it('calculates partial exit P&L for short (loss)', () => {
    // Exit half at 110, entry was 100 => (100 - 110) * 0.5 = -5
    expect(calculateLegPnL(100, 110, 0.5, 'short')).toBe(-5);
  });

  it('scales linearly with size', () => {
    expect(calculateLegPnL(100, 110, 1, 'long')).toBe(10);
    expect(calculateLegPnL(100, 110, 0.25, 'long')).toBe(2.5);
  });
});

// ============================================================
// 6. calculateLegRMultiple
// ============================================================

describe('calculateLegRMultiple', () => {
  it('returns 1 * size for a 1R winner (long)', () => {
    // Entry 100, SL 95, exit 105 => risk = 5, pnl/unit = 5, R = 1, scaled by size 1 => 1
    expect(calculateLegRMultiple(100, 105, 95, 1, 'long')).toBe(1);
  });

  it('returns -1 * size for a 1R loser (long)', () => {
    expect(calculateLegRMultiple(100, 95, 95, 1, 'long')).toBe(-1);
  });

  it('returns 2 * size for a 2R winner (short)', () => {
    // Entry 100, SL 105, exit 90 => risk = 5, pnl/unit = 10, R = 2 * 1 = 2
    expect(calculateLegRMultiple(100, 90, 105, 1, 'short')).toBe(2);
  });

  it('scales R-multiple by leg size', () => {
    // Entry 100, SL 95, exit 110 => risk = 5, pnl = 10, R = 2, scaled by 0.5 => 1
    expect(calculateLegRMultiple(100, 110, 95, 0.5, 'long')).toBe(1);
  });

  it('returns 0 when risk is 0', () => {
    expect(calculateLegRMultiple(100, 110, 100, 1, 'long')).toBe(0);
  });
});

// ============================================================
// 7. createPartialExit
// ============================================================

describe('createPartialExit', () => {
  it('creates a partial exit leg and reduces currentSize', () => {
    const trade = makeTrade({ entryPrice: 100, stopLoss: 95, initialSize: 1, currentSize: 1 });
    const { leg, tradeUpdates } = createPartialExit(trade, 107, 2000, 0.5);

    expect(leg.type).toBe('partial_exit');
    expect(leg.price).toBe(107);
    expect(leg.size).toBe(0.5);
    // P&L: (107 - 100) * 0.5 = 3.5
    expect(leg.pnl).toBe(3.5);
    // R-multiple: (7 / 5) * 0.5 = 0.7
    expect(leg.rMultiple).toBe(0.7);

    expect(tradeUpdates.currentSize).toBe(0.5);
    expect(tradeUpdates.status).toBeUndefined(); // Not closed yet
  });

  it('clamps exit size to currentSize', () => {
    const trade = makeTrade({ currentSize: 0.3 });
    const { leg } = createPartialExit(trade, 110, 2000, 0.5);
    expect(leg.size).toBe(0.3);
  });

  it('marks as final_exit and closed when exiting entire remaining position', () => {
    const trade = makeTrade({ entryPrice: 100, stopLoss: 95, initialSize: 1, currentSize: 1 });
    const { leg, tradeUpdates } = createPartialExit(trade, 110, 3000, 1);

    expect(leg.type).toBe('final_exit');
    expect(tradeUpdates.status).toBe('closed');
    expect(tradeUpdates.closeReason).toBe('manual');
    expect(tradeUpdates.exitPrice).toBe(110);
    expect(tradeUpdates.exitTime).toBe(3000);
    expect(tradeUpdates.duration).toBe(2000); // 3000 - 1000
    expect(tradeUpdates.currentSize).toBe(0);
  });

  it('closing the rest after a partial exit results in closed status', () => {
    // Step 1: partial exit of 0.5
    const trade = makeTrade({ entryPrice: 100, stopLoss: 95, initialSize: 1, currentSize: 1 });
    const { tradeUpdates: updates1 } = createPartialExit(trade, 107, 2000, 0.5);

    // Apply updates to trade
    const tradeAfterPartial = { ...trade, ...updates1 };

    // Step 2: close remaining 0.5
    const { leg: leg2, tradeUpdates: updates2 } = createPartialExit(tradeAfterPartial, 112, 3000, 0.5);

    expect(leg2.type).toBe('final_exit');
    expect(updates2.status).toBe('closed');
    expect(updates2.currentSize).toBe(0);
    expect(updates2.exitPrice).toBe(112);
    // realizedPnl should be sum of both legs:
    // Leg 1: (107 - 100) * 0.5 = 3.5
    // Leg 2: (112 - 100) * 0.5 = 6
    expect(updates2.realizedPnl).toBe(9.5);
  });
});

// ============================================================
// 8. createReentry
// ============================================================

describe('createReentry', () => {
  it('creates a reentry leg and increases currentSize', () => {
    const trade = makeTrade({ entryPrice: 100, stopLoss: 95, initialSize: 1, currentSize: 0.5 });
    const { leg, tradeUpdates } = createReentry(trade, 103, 2500, 0.5);

    expect(leg.type).toBe('reentry');
    expect(leg.price).toBe(103);
    expect(leg.size).toBe(0.5);
    expect(tradeUpdates.currentSize).toBe(1);
  });

  it('recalculates weighted entry price after reentry', () => {
    const trade = makeTrade({ entryPrice: 100, stopLoss: 95, initialSize: 1, currentSize: 0.5 });
    const { tradeUpdates } = createReentry(trade, 110, 2500, 0.5);

    // Weighted: (100 * 1 + 110 * 0.5) / (1 + 0.5) = 155 / 1.5 = 103.333...
    expect(tradeUpdates.weightedEntryPrice).toBeCloseTo(103.3333333, 5);
  });
});

// ============================================================
// 9. Full partial management flow
// ============================================================

describe('Full partial management flow', () => {
  it('handles entry -> partial exit -> re-entry -> final exit correctly', () => {
    // Entry at 100, SL 95, TP 110, long, size 1
    const trade = makeTrade({
      entryPrice: 100,
      stopLoss: 95,
      takeProfit: 110,
      initialSize: 1,
      currentSize: 1,
      direction: 'long',
    });

    // Step 1: Partial exit 0.5 at 107
    const { tradeUpdates: partialUpdates } = createPartialExit(trade, 107, 2000, 0.5);
    const afterPartial: Trade = { ...trade, ...partialUpdates };

    expect(afterPartial.currentSize).toBe(0.5);
    // Leg PnL: (107 - 100) * 0.5 = 3.5
    expect(afterPartial.realizedPnl).toBe(3.5);

    // Step 2: Re-enter 0.5 at 103
    const { tradeUpdates: reentryUpdates } = createReentry(afterPartial, 103, 3000, 0.5);
    const afterReentry: Trade = { ...afterPartial, ...reentryUpdates };

    expect(afterReentry.currentSize).toBe(1);
    // Weighted entry: original entry leg (size 1 at 100) + reentry leg (size 0.5 at 103)
    // = (100 * 1 + 103 * 0.5) / (1 + 0.5) = 151.5 / 1.5 = 101
    expect(afterReentry.weightedEntryPrice).toBe(101);

    // Step 3: Final exit at 112
    const { tradeUpdates: finalUpdates } = createPartialExit(afterReentry, 112, 4000, 1);
    const afterFinal: Trade = { ...afterReentry, ...finalUpdates };

    expect(afterFinal.status).toBe('closed');
    expect(afterFinal.currentSize).toBe(0);

    // Final leg P&L uses weighted entry of 101: (112 - 101) * 1 = 11
    // Total realized P&L = 3.5 (partial) + 11 (final) = 14.5
    expect(afterFinal.realizedPnl).toBe(14.5);
    expect(afterFinal.pnl).toBe(14.5);
    expect(afterFinal.exitPrice).toBe(112);
    expect(afterFinal.duration).toBe(3000); // 4000 - 1000
  });
});

// ============================================================
// 10. updateTradeExcursions
// ============================================================

describe('updateTradeExcursions', () => {
  it('tracks MFE and MAE for a long trade', () => {
    const trade = makeTrade({
      entryPrice: 100,
      stopLoss: 95,
      weightedEntryPrice: 100,
      currentSize: 1,
      direction: 'long',
    });

    const candle = makeCandle({ high: 108, low: 97, close: 105 });
    const result = updateTradeExcursions(trade, candle);

    // Favorable: 108 - 100 = 8
    expect(result.maxFavorableExcursion).toBe(8);
    // Adverse: 100 - 97 = 3
    expect(result.maxAdverseExcursion).toBe(3);
    // MaxRR: (8 / 5) * 1 = 1.6
    expect(result.maxRR).toBe(1.6);
    // Unrealized: (105 - 100) * 1 = 5
    expect(result.unrealizedPnl).toBe(5);
  });

  it('tracks MFE and MAE for a short trade', () => {
    const trade = makeTrade({
      entryPrice: 100,
      stopLoss: 105,
      weightedEntryPrice: 100,
      currentSize: 1,
      direction: 'short',
    });

    const candle = makeCandle({ high: 103, low: 92, close: 96 });
    const result = updateTradeExcursions(trade, candle);

    // Favorable: 100 - 92 = 8
    expect(result.maxFavorableExcursion).toBe(8);
    // Adverse: 103 - 100 = 3
    expect(result.maxAdverseExcursion).toBe(3);
    // MaxRR: (8 / 5) * 1 = 1.6
    expect(result.maxRR).toBe(1.6);
    // Unrealized: (100 - 96) * 1 = 4
    expect(result.unrealizedPnl).toBe(4);
  });

  it('preserves the maximum values across multiple candles', () => {
    const trade = makeTrade({
      entryPrice: 100,
      stopLoss: 95,
      weightedEntryPrice: 100,
      currentSize: 1,
      direction: 'long',
      maxFavorableExcursion: 10,
      maxAdverseExcursion: 4,
      maxRR: 2,
    });

    // This candle is less extreme than previous maximums
    const candle = makeCandle({ high: 103, low: 98, close: 101 });
    const result = updateTradeExcursions(trade, candle);

    // Should preserve the old maximums
    expect(result.maxFavorableExcursion).toBe(10);
    expect(result.maxAdverseExcursion).toBe(4);
    expect(result.maxRR).toBe(2);
  });

  it('returns empty object when risk is 0', () => {
    const trade = makeTrade({
      entryPrice: 100,
      stopLoss: 100, // zero risk
      weightedEntryPrice: 100,
      currentSize: 1,
      direction: 'long',
    });

    const candle = makeCandle({ high: 110, low: 90, close: 105 });
    const result = updateTradeExcursions(trade, candle);
    expect(result).toEqual({});
  });

  it('scales maxRR by current position size', () => {
    const trade = makeTrade({
      entryPrice: 100,
      stopLoss: 95,
      weightedEntryPrice: 100,
      currentSize: 0.5, // Half position
      direction: 'long',
    });

    const candle = makeCandle({ high: 110, low: 98, close: 105 });
    const result = updateTradeExcursions(trade, candle);

    // MFE = 110 - 100 = 10
    expect(result.maxFavorableExcursion).toBe(10);
    // MaxRR = (10 / 5) * 0.5 = 1
    expect(result.maxRR).toBe(1);
    // Unrealized = (105 - 100) * 0.5 = 2.5
    expect(result.unrealizedPnl).toBe(2.5);
  });
});

// ============================================================
// 11. checkTradeHit
// ============================================================

describe('checkTradeHit', () => {
  it('detects SL hit for long trade', () => {
    const trade = makeTrade({ direction: 'long', stopLoss: 95, takeProfit: 110 });
    const candle = makeCandle({ low: 94 });
    expect(checkTradeHit(trade, candle)).toBe('stop_loss');
  });

  it('detects SL hit for short trade', () => {
    const trade = makeTrade({ direction: 'short', stopLoss: 105, takeProfit: 90 });
    const candle = makeCandle({ high: 106 });
    expect(checkTradeHit(trade, candle)).toBe('stop_loss');
  });

  it('detects TP hit for long trade', () => {
    const trade = makeTrade({ direction: 'long', stopLoss: 95, takeProfit: 110 });
    const candle = makeCandle({ low: 96, high: 111 });
    expect(checkTradeHit(trade, candle)).toBe('take_profit');
  });

  it('detects TP hit for short trade', () => {
    const trade = makeTrade({ direction: 'short', stopLoss: 105, takeProfit: 90 });
    const candle = makeCandle({ high: 104, low: 89 });
    expect(checkTradeHit(trade, candle)).toBe('take_profit');
  });

  it('returns null when neither SL nor TP is hit', () => {
    const trade = makeTrade({ direction: 'long', stopLoss: 95, takeProfit: 110 });
    const candle = makeCandle({ low: 96, high: 109 });
    expect(checkTradeHit(trade, candle)).toBeNull();
  });

  it('returns null when currentSize is 0', () => {
    const trade = makeTrade({ direction: 'long', stopLoss: 95, takeProfit: 110, currentSize: 0 });
    const candle = makeCandle({ low: 90 }); // Would normally hit SL
    expect(checkTradeHit(trade, candle)).toBeNull();
  });

  it('prioritizes SL over TP when both are breached in same candle (long)', () => {
    // A wide candle that hits both SL and TP — SL is checked first
    const trade = makeTrade({ direction: 'long', stopLoss: 95, takeProfit: 110 });
    const candle = makeCandle({ low: 90, high: 115 });
    expect(checkTradeHit(trade, candle)).toBe('stop_loss');
  });

  it('prioritizes SL over TP when both are breached in same candle (short)', () => {
    const trade = makeTrade({ direction: 'short', stopLoss: 105, takeProfit: 90 });
    const candle = makeCandle({ high: 110, low: 85 });
    expect(checkTradeHit(trade, candle)).toBe('stop_loss');
  });

  it('detects exact SL touch for long (low === stopLoss)', () => {
    const trade = makeTrade({ direction: 'long', stopLoss: 95, takeProfit: 110 });
    const candle = makeCandle({ low: 95, high: 102 });
    expect(checkTradeHit(trade, candle)).toBe('stop_loss');
  });

  it('detects exact TP touch for long (high === takeProfit)', () => {
    const trade = makeTrade({ direction: 'long', stopLoss: 95, takeProfit: 110 });
    const candle = makeCandle({ low: 96, high: 110 });
    expect(checkTradeHit(trade, candle)).toBe('take_profit');
  });

  it('returns null when trade has no takeProfit and TP is not hit', () => {
    const trade = makeTrade({ direction: 'long', stopLoss: 95 });
    // No takeProfit set
    const candle = makeCandle({ low: 96, high: 200 });
    expect(checkTradeHit(trade, candle)).toBeNull();
  });
});

// ============================================================
// 12. closeTrade
// ============================================================

describe('closeTrade', () => {
  it('closes a full position', () => {
    const trade = makeTrade({ entryPrice: 100, stopLoss: 95, initialSize: 1, currentSize: 1 });
    const updates = closeTrade(trade, 95, 5000, 'stop_loss');

    expect(updates.status).toBe('closed');
    expect(updates.closeReason).toBe('stop_loss');
    expect(updates.exitPrice).toBe(95);
    expect(updates.exitTime).toBe(5000);
    expect(updates.duration).toBe(4000); // 5000 - 1000
    expect(updates.currentSize).toBe(0);
    // P&L: (95 - 100) * 1 = -5
    expect(updates.realizedPnl).toBe(-5);
  });

  it('closes a partially exited position', () => {
    // First do a partial exit
    const trade = makeTrade({ entryPrice: 100, stopLoss: 95, initialSize: 1, currentSize: 1 });
    const { tradeUpdates: partialUpdates } = createPartialExit(trade, 107, 2000, 0.5);
    const afterPartial: Trade = { ...trade, ...partialUpdates };

    // Now close the rest via SL
    const closeUpdates = closeTrade(afterPartial, 95, 5000, 'stop_loss');

    expect(closeUpdates.status).toBe('closed');
    expect(closeUpdates.closeReason).toBe('stop_loss');
    expect(closeUpdates.currentSize).toBe(0);
    // Realized: partial = (107 - 100) * 0.5 = 3.5, final = (95 - 100) * 0.5 = -2.5
    // Total = 3.5 + (-2.5) = 1
    expect(closeUpdates.realizedPnl).toBe(1);
  });

  it('sets close reason to take_profit', () => {
    const trade = makeTrade({ entryPrice: 100, stopLoss: 95, takeProfit: 110, initialSize: 1, currentSize: 1 });
    const updates = closeTrade(trade, 110, 5000, 'take_profit');

    expect(updates.closeReason).toBe('take_profit');
    // P&L: (110 - 100) * 1 = 10
    expect(updates.realizedPnl).toBe(10);
  });
});

// ============================================================
// 13. recalculateTradeTotals
// ============================================================

describe('recalculateTradeTotals', () => {
  it('computes totals from exit legs', () => {
    const legs: TradeLeg[] = [
      { tradeId: 1, type: 'entry', time: 1000, price: 100, size: 1 },
      { tradeId: 1, type: 'partial_exit', time: 2000, price: 107, size: 0.5, pnl: 3.5, rMultiple: 0.7 },
      { tradeId: 1, type: 'final_exit', time: 3000, price: 112, size: 0.5, pnl: 6, rMultiple: 1.2 },
    ];
    const trade = makeTrade({
      entryPrice: 100,
      stopLoss: 95,
      initialSize: 1,
      currentSize: 0,
      direction: 'long',
      legs,
    });

    const totals = recalculateTradeTotals(trade);

    expect(totals.realizedPnl).toBe(9.5);
    expect(totals.pnl).toBe(9.5);
    expect(totals.rMultiple).toBe(1.9); // 0.7 + 1.2
    expect(totals.weightedEntryPrice).toBe(100);
    // Weighted exit: (107 * 0.5 + 112 * 0.5) / 1 = 109.5
    expect(totals.weightedExitPrice).toBe(109.5);
    // riskReward: |9.5 / (5 * 1)| = 1.9
    expect(totals.riskReward).toBe(1.9);
    // pnlPercent: (9.5 / (100 * 1)) * 100 = 9.5
    expect(totals.pnlPercent).toBe(9.5);
  });

  it('returns undefined weightedExitPrice when no exit legs exist', () => {
    const trade = makeTrade({ entryPrice: 100, stopLoss: 95, initialSize: 1, currentSize: 1 });
    const totals = recalculateTradeTotals(trade);

    expect(totals.weightedExitPrice).toBeUndefined();
    expect(totals.realizedPnl).toBe(0);
  });
});

// ============================================================
// 14. calculatePlaybookStats
// ============================================================

describe('calculatePlaybookStats', () => {
  it('returns zero stats for an empty trade array', () => {
    const stats = calculatePlaybookStats('pb', 'Test Playbook', []);
    expect(stats.totalTrades).toBe(0);
    expect(stats.winRate).toBe(0);
    expect(stats.profitFactor).toBe(0);
    expect(stats.expectancy).toBe(0);
  });

  it('returns zero stats when no trades are closed', () => {
    const openTrade = makeTrade({ status: 'active', pnl: 10 });
    const stats = calculatePlaybookStats('pb', 'Test', [openTrade]);
    expect(stats.totalTrades).toBe(0);
  });

  it('calculates stats for a mix of wins and losses', () => {
    const trades: Trade[] = [
      makeTrade({ status: 'closed', pnl: 10, rMultiple: 2, riskReward: 2, duration: 1000, maxRR: 2.5 }),
      makeTrade({ status: 'closed', pnl: 5, rMultiple: 1, riskReward: 1, duration: 500, maxRR: 1.5 }),
      makeTrade({ status: 'closed', pnl: -3, rMultiple: -0.6, riskReward: 0.6, duration: 300, maxRR: 0.5 }),
      makeTrade({ status: 'closed', pnl: -7, rMultiple: -1.4, riskReward: 1.4, duration: 800, maxRR: 0.2 }),
    ];

    const stats = calculatePlaybookStats('pb', 'Breakout', trades);

    expect(stats.playbookUid).toBe('pb');
    expect(stats.playbookName).toBe('Breakout');
    expect(stats.totalTrades).toBe(4);
    expect(stats.wins).toBe(2);
    expect(stats.losses).toBe(2);
    expect(stats.breakeven).toBe(0);

    // Win rate: 2/4 = 50%
    expect(stats.winRate).toBe(50);

    // Avg win: (10 + 5) / 2 = 7.5
    expect(stats.avgWin).toBe(7.5);

    // Avg loss: |(-3) + (-7)| / 2 = 5
    expect(stats.avgLoss).toBe(5);

    // Profit factor: 15 / 10 = 1.5
    expect(stats.profitFactor).toBe(1.5);

    // Total P&L: 10 + 5 - 3 - 7 = 5
    expect(stats.totalPnl).toBe(5);

    // Expectancy (avg R-multiple): (2 + 1 - 0.6 - 1.4) / 4 = 1 / 4 = 0.25
    expect(stats.expectancy).toBe(0.25);

    // Avg RR: (2 + 1 + 0.6 + 1.4) / 4 = 5 / 4 = 1.25
    expect(stats.avgRR).toBe(1.25);

    // Max RR across all trades: 2.5
    expect(stats.maxRR).toBe(2.5);

    // Avg Max RR: (2.5 + 1.5 + 0.5 + 0.2) / 4 = 4.7 / 4 = 1.175
    expect(stats.avgMaxRR).toBe(1.175);

    // Avg duration: (1000 + 500 + 300 + 800) / 4 = 650
    expect(stats.avgDuration).toBe(650);

    // Largest win: 10
    expect(stats.largestWin).toBe(10);

    // Largest loss: -7
    expect(stats.largestLoss).toBe(-7);
  });

  it('calculates consecutive wins and losses', () => {
    const trades: Trade[] = [
      makeTrade({ status: 'closed', pnl: 5 }),
      makeTrade({ status: 'closed', pnl: 3 }),
      makeTrade({ status: 'closed', pnl: 7 }),
      makeTrade({ status: 'closed', pnl: -2 }),
      makeTrade({ status: 'closed', pnl: -1 }),
      makeTrade({ status: 'closed', pnl: 4 }),
    ];

    const stats = calculatePlaybookStats('pb', 'Test', trades);
    expect(stats.consecutiveWins).toBe(3);
    expect(stats.consecutiveLosses).toBe(2);
  });

  it('returns Infinity profit factor when there are only wins', () => {
    const trades: Trade[] = [
      makeTrade({ status: 'closed', pnl: 10 }),
      makeTrade({ status: 'closed', pnl: 5 }),
    ];

    const stats = calculatePlaybookStats('pb', 'Test', trades);
    expect(stats.profitFactor).toBe(Infinity);
  });

  it('returns 0 profit factor when there are only losses', () => {
    const trades: Trade[] = [
      makeTrade({ status: 'closed', pnl: -10 }),
      makeTrade({ status: 'closed', pnl: -5 }),
    ];

    const stats = calculatePlaybookStats('pb', 'Test', trades);
    expect(stats.profitFactor).toBe(0);
  });

  it('handles breakeven trades correctly', () => {
    const trades: Trade[] = [
      makeTrade({ status: 'closed', pnl: 0 }),
      makeTrade({ status: 'closed', pnl: 10 }),
      makeTrade({ status: 'closed', pnl: -5 }),
    ];

    const stats = calculatePlaybookStats('pb', 'Test', trades);
    expect(stats.breakeven).toBe(1);
    expect(stats.wins).toBe(1);
    expect(stats.losses).toBe(1);
    expect(stats.totalTrades).toBe(3);
  });

  it('breakeven trades reset consecutive streaks', () => {
    const trades: Trade[] = [
      makeTrade({ status: 'closed', pnl: 5 }),
      makeTrade({ status: 'closed', pnl: 3 }),
      makeTrade({ status: 'closed', pnl: 0 }),  // breakeven resets streak
      makeTrade({ status: 'closed', pnl: 7 }),
    ];

    const stats = calculatePlaybookStats('pb', 'Test', trades);
    expect(stats.consecutiveWins).toBe(2); // first two, not four
  });
});

import { useStore } from './useStore';
import { db } from '../db/database';
import type { Candle, BacktestState, TradePlacement } from '../types';

// ---------------------------------------------------------------------------
// Helper data
// ---------------------------------------------------------------------------

/** Two trading days of 5-minute candles (3 candles each for simplicity).
 *  Day 1: 2025-01-06  Day 2: 2025-01-07
 *  All timestamps are UTC seconds.
 */
const DAY1 = '2025-01-06';
const DAY2 = '2025-01-07';

const day1Start = Date.UTC(2025, 0, 6, 10, 0, 0) / 1000; // 10:00 UTC
const day2Start = Date.UTC(2025, 0, 7, 10, 0, 0) / 1000;

function makeCandle(base: number, offset: number, o: number, h: number, l: number, c: number): Candle {
  return { time: base + offset * 300, open: o, high: h, low: l, close: c };
}

const day1Candles: Candle[] = [
  makeCandle(day1Start, 0, 100, 105, 98, 103),
  makeCandle(day1Start, 1, 103, 108, 101, 106),
  makeCandle(day1Start, 2, 106, 110, 104, 109),
];

const day2Candles: Candle[] = [
  makeCandle(day2Start, 0, 200, 205, 198, 203),
  makeCandle(day2Start, 1, 203, 210, 200, 208),
  makeCandle(day2Start, 2, 208, 215, 205, 212),
];

const allCandles: Candle[] = [...day1Candles, ...day2Candles];

// ---------------------------------------------------------------------------
// Initial state snapshot used for reset between tests
// ---------------------------------------------------------------------------
const initialBacktest: BacktestState = {
  isActive: false,
  currentDate: '',
  availableDates: [],
  currentDateIndex: -1,
  revealedCount: 0,
  totalCandlesForDay: 0,
  speed: 1,
  isAutoPlaying: false,
  autoPlayInterval: 500,
};

const initialPlacement: TradePlacement = {
  step: 'idle',
  direction: 'long',
};

function resetStore() {
  useStore.setState({
    candles: [],
    symbol: '',
    dataLoaded: false,
    backtest: { ...initialBacktest },
    dayCandles: [],
    visibleCandles: [],
    previousDaysCandles: [],
    previousDayCount: 1,
    activeTrade: null,
    placement: { ...initialPlacement },
    trades: [],
    currentDayTrades: [],
    playbooks: [],
    playbookStats: [],
    defaultRR: 2,
    showTradePanel: false,
    showPlaybook: false,
    showTradeList: false,
    skipInterval: 1,
    // Closing a trade renders off-screen charts, which jsdom has no canvas for.
    autoScreenshotOnClose: false,
  });
}

/** Load both test days and replay from DAY1 (startBacktest itself opens on the latest day). */
async function startOnDay1() {
  useStore.getState().loadData(allCandles, 'TEST');
  await useStore.getState().startBacktest();
  await useStore.getState().goToDate(DAY1);
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeEach(async () => {
  // Store actions mirror to the Node server; tests must never reach a real one.
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no server in tests')));
  resetStore();
  // Clear IndexedDB tables between tests
  await db.trades.clear();
  await db.playbooks.clear();
});

// ===========================================================================
// 1. loadData
// ===========================================================================

describe('loadData', () => {
  it('sets candles, symbol, dataLoaded and extracts trading dates', () => {
    const { loadData } = useStore.getState();
    loadData(allCandles, 'TEST');

    const state = useStore.getState();
    expect(state.candles).toEqual(allCandles);
    expect(state.symbol).toBe('TEST');
    expect(state.dataLoaded).toBe(true);
    expect(state.backtest.availableDates).toEqual([DAY1, DAY2]);
  });

  it('handles empty candle array gracefully', () => {
    const { loadData } = useStore.getState();
    loadData([], 'EMPTY');

    const state = useStore.getState();
    expect(state.candles).toEqual([]);
    expect(state.dataLoaded).toBe(true);
    expect(state.backtest.availableDates).toEqual([]);
  });
});

// ===========================================================================
// 2. startBacktest / stopBacktest
// ===========================================================================

describe('startBacktest / stopBacktest', () => {
  beforeEach(() => {
    useStore.getState().loadData(allCandles, 'TEST');
  });

  it('starts backtest on the most recent available date', async () => {
    await useStore.getState().startBacktest();
    const state = useStore.getState();

    expect(state.backtest.isActive).toBe(true);
    expect(state.backtest.currentDate).toBe(DAY2);
    expect(state.backtest.currentDateIndex).toBe(1);
    expect(state.backtest.revealedCount).toBe(0);
    expect(state.backtest.totalCandlesForDay).toBe(day2Candles.length);
    expect(state.dayCandles).toEqual(day2Candles);
    expect(state.visibleCandles).toEqual([]);
  });

  it('does nothing when no dates available', async () => {
    useStore.getState().loadData([], 'EMPTY');
    await useStore.getState().startBacktest();

    expect(useStore.getState().backtest.isActive).toBe(false);
  });

  it('stopBacktest resets state but keeps available dates', async () => {
    await useStore.getState().startBacktest();
    useStore.getState().stopBacktest();

    const state = useStore.getState();
    expect(state.backtest.isActive).toBe(false);
    expect(state.backtest.currentDate).toBe('');
    expect(state.backtest.availableDates).toEqual([DAY1, DAY2]);
    expect(state.dayCandles).toEqual([]);
    expect(state.visibleCandles).toEqual([]);
    expect(state.activeTrade).toBeNull();
  });
});

// ===========================================================================
// 3. goToDate
// ===========================================================================

describe('goToDate', () => {
  beforeEach(async () => {
    await startOnDay1();
  });

  it('navigates to a specific date and sets dayCandles', async () => {
    await useStore.getState().goToDate(DAY2);
    const state = useStore.getState();

    expect(state.backtest.currentDate).toBe(DAY2);
    expect(state.backtest.currentDateIndex).toBe(1);
    expect(state.dayCandles).toEqual(day2Candles);
    expect(state.visibleCandles).toEqual([]);
    expect(state.backtest.revealedCount).toBe(0);
  });

  it('snaps a non-trading date to the nearest trading date', async () => {
    await useStore.getState().goToDate(DAY2);
    await useStore.getState().goToDate('1999-01-01');
    const state = useStore.getState();

    expect(state.backtest.currentDate).toBe(DAY1);
    expect(state.backtest.currentDateIndex).toBe(0);
  });

  it('resets activeTrade and placement when navigating', async () => {
    // Simulate some placement state
    useStore.setState({
      placement: { step: 'entry', direction: 'long', entryPrice: 100 },
    });

    await useStore.getState().goToDate(DAY2);
    const state = useStore.getState();

    expect(state.activeTrade).toBeNull();
    expect(state.placement.step).toBe('idle');
  });
});

// ===========================================================================
// 4. nextDay / prevDay
// ===========================================================================

describe('nextDay / prevDay', () => {
  beforeEach(async () => {
    await startOnDay1();
  });

  it('nextDay moves to the next date', async () => {
    await useStore.getState().nextDay();
    expect(useStore.getState().backtest.currentDate).toBe(DAY2);
  });

  it('nextDay does nothing when already on the last date', async () => {
    await useStore.getState().goToDate(DAY2);
    await useStore.getState().nextDay();
    expect(useStore.getState().backtest.currentDate).toBe(DAY2);
  });

  it('prevDay does nothing when on the first date', async () => {
    await useStore.getState().prevDay();
    expect(useStore.getState().backtest.currentDate).toBe(DAY1);
  });

  it('prevDay moves to the previous date', async () => {
    await useStore.getState().goToDate(DAY2);
    await useStore.getState().prevDay();
    expect(useStore.getState().backtest.currentDate).toBe(DAY1);
  });
});

// ===========================================================================
// 5. revealNext
// ===========================================================================

describe('revealNext', () => {
  beforeEach(async () => {
    await startOnDay1();
  });

  it('reveals one candle at a time when speed=1', async () => {
    await useStore.getState().revealNext();
    let state = useStore.getState();
    expect(state.backtest.revealedCount).toBe(1);
    expect(state.visibleCandles).toEqual([day1Candles[0]]);

    await useStore.getState().revealNext();
    state = useStore.getState();
    expect(state.backtest.revealedCount).toBe(2);
    expect(state.visibleCandles).toEqual([day1Candles[0], day1Candles[1]]);
  });

  it('reveals up to the close of the chosen skip interval', async () => {
    useStore.getState().setSkipInterval(10); // 10:00-10:10 holds two 5-minute candles
    await useStore.getState().revealNext();

    const state = useStore.getState();
    expect(state.backtest.revealedCount).toBe(2);
    expect(state.visibleCandles).toHaveLength(2);
  });

  it('clamps revealedCount to total candles for the day', async () => {
    useStore.getState().setSkipInterval(240);
    await useStore.getState().revealNext();

    const state = useStore.getState();
    expect(state.backtest.revealedCount).toBe(day1Candles.length);
    expect(state.visibleCandles).toHaveLength(day1Candles.length);
  });

  it('does nothing when backtest is not active', async () => {
    useStore.getState().stopBacktest();
    await useStore.getState().revealNext();

    expect(useStore.getState().backtest.revealedCount).toBe(0);
    expect(useStore.getState().visibleCandles).toEqual([]);
  });
});

// ===========================================================================
// 6. revealAll
// ===========================================================================

describe('revealAll', () => {
  beforeEach(async () => {
    await startOnDay1();
  });

  it('reveals all candles at once', async () => {
    await useStore.getState().revealAll();
    const state = useStore.getState();

    expect(state.backtest.revealedCount).toBe(day1Candles.length);
    expect(state.visibleCandles).toEqual(day1Candles);
  });

  it('stops autoplay when revealing all', async () => {
    useStore.setState({
      backtest: { ...useStore.getState().backtest, isAutoPlaying: true },
    });

    await useStore.getState().revealAll();
    expect(useStore.getState().backtest.isAutoPlaying).toBe(false);
  });

  it('does nothing when backtest is not active', async () => {
    useStore.getState().stopBacktest();
    await useStore.getState().revealAll();

    expect(useStore.getState().visibleCandles).toEqual([]);
  });
});

// ===========================================================================
// 7. setSpeed
// ===========================================================================

describe('setSpeed', () => {
  it('updates the speed setting', () => {
    useStore.getState().loadData(allCandles, 'TEST');
    useStore.getState().setSpeed(5);
    expect(useStore.getState().backtest.speed).toBe(5);

    useStore.getState().setSpeed(15);
    expect(useStore.getState().backtest.speed).toBe(15);
  });
});

// ===========================================================================
// 8. Trade placement flow
// ===========================================================================

describe('Trade placement flow', () => {
  beforeEach(async () => {
    await startOnDay1();
    // Reveal some candles so there's context
    await useStore.getState().revealNext();
    await useStore.getState().revealNext();
  });

  it('full flow: startPlacement -> entry -> SL -> TP -> confirm', async () => {
    const entryPrice = 100;
    const stopLoss = 95;
    const entryTime = day1Start;

    // 1. Start
    useStore.getState().startPlacement('long');
    expect(useStore.getState().placement.step).toBe('entry');
    expect(useStore.getState().placement.direction).toBe('long');
    expect(useStore.getState().showTradePanel).toBe(true);

    // 2. Entry
    useStore.getState().setPlacementEntry(entryPrice, entryTime);
    expect(useStore.getState().placement.step).toBe('stopLoss');
    expect(useStore.getState().placement.entryPrice).toBe(entryPrice);
    expect(useStore.getState().placement.entryTime).toBe(entryTime);

    // 3. Stop loss — TP is auto-calculated using defaultRR (2)
    useStore.getState().setPlacementStopLoss(stopLoss);
    const afterSL = useStore.getState().placement;
    expect(afterSL.step).toBe('confirm'); // TP is only a suggestion, so there is no separate step
    expect(afterSL.stopLoss).toBe(stopLoss);
    // TP should be entry + risk * RR = 100 + 5 * 2 = 110
    expect(afterSL.takeProfit).toBe(110);

    // 4. Take profit (override)
    useStore.getState().setPlacementTakeProfit(112);
    expect(useStore.getState().placement.step).toBe('confirm');
    expect(useStore.getState().placement.takeProfit).toBe(112);

    // 5. Confirm
    await useStore.getState().confirmPlacement('Test trade');

    const state = useStore.getState();
    expect(state.placement.step).toBe('idle');
    expect(state.activeTrade).not.toBeNull();
    expect(state.activeTrade!.entryPrice).toBe(entryPrice);
    expect(state.activeTrade!.stopLoss).toBe(stopLoss);
    expect(state.activeTrade!.takeProfit).toBe(112);
    expect(state.activeTrade!.direction).toBe('long');
    // Price is 106, so buying at 100 is a limit order: pending, with no entry leg until filled
    expect(state.activeTrade!.status).toBe('pending');
    expect(state.activeTrade!.legs).toHaveLength(0);
    expect(state.activeTrade!.comment).toBe('Test trade');
    expect(state.activeTrade!.id).toBeDefined();

    // Verify persisted to DB
    const dbTrades = await db.trades.toArray();
    expect(dbTrades).toHaveLength(1);
    expect(dbTrades[0].entryPrice).toBe(entryPrice);
  });

  it('fills a pending limit order when a later candle trades through the entry', async () => {
    await useStore.getState().goToDate(DAY1);
    await useStore.getState().revealNext(); // close 103

    useStore.getState().startPlacement('long');
    useStore.getState().setPlacementEntry(102, day1Start);
    useStore.getState().setPlacementStopLoss(95);
    useStore.getState().setPlacementTakeProfit(120);
    await useStore.getState().confirmPlacement('Limit');
    expect(useStore.getState().activeTrade!.status).toBe('pending');

    await useStore.getState().revealNext(); // range 101-108 includes 102

    const trade = useStore.getState().activeTrade!;
    expect(trade.status).toBe('active');
    expect(trade.entryTime).toBe(day1Candles[1].time);
    expect(trade.legs).toHaveLength(1);
    expect(trade.legs[0]).toMatchObject({ type: 'entry', price: 102 });
  });

  it('short trade placement calculates TP correctly', async () => {
    useStore.getState().startPlacement('short');
    useStore.getState().setPlacementEntry(200, day1Start);
    useStore.getState().setPlacementStopLoss(210); // SL above entry for short

    const afterSL = useStore.getState().placement;
    // risk = 210 - 200 = 10, TP = 200 - 10*2 = 180
    expect(afterSL.takeProfit).toBe(180);
  });

  it('confirmPlacement does nothing without entry/SL', async () => {
    await useStore.getState().confirmPlacement('No trade');
    expect(useStore.getState().activeTrade).toBeNull();
  });

  it('confirmPlacement associates playbook when provided', async () => {
    // Add a playbook first
    await useStore.getState().addPlaybook('Breakout', 'Breakout strategy');
    const playbooks = useStore.getState().playbooks;
    const pbId = playbooks[0].id!;

    useStore.getState().startPlacement('long');
    useStore.getState().setPlacementEntry(100, day1Start);
    useStore.getState().setPlacementStopLoss(95);
    useStore.getState().setPlacementTakeProfit(110);
    await useStore.getState().confirmPlacement('With playbook', pbId);

    const trade = useStore.getState().activeTrade!;
    expect(trade.playbookId).toBe(pbId);
    expect(trade.playbookName).toBe('Breakout');
  });
});

// ===========================================================================
// 9. cancelPlacement
// ===========================================================================

describe('cancelPlacement', () => {
  it('resets placement state to idle', () => {
    useStore.getState().startPlacement('long');
    useStore.getState().setPlacementEntry(100, day1Start);

    useStore.getState().cancelPlacement();

    const placement = useStore.getState().placement;
    expect(placement.step).toBe('idle');
    expect(placement.entryPrice).toBeUndefined();
    expect(placement.stopLoss).toBeUndefined();
    expect(placement.takeProfit).toBeUndefined();
  });
});

// ===========================================================================
// Helper: place a trade and return its id
// ===========================================================================

async function placeTestTrade(opts?: {
  entry?: number;
  sl?: number;
  tp?: number;
  direction?: 'long' | 'short';
  size?: number;
}) {
  const entry = opts?.entry ?? 100;
  const sl = opts?.sl ?? 95;
  const tp = opts?.tp ?? 110;
  const direction = opts?.direction ?? 'long';
  const size = opts?.size ?? 1.0;

  // No candle is revealed, so there is no market price to compare with and the order fills at once.
  await startOnDay1();

  useStore.getState().startPlacement(direction);
  useStore.getState().setPlacementEntry(entry, day1Start);
  useStore.getState().setPlacementStopLoss(sl);
  useStore.getState().setPlacementTakeProfit(tp);
  await useStore.getState().confirmPlacement('test', undefined, size);

  return useStore.getState().activeTrade!.id!;
}

// ===========================================================================
// 10. partialExitTrade
// ===========================================================================

describe('partialExitTrade', () => {
  it('partial exit reduces currentSize and adds a leg', async () => {
    await placeTestTrade();
    const trade = useStore.getState().activeTrade!;
    expect(trade.currentSize).toBe(1.0);

    await useStore.getState().partialExitTrade(108, day1Start + 600, 0.5, 'Half out');

    const updated = useStore.getState().activeTrade!;
    expect(updated.currentSize).toBe(0.5);
    expect(updated.legs).toHaveLength(2);
    expect(updated.legs[1].type).toBe('partial_exit');
    expect(updated.legs[1].size).toBe(0.5);
    expect(updated.legs[1].comment).toBe('Half out');
    expect(updated.status).toBe('active');
  });

  it('exiting the full remaining size closes the trade', async () => {
    await placeTestTrade();

    await useStore.getState().partialExitTrade(108, day1Start + 600, 1.0);

    expect(useStore.getState().activeTrade).toBeNull();

    // Verify it's in currentDayTrades as closed
    const dayTrades = useStore.getState().currentDayTrades;
    const closed = dayTrades.find(t => t.status === 'closed');
    expect(closed).toBeDefined();
    expect(closed!.legs).toHaveLength(2);
    expect(closed!.legs[1].type).toBe('final_exit');
  });

  it('does nothing without an active trade', async () => {
    await placeTestTrade();
    // Close it first
    await useStore.getState().manualCloseTrade(108, day1Start + 600);
    expect(useStore.getState().activeTrade).toBeNull();

    // Attempting partial exit should be a no-op
    await useStore.getState().partialExitTrade(110, day1Start + 900, 0.5);
    expect(useStore.getState().activeTrade).toBeNull();
  });
});

// ===========================================================================
// 11. reenterTrade
// ===========================================================================

describe('reenterTrade', () => {
  it('re-entry increases currentSize and adds a reentry leg', async () => {
    await placeTestTrade();

    // Partially exit first
    await useStore.getState().partialExitTrade(108, day1Start + 600, 0.5);
    expect(useStore.getState().activeTrade!.currentSize).toBe(0.5);

    // Re-enter
    await useStore.getState().reenterTrade(105, day1Start + 900, 0.3, 'Re-add');

    const updated = useStore.getState().activeTrade!;
    expect(updated.currentSize).toBeCloseTo(0.8);
    expect(updated.legs).toHaveLength(3);
    expect(updated.legs[2].type).toBe('reentry');
    expect(updated.legs[2].size).toBe(0.3);
    expect(updated.legs[2].comment).toBe('Re-add');
  });

  it('updates weighted entry price after re-entry', async () => {
    await placeTestTrade({ entry: 100, sl: 95 });

    // Partial exit
    await useStore.getState().partialExitTrade(108, day1Start + 600, 0.5);

    // Re-enter at different price
    await useStore.getState().reenterTrade(105, day1Start + 900, 0.5);

    const updated = useStore.getState().activeTrade!;
    // Weighted entry: (100*1.0 + 105*0.5) / (1.0 + 0.5) = 152.5 / 1.5 = ~101.67
    expect(updated.weightedEntryPrice).toBeCloseTo(101.667, 2);
  });

  it('does nothing without an active trade', async () => {
    await useStore.getState().reenterTrade(105, day1Start + 900, 0.5);
    expect(useStore.getState().activeTrade).toBeNull();
  });
});

// ===========================================================================
// 12. manualCloseTrade
// ===========================================================================

describe('manualCloseTrade', () => {
  it('closes trade completely and clears activeTrade', async () => {
    await placeTestTrade();
    expect(useStore.getState().activeTrade).not.toBeNull();

    await useStore.getState().manualCloseTrade(108, day1Start + 900);

    expect(useStore.getState().activeTrade).toBeNull();

    // Verify the trade is updated in currentDayTrades
    const dayTrades = useStore.getState().currentDayTrades;
    expect(dayTrades).toHaveLength(1);
    expect(dayTrades[0].status).toBe('closed');
    expect(dayTrades[0].closeReason).toBe('manual');
    expect(dayTrades[0].exitPrice).toBe(108);

    // Verify persisted
    const dbTrades = await db.trades.toArray();
    expect(dbTrades[0].status).toBe('closed');
  });

  it('does nothing without an active trade', async () => {
    await useStore.getState().manualCloseTrade(108, day1Start + 900);
    expect(useStore.getState().activeTrade).toBeNull();
  });
});

// ===========================================================================
// 13. Playbook CRUD
// ===========================================================================

describe('Playbook CRUD', () => {
  it('addPlaybook creates a new playbook', async () => {
    await useStore.getState().addPlaybook('Reversal', 'Mean reversion', 'Wait for divergence');

    const playbooks = useStore.getState().playbooks;
    expect(playbooks).toHaveLength(1);
    expect(playbooks[0].name).toBe('Reversal');
    expect(playbooks[0].description).toBe('Mean reversion');
    expect(playbooks[0].rules).toBe('Wait for divergence');
    expect(playbooks[0].id).toBeDefined();

    // Verify persisted
    const dbPlaybooks = await db.playbooks.toArray();
    expect(dbPlaybooks).toHaveLength(1);
  });

  it('editPlaybook updates an existing playbook', async () => {
    await useStore.getState().addPlaybook('Original');
    const id = useStore.getState().playbooks[0].id!;

    await useStore.getState().editPlaybook(id, { name: 'Updated', description: 'New desc' });

    const playbooks = useStore.getState().playbooks;
    expect(playbooks[0].name).toBe('Updated');
    expect(playbooks[0].description).toBe('New desc');

    // Verify persisted
    const dbPlaybook = await db.playbooks.get(id);
    expect(dbPlaybook!.name).toBe('Updated');
  });

  it('removePlaybook deletes a playbook', async () => {
    await useStore.getState().addPlaybook('ToDelete');
    const id = useStore.getState().playbooks[0].id!;

    await useStore.getState().removePlaybook(id);

    expect(useStore.getState().playbooks).toHaveLength(0);

    // Verify removed from DB
    const dbPlaybooks = await db.playbooks.toArray();
    expect(dbPlaybooks).toHaveLength(0);
  });

  it('loadPlaybooks fetches from DB', async () => {
    await useStore.getState().addPlaybook('PB1');
    await useStore.getState().addPlaybook('PB2');

    // Reset in-memory state only
    useStore.setState({ playbooks: [] });
    expect(useStore.getState().playbooks).toHaveLength(0);

    await useStore.getState().loadPlaybooks();
    expect(useStore.getState().playbooks).toHaveLength(2);
  });
});

// ===========================================================================
// Additional edge cases / integration
// ===========================================================================

describe('setAutoPlay and setAutoPlayInterval', () => {
  it('sets autoplay state', () => {
    useStore.getState().setAutoPlay(true);
    expect(useStore.getState().backtest.isAutoPlaying).toBe(true);

    useStore.getState().setAutoPlay(false);
    expect(useStore.getState().backtest.isAutoPlaying).toBe(false);
  });

  it('sets autoplay interval', () => {
    useStore.getState().setAutoPlayInterval(250);
    expect(useStore.getState().backtest.autoPlayInterval).toBe(250);
  });
});

describe('setDefaultRR', () => {
  it('updates the default risk:reward ratio', () => {
    useStore.getState().setDefaultRR(3);
    expect(useStore.getState().defaultRR).toBe(3);
  });
});

describe('removeTradeById', () => {
  it('removes a trade from state and DB', async () => {
    await placeTestTrade();
    await useStore.getState().manualCloseTrade(108, day1Start + 900);

    const tradeId = useStore.getState().currentDayTrades[0].id!;

    // Put trade in the trades array as well (simulating loadTrades)
    useStore.setState({ trades: [...useStore.getState().currentDayTrades] });

    await useStore.getState().removeTradeById(tradeId);

    expect(useStore.getState().currentDayTrades).toHaveLength(0);
    expect(useStore.getState().trades).toHaveLength(0);

    const dbTrades = await db.trades.toArray();
    expect(dbTrades).toHaveLength(0);
  });
});

describe('UI state toggles', () => {
  it('toggles showTradePanel', () => {
    useStore.getState().setShowTradePanel(true);
    expect(useStore.getState().showTradePanel).toBe(true);
    useStore.getState().setShowTradePanel(false);
    expect(useStore.getState().showTradePanel).toBe(false);
  });

  it('toggles showPlaybook', () => {
    useStore.getState().setShowPlaybook(true);
    expect(useStore.getState().showPlaybook).toBe(true);
  });

  it('toggles showTradeList', () => {
    useStore.getState().setShowTradeList(true);
    expect(useStore.getState().showTradeList).toBe(true);
  });
});

describe('previousDayCount', () => {
  it('sets previousDayCount and loads previous day candles when active', async () => {
    useStore.getState().loadData(allCandles, 'TEST');
    await useStore.getState().startBacktest();
    await useStore.getState().goToDate(DAY2);

    await useStore.getState().setPreviousDayCount(1);
    const state = useStore.getState();
    expect(state.previousDayCount).toBe(1);
    // Should contain day1 candles since we're on day2
    expect(state.previousDaysCandles).toEqual(day1Candles);
  });

  it('returns empty when on the first date', async () => {
    await startOnDay1();

    await useStore.getState().setPreviousDayCount(1);
    expect(useStore.getState().previousDaysCandles).toEqual([]);
  });
});

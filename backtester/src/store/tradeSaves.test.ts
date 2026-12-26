import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeServer } from '../test/fakeServer';
import { db } from '../db/database';
import type { Trade } from '../types';
import { resetServerStore } from '../utils/serverStore';
import { useStore } from './useStore';

const AT = 1767693780;
const before = new Date('2026-09-20T10:00:00Z');
const settle = () => new Promise(resolve => setTimeout(resolve, 5));
let server: FakeServer;

beforeEach(async () => {
  resetServerStore();
  await db.trades.clear();
  server = new FakeServer();
  const trade = {
    uid: 't1', datasetName: 'GOLD_DUKA', symbol: 'GOLD_DUKA', entryTime: AT, entryPrice: 100, stopLoss: 95,
    initialStopLoss: 95, weightedEntryPrice: 100, initialSize: 1, currentSize: 1, direction: 'long',
    legs: [{ tradeId: 1, type: 'entry', time: AT, price: 100, size: 1 }],
    status: 'active', backtestDate: '2026-01-06', createdAt: before, updatedAt: before,
  } as Trade;
  trade.id = await db.trades.add(trade) as number;
  server.put('trades/t1', trade);
  useStore.setState({ activeTrade: trade, trades: [trade], currentDayTrades: [trade] });
});
afterEach(() => vi.unstubAllGlobals());

/** What the other profile would pull: the trade, dated later than the copy it already has. */
function expectSaved(size: number, legs: number) {
  const saved = server.get('trades/t1') as unknown as Trade;
  expect(saved).toMatchObject({ status: 'active', currentSize: size });
  expect(saved.legs).toHaveLength(legs);
  expect(new Date(saved.updatedAt!).getTime()).toBeGreaterThan(before.getTime());
}

it('saves a partial close, and then a re-entry, to the server straight away', async () => {
  await useStore.getState().partialExitTrade(108, AT + 600, 0.5);
  await settle();
  expectSaved(0.5, 2);
  await useStore.getState().reenterTrade(105, AT + 900, 0.3);
  await settle();
  expectSaved(0.8, 3);
});

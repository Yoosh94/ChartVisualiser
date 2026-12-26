import { expect, it } from 'vitest';
import type { Trade } from '../types';
import { chosenTrade, justClosed, openTrades, stackTops, tradeLabel } from './openTrades';

const trade = (uid: string, over: Partial<Trade> = {}) => ({
  uid, status: 'active', direction: 'long', currentSize: 0.5, createdAt: new Date(Number(uid.slice(1)) * 1000), ...over,
}) as Trade;

it('lists the open trades and orders as they were placed, and keeps the chosen one while it is open', () => {
  const trades = [trade('t3', { status: 'pending' }), trade('t1'), trade('t2', { status: 'closed' })];
  expect(openTrades(trades).map(t => t.uid)).toEqual(['t1', 't3']);
  expect(chosenTrade(trades, 't1')?.uid).toBe('t1');
  expect(chosenTrade(trades, 't2')?.uid).toBe('t3');
  expect(chosenTrade([trade('t2', { status: 'closed' })], 't2')).toBeNull();
});

it('finds every trade that closed, but no order closed by hand', () => {
  const before = [trade('t1'), trade('t2', { status: 'pending' }), trade('t3', { status: 'pending' }), trade('t4')];
  const after = [
    trade('t1', { status: 'closed', closeReason: 'manual' }),
    trade('t2', { status: 'closed', closeReason: 'manual' }),
    trade('t3', { status: 'closed', closeReason: 'stop_loss' }),   // filled and stopped out in one skip
    trade('t4'),
  ];
  expect(justClosed(before, after).map(t => t.uid)).toEqual(['t1', 't3']);
  expect(justClosed(before, [])).toEqual([]);
});

it('names a trade by its direction, size and playbook', () => {
  expect(tradeLabel(trade('t1'), 'Breakout')).toBe('LONG 0.50 · Breakout');
  expect(tradeLabel(trade('t1', { status: 'pending', direction: 'short' }), undefined, 2)).toBe('2 · SHORT 0.50 · order · No playbook');
});

it('stacks labels so that none covers another, inside the pane', () => {
  expect(stackTops([100, 200], 20, 0, 400)).toEqual([90, 190]);
  expect(stackTops([100, 100, 105], 20, 0, 400)).toEqual([90, 110, 130]);
  // Far off the bottom and the top, they are held at the edges.
  expect(stackTops([900, 900], 20, 0, 400)).toEqual([360, 380]);
  expect(stackTops([-50, -50], 20, 26, 400)).toEqual([26, 46]);
  // Too many for the pane: still none covers another.
  expect(stackTops([10, 10, 10], 20, 0, 40)).toEqual([0, 20, 40]);
});

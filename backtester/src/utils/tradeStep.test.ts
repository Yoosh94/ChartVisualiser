import { describe, expect, it } from 'vitest';
import type { Candle, Trade } from '../types';
import { calculatePotentialMaxRR, createReentry, placeTrade } from './tradeCalculations';
import { passMinutes } from './tradeStep';

type Bar = [open: number, high: number, low: number, close?: number];
const bars = (...list: Bar[]): Candle[] =>
  list.map(([open, high, low, close = open], i) => ({ time: 600 + i * 60, open, high, low, close }) as Candle);

const trade = (over: Partial<Trade> = {}, filled = true): Trade => placeTrade({
  uid: 't', direction: 'long', entryTime: 540, entryPrice: 100, stopLoss: 90, initialStopLoss: 90, takeProfit: 120,
  initialSize: 2, currentSize: 2, status: filled ? 'active' : 'pending', legs: [],
  ...over,
} as Trade, 540, filled, { risk: 1, chosenRisk: 1, riskAmount: 100 });
const short = (over: Partial<Trade> = {}, filled = true) =>
  trade({ direction: 'short', stopLoss: 110, initialStopLoss: 110, takeProfit: 80, ...over }, filled);

/** The trade after the bars that follow a first quiet one at `last`. */
const run = (t: Trade, last: number, ...list: Bar[]) => {
  const candles = bars([last, last, last], ...list);
  return passMinutes([t], candles, 1, candles.length).trades[0];
};

describe('a stop price gaps past', () => {
  it('closes at the open and loses more than it risked', () => {
    expect(run(trade(), 100, [85, 87, 84])).toMatchObject({ status: 'closed', closeReason: 'stop_loss', exitPrice: 85, rMultiple: -1.5 });
    expect(run(short(), 100, [115, 116, 113])).toMatchObject({ status: 'closed', exitPrice: 115, rMultiple: -1.5 });
  });

  it('closes at the stop when the candle only reaches it', () => {
    expect(run(trade(), 100, [95, 96, 88])).toMatchObject({ exitPrice: 90, rMultiple: -1 });
  });

  it('closes every entry it passes at the same open', () => {
    const two = { ...trade(), ...createReentry(trade(), 100, 540, 2, undefined, { stop: 88, risk: 1 }).tradeUpdates };
    const after = run(two, 100, [85, 86, 84]);
    expect(after.status).toBe('closed');
    expect(after.legs.filter(l => l.type !== 'entry' && l.type !== 'reentry').map(l => l.price)).toEqual([85, 85]);
  });

  it('does not count the prices after the close', () => {
    expect(run(trade(), 100, [85, 119, 84])).toMatchObject({ exitPrice: 85, maxRR: 0, maxFavorableExcursion: 0 });
  });

  it('is the same minute by minute as in one skip', () => {
    const candles = bars([100, 100, 100], [101, 102, 100], [85, 86, 84]);
    const skipped = passMinutes([trade()], candles, 1, 3);
    const first = passMinutes([trade()], candles, 1, 2);
    const stepped = passMinutes(first.trades, candles, 2, 3);
    expect(stepped.end).toBe(skipped.end);
    expect({ ...stepped.trades[0], updatedAt: 0 }).toEqual({ ...skipped.trades[0], updatedAt: 0 });
  });
});

describe('a target price gaps past', () => {
  it('closes at the open', () => {
    expect(run(trade(), 100, [125, 126, 124])).toMatchObject({ closeReason: 'take_profit', exitPrice: 125, rMultiple: 2.5 });
    expect(run(short(), 100, [75, 76, 74])).toMatchObject({ exitPrice: 75, rMultiple: 2.5 });
  });

  it('closes there even when the same candle later reaches the stop', () => {
    expect(run(trade(), 100, [125, 126, 89])).toMatchObject({ closeReason: 'take_profit', exitPrice: 125 });
  });
});

describe('after a gapped close', () => {
  it('counts the open in Potential Max RR, though the same candle then reaches the stop', () => {
    const candles = bars([100, 100, 100], [125, 126, 89]);
    const after = passMinutes([trade()], candles, 1, 2).trades[0];
    expect(calculatePotentialMaxRR(after, candles)).toBe(2.5);
  });

  it('keeps the other entry open, to close later in the same candle at its own stop', () => {
    const two = { ...trade(), ...createReentry(trade(), 100, 540, 2, undefined, { stop: 80, risk: 1 }).tradeUpdates };
    const after = run(two, 100, [85, 86, 79]);
    expect(after.legs.filter(l => l.type !== 'entry' && l.type !== 'reentry').map(l => l.price)).toEqual([85, 80]);
  });
});

describe('a waiting order price gaps past', () => {
  it('fills at the open, keeps its size and risks what that price can lose', () => {
    const after = run(trade({}, false), 95, [104, 106, 103]);
    expect(after).toMatchObject({ status: 'active', entryPrice: 104, initialSize: 2 });
    expect(after.actions!.at(-1)).toMatchObject({ type: 'filled', price: 104, stop: 90, risk: 1.4 });
    expect(run(short({}, false), 105, [96, 97, 94])).toMatchObject({ status: 'active', entryPrice: 96 });
  });

  it('fills at its own price when the candle trades through it', () => {
    expect(run(trade({}, false), 95, [95, 101, 94])).toMatchObject({ status: 'active', entryPrice: 100 });
  });

  it('closes at once, for nothing, when the open is past its stop too', () => {
    expect(run(trade({}, false), 105, [85, 130, 84])).toMatchObject(
      { status: 'closed', entryPrice: 85, exitPrice: 85, pnl: 0, rMultiple: 0, maxRR: 0 });
  });

  it('closes at once when the open is past its target too', () => {
    expect(run(trade({}, false), 95, [125, 126, 124])).toMatchObject({ status: 'closed', entryPrice: 125, exitPrice: 125, rMultiple: 0 });
  });

  it('does not use the open for a stop when the order filled during the candle', () => {
    // A buy order above the price: the candle opens under the stop, then rallies through the entry.
    expect(run(trade({}, false), 95, [88, 101, 87])).toMatchObject({ entryPrice: 100, exitPrice: 90 });
  });
});

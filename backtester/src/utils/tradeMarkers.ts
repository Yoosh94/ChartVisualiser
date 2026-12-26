// Each trade's entries, additions, partial closes and exit, as a chart marks them.

import type { Time } from 'lightweight-charts';
import type { Trade } from '../types';
import { tradeAsOf } from './tradeAsOf';

export interface TradeFill {
  /** The candle that holds it, on the chart. */
  time: Time;
  price: number;
  side: 'buy' | 'sell';
  text: string;
}

/**
 * The fills that replay has reached of these trades, earliest candle first. `toChart` places a UTC time on
 * the chart, and `precision` is how many decimals prices are shown to.
 */
export function tradeFills(
  trades: Trade[], replayTime: number, toChart: (time: number) => Time, precision: number,
): TradeFill[] {
  const fills: TradeFill[] = [];
  // An action has happened once the minute it was in has ended, also on a day with no candle shown yet.
  const reached = (time: number) => time <= replayTime - 60;

  for (const stored of trades) {
    const trade = tradeAsOf(stored, replayTime);
    if (!trade) continue;
    const long = trade.direction === 'long';
    const isWin = (trade.pnl ?? 0) > 0;
    // Getting into a long or out of a short is a buy.
    const add = (time: number, price: number, opening: boolean, word: string) => {
      if (!reached(time)) return;
      fills.push({
        time: toChart(time),
        price,
        side: opening === long ? 'buy' : 'sell',
        text: `${word} @ ${price.toFixed(precision)}`,
      });
    };

    if (!trade.legs || trade.legs.length === 0) {
      // Legacy trade without legs: its entry and exit
      if (trade.status === 'closed' && trade.exitTime != null && trade.exitPrice != null) {
        add(trade.entryTime, trade.entryPrice, true, long ? 'L' : 'S');
        add(trade.exitTime, trade.exitPrice, false, isWin ? 'W' : 'L');
      }
      continue;
    }

    for (const leg of trade.legs) {
      const entry = leg.type === 'entry' || leg.type === 'reentry';
      const word = entry
        ? (leg.type === 'reentry' ? 'RE' : long ? 'L' : 'S')
        : leg.type === 'final_exit' ? (isWin ? 'W' : 'L') : 'PE';
      add(leg.time, leg.price, entry, `${word} x${leg.size.toFixed(2)}`);
    }
  }
  return fills.sort((a, b) => (a.time as unknown as number) - (b.time as unknown as number));
}

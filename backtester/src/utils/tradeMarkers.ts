// The arrows that mark each trade's entries, additions, partial closes and exit on a chart.

import type { SeriesMarker, Time } from 'lightweight-charts';
import type { Trade } from '../types';
import { tradeAsOf } from './tradeAsOf';

export interface MarkerColors { entry: string; up: string; down: string }

/**
 * The markers of what replay has reached of these trades. `toChart` places a UTC time on the chart, and
 * `precision` is how many decimals prices are shown to. `from` is the pane's first candle, on the chart.
 */
export function tradeMarkers(
  trades: Trade[], replayTime: number, toChart: (time: number) => Time, precision: number, colors: MarkerColors,
  from = -Infinity,
): SeriesMarker<Time>[] {
  const markers: SeriesMarker<Time>[] = [];
  // An action has happened once the minute it was in has ended, also on a day with no candle shown yet.
  const reached = (time: number) => time <= replayTime - 60;

  for (const stored of trades) {
    const trade = tradeAsOf(stored, replayTime);
    if (!trade) continue;
    const long = trade.direction === 'long';
    const isWin = (trade.pnl ?? 0) > 0;
    const price = (value: number) => value.toFixed(precision);

    if (!trade.legs || trade.legs.length === 0) {
      // Legacy trade without legs — show simple entry/exit markers
      if (trade.status === 'closed' && trade.exitTime != null && trade.exitPrice != null) {
        if (reached(trade.entryTime)) {
          markers.push({
            time: toChart(trade.entryTime),
            position: long ? 'belowBar' : 'aboveBar',
            shape: long ? 'arrowUp' : 'arrowDown',
            color: colors.entry,
            id: `trade-entry-${trade.uid}`,
            text: `${long ? 'L' : 'S'} @ ${price(trade.entryPrice)}`,
            size: 1,
          });
        }
        if (reached(trade.exitTime)) {
          markers.push({
            time: toChart(trade.exitTime),
            position: long ? 'aboveBar' : 'belowBar',
            shape: isWin ? 'arrowUp' : 'arrowDown',
            color: isWin ? colors.up : colors.down,
            id: `trade-exit-${trade.uid}`,
            text: `${isWin ? 'W' : 'L'} @ ${price(trade.exitPrice)}`,
            size: 1,
          });
        }
      }
      continue;
    }

    trade.legs.forEach((leg, i) => {
      if (!reached(leg.time)) return;
      const entry = leg.type === 'entry' || leg.type === 'reentry';
      const final = leg.type === 'final_exit';
      const word = entry
        ? (leg.type === 'reentry' ? 'RE' : long ? 'L' : 'S')
        : final ? (isWin ? 'W' : 'L') : 'PE';
      markers.push({
        time: toChart(leg.time),
        position: entry === long ? 'belowBar' : 'aboveBar',
        shape: final ? (isWin ? 'arrowUp' : 'arrowDown') : entry === long ? 'arrowUp' : 'arrowDown',
        color: leg.type === 'reentry' ? '#818cf8' : entry ? colors.entry
          : final ? (isWin ? colors.up : colors.down) : '#fb923c',
        id: `trade-${trade.uid}-leg-${i}`,
        text: `${word} x${leg.size.toFixed(2)} @ ${price(leg.price)}`,
        size: leg.type === 'entry' ? 1 : 0.7,
      });
    });
  }
  // The library would move an earlier one onto the first candle.
  return markers.filter(marker => (marker.time as unknown as number) >= from);
}

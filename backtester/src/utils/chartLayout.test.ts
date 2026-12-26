import { describe, expect, it } from 'vitest';
import { readChartLayout } from './chartLayout';

const splitView = {
  enabled: true, leftTimeframe: '1d', rightTimeframe: '5m', panes: 3, stackedSide: 'left', stackedTimeframe: '4h',
  sizes: { '3-left': { columns: 0.3, rows: 0.7 } },
};
const layout = { mainTimeframe: '15m', splitView };
const withSplit = (changes: object) => ({ ...layout, splitView: { ...splitView, ...changes } });

describe('readChartLayout', () => {
  it('reads a layout, with or without dragged sizes', () => {
    expect(readChartLayout(layout)).toEqual(layout);
    const unsized = withSplit({ sizes: undefined });
    expect(readChartLayout(unsized)?.splitView).not.toHaveProperty('sizes');
  });

  it.each([
    ['nothing saved', null],
    ['text', JSON.stringify(layout)],
    ['no charts', { mainTimeframe: '15m' }],
    ['an unknown timeframe', { ...layout, mainTimeframe: '10m' }],
    ['a timeframe in other letters', withSplit({ leftTimeframe: '1D' })],
    ['no stacked timeframe', withSplit({ stackedTimeframe: undefined })],
    ['on or off as text', withSplit({ enabled: 'false' })],
    ['four charts', withSplit({ panes: 4 })],
    ['the number of charts as text', withSplit({ panes: '3' })],
    ['an unknown side', withSplit({ stackedSide: 'top' })],
    ['sizes that are a list', withSplit({ sizes: [] })],
    ['a size as text', withSplit({ sizes: { '2': { columns: '0.5', rows: 0.5 } } })],
    ['a size that is not a number', withSplit({ sizes: { '2': { columns: NaN, rows: 0.5 } } })],
    ['a size of all the room', withSplit({ sizes: { '2': { columns: 0.5, rows: 1 } } })],
    ['half a size', withSplit({ sizes: { '2': { columns: 0.5 } } })],
  ])('refuses %s', (_, saved) => {
    expect(readChartLayout(saved)).toBeNull();
  });
});

import { expect, it, vi } from 'vitest';
import type { Time } from 'lightweight-charts';
import { placeLabels, TradeDiamonds } from './tradeDiamonds';
import type { TradeFill } from './tradeMarkers';

const fill = (time: number, price: number, side: 'buy' | 'sell' = 'buy', text = `${side} ${price}`): TradeFill =>
  ({ time: time as unknown as Time, price, side, text });

/** A pane whose candles are 60 apart from `first`, 10px each, and where a price sits at 1000 minus it. */
function drawn(fills: TradeFill[], first = 600) {
  const diamonds: [number, number, string][] = [];
  const labels: string[] = [];
  const labelX: number[] = [];
  let at: [number, number] = [0, 0];
  const context = {
    save() {}, restore() {}, beginPath() {}, closePath() {}, lineTo() {}, stroke() {}, strokeText() {},
    moveTo: (x: number, y: number) => { at = [x, y + 6]; },
    fill() { diamonds.push([...at, this.fillStyle]); },
    fillText: (text: string, x: number) => { labels.push(text); labelX.push(x); },
    measureText: () => ({ width: 80 }),
    fillStyle: '',
  };
  const primitive = new TradeDiamonds();
  const requestUpdate = vi.fn();
  primitive.attached({
    chart: { timeScale: () => ({
      timeToIndex: (time: number) => Math.max(0, Math.floor((time - first) / 60)),
      logicalToCoordinate: (index: number) => index * 10,
    }) },
    series: { dataByIndex: () => ({ time: first }), priceToCoordinate: (price: number) => 1000 - price },
    requestUpdate,
  } as never);
  primitive.setFills(fills);
  expect(requestUpdate).toHaveBeenCalled();
  primitive.paneViews()[0].renderer()!.draw({
    useMediaCoordinateSpace: (run: (scope: unknown) => void) => run({ context, mediaSize: { width: 500 } }),
  } as never);
  return { diamonds, labels, labelX };
}

it('draws a diamond centred on each fill’s candle and price, green for a buy and red for a sell', () => {
  expect(drawn([fill(600, 100), fill(720, 110, 'sell')]).diamonds.sort()).toEqual([
    [0, 900, '#4ade80'], [20, 890, '#f87171'],
  ]);
});

it('keeps the label of a diamond at either side of the pane readable', () => {
  // The pane is 500 wide and the labels 80: the diamonds are at 0 and 500.
  expect(drawn([fill(600, 100), fill(600 + 60 * 50, 100)]).labelX).toEqual([42, 458]);
});

it('draws nothing for a fill before the pane’s first candle, or far off the side', () => {
  expect(drawn([fill(540, 100), fill(600 + 60 * 100, 100)]).labels).toEqual([]);
});

it('stacks a candle’s labels clear of all its diamonds, buys below and sells above', () => {
  const placed = placeLabels(([['a', 'buy', 100], ['b', 'buy', 101], ['c', 'sell', 101], ['d', 'sell', 130]] as const)
    .map(([text, side, y]) => ({ ...fill(600, 0, side, text), x: 0, y })));
  expect(Object.fromEntries(placed.map(f => [f.text, f.labelY]))).toEqual({ b: 143, a: 155, c: 87, d: 75 });
});

// A short's entry, partial close and addition on one candle.
it('keeps one side’s labels in the order of their diamonds, with the other side among them', () => {
  const placed = placeLabels(([['S', 'sell', 100], ['PE', 'buy', 140], ['RE', 'sell', 120]] as const)
    .map(([text, side, y]) => ({ ...fill(600, 0, side, text), x: 0, y })));
  expect(Object.fromEntries(placed.map(f => [f.text, f.labelY]))).toEqual({ PE: 153, S: 87, RE: 75 });
});

it('places the labels of different candles by their own diamonds alone', () => {
  const placed = placeLabels([{ ...fill(600, 0), x: 0, y: 100 }, { ...fill(660, 0), x: 10, y: 300 }]);
  expect(placed.map(f => f.labelY).sort((a, b) => a - b)).toEqual([113, 313]);
});

// The chart's screenshots, which the trade screenshots are, leave out the top layer.
it('draws in the layer that screenshots keep', () => {
  expect(new TradeDiamonds().paneViews()[0].zOrder!()).not.toBe('top');
});

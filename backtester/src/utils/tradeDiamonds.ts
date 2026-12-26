// Draws each fill as a diamond at its price, on the candle that holds it, with its label below a buy and
// above a sell. The chart library's own markers have no diamond shape.

import type {
  IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesPrimitive, Logical, SeriesAttachedParameter, Time,
} from 'lightweight-charts';
import type { TradeFill } from './tradeMarkers';

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0];

export const DIAMOND_COLORS = { buy: '#4ade80', sell: '#f87171' } as const;

/** Half the diamond's width and height, in CSS pixels. */
const RADIUS = 6;
const LABEL_HEIGHT = 12;
/** Fills this far off either side are not drawn: no label reaches back in from there. */
const OFF_SCREEN = 100;

export interface PlacedFill extends TradeFill { x: number; y: number; labelY: number }

/**
 * Where each label goes: below all of its candle's diamonds for a buy and above them all for a sell, one
 * under or over the other, so that fills at nearly the same price stay readable.
 */
export function placeLabels(fills: (TradeFill & { x: number; y: number })[]): PlacedFill[] {
  // Per candle: where the next label of each side goes, starting clear of the outermost diamonds.
  const next = new Map<number, { buy: number; sell: number }>();
  const gap = RADIUS + LABEL_HEIGHT / 2 + 1;
  for (const { x, y } of fills) {
    const at = next.get(x);
    next.set(x, { buy: Math.max(at?.buy ?? -Infinity, y + gap), sell: Math.min(at?.sell ?? Infinity, y - gap) });
  }
  // Each side's labels are in the order of their diamonds, nearest the candle's middle first.
  const order = [...fills].sort((a, b) => (a.side !== b.side ? (a.side === 'buy' ? -1 : 1)
    : a.side === 'buy' ? b.y - a.y : a.y - b.y));
  return order.map((fill) => {
    const at = next.get(fill.x)!;
    const labelY = at[fill.side];
    at[fill.side] += fill.side === 'buy' ? LABEL_HEIGHT : -LABEL_HEIGHT;
    return { ...fill, labelY };
  });
}

export class TradeDiamonds implements ISeriesPrimitive<Time> {
  private fills: TradeFill[] = [];
  private attachment: SeriesAttachedParameter<Time> | null = null;
  private readonly views: readonly IPrimitivePaneView[] = [{
    // Not 'top': the chart leaves that layer out of screenshots.
    zOrder: () => 'normal',
    renderer: () => ({ draw: (target: Target) => this.draw(target) }),
  }];

  attached(attachment: SeriesAttachedParameter<Time>) { this.attachment = attachment; }
  detached() { this.attachment = null; }
  paneViews() { return this.views; }

  setFills(fills: TradeFill[]) {
    this.fills = fills;
    this.attachment?.requestUpdate();
  }

  /** The fills this chart can show, where they go in the pane. */
  private placed(width: number): PlacedFill[] {
    if (!this.attachment) return [];
    const { chart, series } = this.attachment;
    const first = series.dataByIndex(0, 1)?.time as number | undefined;
    if (first === undefined) return [];
    const timeScale = chart.timeScale();
    return placeLabels(this.fills.flatMap((fill) => {
      // The library would move an earlier one onto the first candle.
      if ((fill.time as unknown as number) < first) return [];
      const index = timeScale.timeToIndex(fill.time, true);
      const x = index === null ? null : timeScale.logicalToCoordinate(index as number as Logical);
      const y = series.priceToCoordinate(fill.price);
      if (x === null || y === null || x < -OFF_SCREEN || x > width + OFF_SCREEN) return [];
      return [{ ...fill, x, y }];
    }));
  }

  private draw(target: Target) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const fills = this.placed(mediaSize.width);
      ctx.save();
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      // Labels first, so that none of them covers a diamond.
      for (const { x, labelY, side, text } of fills) {
        // A label near either side moves in far enough to be read, while its diamond is in the pane.
        const half = ctx.measureText(text).width / 2;
        const inPane = x >= 0 && x <= mediaSize.width;
        const textX = inPane ? Math.min(Math.max(x, half + 2), mediaSize.width - half - 2) : x;
        ctx.strokeStyle = '#0f0f0f';
        ctx.lineWidth = 3;
        ctx.strokeText(text, textX, labelY);
        ctx.fillStyle = DIAMOND_COLORS[side];
        ctx.fillText(text, textX, labelY);
      }
      // The white edge sets a diamond apart from a candle of its own colour.
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      for (const { x, y, side } of fills) {
        ctx.beginPath();
        ctx.moveTo(x, y - RADIUS);
        ctx.lineTo(x + RADIUS, y);
        ctx.lineTo(x, y + RADIUS);
        ctx.lineTo(x - RADIUS, y);
        ctx.closePath();
        ctx.fillStyle = DIAMOND_COLORS[side];
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    });
  }
}

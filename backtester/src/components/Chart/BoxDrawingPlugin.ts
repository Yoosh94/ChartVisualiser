import type {
  ISeriesPrimitive,
  IPrimitivePaneView,
  IPrimitivePaneRenderer,
  PrimitivePaneViewZOrder,
  Time,
  ISeriesApi,
  IChartApi,
  Logical,
} from 'lightweight-charts';
import { lowerBoundByTime } from '../../utils/reveal';
import type {
  CanvasRenderingTarget2D,
  BitmapCoordinatesRenderingScope,
} from 'fancy-canvas';

// ---------------------------------------------------------------------------
// Data types
// ---------------------------------------------------------------------------

export interface BoxData {
  id: string;
  startTime: number;
  endTime: number;
  startPrice: number;
  endPrice: number;
  fillColor: string;
  borderColor: string;
  opacity: number;
  label?: string;
  zoneTags?: string[];
}

export interface LineData {
  id: string;
  startTime: number;
  startPrice: number;
  endTime: number;
  endPrice: number;
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
}

export interface RayData {
  id: string;
  startTime: number;
  startPrice: number;
  endTime: number;
  endPrice: number;
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
}

export interface FibData {
  id: string;
  startTime: number;    // 100% anchor
  startPrice: number;
  endTime: number;      // 0% anchor
  endPrice: number;
  levels: number[];
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
}

/** A full-pane-height background band (e.g. pre/post-market shading) — no price bounds, since it
 *  spans the whole visible price range regardless of zoom. */
export interface SessionBandData {
  startTime: number;
  endTime: number;
  fillColor: string;
}

/** A labelled vertical line across the pane, where a trading session opens or closes. */
export interface SessionMarkData {
  time: number;
  label: string;
  color: string;
  lineStyle: 'solid' | 'dashed';
  /** Labels in different rows never overlap. */
  row: number;
}

/** Candle timestamps used for time→pixel mapping */
interface CandleTime {
  time: number;
}

// ---------------------------------------------------------------------------
// Helper: convert a timestamp to pixel X coordinate via binary search + interpolation.
//
// IMPORTANT: logicalToCoordinate silently returns 0 for a non-integer logical index (verified
// empirically — e.g. logicalToCoordinate(833.8) === 0, while 833 and 834 both resolve correctly).
// It only accepts whole bar indices. A timestamp that doesn't land exactly on a displayed candle
// (routine for anything coarser than 1m, or for a time computed independently of the candle grid
// — e.g. session-band boundaries) used to interpolate a FRACTIONAL logical index and hand it
// straight to logicalToCoordinate, which collapsed silently to pixel 0 (the chart's left edge) —
// making a box/line/band edge snap to the far left instead of its real position. Interpolating in
// PIXEL space instead — only ever passing the two bracketing INTEGER indices to
// logicalToCoordinate — sidesteps this entirely.
// ---------------------------------------------------------------------------

export function timeToPixel(
  chart: IChartApi,
  candles: CandleTime[],
  timestamp: number,
): number | null {
  if (candles.length === 0) return null;

  // bind() is required: extracting the method as a bare reference and calling it detached from
  // `timeScale` drops its `this` binding (undefined in a module's strict mode), and the internal
  // implementation reads `this._private__model` — throwing on every call and, since this runs
  // inside the primitive's draw(), silently killing the whole pane's rendering (candlesticks
  // included), not just this primitive.
  const timeScale = chart.timeScale();
  const logicalToCoordinate = (timeScale.logicalToCoordinate as (idx: number) => number | null).bind(timeScale);

  // Clamp to data range.
  if (timestamp <= candles[0].time) return logicalToCoordinate(0);
  if (timestamp >= candles[candles.length - 1].time) return logicalToCoordinate(candles.length - 1);

  // Binary search for the candle just before or at this timestamp.
  let lo = 0;
  let hi = candles.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= timestamp) lo = mid;
    else hi = mid;
  }

  const tLo = candles[lo].time;
  const tHi = candles[hi].time;
  if (tHi === tLo) return logicalToCoordinate(lo);

  const pxLo = logicalToCoordinate(lo);
  const pxHi = logicalToCoordinate(hi);
  if (pxLo == null || pxHi == null) return null;
  const frac = (timestamp - tLo) / (tHi - tLo);
  return pxLo + (pxHi - pxLo) * frac;
}

/** Where a session mark goes: as far along its candle as its time is, so a close at a candle's end
 *  sits on the next candle. When prices stopped by then, it sits halfway to the next candle, which can
 *  be days later. Null before the first candle. */
export function markToPixel(chart: IChartApi, candles: CandleTime[], time: number, candleSeconds: number): number | null {
  const i = lowerBoundByTime(candles, time + 1) - 1;   // the last candle that starts by `time`
  if (i < 0) return null;
  const x = chart.timeScale().logicalToCoordinate(i as Logical);
  if (x == null) return null;
  const along = Math.min(1, (time - candles[i].time) / candleSeconds);
  const beforeGap = i + 1 < candles.length && candles[i + 1].time - candles[i].time > candleSeconds;
  return x + chart.timeScale().options().barSpacing * (beforeGap && along === 1 ? 0.5 : along);
}

/**
 * The left and right edge of a box, or null when it is not on this chart. Its right edge stops at the last
 * candle, as it is a zone still forming. While that leaves it without any width, it gets that of one
 * candle, because replay has reached it.
 */
export function boxToPixels(chart: IChartApi, candles: CandleTime[], start: number, end: number, candleSeconds: number): [number, number] | null {
  // A box that starts before the first candle would be clamped to the chart's edge and smear across the
  // whole view. This happens when the candle list is briefly out of sync with the series.
  if (candles.length === 0 || start < candles[0].time) return null;
  const last = candles[candles.length - 1].time;
  const x1 = start < last ? timeToPixel(chart, candles, start) : markToPixel(chart, candles, start, candleSeconds);
  const x2 = timeToPixel(chart, candles, end);
  if (x1 == null || x2 == null) return null;
  if (end > last) return [x1, Math.max(x2, x1 + Math.max(1, chart.timeScale().options().barSpacing))];
  // Without any width it is too small to see at this zoom, so no sliver is drawn.
  return Math.abs(x2 - x1) < 1 ? null : [x1, x2];
}

// ---------------------------------------------------------------------------
// Helper: apply line dash style
// ---------------------------------------------------------------------------

function applyDash(ctx: CanvasRenderingContext2D, style: string, ratio: number): void {
  if (style === 'dashed') {
    ctx.setLineDash([6 * ratio, 4 * ratio]);
  } else if (style === 'dotted') {
    ctx.setLineDash([2 * ratio, 2 * ratio]);
  }
}

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------

/** Where the first row of session labels sits, below the chart's title, and the height of each row (px). */
const SESSION_LABEL_TOP = 36;
const SESSION_LABEL_HEIGHT = 13;

class DrawingsPaneRenderer implements IPrimitivePaneRenderer {
  private _source: DrawingsPrimitive;

  constructor(source: DrawingsPrimitive) {
    this._source = source;
  }

  draw(target: CanvasRenderingTarget2D): void {
    target.useBitmapCoordinateSpace((scope: BitmapCoordinatesRenderingScope) => {
      const ctx = scope.context;
      const chart = this._source.chart;
      const series = this._source.series;
      const candles = this._source.candleTimes;
      const hr = scope.horizontalPixelRatio;
      const vr = scope.verticalPixelRatio;

      // ---- Session bands (pre/post-market shading) ---- drawn first: full pane height, behind
      // everything else, keyed only by time (not price) so it reads as background, not a zone.
      for (const band of this._source.sessionBands) {
        const x1Raw = timeToPixel(chart, candles, band.startTime);
        const x2Raw = timeToPixel(chart, candles, band.endTime);
        if (x1Raw == null || x2Raw == null) continue;

        const x1 = Math.round(x1Raw * hr);
        const x2 = Math.round(x2Raw * hr);
        if (Math.abs(x2 - x1) < 1) continue;

        ctx.save();
        ctx.fillStyle = band.fillColor;
        ctx.fillRect(Math.min(x1, x2), 0, Math.abs(x2 - x1), scope.bitmapSize.height);
        ctx.restore();
      }

      // ---- Session opens and closes ---- also behind the candles and drawings.
      const labelEnds: number[] = [];   // per row, the right edge of the last label drawn
      for (const mark of this._source.sessionMarks) {
        const xRaw = markToPixel(chart, candles, mark.time, this._source.candleSeconds);
        if (xRaw == null || xRaw < 0 || xRaw > scope.mediaSize.width) continue;
        const x = Math.round(xRaw * hr);

        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = mark.color;
        ctx.lineWidth = Math.max(1, Math.floor(hr));
        applyDash(ctx, mark.lineStyle, hr);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, scope.bitmapSize.height);
        ctx.stroke();

        // Zoomed out, leave out a label that would cover the one before it.
        const labelX = x + 4 * hr;
        if (labelX >= (labelEnds[mark.row] ?? 0)) {
          ctx.globalAlpha = 0.9;
          ctx.font = `${10 * vr}px sans-serif`;
          ctx.fillStyle = mark.color;
          ctx.fillText(mark.label, labelX, (SESSION_LABEL_TOP + mark.row * SESSION_LABEL_HEIGHT) * vr);
          labelEnds[mark.row] = labelX + ctx.measureText(mark.label).width + 4 * hr;
        }
        ctx.restore();
      }

      // ---- Boxes ----
      for (const box of this._source.boxes) {
        const edges = boxToPixels(chart, candles, box.startTime, box.endTime, this._source.candleSeconds);
        const y1 = series.priceToCoordinate(box.startPrice);
        const y2 = series.priceToCoordinate(box.endPrice);

        if (edges == null || y1 == null || y2 == null) continue;

        const x1 = Math.round(edges[0] * hr);
        const x2 = Math.round(edges[1] * hr);
        const yTop = Math.round(Math.min(y1, y2) * vr);
        const yBottom = Math.round(Math.max(y1, y2) * vr);

        ctx.save();
        ctx.globalAlpha = box.opacity;
        ctx.fillStyle = box.fillColor;
        ctx.fillRect(x1, yTop, x2 - x1, yBottom - yTop);

        ctx.globalAlpha = 1;
        ctx.strokeStyle = box.borderColor;
        ctx.lineWidth = 1 * hr;
        ctx.strokeRect(x1, yTop, x2 - x1, yBottom - yTop);

        // Show label or zone tag names
        const displayLabel = box.label || (box.zoneTags && box.zoneTags.length > 0 ? box.zoneTags.join(', ') : '');
        if (displayLabel) {
          ctx.font = `${11 * vr}px sans-serif`;
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = box.borderColor;
          ctx.fillText(displayLabel, x1 + 4 * hr, yTop + 14 * vr);
        }

        ctx.restore();
      }

      // ---- Lines ----
      for (const line of this._source.lines) {
        const x1 = timeToPixel(chart, candles, line.startTime);
        const x2 = timeToPixel(chart, candles, line.endTime);
        const y1 = series.priceToCoordinate(line.startPrice);
        const y2 = series.priceToCoordinate(line.endPrice);

        if (x1 == null || x2 == null || y1 == null || y2 == null) continue;

        ctx.save();
        ctx.strokeStyle = line.color;
        ctx.lineWidth = line.lineWidth * hr;
        applyDash(ctx, line.lineStyle, hr);

        ctx.beginPath();
        ctx.moveTo(x1 * hr, y1 * vr);
        ctx.lineTo(x2 * hr, y2 * vr);
        ctx.stroke();
        ctx.restore();
      }

      // ---- Rays ----
      for (const ray of this._source.rays) {
        const x1 = timeToPixel(chart, candles, ray.startTime);
        const x2 = timeToPixel(chart, candles, ray.endTime);
        const y1 = series.priceToCoordinate(ray.startPrice);
        const y2 = series.priceToCoordinate(ray.endPrice);

        if (x1 == null || x2 == null || y1 == null || y2 == null) continue;

        const bx1 = x1 * hr;
        const by1 = y1 * vr;
        const bx2 = x2 * hr;
        const by2 = y2 * vr;

        const dx = bx2 - bx1;
        const dy = by2 - by1;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len < 0.1) continue;

        // Extend ray to canvas edge in the start→end direction
        const canvasW = scope.bitmapSize.width;
        const canvasH = scope.bitmapSize.height;

        // Find max t > 0 where the ray stays in the canvas
        let tMax = 100000;
        if (dx > 0) tMax = Math.min(tMax, (canvasW - bx1) / dx);
        else if (dx < 0) tMax = Math.min(tMax, -bx1 / dx);
        if (dy > 0) tMax = Math.min(tMax, (canvasH - by1) / dy);
        else if (dy < 0) tMax = Math.min(tMax, -by1 / dy);
        tMax = Math.max(1, tMax);

        const extX = bx1 + dx * tMax;
        const extY = by1 + dy * tMax;

        ctx.save();
        ctx.strokeStyle = ray.color;
        ctx.lineWidth = ray.lineWidth * hr;
        applyDash(ctx, ray.lineStyle, hr);

        ctx.beginPath();
        ctx.moveTo(bx1, by1);
        ctx.lineTo(extX, extY);
        ctx.stroke();

        // Dot at origin
        ctx.fillStyle = ray.color;
        ctx.beginPath();
        ctx.arc(bx1, by1, 3 * hr, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }

      // ---- Fibonacci retracements ----
      const GOLD = '#eab308';
      const isKeyLevel = (r: number) => Math.abs(r - 0.5) < 1e-9 || Math.abs(r - 0.618) < 1e-9;
      for (const fib of this._source.fibs) {
        const xLeftRaw = timeToPixel(chart, candles, Math.min(fib.startTime, fib.endTime));
        if (xLeftRaw == null) continue;
        const xLeft = xLeftRaw * hr;
        const xRight = scope.bitmapSize.width;   // project levels forward to the right edge

        // Price = endPrice + (startPrice - endPrice) * ratio  (0% at endPrice, 100% at startPrice)
        const rows = fib.levels
          .map((r) => {
            const price = fib.endPrice + (fib.startPrice - fib.endPrice) * r;
            const y = series.priceToCoordinate(price);
            return y == null ? null : { r, price, y: y * vr };
          })
          .filter((row): row is { r: number; price: number; y: number } => row !== null);

        // Shade the 0.5 -> 0.618 "golden zone" when both are present.
        const g50 = rows.find((row) => Math.abs(row.r - 0.5) < 1e-9);
        const g618 = rows.find((row) => Math.abs(row.r - 0.618) < 1e-9);
        if (g50 && g618) {
          ctx.save();
          ctx.globalAlpha = 0.10;
          ctx.fillStyle = GOLD;
          ctx.fillRect(xLeft, Math.min(g50.y, g618.y), xRight - xLeft, Math.abs(g618.y - g50.y));
          ctx.restore();
        }

        for (const row of rows) {
          const key = isKeyLevel(row.r);
          ctx.save();
          ctx.strokeStyle = key ? GOLD : fib.color;
          ctx.lineWidth = (key ? Math.max(fib.lineWidth, 2) : fib.lineWidth) * hr;
          applyDash(ctx, fib.lineStyle, hr);
          ctx.beginPath();
          ctx.moveTo(xLeft, row.y);
          ctx.lineTo(xRight, row.y);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.font = `${(key ? 11 : 10) * vr}px sans-serif`;
          ctx.fillStyle = key ? GOLD : fib.color;
          ctx.globalAlpha = key ? 1 : 0.85;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'bottom';
          ctx.fillText(`${(row.r * 100).toFixed(1)}%  ${row.price.toFixed(0)}`, xLeft + 4 * hr, row.y - 2 * vr);
          ctx.restore();
        }
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Pane view
// ---------------------------------------------------------------------------

class DrawingsPaneView implements IPrimitivePaneView {
  private _renderer: DrawingsPaneRenderer;

  constructor(source: DrawingsPrimitive) {
    this._renderer = new DrawingsPaneRenderer(source);
  }

  zOrder(): PrimitivePaneViewZOrder {
    return 'bottom';
  }

  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }
}

// ---------------------------------------------------------------------------
// Primitive
// ---------------------------------------------------------------------------

class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private _chart: IChartApi;
  private _series: ISeriesApi<'Candlestick'>;
  private _boxes: BoxData[] = [];
  private _lines: LineData[] = [];
  private _rays: RayData[] = [];
  private _fibs: FibData[] = [];
  private _sessionBands: SessionBandData[] = [];
  private _sessionMarks: SessionMarkData[] = [];
  private _candleSeconds = 60;
  private _candleTimes: CandleTime[] = [];
  private _paneViews: readonly IPrimitivePaneView[];

  constructor(chart: IChartApi, series: ISeriesApi<'Candlestick'>) {
    this._chart = chart;
    this._series = series;
    this._paneViews = [new DrawingsPaneView(this)];
  }

  private _requestUpdate(): void {
    this._chart.timeScale().scrollToPosition(
      this._chart.timeScale().scrollPosition(),
      false,
    );
  }

  /** Update the candle timestamps used for time→pixel mapping */
  updateCandleTimes(candles: { time: number }[]): void {
    this._candleTimes = candles;
  }

  updateBoxes(boxes: BoxData[]): void {
    this._boxes = boxes;
    this._requestUpdate();
  }

  updateLines(lines: LineData[]): void {
    this._lines = lines;
    this._requestUpdate();
  }

  updateRays(rays: RayData[]): void {
    this._rays = rays;
    this._requestUpdate();
  }

  updateFibs(fibs: FibData[]): void {
    this._fibs = fibs;
    this._requestUpdate();
  }

  updateSessionBands(bands: SessionBandData[]): void {
    this._sessionBands = bands;
    this._requestUpdate();
  }

  /** `marks` must be in time order. `candleSeconds` is the length of this chart's candles. */
  updateSessionMarks(marks: SessionMarkData[], candleSeconds: number): void {
    this._sessionMarks = marks;
    this._candleSeconds = candleSeconds;
    this._requestUpdate();
  }

  get boxes(): BoxData[] { return this._boxes; }
  get lines(): LineData[] { return this._lines; }
  get rays(): RayData[] { return this._rays; }
  get fibs(): FibData[] { return this._fibs; }
  get sessionBands(): SessionBandData[] { return this._sessionBands; }
  get sessionMarks(): SessionMarkData[] { return this._sessionMarks; }
  get candleSeconds(): number { return this._candleSeconds; }
  get candleTimes(): CandleTime[] { return this._candleTimes; }
  get chart(): IChartApi { return this._chart; }
  get series(): ISeriesApi<'Candlestick'> { return this._series; }

  updateAllViews(): void { /* No-op */ }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }
}

export { DrawingsPrimitive, DrawingsPrimitive as BoxDrawingPrimitive };

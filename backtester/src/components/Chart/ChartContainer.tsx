import { useEffect, useRef, useCallback, useMemo, useState } from 'react';
import * as LightweightCharts from 'lightweight-charts';
import type {
  IChartApi,
  ISeriesApi,
  IPriceLine,
  MouseEventParams,
  Time,
  CandlestickData,
} from 'lightweight-charts';
import { useStore } from '../../store/useStore';
import type { Candle, PlacementStep, Timeframe, ChartBox, ChartLine, ChartRay, ChartFib } from '../../types';
import { DEFAULT_FIB_LEVELS } from '../../types';
import { aggregateCandles } from '../../utils/aggregation';
import { htfProgress, formatRemaining, formatCloseClock } from '../../utils/htfCountdown';
import { measureMove, formatPips, formatPoints, formatSpan, priceFormatFor, type Measurement } from '../../utils/pips';
import { calculateEMA } from '../../utils/tradeCalculations';
import { barsForDays, DEFAULT_CONTEXT_DAYS, lastTradingDays } from '../../utils/contextWindow';
import { isTseSessionHours, isNyseRegularHours, shiftSpan } from '../../utils/timezone';
import { BoxDrawingPrimitive } from './BoxDrawingPlugin';
import type { BoxData, LineData, RayData, FibData, SessionBandData } from './BoxDrawingPlugin';
import { computeExtendedHoursBands } from '../../utils/autoDrawings';

// Subtle background shading for pre/post-market bars — a faint cool-gray wash, low enough
// opacity to read as "background", not compete with candles/indicators drawn on top of it.
const EXTENDED_HOURS_BAND_COLOR = 'rgba(148, 163, 184, 0.05)';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface ChartContainerProps {
  timeframe?: Timeframe;        // Default '1m'
  chartId?: string;             // 'left' | 'right' | 'main' — used to determine which boxes to show
  showTradeOverlay?: boolean;   // Whether to show trade lines/markers (only on the primary chart)
  /** Which dataset this chart renders: the tradable primary, or the continuous reference (CFD). */
  dataSource?: 'primary' | 'reference';
  /** Emits this chart's visible time range when the user pans/zooms (for dual-symbol sync). */
  onVisibleTimeRangeChange?: (r: { from: number; to: number } | null) => void;
  /** Applies an external visible time range (the other chart's), keeping the pair in sync. */
  externalTimeRange?: { from: number; to: number } | null;
}

// Stable empty array — returning a fresh [] from a Zustand selector makes
// useSyncExternalStore see a new reference every render and loop infinitely.
const EMPTY_CANDLES: Candle[] = [];

// ---------------------------------------------------------------------------
// Theme constants
// ---------------------------------------------------------------------------

const COLORS = {
  background: '#0f0f0f',
  text: '#e0e0e0',
  textSecondary: '#888888',
  grid: '#1a1a1a',
  up: '#4ade80',
  down: '#f87171',
  entry: '#3b82f6',
  stopLoss: '#ef4444',
  takeProfit: '#22c55e',
  separator: '#ffffff33',
  placementGuide: 'rgba(255,255,255,0.75)',
} as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Convert our Candle to the lightweight-charts CandlestickData shape. */
function toCandlestickData(c: Candle): CandlestickData<Time> {
  return {
    time: c.time as unknown as Time,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  };
}

/** A human-readable label for each placement step. */
function placementHint(step: PlacementStep): string | null {
  switch (step) {
    case 'entry':
      return 'Click to set entry price';
    case 'stopLoss':
      return 'Click to set stop loss';
    case 'takeProfit':
      return 'Click to adjust take profit';
    case 'confirm':
      return 'Click chart to adjust TP — use panel to confirm';
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// BoxOverlay – transparent div on top of each drawn box for mouse interaction
// ---------------------------------------------------------------------------

type ResizeEdge = 'top' | 'bottom' | 'left' | 'right';

interface BoxOverlayProps {
  box: ChartBox;
  left: number;
  top: number;
  width: number;
  height: number;
  isSelected: boolean;
  onSelect: () => void;
  onDelete: () => void;
  chartRef: React.RefObject<IChartApi | null>;
  seriesRef: React.RefObject<ISeriesApi<'Candlestick'> | null>;
  allCandlesRef: React.RefObject<Candle[]>;
  updateBox: (id: string, updates: Partial<ChartBox>) => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

/** Convert a pixel-x coordinate (relative to the chart container) to the nearest candle timestamp. */
function pixelXToTime(
  chart: IChartApi,
  candles: Candle[],
  px: number,
): number | null {
  if (candles.length === 0) return null;
  const logical = chart.timeScale().coordinateToLogical(px);
  if (logical == null) return null;
  const idx = Math.max(0, Math.min(candles.length - 1, Math.round(logical)));
  return candles[idx].time;
}

/** Convert a pixel-y coordinate (relative to the chart container) to a price. */
function pixelYToPrice(
  series: ISeriesApi<'Candlestick'>,
  py: number,
): number | null {
  return series.coordinateToPrice(py);
}

function BoxOverlay({
  box,
  left,
  top,
  width,
  height,
  isSelected,
  onSelect,
  chartRef,
  seriesRef,
  allCandlesRef,
  updateBox,
  containerRef,
}: BoxOverlayProps) {
  // ---- Move drag ----
  const handleMoveMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect();

    const chart = chartRef.current;
    const series = seriesRef.current;
    const container = containerRef.current;
    if (!chart || !series || !container) return;

    // Disable chart interactions while dragging
    chart.applyOptions({ handleScroll: false, handleScale: false });

    const startMouseX = e.clientX;
    const startMouseY = e.clientY;

    const onMove = (me: MouseEvent) => {
      const dx = me.clientX - startMouseX;
      const dy = me.clientY - startMouseY;

      // Current overlay edges in container-relative pixels
      const origLeft = left;
      const origRight = left + width;
      const origTop = top;
      const origBottom = top + height;

      const newLeft = origLeft + dx;
      const newRight = origRight + dx;
      const newTop = origTop + dy;
      const newBottom = origBottom + dy;

      const candles = allCandlesRef.current;
      const t1 = pixelXToTime(chart, candles, newLeft);
      const t2 = pixelXToTime(chart, candles, newRight);
      const p1 = pixelYToPrice(series, newTop);
      const p2 = pixelYToPrice(series, newBottom);

      if (t1 == null || t2 == null || p1 == null || p2 == null) return;

      updateBox(box.id, {
        startTime: Math.min(t1, t2),
        endTime: Math.max(t1, t2),
        startPrice: Math.min(p1, p2),
        endPrice: Math.max(p1, p2),
      });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      // Re-enable chart interactions
      chart.applyOptions({ handleScroll: true, handleScale: true });
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // ---- Edge resize drag ----
  const startEdgeResize = (e: React.MouseEvent, edge: ResizeEdge) => {
    e.stopPropagation();
    e.preventDefault();

    const chart = chartRef.current;
    const series = seriesRef.current;
    const container = containerRef.current;
    if (!chart || !series || !container) return;

    // Disable chart interactions while resizing
    chart.applyOptions({ handleScroll: false, handleScale: false });

    const rect = container.getBoundingClientRect();

    const onMove = (me: MouseEvent) => {
      const mx = me.clientX - rect.left; // container-relative x
      const my = me.clientY - rect.top;  // container-relative y
      const candles = allCandlesRef.current;

      if (edge === 'left') {
        const newTime = pixelXToTime(chart, candles, mx);
        if (newTime == null) return;
        // startTime is always the smaller time
        updateBox(box.id, {
          startTime: Math.min(newTime, box.endTime),
          endTime: Math.max(newTime, box.endTime),
        });
      } else if (edge === 'right') {
        const newTime = pixelXToTime(chart, candles, mx);
        if (newTime == null) return;
        updateBox(box.id, {
          startTime: Math.min(box.startTime, newTime),
          endTime: Math.max(box.startTime, newTime),
        });
      } else if (edge === 'top') {
        const newPrice = pixelYToPrice(series, my);
        if (newPrice == null) return;
        // In screen coords, top = higher price. startPrice is the lower price.
        updateBox(box.id, {
          startPrice: Math.min(newPrice, box.endPrice),
          endPrice: Math.max(newPrice, box.endPrice),
        });
      } else if (edge === 'bottom') {
        const newPrice = pixelYToPrice(series, my);
        if (newPrice == null) return;
        updateBox(box.id, {
          startPrice: Math.min(box.startPrice, newPrice),
          endPrice: Math.max(box.startPrice, newPrice),
        });
      }
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      // Re-enable chart interactions
      chart.applyOptions({ handleScroll: true, handleScale: true });
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      onMouseDown={handleMoveMouseDown}
      style={{
        position: 'absolute',
        left,
        top,
        width,
        height,
        cursor: isSelected ? 'move' : 'pointer',
        border: isSelected ? '2px solid rgba(255,255,255,0.8)' : 'none',
        borderRadius: 1,
        zIndex: isSelected ? 9 : 7,
        pointerEvents: 'auto',
        boxSizing: 'border-box',
      }}
    >
      {/* Resize handles on edges when selected */}
      {isSelected && (
        <>
          {/* Top edge */}
          <div
            style={{
              position: 'absolute', top: -4, left: 0, right: 0, height: 8,
              cursor: 'ns-resize',
            }}
            onMouseDown={(e) => { e.stopPropagation(); startEdgeResize(e, 'top'); }}
          />
          {/* Bottom edge */}
          <div
            style={{
              position: 'absolute', bottom: -4, left: 0, right: 0, height: 8,
              cursor: 'ns-resize',
            }}
            onMouseDown={(e) => { e.stopPropagation(); startEdgeResize(e, 'bottom'); }}
          />
          {/* Left edge */}
          <div
            style={{
              position: 'absolute', left: -4, top: 0, bottom: 0, width: 8,
              cursor: 'ew-resize',
            }}
            onMouseDown={(e) => { e.stopPropagation(); startEdgeResize(e, 'left'); }}
          />
          {/* Right edge */}
          <div
            style={{
              position: 'absolute', right: -4, top: 0, bottom: 0, width: 8,
              cursor: 'ew-resize',
            }}
            onMouseDown={(e) => { e.stopPropagation(); startEdgeResize(e, 'right'); }}
          />
          {/* Corner handles (visual indicators) */}
          {/* Top-left */}
          <div
            style={{
              position: 'absolute', top: -4, left: -4, width: 8, height: 8,
              backgroundColor: '#fff', border: '1px solid #888', borderRadius: 1,
              cursor: 'nwse-resize', zIndex: 1,
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              const chart = chartRef.current;
              const series = seriesRef.current;
              const container = containerRef.current;
              if (!chart || !series || !container) return;
              chart.applyOptions({ handleScroll: false, handleScale: false });
              const rect = container.getBoundingClientRect();
              const onMove = (me: MouseEvent) => {
                const mx = me.clientX - rect.left;
                const my = me.clientY - rect.top;
                const candles = allCandlesRef.current;
                const newTime = pixelXToTime(chart, candles, mx);
                const newPrice = pixelYToPrice(series, my);
                if (newTime == null || newPrice == null) return;
                updateBox(box.id, {
                  startTime: Math.min(newTime, box.endTime),
                  endTime: Math.max(newTime, box.endTime),
                  startPrice: Math.min(newPrice, box.endPrice),
                  endPrice: Math.max(newPrice, box.endPrice),
                });
              };
              const onUp = () => {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                chart.applyOptions({ handleScroll: true, handleScale: true });
              };
              window.addEventListener('mousemove', onMove);
              window.addEventListener('mouseup', onUp);
            }}
          />
          {/* Top-right */}
          <div
            style={{
              position: 'absolute', top: -4, right: -4, width: 8, height: 8,
              backgroundColor: '#fff', border: '1px solid #888', borderRadius: 1,
              cursor: 'nesw-resize', zIndex: 1,
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              const chart = chartRef.current;
              const series = seriesRef.current;
              const container = containerRef.current;
              if (!chart || !series || !container) return;
              chart.applyOptions({ handleScroll: false, handleScale: false });
              const rect = container.getBoundingClientRect();
              const onMove = (me: MouseEvent) => {
                const mx = me.clientX - rect.left;
                const my = me.clientY - rect.top;
                const candles = allCandlesRef.current;
                const newTime = pixelXToTime(chart, candles, mx);
                const newPrice = pixelYToPrice(series, my);
                if (newTime == null || newPrice == null) return;
                updateBox(box.id, {
                  startTime: Math.min(box.startTime, newTime),
                  endTime: Math.max(box.startTime, newTime),
                  startPrice: Math.min(newPrice, box.endPrice),
                  endPrice: Math.max(newPrice, box.endPrice),
                });
              };
              const onUp = () => {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                chart.applyOptions({ handleScroll: true, handleScale: true });
              };
              window.addEventListener('mousemove', onMove);
              window.addEventListener('mouseup', onUp);
            }}
          />
          {/* Bottom-left */}
          <div
            style={{
              position: 'absolute', bottom: -4, left: -4, width: 8, height: 8,
              backgroundColor: '#fff', border: '1px solid #888', borderRadius: 1,
              cursor: 'nesw-resize', zIndex: 1,
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              const chart = chartRef.current;
              const series = seriesRef.current;
              const container = containerRef.current;
              if (!chart || !series || !container) return;
              chart.applyOptions({ handleScroll: false, handleScale: false });
              const rect = container.getBoundingClientRect();
              const onMove = (me: MouseEvent) => {
                const mx = me.clientX - rect.left;
                const my = me.clientY - rect.top;
                const candles = allCandlesRef.current;
                const newTime = pixelXToTime(chart, candles, mx);
                const newPrice = pixelYToPrice(series, my);
                if (newTime == null || newPrice == null) return;
                updateBox(box.id, {
                  startTime: Math.min(newTime, box.endTime),
                  endTime: Math.max(newTime, box.endTime),
                  startPrice: Math.min(box.startPrice, newPrice),
                  endPrice: Math.max(box.startPrice, newPrice),
                });
              };
              const onUp = () => {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                chart.applyOptions({ handleScroll: true, handleScale: true });
              };
              window.addEventListener('mousemove', onMove);
              window.addEventListener('mouseup', onUp);
            }}
          />
          {/* Bottom-right */}
          <div
            style={{
              position: 'absolute', bottom: -4, right: -4, width: 8, height: 8,
              backgroundColor: '#fff', border: '1px solid #888', borderRadius: 1,
              cursor: 'nwse-resize', zIndex: 1,
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              const chart = chartRef.current;
              const series = seriesRef.current;
              const container = containerRef.current;
              if (!chart || !series || !container) return;
              chart.applyOptions({ handleScroll: false, handleScale: false });
              const rect = container.getBoundingClientRect();
              const onMove = (me: MouseEvent) => {
                const mx = me.clientX - rect.left;
                const my = me.clientY - rect.top;
                const candles = allCandlesRef.current;
                const newTime = pixelXToTime(chart, candles, mx);
                const newPrice = pixelYToPrice(series, my);
                if (newTime == null || newPrice == null) return;
                updateBox(box.id, {
                  startTime: Math.min(box.startTime, newTime),
                  endTime: Math.max(box.startTime, newTime),
                  startPrice: Math.min(box.startPrice, newPrice),
                  endPrice: Math.max(box.startPrice, newPrice),
                });
              };
              const onUp = () => {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                chart.applyOptions({ handleScroll: true, handleScale: true });
              };
              window.addEventListener('mousemove', onMove);
              window.addEventListener('mouseup', onUp);
            }}
          />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// SegmentOverlay – move/edit handles for two-anchor drawings (line / ray / fib)
// A midpoint handle (drag = move the whole thing, click = select) is always shown; the two
// endpoint handles (drag = reshape that anchor) appear when the drawing is selected.
// ---------------------------------------------------------------------------

interface SegmentOverlayProps {
  x1: number; y1: number; x2: number; y2: number;   // anchor pixel coords (CSS space)
  color: string;
  isSelected: boolean;
  onSelect: () => void;
  onUpdate: (u: { startTime?: number; startPrice?: number; endTime?: number; endPrice?: number }) => void;
  chartRef: React.RefObject<IChartApi | null>;
  seriesRef: React.RefObject<ISeriesApi<'Candlestick'> | null>;
  allCandlesRef: React.RefObject<Candle[]>;
  containerRef: React.RefObject<HTMLDivElement | null>;
}

function SegmentOverlay({ x1, y1, x2, y2, color, isSelected, onSelect, onUpdate, chartRef, seriesRef, allCandlesRef, containerRef }: SegmentOverlayProps) {
  // Shared drag setup: disables chart pan/zoom, streams mouse deltas + container-relative
  // coords to `compute`, restores interactions on mouseup.
  const beginDrag = (e: React.MouseEvent, compute: (mx: number, my: number, dx: number, dy: number) => void) => {
    e.stopPropagation();
    e.preventDefault();
    onSelect();
    const chart = chartRef.current, series = seriesRef.current, container = containerRef.current;
    if (!chart || !series || !container) return;
    chart.applyOptions({ handleScroll: false, handleScale: false });
    const rect = container.getBoundingClientRect();
    const startX = e.clientX, startY = e.clientY;
    const onMove = (me: MouseEvent) => compute(me.clientX - rect.left, me.clientY - rect.top, me.clientX - startX, me.clientY - startY);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      chart.applyOptions({ handleScroll: true, handleScale: true });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const dragAnchor = (e: React.MouseEvent, which: 'start' | 'end') => beginDrag(e, (mx, my) => {
    const chart = chartRef.current, series = seriesRef.current;
    if (!chart || !series) return;
    const t = pixelXToTime(chart, allCandlesRef.current, mx);
    const p = pixelYToPrice(series, my);
    if (t == null || p == null) return;
    onUpdate(which === 'start' ? { startTime: t, startPrice: p } : { endTime: t, endPrice: p });
  });

  const dragBody = (e: React.MouseEvent) => {
    const ox1 = x1, oy1 = y1, ox2 = x2, oy2 = y2;
    beginDrag(e, (_mx, _my, dx, dy) => {
      const chart = chartRef.current, series = seriesRef.current;
      if (!chart || !series) return;
      const candles = allCandlesRef.current;
      const t1 = pixelXToTime(chart, candles, ox1 + dx), p1 = pixelYToPrice(series, oy1 + dy);
      const t2 = pixelXToTime(chart, candles, ox2 + dx), p2 = pixelYToPrice(series, oy2 + dy);
      if (t1 == null || p1 == null || t2 == null || p2 == null) return;
      onUpdate({ startTime: t1, startPrice: p1, endTime: t2, endPrice: p2 });
    });
  };

  const anchor = (x: number, y: number, which: 'start' | 'end') => (
    <div
      onMouseDown={(e) => dragAnchor(e, which)}
      style={{
        position: 'absolute', left: x - 6, top: y - 6, width: 12, height: 12, borderRadius: '50%',
        background: '#fff', border: `2px solid ${color}`, cursor: 'crosshair', zIndex: 11,
        pointerEvents: 'auto', boxSizing: 'border-box',
      }}
    />
  );

  return (
    <>
      {/* Midpoint move/select handle (always visible when not drawing) */}
      <div
        onMouseDown={dragBody}
        title="Drag to move · click to select"
        style={{
          position: 'absolute', left: (x1 + x2) / 2 - 6, top: (y1 + y2) / 2 - 6, width: 12, height: 12,
          borderRadius: '50%', background: isSelected ? color : 'rgba(255,255,255,0.5)',
          border: isSelected ? '2px solid #fff' : `1px solid ${color}`, cursor: 'move', zIndex: 10,
          pointerEvents: 'auto', boxSizing: 'border-box',
        }}
      />
      {isSelected && anchor(x1, y1, 'start')}
      {isSelected && anchor(x2, y2, 'end')}
    </>
  );
}

// ---------------------------------------------------------------------------
// Draggable handle for an active/pending trade's stop-loss or take-profit. The visible line
// itself is drawn natively by lightweight-charts (series.createPriceLine, in the price-lines
// effect below) — createPriceLine has no drag support of its own, so this is an invisible,
// full-width hit-region positioned over it. Y-only: a SL/TP level has no time/X component.
// ---------------------------------------------------------------------------

interface TradeLevelHandleProps {
  y: number;               // current CSS-pixel Y position (from series.priceToCoordinate)
  color: string;
  label: string;           // for the title/tooltip only, e.g. "stop-loss"
  chartRef: React.RefObject<IChartApi | null>;
  seriesRef: React.RefObject<ISeriesApi<'Candlestick'> | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** Live, unpersisted update fired on every mousemove — moves the native price line in step
   *  with the drag without hitting IndexedDB/the server on every pixel of motion. */
  onPreview: (price: number) => void;
  /** Fired once on mouseup with the final price — this is what actually persists. */
  onCommit: (price: number) => void;
}

function TradeLevelHandle({ y, color, label, chartRef, seriesRef, containerRef, onPreview, onCommit }: TradeLevelHandleProps) {
  const [dragging, setDragging] = useState(false);

  const handleMouseDown = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const chart = chartRef.current;
    const series = seriesRef.current;
    const container = containerRef.current;
    if (!chart || !series || !container) return;

    chart.applyOptions({ handleScroll: false, handleScale: false });
    setDragging(true);
    const rect = container.getBoundingClientRect();
    let lastPrice: number | null = null;

    const onMove = (me: MouseEvent) => {
      const price = series.coordinateToPrice(me.clientY - rect.top);
      if (price == null) return;
      lastPrice = price;
      onPreview(price);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      chart.applyOptions({ handleScroll: true, handleScale: true });
      setDragging(false);
      if (lastPrice != null) onCommit(lastPrice);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      onMouseDown={handleMouseDown}
      title={`Drag to move ${label}`}
      style={{
        position: 'absolute', left: 0, right: 0, top: y - 4, height: 8,
        cursor: 'ns-resize', pointerEvents: 'auto', zIndex: 9,
        background: dragging ? `${color}33` : 'transparent',
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

function ChartContainer({ timeframe = '1m', chartId, showTradeOverlay = true, dataSource = 'primary', onVisibleTimeRangeChange, externalTimeRange }: ChartContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const markersPluginRef = useRef<LightweightCharts.ISeriesMarkersPluginApi<Time> | null>(null);
  const boxPrimitiveRef = useRef<BoxDrawingPrimitive | null>(null);
  // True while we programmatically apply the partner chart's range (prevents echo loops).
  const applyingExternalRangeRef = useRef(false);

  // Price line refs – we keep handles so we can remove/recreate them.
  const priceLinesRef = useRef<IPriceLine[]>([]);
  // EMA series refs – one LineSeries per visible EMA
  const emaSeriesRef = useRef<Map<string, ISeriesApi<'Line'>>>(new Map());
  // Track previous candle count to only auto-scroll on first load
  const prevCandleCountRef = useRef(0);
  // Ref for allCandles to use in mouse handlers without stale closures
  const allCandlesRef = useRef<Candle[]>([]);

  // Drawing state: drag-based box drawing
  const [isDragDrawing, setIsDragDrawing] = useState(false);
  const [dragStartPx, setDragStartPx] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrentPx, setDragCurrentPx] = useState<{ x: number; y: number } | null>(null);
  const dragDrawingRef = useRef(false); // avoid stale closures in mousemove/mouseup

  // Box selection & interaction state
  const [selectedBoxId, setSelectedBoxId] = useState<string | null>(null);
  // Line/ray/fib (two-anchor "segment") selection
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(null);
  // Bump this counter to force overlay re-render when chart viewport changes
  const [, setOverlayTick] = useState(0);
  // Two-click drawing state for lines/rays (start point captured, waiting for end point)
  const [lineDrawStart, setLineDrawStart] = useState<{ time: number; price: number } | null>(null);
  /** Result of the last completed measurement, shown until the next one or Escape. */
  const [measurement, setMeasurement] = useState<
    { from: { time: number; price: number }; to: { time: number; price: number }; result: Measurement } | null
  >(null);

  // Store selectors -----------------------------------------------------------
  // Reference charts read the (derived) reference window; primary charts read the tradable window.
  const visibleCandles = useStore((s) =>
    dataSource === 'reference' ? (s.reference?.visibleCandles ?? EMPTY_CANDLES) : s.visibleCandles);
  // The instrument this pane is showing — decides the pip convention for the measure tool.
  const paneSymbol = useStore((s) =>
    dataSource === 'reference' ? (s.reference?.symbol ?? '') : s.symbol) ?? '';
  // ...and how many decimals its prices are shown to (forex 5 dp / JPY 3 dp, else 2).
  const priceFormat = useMemo(() => priceFormatFor(paneSymbol), [paneSymbol]);
  const loadedPreviousDays = useStore((s) =>
    dataSource === 'reference' ? (s.reference?.previousDaysCandles ?? EMPTY_CANDLES) : s.previousDaysCandles);
  const splitViewEnabled = useStore((s) => s.splitView.enabled);
  // How many trading days THIS pane should show (its own timeframe's configured span).
  const contextDays = useStore((s) => s.contextDaysByTimeframe[timeframe] ?? DEFAULT_CONTEXT_DAYS[timeframe]);
  const instrumentLabel = useStore((s) =>
    dataSource === 'reference' ? (s.reference?.name ?? s.reference?.symbol ?? 'Reference') : s.symbol);
  const placement = useStore((s) => s.placement);
  const activeTrade = useStore((s) => s.activeTrade);
  const adjustActiveTradeLevels = useStore((s) => s.adjustActiveTradeLevels);
  const currentDayTrades = useStore((s) => s.currentDayTrades);
  const isActive = useStore((s) => s.backtest.isActive);

  const setPlacementEntry = useStore((s) => s.setPlacementEntry);
  const setPlacementStopLoss = useStore((s) => s.setPlacementStopLoss);
  const setPlacementTakeProfit = useStore((s) => s.setPlacementTakeProfit);

  // Drawing store selectors
  const autoZones = useStore((s) => s.autoZones);   // CFD gap / swept-liquidity zones (reference chart only)
  const drawingMode = useStore((s) => s.drawingMode);
  const activeDrawingTool = useStore((s) => s.activeDrawingTool);
  const setActiveDrawingTool = useStore((s) => s.setActiveDrawingTool);
  const drawingSettings = useStore((s) => s.drawingSettings);
  const removeBox = useStore((s) => s.removeBox);
  const removeLine = useStore((s) => s.removeLine);
  const removeRay = useStore((s) => s.removeRay);
  const removeFib = useStore((s) => s.removeFib);
  const emas = useStore((s) => s.emas);

  // --------------------------------------------------------------------------
  // Merged & aggregated candle data
  // --------------------------------------------------------------------------
  const displayTimezoneOffset = useStore((s) => s.displayTimezoneOffset);
  const offsetSec = displayTimezoneOffset * 3600;

  // Drawings are stored in UTC; everything on this chart works on its shifted time axis. Convert
  // here, in both directions, so nothing below has to think about it.
  const storedBoxes = useStore((s) => s.boxes);
  const boxes = useMemo(() => storedBoxes.map((d) => shiftSpan(d, offsetSec)), [storedBoxes, offsetSec]);
  const storedLines = useStore((s) => s.lines);
  const lines = useMemo(() => storedLines.map((d) => shiftSpan(d, offsetSec)), [storedLines, offsetSec]);
  const storedRays = useStore((s) => s.rays);
  const rays = useMemo(() => storedRays.map((d) => shiftSpan(d, offsetSec)), [storedRays, offsetSec]);
  const storedFibs = useStore((s) => s.fibs);
  const fibs = useMemo(() => storedFibs.map((d) => shiftSpan(d, offsetSec)), [storedFibs, offsetSec]);
  const storeAddBox = useStore((s) => s.addBox);
  const addBox = useCallback((d: ChartBox) => storeAddBox(shiftSpan(d, -offsetSec)), [storeAddBox, offsetSec]);
  const storeUpdateBox = useStore((s) => s.updateBox);
  const updateBox = useCallback((id: string, u: Partial<ChartBox>) => storeUpdateBox(id, shiftSpan(u, -offsetSec)), [storeUpdateBox, offsetSec]);
  const storeAddLine = useStore((s) => s.addLine);
  const addLine = useCallback((d: ChartLine) => storeAddLine(shiftSpan(d, -offsetSec)), [storeAddLine, offsetSec]);
  const storeUpdateLine = useStore((s) => s.updateLine);
  const updateLine = useCallback((id: string, u: Partial<ChartLine>) => storeUpdateLine(id, shiftSpan(u, -offsetSec)), [storeUpdateLine, offsetSec]);
  const storeAddRay = useStore((s) => s.addRay);
  const addRay = useCallback((d: ChartRay) => storeAddRay(shiftSpan(d, -offsetSec)), [storeAddRay, offsetSec]);
  const storeUpdateRay = useStore((s) => s.updateRay);
  const updateRay = useCallback((id: string, u: Partial<ChartRay>) => storeUpdateRay(id, shiftSpan(u, -offsetSec)), [storeUpdateRay, offsetSec]);
  const storeAddFib = useStore((s) => s.addFib);
  const addFib = useCallback((d: ChartFib) => storeAddFib(shiftSpan(d, -offsetSec)), [storeAddFib, offsetSec]);
  const storeUpdateFib = useStore((s) => s.updateFib);
  const updateFib = useCallback((id: string, u: Partial<ChartFib>) => storeUpdateFib(id, shiftSpan(u, -offsetSec)), [storeUpdateFib, offsetSec]);

  // Split view loads history for the LARGEST timeframe on screen — a weekly pane pulls ~a year —
  // so each pane keeps only its own span (Settings → context days). Re-drawing a year of 1m bars
  // on every reveal made each Next take ~1s. A single chart already loads exactly its own span.
  const previousDaysCandles = useMemo(
    () => (splitViewEnabled && dataSource === 'primary'
      ? lastTradingDays(loadedPreviousDays, contextDays, offsetSec)
      : loadedPreviousDays),
    [splitViewEnabled, dataSource, loadedPreviousDays, contextDays, offsetSec],
  );

  // How far through the higher-timeframe bar the newest revealed 1m candle sits. Null on a 1m
  // pane (nothing to count) or before the first reveal.
  const htf = useMemo(
    () => htfProgress(visibleCandles.length ? visibleCandles[visibleCandles.length - 1].time : null, timeframe),
    [visibleCandles, timeframe],
  );

  // Session hours filter (TSE: 09:00-15:00 JST) and extended-hours filter (NYSE regular hours,
  // DST-aware) — both fixed real-world market facts, independent of the display timezone.
  // Applied to the RAW 1-minute candles BEFORE aggregation below: an aggregated bucket (e.g. '1d')
  // carries a single timestamp that isn't "within" a narrow intraday window, so filtering AFTER
  // aggregating would silently drop every bar at any timeframe coarser than 1m (this is what made
  // the daily view go blank with Pre/Post off). Filtering first means a '1d' bar with Pre/Post off
  // correctly reflects just the regular session's O/H/L/C, and intraday buckets (1h/4h) aggregate
  // only their in-session minutes. Shared with useStore.ts's revealNext so the reveal cursor's
  // skip-ahead can never disagree with what's actually shown.
  const sessionFilterEnabled = useStore((s) => s.sessionFilterEnabled);
  const showExtendedHours = useStore((s) => s.showExtendedHours);
  // includeExtended is explicit (not read from the showExtendedHours global directly) so this
  // can build EITHER extended-hours variant on demand — needed below to give an EMA its own
  // include/exclude-extended-hours setting independent of what the candles themselves show.
  const filterSessionHours = useCallback((candles: Candle[], includeExtended: boolean): Candle[] => {
    let result = candles;
    if (sessionFilterEnabled) result = result.filter(c => isTseSessionHours(c.time));
    if (!includeExtended) result = result.filter(c => isNyseRegularHours(c.time));
    return result;
  }, [sessionFilterEnabled]);

  // Perf: the previous-days context is stable for the whole day, so filter + aggregate + tz-shift
  // it ONCE here instead of reprocessing it on every candle reveal. (Biggest in-loop win, ×2 charts.)
  const ctxDisplay = useMemo<Candle[]>(() => {
    const agg = aggregateCandles(filterSessionHours(previousDaysCandles, showExtendedHours), timeframe);
    return offsetSec === 0 ? agg : agg.map(c => ({ ...c, time: c.time + offsetSec }));
  }, [previousDaysCandles, timeframe, offsetSec, filterSessionHours, showExtendedHours]);

  const allCandles = useMemo<Candle[]>(() => {
    if (timeframe === '1m') {
      // 1m needs no aggregation — only filter + shift the growing revealed tail, then concat the
      // stable context.
      const filteredVis = filterSessionHours(visibleCandles, showExtendedHours);
      const vis = offsetSec === 0 ? filteredVis : filteredVis.map(c => ({ ...c, time: c.time + offsetSec }));
      return ctxDisplay.length ? [...ctxDisplay, ...vis] : vis;
    }
    // Higher timeframes: filter, then aggregate the COMBINED window so a bucket straddling the
    // day boundary isn't split into two same-timestamp candles (which lightweight-charts rejects).
    const agg = aggregateCandles(filterSessionHours([...previousDaysCandles, ...visibleCandles], showExtendedHours), timeframe);
    return offsetSec === 0 ? agg : agg.map(c => ({ ...c, time: c.time + offsetSec }));
  }, [timeframe, ctxDisplay, visibleCandles, previousDaysCandles, offsetSec, filterSessionHours, showExtendedHours]);

  // Keep ref in sync for mouse handlers
  allCandlesRef.current = allCandles;

  // A second, opposite-of-display extended-hours variant — computed only when some visible EMA
  // is actually pinned to the setting OPPOSITE of what's currently shown (e.g. chart showing
  // Pre/Post-excluded candles, but one EMA is configured to include them). Lets an EMA reflect
  // pre/post-market data even while the candles themselves have it hidden, or vice versa.
  const needsAltExtendedVariant = useMemo(
    () => emas.some(e => e.visible && (e.includeExtendedHours ?? true) !== showExtendedHours),
    [emas, showExtendedHours],
  );
  const altIncludeExtended = !showExtendedHours;
  const ctxDisplayAlt = useMemo<Candle[]>(() => {
    if (!needsAltExtendedVariant) return EMPTY_CANDLES;
    const agg = aggregateCandles(filterSessionHours(previousDaysCandles, altIncludeExtended), timeframe);
    return offsetSec === 0 ? agg : agg.map(c => ({ ...c, time: c.time + offsetSec }));
  }, [needsAltExtendedVariant, previousDaysCandles, timeframe, offsetSec, filterSessionHours, altIncludeExtended]);
  const allCandlesAlt = useMemo<Candle[]>(() => {
    if (!needsAltExtendedVariant) return EMPTY_CANDLES;
    if (timeframe === '1m') {
      const filteredVis = filterSessionHours(visibleCandles, altIncludeExtended);
      const vis = offsetSec === 0 ? filteredVis : filteredVis.map(c => ({ ...c, time: c.time + offsetSec }));
      return ctxDisplayAlt.length ? [...ctxDisplayAlt, ...vis] : vis;
    }
    const agg = aggregateCandles(filterSessionHours([...previousDaysCandles, ...visibleCandles], altIncludeExtended), timeframe);
    return offsetSec === 0 ? agg : agg.map(c => ({ ...c, time: c.time + offsetSec }));
  }, [needsAltExtendedVariant, timeframe, ctxDisplayAlt, visibleCandles, previousDaysCandles, offsetSec, filterSessionHours, altIncludeExtended]);

  // The standalone (single) chart owns its own viewport; the dual view syncs ranges instead.
  const isSingleView = !onVisibleTimeRangeChange && !externalTimeRange;

  // Reset the viewport to show this pane's configured number of trading days, anchored to the live
  // edge. Used on first load and whenever the timeframe / configured days change (setData otherwise
  // preserves the old logical range, leaving freshly-loaded context scrolled off to the left).
  const fitToContext = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const len = allCandlesRef.current.length;
    if (len === 0) return;
    const barsToShow = barsForDays(contextDays, timeframe);
    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, len - barsToShow) - 1,
      to: len + 2,
    });
  }, [contextDays, timeframe]);

  // --------------------------------------------------------------------------
  // Chart creation / teardown
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!containerRef.current) return;

    const chart = LightweightCharts.createChart(containerRef.current, {
      autoSize: true,
      layout: {
        background: { type: LightweightCharts.ColorType.Solid, color: COLORS.background },
        textColor: COLORS.text,
        fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
      },
      grid: {
        vertLines: { color: COLORS.grid },
        horzLines: { color: COLORS.grid },
      },
      crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
      },
      rightPriceScale: {
        borderColor: COLORS.grid,
      },
      timeScale: {
        borderColor: COLORS.grid,
        timeVisible: true,
        secondsVisible: false,
      },
    });

    const series = chart.addSeries(LightweightCharts.CandlestickSeries, {
      upColor: COLORS.up,
      downColor: COLORS.down,
      borderUpColor: COLORS.up,
      borderDownColor: COLORS.down,
      wickUpColor: COLORS.up,
      wickDownColor: COLORS.down,
    });

    // Volume histogram, overlaid in the bottom ~30% of the pane (own overlay price scale).
    const volumeSeries = chart.addSeries(LightweightCharts.HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
      priceLineVisible: false,
      lastValueVisible: false,
    });
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.70, bottom: 0 } });
    volumeSeriesRef.current = volumeSeries;

    // Create and attach box drawing primitive
    const boxPrimitive = new BoxDrawingPrimitive(chart, series);
    series.attachPrimitive(boxPrimitive);
    boxPrimitiveRef.current = boxPrimitive;

    chartRef.current = chart;
    seriesRef.current = series;

    return () => {
      markersPluginRef.current = null;
      priceLinesRef.current = [];
      boxPrimitiveRef.current = null;
      chartRef.current = null;
      seriesRef.current = null;
      volumeSeriesRef.current = null;
      emaSeriesRef.current.clear();
      chart.remove();
    };
  }, []);

  // The series outlives the symbol it was created for, so re-apply the price format on a switch
  // (the price scale, crosshair label and price lines all follow it).
  useEffect(() => {
    seriesRef.current?.applyOptions({ priceFormat });
  }, [priceFormat]);

  // --------------------------------------------------------------------------
  // Re-render box overlays when chart viewport changes (scroll / zoom)
  // --------------------------------------------------------------------------
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const handler = () => setOverlayTick((n) => n + 1);
    chart.timeScale().subscribeVisibleLogicalRangeChange(handler);
    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handler);
    };
  }, []);

  // --------------------------------------------------------------------------
  // Dual-symbol time-range sync (link pan/zoom across the two charts).
  // Sync by TIME (not logical index) — the CFD has more/earlier bars, so logical
  // indices would drift. Both charts share the same tz-shifted time space.
  // --------------------------------------------------------------------------
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !onVisibleTimeRangeChange) return;
    const handler = () => {
      if (applyingExternalRangeRef.current) return; // don't echo our own programmatic apply
      const r = chart.timeScale().getVisibleRange();
      if (r) onVisibleTimeRangeChange({ from: r.from as unknown as number, to: r.to as unknown as number });
    };
    chart.timeScale().subscribeVisibleTimeRangeChange(handler);
    return () => chart.timeScale().unsubscribeVisibleTimeRangeChange(handler);
  }, [onVisibleTimeRangeChange]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !externalTimeRange) return;
    const cur = chart.timeScale().getVisibleRange();
    if (cur &&
        Math.abs((cur.from as unknown as number) - externalTimeRange.from) < 1 &&
        Math.abs((cur.to as unknown as number) - externalTimeRange.to) < 1) {
      return; // already aligned — avoids feedback loop
    }
    applyingExternalRangeRef.current = true;
    try {
      chart.timeScale().setVisibleRange({
        from: externalTimeRange.from as unknown as Time,
        to: externalTimeRange.to as unknown as Time,
      });
    } catch { /* setVisibleRange clamps/throws when outside loaded data — ignore */ }
    requestAnimationFrame(() => { applyingExternalRangeRef.current = false; });
  }, [externalTimeRange]);

  // --------------------------------------------------------------------------
  // Update boxes on the primitive when store boxes change
  // --------------------------------------------------------------------------
  useEffect(() => {
    // Keep the primitive's candle timestamps in lock-step with the drawings we're about to hand it.
    // Boxes and candleTimes are otherwise updated by separate effects, so on a day change the new
    // day's boxes could map against the PREVIOUS day's candles — any box whose end then lands past
    // that stale set gets clamped to the data edge, i.e. the gap box "bleeds" across the chart.
    boxPrimitiveRef.current?.updateCandleTimes(allCandlesRef.current);

    const chartBoxes: BoxData[] = boxes
      .filter((b) => {
        // Show all boxes if syncAcrossCharts is true, otherwise only boxes for this chart
        // For now, show all boxes on all charts (sync is default)
        return b.syncAcrossCharts || chartId === 'main' || chartId === undefined;
      })
      .map((b) => ({
        id: b.id,
        startTime: b.startTime,
        endTime: b.endTime,
        startPrice: b.startPrice,
        endPrice: b.endPrice,
        fillColor: b.fillColor,
        borderColor: b.borderColor,
        opacity: b.opacity,
        label: b.label,
      }));
    // Auto-drawings (daily open gap + last-4-weeks OHLC levels) render on the MAIN/primary
    // chart — the one you trade on — not the reference. Not persisted.
    // autoZones are computed from RAW-UTC day candles, so shift them into the chart's
    // tz-display time space (offsetSec) to line up with the (shifted) candles.
    const autoBoxes: BoxData[] = dataSource !== 'reference'
      ? autoZones.map((b) => ({
          id: b.id, startTime: b.startTime + offsetSec, endTime: b.endTime + offsetSec,
          startPrice: b.startPrice, endPrice: b.endPrice,
          fillColor: b.fillColor, borderColor: b.borderColor, opacity: b.opacity,
          label: b.label, labelRight: b.labelRight, lineLevel: b.lineLevel,
        }))
      : [];
    boxPrimitiveRef.current?.updateBoxes([...chartBoxes, ...autoBoxes]);

    // Pre/post-market background shading — only meaningful (and only computed) while Pre/Post
    // is actually showing extended-hours bars; classified on RAW 1-minute data (same reasoning
    // as the display filter itself — a coarser aggregated candle's single timestamp isn't
    // "within" a narrow window), then shifted into display time to line up with the candles.
    const sessionBands: SessionBandData[] = showExtendedHours
      ? computeExtendedHoursBands([...previousDaysCandles, ...visibleCandles]).map((b) => ({
          startTime: b.startTime + offsetSec, endTime: b.endTime + offsetSec,
          fillColor: EXTENDED_HOURS_BAND_COLOR,
        }))
      : [];
    boxPrimitiveRef.current?.updateSessionBands(sessionBands);

    // Lines
    const syncFilter = (item: { syncAcrossCharts: boolean }) =>
      item.syncAcrossCharts || chartId === 'main' || chartId === undefined;

    const chartLines: LineData[] = lines.filter(syncFilter).map(l => ({
      id: l.id, startTime: l.startTime, startPrice: l.startPrice,
      endTime: l.endTime, endPrice: l.endPrice,
      color: l.color, lineWidth: l.lineWidth, lineStyle: l.lineStyle,
    }));
    boxPrimitiveRef.current?.updateLines(chartLines);

    // Rays
    const chartRays: RayData[] = rays.filter(syncFilter).map(r => ({
      id: r.id, startTime: r.startTime, startPrice: r.startPrice,
      endTime: r.endTime, endPrice: r.endPrice,
      color: r.color, lineWidth: r.lineWidth, lineStyle: r.lineStyle,
    }));
    boxPrimitiveRef.current?.updateRays(chartRays);

    // Fibs
    const chartFibs: FibData[] = fibs.filter(syncFilter).map(f => ({
      id: f.id, startTime: f.startTime, startPrice: f.startPrice,
      endTime: f.endTime, endPrice: f.endPrice, levels: f.levels,
      color: f.color, lineWidth: f.lineWidth, lineStyle: f.lineStyle,
    }));
    boxPrimitiveRef.current?.updateFibs(chartFibs);
    // Depend on allCandles too: whenever the candle set changes (reveal, context growth, split-view
    // re-slice) we re-sync the primitive's candle list AND re-map the drawings together, so a box's
    // time→pixel mapping is never computed against a stale candle list (the split-view bleed).
  }, [boxes, autoZones, dataSource, lines, rays, fibs, chartId, offsetSec, allCandles, showExtendedHours, previousDaysCandles, visibleCandles]);

  // --------------------------------------------------------------------------
  // Disable chart panning/scrolling when drawing mode is active
  // --------------------------------------------------------------------------
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    if (drawingMode && placement.step === 'idle') {
      // Disable all mouse-driven chart interactions so drag = draw box
      chart.applyOptions({
        handleScroll: false,
        handleScale: false,
      });
    } else {
      // Re-enable normal chart interactions
      chart.applyOptions({
        handleScroll: true,
        handleScale: true,
      });
    }
  }, [drawingMode, placement.step]);

  // --------------------------------------------------------------------------
  // Clear drag state when drawing mode is turned off, and deselect when turned on
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!drawingMode) {
      setIsDragDrawing(false);
      setDragStartPx(null);
      setDragCurrentPx(null);
      dragDrawingRef.current = false;
    } else {
      // Deselect any drawing when entering drawing mode (overlays are hidden)
      setSelectedBoxId(null);
      setSelectedSegmentId(null);
    }
  }, [drawingMode]);

  // --------------------------------------------------------------------------
  // Clear selection if the selected box no longer exists
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (selectedBoxId && !boxes.find((b) => b.id === selectedBoxId)) {
      setSelectedBoxId(null);
    }
  }, [boxes, selectedBoxId]);

  useEffect(() => {
    if (selectedSegmentId
      && !lines.some((l) => l.id === selectedSegmentId)
      && !rays.some((r) => r.id === selectedSegmentId)
      && !fibs.some((f) => f.id === selectedSegmentId)) {
      setSelectedSegmentId(null);
    }
  }, [lines, rays, fibs, selectedSegmentId]);

  // --------------------------------------------------------------------------
  // Delete selected box via Delete / Backspace key
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (!selectedBoxId && !selectedSegmentId) return;
    const handleKey = (e: KeyboardEvent) => {
      // Don't act if the user is typing in an input or textarea
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedBoxId) { removeBox(selectedBoxId); setSelectedBoxId(null); }
        if (selectedSegmentId) {
          if (lines.some((l) => l.id === selectedSegmentId)) removeLine(selectedSegmentId);
          else if (rays.some((r) => r.id === selectedSegmentId)) removeRay(selectedSegmentId);
          else if (fibs.some((f) => f.id === selectedSegmentId)) removeFib(selectedSegmentId);
          setSelectedSegmentId(null);
        }
      }
      if (e.key === 'Escape') { setSelectedBoxId(null); setSelectedSegmentId(null); }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [selectedBoxId, selectedSegmentId, removeBox, removeLine, removeRay, removeFib, lines, rays, fibs]);

  // --------------------------------------------------------------------------
  // Deselect box when clicking on empty chart area
  // --------------------------------------------------------------------------
  const handleContainerClick = useCallback(() => {
    setSelectedBoxId(null);
    setSelectedSegmentId(null);
  }, []);

  // --------------------------------------------------------------------------
  // Drag-based box drawing: mousedown / mousemove / mouseup
  // --------------------------------------------------------------------------
  const handleDrawMouseDown = useCallback((e: React.MouseEvent) => {
    if (!drawingMode || placement.step !== 'idle') return;
    const container = containerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    setDragStartPx({ x, y });
    setDragCurrentPx({ x, y });
    setIsDragDrawing(true);
    dragDrawingRef.current = true;
  }, [drawingMode, placement.step]);

  useEffect(() => {
    if (!isDragDrawing) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!dragDrawingRef.current) return;
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      setDragCurrentPx({
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      });
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (!dragDrawingRef.current) return;
      dragDrawingRef.current = false;
      setIsDragDrawing(false);

      const chart = chartRef.current;
      const series = seriesRef.current;
      const container = containerRef.current;
      if (!chart || !series || !container || !dragStartPx) {
        setDragStartPx(null);
        setDragCurrentPx(null);
        return;
      }

      const rect = container.getBoundingClientRect();
      const endX = e.clientX - rect.left;
      const endY = e.clientY - rect.top;

      // Minimum drag distance (prevent accidental tiny boxes)
      if (Math.abs(endX - dragStartPx.x) < 5 || Math.abs(endY - dragStartPx.y) < 5) {
        setDragStartPx(null);
        setDragCurrentPx(null);
        return;
      }

      // Convert pixel coordinates to time/price
      // Use logical index → time conversion which is more reliable than coordinateToTime
      // (coordinateToTime returns null if not exactly on a data point)
      const ts = chart.timeScale();
      const startLogical = ts.coordinateToLogical(dragStartPx.x);
      const endLogical = ts.coordinateToLogical(endX);
      const startPrice = series.coordinateToPrice(dragStartPx.y);
      const endPrice = series.coordinateToPrice(endY);

      if (startLogical == null || endLogical == null || startPrice == null || endPrice == null) {
        setDragStartPx(null);
        setDragCurrentPx(null);
        return;
      }

      // Convert logical indices to time by finding the nearest candle
      // The logical range maps directly to data indices
      const visibleRange = ts.getVisibleLogicalRange();
      if (!visibleRange) {
        setDragStartPx(null);
        setDragCurrentPx(null);
        return;
      }

      // We need to find times from the data. Use the series data to map logical index → time.
      // logical index 0 = first data point, 1 = second, etc.
      const candles = allCandlesRef.current;
      const dataLen = candles.length;
      const clampIdx = (logical: number) => Math.max(0, Math.min(dataLen - 1, Math.round(logical)));
      const startIdx = clampIdx(startLogical);
      const endIdx = clampIdx(endLogical);

      if (dataLen === 0) {
        setDragStartPx(null);
        setDragCurrentPx(null);
        return;
      }

      const t1 = candles[startIdx].time;
      const t2 = candles[endIdx].time;

      const box: ChartBox = {
        id: crypto.randomUUID(),
        startTime: Math.min(t1, t2),
        endTime: Math.max(t1, t2),
        startPrice: Math.min(startPrice, endPrice),
        endPrice: Math.max(startPrice, endPrice),
        fillColor: drawingSettings.fillColor,
        borderColor: drawingSettings.borderColor,
        opacity: drawingSettings.opacity,
        zoneTags: [], // Will be populated by store's addBox from activeZoneTags
        syncAcrossCharts: drawingSettings.syncAcrossCharts,
      };
      addBox(box);
      setActiveDrawingTool(null);   // exit box tool so the new box is immediately selectable/editable

      setDragStartPx(null);
      setDragCurrentPx(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragDrawing, dragStartPx, drawingSettings, addBox, setActiveDrawingTool]);

  // Preview box rectangle (pixel-space overlay)
  const previewBox = (isDragDrawing && dragStartPx && dragCurrentPx) ? {
    left: Math.min(dragStartPx.x, dragCurrentPx.x),
    top: Math.min(dragStartPx.y, dragCurrentPx.y),
    width: Math.abs(dragCurrentPx.x - dragStartPx.x),
    height: Math.abs(dragCurrentPx.y - dragStartPx.y),
  } : null;

  // --------------------------------------------------------------------------
  // Click handler (trade placement + box drawing)
  // --------------------------------------------------------------------------
  // Clear line/ray draw start when tool changes or drawing mode turns off
  useEffect(() => {
    setLineDrawStart(null);
  }, [activeDrawingTool, drawingMode]);

  // A measurement belongs to the instrument it was taken on — drop it when that changes.
  useEffect(() => { setMeasurement(null); }, [paneSymbol]);

  // Escape clears the readout (the toolbar's own Escape handling only cancels placement).
  useEffect(() => {
    if (!measurement) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMeasurement(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [measurement]);

  const handleClick = useCallback(
    (param: MouseEventParams<Time>) => {
      if (!isActive) return;

      const series = seriesRef.current;
      if (!series || !param.point || !param.time) return;

      const price = series.coordinateToPrice(param.point.y);
      if (price === null) return;

      const time = param.time as unknown as number;

      // Measure: two-click ruler. Transient — nothing is persisted, so it never touches the
      // drawings store; the readout simply replaces itself on the next measurement.
      if (activeDrawingTool === 'measure' && placement.step === 'idle') {
        if (!lineDrawStart) {
          setLineDrawStart({ time, price });
          setMeasurement(null);
        } else {
          const from = lineDrawStart;
          const to = { time, price };
          // Anchor times are the chart's tz-shifted axis times; the span is a difference, so the
          // shift cancels and no conversion back to UTC is needed.
          setMeasurement({ from, to, result: measureMove(from, to, paneSymbol) });
          setLineDrawStart(null);
          setActiveDrawingTool(null);   // same as the other tools: one shape per activation
        }
        return;
      }

      // Line/ray/fib drawing: two-click (start point → end point)
      if ((activeDrawingTool === 'line' || activeDrawingTool === 'ray' || activeDrawingTool === 'fib') && placement.step === 'idle') {
        if (!lineDrawStart) {
          setLineDrawStart({ time, price });
        } else {
          if (activeDrawingTool === 'line') {
            addLine({
              id: crypto.randomUUID(),
              startTime: lineDrawStart.time,
              startPrice: lineDrawStart.price,
              endTime: time,
              endPrice: price,
              color: drawingSettings.borderColor,
              lineWidth: 2,
              lineStyle: 'solid',
              syncAcrossCharts: drawingSettings.syncAcrossCharts,
            });
          } else if (activeDrawingTool === 'ray') {
            addRay({
              id: crypto.randomUUID(),
              startTime: lineDrawStart.time,
              startPrice: lineDrawStart.price,
              endTime: time,
              endPrice: price,
              color: drawingSettings.borderColor,
              lineWidth: 2,
              lineStyle: 'solid',
              syncAcrossCharts: drawingSettings.syncAcrossCharts,
            });
          } else {
            // Fibonacci retracement: anchor 1 (start of move, 100%) → anchor 2 (end, 0%)
            addFib({
              id: crypto.randomUUID(),
              startTime: lineDrawStart.time,
              startPrice: lineDrawStart.price,
              endTime: time,
              endPrice: price,
              levels: DEFAULT_FIB_LEVELS,
              color: drawingSettings.borderColor,
              lineWidth: 1,
              lineStyle: 'solid',
              syncAcrossCharts: drawingSettings.syncAcrossCharts,
            });
          }
          setLineDrawStart(null);
          // Exit the drawing tool so the shape is immediately selectable/editable — otherwise the
          // next click would just start ANOTHER drawing instead of selecting this one. Re-click the
          // tool to draw again (standard charting behaviour).
          setActiveDrawingTool(null);
        }
        return;
      }

      // Box drawing handled by drag — skip clicks
      if (activeDrawingTool === 'box' && placement.step === 'idle') return;

      // Trade placement
      if (placement.step === 'idle') return;

      switch (placement.step) {
        case 'entry':
          // `time` is the chart's tz-shifted axis time; store entry time in raw UTC so it
          // matches candle/fill/exit times used everywhere else in the store.
          setPlacementEntry(price, time - offsetSec);
          break;
        case 'stopLoss':
          setPlacementStopLoss(price);
          break;
        case 'takeProfit':
        case 'confirm':
          setPlacementTakeProfit(price);
          break;
      }
    },
    [isActive, placement.step, activeDrawingTool, drawingMode, lineDrawStart, drawingSettings, paneSymbol, addLine, addRay, addFib, setActiveDrawingTool, setPlacementEntry, setPlacementStopLoss, setPlacementTakeProfit],
  );

  // Subscribe / unsubscribe click handler
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    chart.subscribeClick(handleClick);
    return () => {
      chart.unsubscribeClick(handleClick);
    };
  }, [handleClick]);

  // --------------------------------------------------------------------------
  // Update candle data
  // --------------------------------------------------------------------------
  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;

    if (allCandles.length === 0) {
      series.setData([]);
      volumeSeriesRef.current?.setData([]);
      return;
    }

    const data = allCandles.map(toCandlestickData);
    series.setData(data);

    // Volume histogram, coloured by candle direction.
    volumeSeriesRef.current?.setData(
      allCandles.map((c) => ({
        time: c.time as unknown as Time,
        value: c.volume ?? 0,
        color: c.close >= c.open ? 'rgba(74,222,128,0.45)' : 'rgba(248,113,113,0.45)',
      })),
    );

    // Update candle timestamps on the drawing primitive for time→pixel mapping
    boxPrimitiveRef.current?.updateCandleTimes(allCandles);

    // Only set the viewport on first load (0 → some candles), not on every reveal —
    // let the user keep their scroll/zoom as the day plays out. Single view fits to the
    // context count; the dual view scrolls to the live edge and lets range-sync take over.
    if (prevCandleCountRef.current === 0 && allCandles.length > 0) {
      if (isSingleView) fitToContext();
      else chart.timeScale().scrollToRealTime();
    }
    prevCandleCountRef.current = allCandles.length;
  }, [allCandles, isSingleView, fitToContext]);

  // Re-fit the viewport when the context window itself changes — i.e. on timeframe switch,
  // context-size change, or day change (all of which re-slice `previousDaysCandles`), but NOT
  // on candle reveal (which only grows `visibleCandles`, so the user keeps their scroll/zoom).
  // Keying on previousDaysCandles is essential: setPreviousDayCount loads years async, so a
  // timeframe switch settles over two renders and we must fit once the real context arrives.
  useEffect(() => {
    if (!isSingleView) return;
    fitToContext();
  }, [previousDaysCandles, timeframe, contextDays, isSingleView, fitToContext]);

  // --------------------------------------------------------------------------
  // Price lines: active trade + placement in-progress
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (showTradeOverlay === false) return;

    const series = seriesRef.current;
    if (!series) return;

    // Remove existing price lines.
    for (const pl of priceLinesRef.current) {
      series.removePriceLine(pl);
    }
    priceLinesRef.current = [];

    const createLine = (
      price: number,
      color: string,
      title: string,
      style: LightweightCharts.LineStyle = LightweightCharts.LineStyle.Solid,
    ): void => {
      const pl = series.createPriceLine({
        price,
        color,
        lineWidth: 1,
        lineStyle: style,
        lineVisible: true,
        axisLabelVisible: true,
        title,
      });
      priceLinesRef.current.push(pl);
    };

    // --- Active trade lines (solid) ---
    if (activeTrade && activeTrade.status === 'active') {
      createLine(activeTrade.entryPrice, COLORS.entry, 'Entry');
      createLine(activeTrade.stopLoss, COLORS.stopLoss, 'SL');
      if (activeTrade.takeProfit != null) {
        createLine(activeTrade.takeProfit, COLORS.takeProfit, 'TP');
      }
    }

    // --- Pending order lines (dotted) ---
    if (activeTrade && activeTrade.status === 'pending') {
      const dotted = LightweightCharts.LineStyle.Dotted;
      createLine(activeTrade.entryPrice, '#fb923c', 'Pending Entry', dotted);
      createLine(activeTrade.stopLoss, COLORS.stopLoss, 'SL', dotted);
      if (activeTrade.takeProfit != null) {
        createLine(activeTrade.takeProfit, COLORS.takeProfit, 'TP', dotted);
      }
    }

    // --- Placement in-progress lines ---
    if (placement.step !== 'idle') {
      const dashed = LightweightCharts.LineStyle.Dashed;

      if (placement.entryPrice != null) {
        createLine(placement.entryPrice, COLORS.entry, 'Entry', dashed);
      }
      if (placement.stopLoss != null) {
        createLine(placement.stopLoss, COLORS.stopLoss, 'SL', dashed);
      }
      if (placement.takeProfit != null) {
        createLine(placement.takeProfit, COLORS.takeProfit, 'TP', dashed);
      }
    }
  }, [activeTrade, placement, showTradeOverlay]);

  // --------------------------------------------------------------------------
  // Markers: completed trades + day separator
  // --------------------------------------------------------------------------
  useEffect(() => {
    if (showTradeOverlay === false) return;

    const series = seriesRef.current;
    if (!series) return;

    const markers: LightweightCharts.SeriesMarker<Time>[] = [];

    // Store candle/trade times are raw UTC; the chart axis is tz-shifted. Convert to chart
    // space for placement. (Comparisons below stay in raw space — both sides are raw.)
    const toChart = (t: number): Time => (t + offsetSec) as unknown as Time;

    // --- Day separator marker ---
    if (previousDaysCandles.length > 0 && visibleCandles.length > 0) {
      const separatorTime = toChart(visibleCandles[0].time);
      markers.push({
        time: separatorTime,
        position: 'aboveBar',
        shape: 'arrowDown',
        color: COLORS.separator,
        id: 'day-separator',
        text: 'Today',
        size: 0.5,
      });
    }

    // --- Trade markers (only for candles that have been revealed) ---
    // Determine the latest visible timestamp so we don't show future markers
    const lastVisibleTime = visibleCandles.length > 0
      ? visibleCandles[visibleCandles.length - 1].time
      : 0;

    for (const trade of currentDayTrades) {
      if (!trade.legs || trade.legs.length === 0) {
        // Legacy trade without legs — show simple entry/exit markers
        if (trade.status === 'closed' && trade.exitTime != null && trade.exitPrice != null) {
          const isWin = (trade.pnl ?? 0) > 0;
          if (trade.entryTime <= lastVisibleTime) {
            markers.push({
              time: toChart(trade.entryTime),
              position: trade.direction === 'long' ? 'belowBar' : 'aboveBar',
              shape: trade.direction === 'long' ? 'arrowUp' : 'arrowDown',
              color: COLORS.entry,
              id: `trade-entry-${trade.id}`,
              text: `${trade.direction === 'long' ? 'L' : 'S'} @ ${trade.entryPrice.toFixed(priceFormat.precision)}`,
              size: 1,
            });
          }
          if (trade.exitTime <= lastVisibleTime) {
            markers.push({
              time: toChart(trade.exitTime),
              position: trade.direction === 'long' ? 'aboveBar' : 'belowBar',
              shape: isWin ? 'arrowUp' : 'arrowDown',
              color: isWin ? COLORS.up : COLORS.down,
              id: `trade-exit-${trade.id}`,
              text: `${isWin ? 'W' : 'L'} @ ${trade.exitPrice.toFixed(priceFormat.precision)}`,
              size: 1,
            });
          }
        }
        continue;
      }

      // Trade with legs — only show legs whose time is within revealed candles
      for (let li = 0; li < trade.legs.length; li++) {
        const leg = trade.legs[li];

        // Skip legs that are in the future (not yet revealed)
        if (leg.time > lastVisibleTime) continue;

        const isEntry = leg.type === 'entry' || leg.type === 'reentry';
        const isPartialExit = leg.type === 'partial_exit';
        const isFinalExit = leg.type === 'final_exit';

        let color: string = COLORS.entry;
        let shape: 'arrowUp' | 'arrowDown' = trade.direction === 'long' ? 'arrowUp' : 'arrowDown';
        let position: 'aboveBar' | 'belowBar' = trade.direction === 'long' ? 'belowBar' : 'aboveBar';
        let label = '';

        if (isEntry) {
          color = leg.type === 'reentry' ? '#818cf8' : COLORS.entry;
          shape = trade.direction === 'long' ? 'arrowUp' : 'arrowDown';
          position = trade.direction === 'long' ? 'belowBar' : 'aboveBar';
          label = `${leg.type === 'reentry' ? 'RE' : trade.direction === 'long' ? 'L' : 'S'} x${leg.size.toFixed(2)} @ ${leg.price.toFixed(priceFormat.precision)}`;
        } else if (isPartialExit) {
          color = '#fb923c';
          shape = trade.direction === 'long' ? 'arrowDown' : 'arrowUp';
          position = trade.direction === 'long' ? 'aboveBar' : 'belowBar';
          label = `PE x${leg.size.toFixed(2)} @ ${leg.price.toFixed(priceFormat.precision)}`;
        } else if (isFinalExit) {
          const isWin = (trade.pnl ?? 0) > 0;
          color = isWin ? COLORS.up : COLORS.down;
          shape = isWin ? 'arrowUp' : 'arrowDown';
          position = trade.direction === 'long' ? 'aboveBar' : 'belowBar';
          label = `${isWin ? 'W' : 'L'} x${leg.size.toFixed(2)} @ ${leg.price.toFixed(priceFormat.precision)}`;
        }

        markers.push({
          time: toChart(leg.time),
          position,
          shape,
          color,
          id: `trade-${trade.id}-leg-${li}`,
          text: label,
          size: isEntry && leg.type !== 'reentry' ? 1 : 0.7,
        });
      }
    }

    // Sort markers by time (required by lightweight-charts).
    markers.sort((a, b) => (a.time as unknown as number) - (b.time as unknown as number));

    // Use the createSeriesMarkers plugin API (v5).
    if (markersPluginRef.current) {
      markersPluginRef.current.setMarkers(markers);
    } else {
      markersPluginRef.current = LightweightCharts.createSeriesMarkers(series, markers);
    }
  }, [currentDayTrades, previousDaysCandles, visibleCandles, showTradeOverlay, offsetSec, priceFormat.precision]);

  // --------------------------------------------------------------------------
  // EMA overlays
  // --------------------------------------------------------------------------
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    const map = emaSeriesRef.current;
    if (!chart || !series) return;

    const visibleEMAs = emas.filter(e => e.visible);
    const activeIds = new Set(visibleEMAs.map(e => e.id));

    // Remove series for EMAs that were deleted or hidden
    for (const [id, lineSeries] of map.entries()) {
      if (!activeIds.has(id)) {
        chart.removeSeries(lineSeries);
        map.delete(id);
      }
    }

    if (allCandles.length === 0 && allCandlesAlt.length === 0) return;

    // Add or update series for each visible EMA. Each one uses ITS OWN includeExtendedHours
    // setting (defaulting true for EMAs saved before this existed) rather than always following
    // the chart's current Pre/Post display — that's what lets one EMA reflect pre/post-market
    // data while another (or the candles themselves) excludes it.
    for (const ema of visibleEMAs) {
      const includeExtended = ema.includeExtendedHours ?? true;
      const source = includeExtended === showExtendedHours ? allCandles : allCandlesAlt;
      const data = calculateEMA(source, ema.period);
      if (data.length === 0) continue;

      let lineSeries = map.get(ema.id);
      if (!lineSeries) {
        lineSeries = chart.addSeries(LightweightCharts.LineSeries, {
          color: ema.color,
          lineWidth: ema.lineWidth as 1 | 2 | 3 | 4,
          lastValueVisible: true,
          priceLineVisible: false,
          priceFormat,
        });
        map.set(ema.id, lineSeries);
      } else {
        lineSeries.applyOptions({ color: ema.color, lineWidth: ema.lineWidth as 1 | 2 | 3 | 4, priceFormat });
      }
      lineSeries.setData(data as LightweightCharts.LineData<Time>[]);
    }
  }, [emas, allCandles, allCandlesAlt, showExtendedHours, priceFormat]);

  // --------------------------------------------------------------------------
  // Hints
  // --------------------------------------------------------------------------
  const hint = showTradeOverlay ? placementHint(placement.step) : null;

  const drawHint = !drawingMode ? null
    : activeDrawingTool === 'box'
      ? (isDragDrawing ? 'Release to create box' : 'Click and drag to draw a box')
    : activeDrawingTool === 'line'
      ? (lineDrawStart ? 'Click to set end point of line' : 'Click to set start point of line')
    : activeDrawingTool === 'ray'
      ? (lineDrawStart ? 'Click to set direction of ray' : 'Click to set origin of ray')
    : activeDrawingTool === 'fib'
      ? (lineDrawStart ? 'Click the END of the move (0%)' : 'Click the START of the move (100%)')
    : null;

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      <div
        ref={containerRef}
        onMouseDown={handleDrawMouseDown}
        style={{
          width: '100%',
          height: '100%',
          cursor: drawingMode && placement.step === 'idle' ? 'crosshair' : undefined,
        }}
      />

      {/* Box drawing preview rectangle */}
      {previewBox && (
        <div style={{
          position: 'absolute',
          left: previewBox.left,
          top: previewBox.top,
          width: previewBox.width,
          height: previewBox.height,
          backgroundColor: drawingSettings.fillColor,
          opacity: drawingSettings.opacity,
          border: `2px solid ${drawingSettings.borderColor}`,
          pointerEvents: 'none',
          zIndex: 8,
        }} />
      )}

      {/* Box interaction overlays — transparent divs for select / move / resize */}
      {!isDragDrawing && !drawingMode && allCandles.length > 0 && boxes.map((box) => {
        // Only show overlay for boxes visible on this chart
        if (!box.syncAcrossCharts && chartId !== 'main' && chartId !== undefined) return null;

        const chart = chartRef.current;
        const series = seriesRef.current;
        if (!chart || !series) return null;

        // Convert time/price to pixel coordinates (CSS / media coordinates)
        const x1 = chart.timeScale().timeToCoordinate(box.startTime as unknown as Time);
        const x2 = chart.timeScale().timeToCoordinate(box.endTime as unknown as Time);
        const y1 = series.priceToCoordinate(box.startPrice);
        const y2 = series.priceToCoordinate(box.endPrice);

        if (x1 == null || x2 == null || y1 == null || y2 == null) return null;

        const olLeft = Math.min(x1, x2);
        const olTop = Math.min(y1, y2);
        const olWidth = Math.abs(x2 - x1);
        const olHeight = Math.abs(y2 - y1);

        // Skip tiny / collapsed boxes that would be unclickable
        if (olWidth < 2 || olHeight < 2) return null;

        return (
          <BoxOverlay
            key={box.id}
            box={box}
            left={olLeft}
            top={olTop}
            width={olWidth}
            height={olHeight}
            isSelected={selectedBoxId === box.id}
            onSelect={() => setSelectedBoxId(box.id)}
            onDelete={() => { removeBox(box.id); setSelectedBoxId(null); }}
            chartRef={chartRef}
            seriesRef={seriesRef}
            allCandlesRef={allCandlesRef}
            updateBox={updateBox}
            containerRef={containerRef}
          />
        );
      })}

      {/* Line / ray / fib move + edit handles (midpoint = move/select, endpoints when selected) */}
      {!isDragDrawing && !drawingMode && allCandles.length > 0 && (() => {
        const chart = chartRef.current;
        const series = seriesRef.current;
        if (!chart || !series) return null;
        const segs = [
          ...lines.map((l) => ({ ...l, kind: 'line' as const })),
          ...rays.map((r) => ({ ...r, kind: 'ray' as const })),
          ...fibs.map((f) => ({ ...f, kind: 'fib' as const })),
        ];
        return segs.map((seg) => {
          if (!seg.syncAcrossCharts && chartId !== 'main' && chartId !== undefined) return null;
          const x1 = chart.timeScale().timeToCoordinate(seg.startTime as unknown as Time);
          const x2 = chart.timeScale().timeToCoordinate(seg.endTime as unknown as Time);
          const y1 = series.priceToCoordinate(seg.startPrice);
          const y2 = series.priceToCoordinate(seg.endPrice);
          if (x1 == null || x2 == null || y1 == null || y2 == null) return null;
          return (
            <SegmentOverlay
              key={seg.id}
              x1={x1} y1={y1} x2={x2} y2={y2}
              color={seg.color}
              isSelected={selectedSegmentId === seg.id}
              onSelect={() => { setSelectedSegmentId(seg.id); setSelectedBoxId(null); }}
              onUpdate={(u) => seg.kind === 'line' ? updateLine(seg.id, u) : seg.kind === 'ray' ? updateRay(seg.id, u) : updateFib(seg.id, u)}
              chartRef={chartRef}
              seriesRef={seriesRef}
              allCandlesRef={allCandlesRef}
              containerRef={containerRef}
            />
          );
        });
      })()}

      {/* Draggable SL/TP handles for the active/pending trade — invisible hit-regions positioned
          over the native price lines (createPriceLine has no drag support of its own) so you can
          grab and move them for risk management (e.g. move to breakeven, trail a stop). */}
      {showTradeOverlay && activeTrade && (activeTrade.status === 'active' || activeTrade.status === 'pending') && (() => {
        const series = seriesRef.current;
        if (!series) return null;
        const slY = series.priceToCoordinate(activeTrade.stopLoss);
        const tpY = activeTrade.takeProfit != null ? series.priceToCoordinate(activeTrade.takeProfit) : null;
        return (
          <>
            {slY != null && (
              <TradeLevelHandle
                y={slY} color={COLORS.stopLoss} label="stop-loss"
                chartRef={chartRef} seriesRef={seriesRef} containerRef={containerRef}
                onPreview={(price) => useStore.setState((s) => s.activeTrade ? { activeTrade: { ...s.activeTrade, stopLoss: price } } : {})}
                onCommit={(price) => { void adjustActiveTradeLevels({ stopLoss: price }); }}
              />
            )}
            {tpY != null && (
              <TradeLevelHandle
                y={tpY} color={COLORS.takeProfit} label="take-profit"
                chartRef={chartRef} seriesRef={seriesRef} containerRef={containerRef}
                onPreview={(price) => useStore.setState((s) => s.activeTrade ? { activeTrade: { ...s.activeTrade, takeProfit: price } } : {})}
                onCommit={(price) => { void adjustActiveTradeLevels({ takeProfit: price }); }}
              />
            )}
          </>
        );
      })()}

      {/* Click-away deselect layer: present when a drawing is selected.
          Sits under overlays (zIndex 6) so handle clicks win, but above the chart. */}
      {(selectedBoxId || selectedSegmentId) && !drawingMode && (
        <div
          onClick={handleContainerClick}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 6,
          }}
        />
      )}

      {/* Measure tool readout — anchored to the two clicked points, redrawn on pan/zoom by the
          same overlay tick that positions the box overlays. */}
      {measurement && (() => {
        const chart = chartRef.current;
        const series = seriesRef.current;
        if (!chart || !series) return null;

        const x1 = chart.timeScale().timeToCoordinate(measurement.from.time as unknown as Time);
        const x2 = chart.timeScale().timeToCoordinate(measurement.to.time as unknown as Time);
        const y1 = series.priceToCoordinate(measurement.from.price);
        const y2 = series.priceToCoordinate(measurement.to.price);
        if (x1 == null || x2 == null || y1 == null || y2 == null) return null;

        const { result } = measurement;
        const tone = result.up ? '#4ade80' : '#f87171';

        return (
          <>
            <svg style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 9 }}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={tone} strokeWidth={1.5} strokeDasharray="4 3" />
              <line x1={x1} y1={y1} x2={x2} y2={y1} stroke={tone} strokeWidth={1} strokeDasharray="2 3" opacity={0.5} />
              <line x1={x2} y1={y1} x2={x2} y2={y2} stroke={tone} strokeWidth={1} strokeDasharray="2 3" opacity={0.5} />
              <circle cx={x1} cy={y1} r={3} fill={tone} />
              <circle cx={x2} cy={y2} r={3} fill={tone} />
            </svg>
            <div
              style={{
                position: 'absolute',
                left: Math.min(Math.max(Math.min(x1, x2) + Math.abs(x2 - x1) / 2 - 70, 4), Math.max(4, (containerRef.current?.clientWidth ?? 400) - 150)),
                top: Math.max(Math.min(y1, y2) - 52, 4),
                padding: '5px 9px',
                borderRadius: 4,
                background: 'rgba(10,10,10,0.92)',
                border: `1px solid ${tone}`,
                color: '#ddd',
                fontSize: 11,
                lineHeight: 1.45,
                whiteSpace: 'nowrap',
                pointerEvents: 'none',
                zIndex: 10,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 13, color: tone }}>
                {formatPips(result.pips)} pips
              </div>
              <div style={{ color: '#aaa' }}>
                {formatPoints(result.points, result.pip)} · {result.percent >= 0 ? '+' : '−'}
                {Math.abs(result.percent).toFixed(2)}% · {formatSpan(result.seconds)}
              </div>
              <div style={{ color: '#777', fontSize: 9 }}>
                1 pip = {result.pip.label} · Esc to clear
              </div>
            </div>
          </>
        );
      })()}

      {/* Instrument + timeframe label */}
      <div style={{
        position: 'absolute', top: 6, left: 10, fontSize: 12, fontWeight: 700,
        color: dataSource === 'reference' ? 'rgba(56,189,248,0.55)' : 'rgba(255,255,255,0.3)',
        pointerEvents: 'none', zIndex: 5,
      }}>
        {instrumentLabel} · {timeframe.toUpperCase()}
        {dataSource === 'reference' && <span style={{ fontWeight: 500 }}> (reference)</span>}
        {htf && (
          <span style={{
            marginLeft: 8, fontWeight: 600,
            color: htf.remaining === 0 ? 'rgba(248,113,113,0.95)'
              : htf.remaining <= 2 ? 'rgba(251,146,60,0.95)'
              : 'rgba(255,255,255,0.45)',
          }}>
            {htf.elapsed}/{htf.total} · {formatRemaining(htf)} · closes {formatCloseClock(htf, offsetSec)}
          </span>
        )}
      </div>

      {/* Drawing mode hint overlay */}
      {drawHint && (
        <div
          style={{
            position: 'absolute',
            top: 8,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '6px 16px',
            borderRadius: 6,
            background: 'rgba(0,0,0,0.80)',
            border: '1px solid rgba(255,255,255,0.15)',
            color: COLORS.placementGuide,
            fontSize: 13,
            fontWeight: 500,
            pointerEvents: 'none',
            zIndex: 10,
            whiteSpace: 'nowrap',
            userSelect: 'none',
          }}
        >
          {drawHint}
        </div>
      )}

      {/* Placement guide overlay */}
      {hint && !drawHint && (
        <div
          style={{
            position: 'absolute',
            top: 8,
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '6px 16px',
            borderRadius: 6,
            background: 'rgba(0,0,0,0.80)',
            border: '1px solid rgba(255,255,255,0.15)',
            color: COLORS.placementGuide,
            fontSize: 13,
            fontWeight: 500,
            pointerEvents: 'none',
            zIndex: 10,
            whiteSpace: 'nowrap',
            userSelect: 'none',
          }}
        >
          {hint}
          {placement.step !== 'idle' && (
            <span style={{ marginLeft: 8, color: COLORS.textSecondary, fontSize: 12 }}>
              ({placement.direction.toUpperCase()})
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default ChartContainer;

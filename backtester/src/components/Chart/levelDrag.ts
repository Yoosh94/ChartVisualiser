// Price levels drawn over one chart: where they are on screen, and dragging them.

import { useEffect, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';

export interface ChartRefs {
  chartRef: RefObject<IChartApi | null>;
  seriesRef: RefObject<ISeriesApi<'Candlestick'> | null>;
  containerRef: RefObject<HTMLDivElement | null>;
}

// Whether a level is being dragged on any chart. No chart's price scale may move under the pointer then.
let dragging = false;
const listeners = new Set<() => void>();
function setDragging(on: boolean): void {
  dragging = on;
  listeners.forEach(listener => listener());
}
export function useLevelDragging(): boolean {
  return useSyncExternalStore(listener => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, () => dragging);
}

/** Pixels on the pane: the levels, the plot area between the two scales, and the pane's own height. */
export interface Spot { ys: number[]; width: number; plot: number; height: number }

/** Where the levels are on screen now. Read every frame, because the price scale can be dragged and
 *  nothing says when. Null until the chart can place every one. */
export function useSpot({ chartRef, seriesRef, containerRef }: ChartRefs, prices: number[]): Spot | null {
  const [spot, setSpot] = useState<Spot | null>(null);
  const wanted = JSON.stringify(prices);
  useEffect(() => {
    let frame = 0;
    let shown = '';
    const levels = JSON.parse(wanted) as number[];
    if (!levels.length) return;
    const read = () => {
      const chart = chartRef.current;
      const series = seriesRef.current;
      if (chart && series) {
        const ys = levels.map(p => series.priceToCoordinate(p));
        const width = chart.timeScale().width();
        const height = containerRef.current?.clientHeight ?? 0;
        const plot = height - chart.timeScale().height();
        const next = ys.includes(null) ? null : { ys: ys as number[], width, plot, height };
        const key = JSON.stringify(next);
        if (key !== shown) {
          shown = key;
          setSpot(next);
        }
      }
      frame = requestAnimationFrame(read);
    };
    read();
    return () => cancelAnimationFrame(frame);
  }, [chartRef, seriesRef, containerRef, wanted]);
  return spot?.ys.length === prices.length ? spot : null;
}

/** Calls `changed` when what is drawn over the chart has to move: the pane changed size, or its price or time
 *  scale moved. The chart says nothing about most of these, so it is read every frame. */
export function useViewChanges({ chartRef, seriesRef, containerRef }: ChartRefs, changed: () => void): void {
  useEffect(() => {
    let frame = 0;
    let shown = '';
    const read = () => {
      const chart = chartRef.current;
      const series = seriesRef.current;
      const container = containerRef.current;
      if (chart && series && container) {
        const { clientWidth, clientHeight } = container;
        const range = chart.timeScale().getVisibleLogicalRange();
        const key = JSON.stringify([
          clientWidth, clientHeight, chart.timeScale().width(), range?.from, range?.to,
          series.coordinateToPrice(0), series.coordinateToPrice(clientHeight),
        ]);
        if (key !== shown) {
          shown = key;
          changed();
        }
      }
      frame = requestAnimationFrame(read);
    };
    read();
    return () => cancelAnimationFrame(frame);
  }, [chartRef, seriesRef, containerRef, changed]);
}

/** Leave the box being typed in, which saves what is in it, before choosing another trade takes it away.
 *  A press on a chart may not move the focus by itself. */
export function leaveTypedBox(pressed: Element): void {
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && !pressed.contains(focused)) focused.blur();
}

/** How far a finger must go, mainly up or down, before it drags anything. */
const SLOP = 8;

/**
 * Drag from a press of the mouse or a finger: the chart holds still, `move` is told the price under the pointer
 * and the one pressed, and `release` is called when the button is let go. A level is moved by the difference, so
 * that it does not jump to a pointer beside it. A finger moves nothing until it has gone `SLOP` pixels, mainly
 * up or down. `revert` is called instead of `release` when the browser takes the pointer over, or a second
 * finger comes down: what was moved must then be put back.
 */
export function dragPrice(
  event: ReactPointerEvent, { chartRef, seriesRef, containerRef }: ChartRefs,
  move: (price: number, from: number) => void, release?: () => void, revert?: () => void,
): void {
  const chart = chartRef.current;
  const series = seriesRef.current;
  const container = containerRef.current;
  const touch = event.pointerType === 'touch';
  // A finger that is not the first one down is part of a pinch.
  if (!chart || !series || !container || event.button !== 0 || (touch && !event.isPrimary)) return;
  event.preventDefault();
  event.stopPropagation();
  const { top } = container.getBoundingClientRect();
  const from = series.coordinateToPrice(event.clientY - top);
  if (from === null) return;
  chart.applyOptions({ handleScroll: false, handleScale: false });
  setDragging(true);
  let moving = !touch;
  const end = (finish?: () => void) => {
    window.removeEventListener('pointerdown', onOther, true);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    chart.applyOptions({ handleScroll: true, handleScale: true });
    setDragging(false);
    finish?.();
  };
  const onOther = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) end(revert);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== event.pointerId) return;
    if (!moving) {
      const across = Math.abs(e.clientX - event.clientX);
      const along = Math.abs(e.clientY - event.clientY);
      if (Math.max(across, along) < SLOP) return;
      // Sideways is a pan that happened to start here.
      if (along <= across) return end(revert);
      moving = true;
    }
    const price = series.coordinateToPrice(e.clientY - top);
    if (price !== null) move(price, from);
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerId === event.pointerId) end(release);
  };
  const onCancel = (e: PointerEvent) => {
    if (e.pointerId === event.pointerId) end(revert);
  };
  window.addEventListener('pointerdown', onOther, true);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
}

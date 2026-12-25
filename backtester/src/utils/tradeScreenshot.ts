import * as LightweightCharts from 'lightweight-charts';
import type { Time, SeriesMarker } from 'lightweight-charts';
import type { Candle, Trade, Timeframe } from '../types';
import { aggregateCandles, candleSpan, TIMEFRAME_SECONDS } from './aggregation';
import { chartAxis } from './chartAxis';
import { dayStartHourFor } from './tradingDay';
import { lowerBoundByTime } from './reveal';
import { calculateEMA } from './tradeCalculations';
import { priceFormatFor } from './pips';

const HOUR = 3600;
const DAY = 86400;

// Cap on the rendered image width (px). Long trades widen the chart up to this so the full span is
// legible; beyond it, a very low minBarSpacing packs the remaining bars in (compressed but complete).
const MAX_SHOT_WIDTH = 4200;

const CHART_COLORS = {
  background: '#0f0f14',
  text: '#c8c8d0',
  grid: '#1e1e28',
  up: '#4ade80',
  down: '#f87171',
  entry: '#4a9eff',
  sl: '#f87171',
  tp: '#4ade80',
} as const;

export interface TradeScreenshotResult {
  chart1m: string | null;
  chart3m: string | null;
  chart15m: string | null;
}

export interface ScreenshotOptions {
  /** EMAs to overlay, each computed on that chart's own timeframe (as the live chart draws them). */
  emas?: { period: number; color: string }[];
  /** Image encoding. PNG by default; WebP is several times smaller for bulk back-fills. */
  format?: 'image/png' | 'image/webp';
  /** Encoder quality 0–1 for lossy formats. */
  quality?: number;
}

/**
 * Render one off-screen chart of `allCandles` (raw UTC) aggregated to `timeframe`, windowed to
 * [from, to] (raw UTC seconds), with entry/exit markers + entry/SL/TP price lines, and return it as
 * a PNG data URL. Returns null when there is not enough data in the window. Because it reads the
 * full loaded candle set (not the replay's revealed slice), it can include bars AFTER the trade
 * closed — which is exactly what the post-close context views need.
 */
async function renderChart(
  allCandles: Candle[],
  trade: Trade,
  timeframe: Timeframe,
  from: number,
  to: number,
  ianaZone: string,
  width: number,
  height: number,
  opts: ScreenshotOptions = {},
): Promise<string | null> {
  const lo = lowerBoundByTime(allCandles, from);
  const hi = lowerBoundByTime(allCandles, to);
  if (hi - lo < 2) return null;

  // An EMA needs history before the first bar shown, or its opening stretch is wrong. Warm it up on
  // ~6 periods of earlier trading bars (counted in bars, so the overnight break can't eat them).
  const tfMinutes = Math.round(TIMEFRAME_SECONDS[timeframe] / 60);
  const maxPeriod = Math.max(0, ...(opts.emas ?? []).map(e => e.period));
  const warmLo = Math.max(0, lo - maxPeriod * 6 * tfMinutes);
  const dayStartHour = dayStartHourFor(trade.symbol);
  const candleStart = (t: number) => candleSpan(t, TIMEFRAME_SECONDS[timeframe], dayStartHour).start;
  const aggAll = aggregateCandles(allCandles.slice(warmLo, hi), timeframe, dayStartHour);
  const firstBucket = candleStart(allCandles[lo].time);
  const agg = aggAll.slice(lowerBoundByTime(aggAll, firstBucket));
  if (agg.length < 2) return null;
  const axis = chartAxis(ianaZone, timeframe, dayStartHour);
  const shift = (t: number) => axis.toAxis(t) as unknown as Time;

  // Widen the image for long spans so the whole trade fits without collapsing into an unreadable
  // smear (capped to keep the PNG manageable). A very low minBarSpacing then lets the chart pack
  // EVERY bar into that width regardless of count, so a multi-day (even multi-week) trade still
  // shows entry → exit in full instead of clamping to only the most recent bars.
  const renderWidth = Math.min(MAX_SHOT_WIDTH, Math.max(width, Math.round(agg.length * 0.5)));

  const container = document.createElement('div');
  container.style.cssText = `position:fixed;left:-10000px;top:0;width:${renderWidth}px;height:${height}px;`;
  document.body.appendChild(container);

  try {
    const chart = LightweightCharts.createChart(container, {
      width: renderWidth,
      height,
      layout: {
        background: { type: LightweightCharts.ColorType.Solid, color: CHART_COLORS.background },
        textColor: CHART_COLORS.text,
        attributionLogo: false,
      },
      grid: { vertLines: { color: CHART_COLORS.grid }, horzLines: { color: CHART_COLORS.grid } },
      timeScale: { timeVisible: true, secondsVisible: false, borderColor: CHART_COLORS.grid, rightOffset: 4, minBarSpacing: 0.02 },
      rightPriceScale: { borderColor: CHART_COLORS.grid },
      crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    });

    // Forex to 5 dp (JPY 3 dp) like the live chart; everything else keeps the 2 dp default.
    const priceFormat = priceFormatFor(trade.symbol);
    const series = chart.addSeries(LightweightCharts.CandlestickSeries, {
      upColor: CHART_COLORS.up,
      downColor: CHART_COLORS.down,
      borderUpColor: CHART_COLORS.up,
      borderDownColor: CHART_COLORS.down,
      wickUpColor: CHART_COLORS.up,
      wickDownColor: CHART_COLORS.down,
      priceFormat,
    });
    series.setData(agg.map(c => ({ time: shift(c.time), open: c.open, high: c.high, low: c.low, close: c.close })));

    for (const e of opts.emas ?? []) {
      const pts = calculateEMA(aggAll, e.period).filter(p => p.time >= agg[0].time);
      if (pts.length < 2) continue;
      const ema = chart.addSeries(LightweightCharts.LineSeries, {
        color: e.color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false,
        crosshairMarkerVisible: false, title: `EMA ${e.period}`, priceFormat,
      });
      ema.setData(pts.map(p => ({ time: shift(p.time), value: p.value })));
    }

    // Entry / SL / TP reference levels.
    const line = (price: number | undefined, color: string, title: string) => {
      if (price == null || !isFinite(price)) return;
      series.createPriceLine({ price, color, lineWidth: 1, lineStyle: LightweightCharts.LineStyle.Dashed, axisLabelVisible: true, title });
    };
    line(trade.weightedEntryPrice ?? trade.entryPrice, CHART_COLORS.entry, 'Entry');
    line(trade.stopLoss, CHART_COLORS.sl, 'SL');
    line(trade.takeProfit, CHART_COLORS.tp, 'TP');

    // Entry + exit markers, on the candle that holds each time (the library would otherwise move a
    // time inside a candle on to the next one).
    const markers: SeriesMarker<Time>[] = [{
      time: shift(candleStart(trade.entryTime)),
      position: trade.direction === 'long' ? 'belowBar' : 'aboveBar',
      color: CHART_COLORS.entry,
      shape: trade.direction === 'long' ? 'arrowUp' : 'arrowDown',
      text: `Entry ${(trade.weightedEntryPrice ?? trade.entryPrice).toFixed(priceFormat.precision)}`,
    }];
    if (trade.exitTime != null) {
      const win = (trade.pnl ?? 0) >= 0;
      markers.push({
        time: shift(candleStart(trade.exitTime)),
        position: trade.direction === 'long' ? 'aboveBar' : 'belowBar',
        color: win ? CHART_COLORS.up : CHART_COLORS.down,
        shape: win ? 'arrowDown' : 'arrowUp',
        text: `Exit ${(trade.exitPrice ?? 0).toFixed(priceFormat.precision)}`,
      });
    }
    markers.sort((a, b) => (a.time as unknown as number) - (b.time as unknown as number));
    LightweightCharts.createSeriesMarkers(series, markers);

    const raf2 = () => new Promise<void>(res => requestAnimationFrame(() => requestAnimationFrame(() => res())));

    // Let the chart do its FIRST layout + default right-anchored auto-scroll, THEN force the full
    // window into view. Fitting before the first layout gets silently clobbered by that initial
    // scroll — which is why the capture previously showed only the latest bars and cut off the
    // pre-trade context. setVisibleLogicalRange over the whole series is deterministic (bar-index
    // space, no dependency on content measurement), then we give it a couple of frames to paint.
    await raf2();
    chart.timeScale().setVisibleLogicalRange({ from: -2, to: agg.length + 1 });
    await raf2();
    await new Promise<void>(res => setTimeout(res, 80));

    const canvas = chart.takeScreenshot();
    const url = canvas.toDataURL(opts.format ?? 'image/png', opts.quality);
    chart.remove();
    return url;
  } catch (e) {
    console.error('[tradeScreenshot] render failed', e);
    return null;
  } finally {
    if (container.parentNode) container.parentNode.removeChild(container);
  }
}

// 1m intraday context is measured in TRADING BARS (not clock time): for a morning entry, "4 hours
// before" in clock time is mostly the overnight market-closed break, leaving almost no real candles.
// Counting bars skips the dead break, so you always get this many minutes of ACTUAL trading around
// the trade. ~5h of context before the entry, ~4h after the exit.
const ONE_MIN_BARS_BEFORE = 300;
const ONE_MIN_BARS_AFTER = 240;
// 3m setup view, in 3m bars: ~8h of trading before the entry, ~4h after the close.
const THREE_MIN_BARS_BEFORE = 160;
const THREE_MIN_BARS_AFTER = 80;

/**
 * Capture the post-trade context charts for a closed trade:
 *  - 15m: 3 calendar days before entry → 1 day after the close.
 *  - 3m:  ~8h of trading before entry → ~4h after the close.
 *  - 1m:  ~5h of trading before entry → ~4h of trading after the close.
 * The 3m and 1m windows are measured in bars, so the overnight break doesn't eat the pre-trade
 * context. Ranges are clamped to whatever data is loaded (a trade closing at the live edge simply
 * gets less "after" context). Returns image data URLs (or null per chart when there's no data).
 */
export async function captureTradeScreenshots(
  allCandles: Candle[],
  trade: Trade,
  ianaZone: string,
  opts: ScreenshotOptions = {},
): Promise<TradeScreenshotResult> {
  const entry = trade.entryTime;
  const exit = trade.exitTime ?? (trade.duration ? entry + trade.duration : entry);

  const chart15m = await renderChart(allCandles, trade, '15m', entry - 3 * DAY, exit + 1 * DAY, ianaZone, 1100, 560, opts);

  // Bar-count windows: N real 1m candles before the entry bar / after the exit bar.
  const entryIdx = lowerBoundByTime(allCandles, entry);
  const exitIdx = lowerBoundByTime(allCandles, exit);
  const barWindow = (before: number, after: number, fallbackBefore: number, fallbackAfter: number) => {
    const from = allCandles[Math.max(0, entryIdx - before)]?.time ?? (entry - fallbackBefore);
    const toBar = allCandles[Math.min(allCandles.length - 1, exitIdx + after)];
    return [from, (toBar ? toBar.time : exit + fallbackAfter) + 1] as const;   // +1s: include the last bar
  };

  const [from3m, to3m] = barWindow(THREE_MIN_BARS_BEFORE * 3, THREE_MIN_BARS_AFTER * 3, 8 * HOUR, 4 * HOUR);
  const chart3m = await renderChart(allCandles, trade, '3m', from3m, to3m, ianaZone, 1100, 560, opts);

  const [from1m, to1m] = barWindow(ONE_MIN_BARS_BEFORE, ONE_MIN_BARS_AFTER, 4 * HOUR, 4 * HOUR);
  const chart1m = await renderChart(allCandles, trade, '1m', from1m, to1m, ianaZone, 1100, 560, opts);

  return { chart1m, chart3m, chart15m };
}

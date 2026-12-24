import type { Candle, ChartBox } from '../types';
import { isNyseRegularHours } from './timezone';
import { tradingWeekIndex } from './aggregation';

// ============================================================
// Auto-drawings recomputed as the backtest day cursor moves:
//   1. The daily ~06:00-07:00 JST trading gap (market closed, reopens 07:00) for the
//      current day — the price jump across it often gets filled.
//   2. Weekly OHLC levels for the last N completed weeks (labelled S/R levels).
// Both are returned as ChartBoxes (the box primitive renders labels) and rendered on
// the main chart only; they are NOT persisted.
// ============================================================

const HOUR = 3600;
const JST_OFFSET = 9;   // Nikkei sessions are defined in JST.

// The daily maintenance break is the only multi-minute hole in the 24h CFD feed and it
// always reopens in the early-JST-morning window. We detect it from the DATA (largest
// inter-bar gap whose reopen lands here) rather than hard-coding hours, so it stays
// correct across DST: the session reopens ~07:00 JST in summer (EDT) and ~08:00 JST in
// winter (EST). Keying on the data also means the "previous close" is the genuine last
// traded price before the break, even when liquidity thins out early.
const OPEN_WINDOW_START = 5;    // earliest plausible JST reopen hour
const OPEN_WINDOW_END = 10;     // latest plausible JST reopen hour
const MIN_BREAK_SEC = 20 * 60;  // a real break dwarfs the 1-min cadence

function jstHour(timeSec: number, offsetHours: number): number {
  const d = new Date((timeSec + offsetHours * HOUR) * 1000);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
}

function jstHHMM(timeSec: number): string {
  const d = new Date((timeSec + JST_OFFSET * HOUR) * 1000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

// Osaka Exchange Nikkei 225 futures DAY SESSION close: 15:15 JST, extended to 15:45 JST from
// 2024-11-05. The opening-gap zone for a session ends here — when the futures day session
// shuts — rather than running on to the CFD's next overnight break.
const CLOSE_EXTENSION_YMD = 20241105;
function sessionCloseTimestamp(openTimeSec: number): number {
  const d = new Date((openTimeSec + JST_OFFSET * HOUR) * 1000);
  const y = d.getUTCFullYear(), mo = d.getUTCMonth(), day = d.getUTCDate();
  const ymd = y * 10000 + (mo + 1) * 100 + day;
  const closeMin = ymd >= CLOSE_EXTENSION_YMD ? 45 : 15;   // 15:15 -> 15:45 JST from 2024-11-05
  return Math.floor(Date.UTC(y, mo, day, 15, closeMin) / 1000) - JST_OFFSET * HOUR;
}

/** JST calendar-day key (Y-M-D) for grouping candles by trading day. */
function jstDateKey(timeSec: number): string {
  const d = new Date((timeSec + JST_OFFSET * HOUR) * 1000);
  return `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
}

/**
 * The daily OPENING-gap zone for each trading day in a candle range.
 *
 * Consecutive bars are scanned for a break whose reopen lands in the early-JST-morning window
 * (07:00 summer / 08:00 winter, DST-accurate from the data). This catches BOTH the daily
 * maintenance break (Tue–Fri) AND the weekend / holiday gap into a new week (Monday's open,
 * where the prior bar is the previous Friday). Gaps are keyed by their REOPEN day and only the
 * largest per day is kept, so every trading day gets exactly one box.
 *
 * Each box begins at the OPEN and ends at the Osaka futures day-session close (15:15 JST, 15:45
 * from 2024-11-05) — the open and close are on the same JST day, so a box never stretches across
 * days. Its price range is the gap itself (prev close → open). Pass the full visible window
 * ([...previousDays, ...currentDay]) so every day on screen (incl. the weekly-open Monday) gets
 * its own gap box.
 */
// Only mark the opening gap for at most this many of the MOST RECENT trading days. Older days'
// gaps are stale context and just clutter the chart (the recurring "boxes from past weeks"), so we
// drop them regardless of how large the loaded context window is.
const MAX_GAP_DAYS = 6;

export function computeDailyGaps(candles: Candle[]): ChartBox[] {
  if (candles.length < 2) return [];

  // Largest morning-reopen gap per reopen-day (one box per day; keyed by the OPEN bar's day).
  const byDay = new Map<string, { prev: Candle; next: Candle; gap: number }>();
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1];   // last bar before the break (prior session close)
    const next = candles[i];       // first bar after the break (the open)
    const gap = next.time - prev.time;
    if (gap < MIN_BREAK_SEC) continue;
    const openHour = jstHour(next.time, JST_OFFSET);
    if (openHour < OPEN_WINDOW_START || openHour > OPEN_WINDOW_END) continue;
    const key = jstDateKey(next.time);
    const cur = byDay.get(key);
    if (!cur || gap > cur.gap) byDay.set(key, { prev, next, gap });
  }

  // Keep only the most recent MAX_GAP_DAYS reopen-days (by open time).
  const recent = [...byDay.values()]
    .sort((a, b) => b.next.time - a.next.time)
    .slice(0, MAX_GAP_DAYS);

  const out: ChartBox[] = [];
  for (const { prev, next } of recent) {
    const lo = Math.min(prev.close, next.open);
    const hi = Math.max(prev.close, next.open);
    const delta = next.open - prev.close;
    const open = next.time;
    const close = sessionCloseTimestamp(open);   // same JST day, so the box stays within the day
    if (close <= open) continue;
    out.push({
      id: `daily-gap-${open}`,
      startTime: open,
      endTime: close,
      startPrice: lo,
      endPrice: hi,
      fillColor: '#fbbf24',
      borderColor: '#f59e0b',
      opacity: 0.28,
      label: `Open gap ${delta >= 0 ? '+' : ''}${delta.toFixed(0)} (${jstHHMM(open)}→${jstHHMM(close)} JST)`,
      zoneTags: ['gap-context'],
      syncAcrossCharts: false,
    });
  }
  return out;
}

interface WeekAgg { idx: number; open: number; high: number; low: number; close: number; startTime: number; endTime: number; }

/**
 * Weekly OHLC for the last `weeks` COMPLETED weeks before the current day.
 * Weeks are the same trading weeks the 1w chart draws (cut while every market is shut), so a
 * Sunday-evening open belongs to its new week in any display timezone.
 * Returns thin labelled boxes (one per O/H/L/C per week) extending to the current day's end,
 * so they read as horizontal reference levels that update as the cursor advances.
 * `labelDecimals` is how the level's price is printed in its label (forex needs its pips).
 */
export function computeWeeklyLevels(
  allCandles: Candle[],
  currentDate: string,
  offsetHours: number,
  weeks = 4,
  labelDecimals = 0,
): ChartBox[] {
  if (allCandles.length === 0) return [];
  const [y, m, d] = currentDate.split('-').map(Number);
  const curDayStart = Date.UTC(y, m - 1, d) / 1000 - offsetHours * HOUR;
  const dayEnd = curDayStart + 86400;
  // The week the current day trades in, read from the day's END: a display-timezone Sunday
  // (e.g. London) holds only the new week's opening hours.
  const curWeek = tradingWeekIndex(dayEnd - 1);

  // Aggregate candles strictly before the current day into trading weeks.
  const byWeek = new Map<number, WeekAgg>();
  for (const c of allCandles) {
    if (c.time >= curDayStart) break;          // candles are sorted ascending
    const wi = tradingWeekIndex(c.time);
    if (wi >= curWeek) continue;               // only completed prior weeks
    const w = byWeek.get(wi);
    if (!w) {
      byWeek.set(wi, { idx: wi, open: c.open, high: c.high, low: c.low, close: c.close, startTime: c.time, endTime: c.time });
    } else {
      if (c.high > w.high) w.high = c.high;
      if (c.low < w.low) w.low = c.low;
      w.close = c.close;
      w.endTime = c.time;
    }
  }

  const recent = [...byWeek.values()].sort((a, b) => b.idx - a.idx).slice(0, weeks);

  const levelStyles: { key: keyof Pick<WeekAgg, 'open' | 'high' | 'low' | 'close'>; tag: string; color: string }[] = [
    { key: 'high', tag: 'H', color: '#f87171' },
    { key: 'low', tag: 'L', color: '#4ade80' },
    { key: 'close', tag: 'C', color: '#60a5fa' },
    { key: 'open', tag: 'O', color: '#9ca3af' },
  ];

  const boxes: ChartBox[] = [];
  recent.forEach((w, ageIdx) => {
    const ageLabel = ageIdx === 0 ? '1W' : `${ageIdx + 1}W`;   // 1W = most recent completed week
    for (const s of levelStyles) {
      const lvl = w[s.key] as number;
      // A single horizontal level line (not a band): startPrice === endPrice, drawn via lineLevel.
      boxes.push({
        id: `wk-${w.idx}-${s.key}`,
        startTime: w.startTime,
        endTime: dayEnd,
        startPrice: lvl,
        endPrice: lvl,
        fillColor: s.color,
        borderColor: s.color,
        opacity: 1,
        label: `${ageLabel} ${s.tag} ${lvl.toFixed(labelDecimals)}`,
        zoneTags: [],
        syncAcrossCharts: false,
        labelRight: true,
        lineLevel: true,
      });
    }
  });
  return boxes;
}

/**
 * Contiguous non-regular-hours stretches (pre-market, post-market, and the overnight closure
 * between them) in a RAW-UTC 1-minute candle array, each collapsed into one band spanning its
 * first to last candle. Used to shade the chart background so pre/post-market reads as visually
 * distinct from the regular session — NOT to decide which candles are shown (that's the Pre/Post
 * display filter); pass it the full raw range you want bands computed over.
 */
export function computeExtendedHoursBands(candles: Candle[]): { startTime: number; endTime: number }[] {
  const bands: { startTime: number; endTime: number }[] = [];
  let bandStart: number | null = null;
  let bandEnd: number | null = null;

  for (const c of candles) {
    if (isNyseRegularHours(c.time)) {
      if (bandStart !== null && bandEnd !== null) bands.push({ startTime: bandStart, endTime: bandEnd });
      bandStart = null;
      bandEnd = null;
    } else {
      if (bandStart === null) bandStart = c.time;
      bandEnd = c.time;
    }
  }
  if (bandStart !== null && bandEnd !== null) bands.push({ startTime: bandStart, endTime: bandEnd });
  return bands;
}

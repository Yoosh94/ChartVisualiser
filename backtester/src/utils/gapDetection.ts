import type { Candle, ChartBox } from '../types';

// ============================================================
// Gap & overnight-liquidity detection on the continuous reference (CFD).
//
// The CFD trades nearly 24h, so it reveals two things the (later-opening) futures
// can't: (1) price GAPS — session-break jumps and intrabar jumps that price often
// returns to "fill"; (2) overnight LIQUIDITY SWEEPS — the overnight run taking out
// the prior day's high/low before the futures session opens. Both are rendered as
// zones on the reference chart and used to auto-tag trades that relied on this context.
// ============================================================

export type GapKind = 'session-gap' | 'intrabar-gap' | 'swept-liquidity';

export interface GapZone {
  id: string;
  startTime: number;   // UTC seconds (true UTC; display shift applied at render)
  endTime: number;
  startPrice: number;  // lower price
  endPrice: number;    // upper price
  kind: GapKind;
  label: string;
}

export interface SweepResult {
  sweptPrevHigh: boolean;
  sweptPrevLow: boolean;
  reclaimed: boolean;   // price traded back inside the prior-day range before the futures open
  pdh?: number;         // prior-day high
  pdl?: number;         // prior-day low
}

export interface GapOptions {
  /** Minimum absolute price jump (points) to count as a gap. */
  minGapPts: number;
  /** A time delta between consecutive bars larger than this (seconds) is a session break. */
  sessionBreakSec: number;
}

export const DEFAULT_GAP_OPTIONS: GapOptions = { minGapPts: 15, sessionBreakSec: 180 };

/**
 * Detect session-break gaps and intrabar gaps within a (sorted) set of reference candles.
 * `candles` should be the reference day plus enough prior context to catch the open gap
 * (pass previousDaysCandles tail + dayCandles concatenated, sorted ascending).
 */
export function detectCfdGaps(candles: Candle[], opts: GapOptions = DEFAULT_GAP_OPTIONS): GapZone[] {
  const zones: GapZone[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1];
    const cur = candles[i];
    const diff = cur.open - prev.close;
    const absDiff = Math.abs(diff);
    if (absDiff < opts.minGapPts) continue;

    const isSessionBreak = cur.time - prev.time > opts.sessionBreakSec;
    const lo = Math.min(prev.close, cur.open);
    const hi = Math.max(prev.close, cur.open);
    zones.push({
      id: `gap-${cur.time}`,
      startTime: prev.time,
      endTime: cur.time,
      startPrice: lo,
      endPrice: hi,
      kind: isSessionBreak ? 'session-gap' : 'intrabar-gap',
      label: `${diff > 0 ? '▲' : '▼'} ${isSessionBreak ? 'gap' : 'jump'} ${absDiff.toFixed(0)}`,
    });
  }
  return zones;
}

/**
 * Detect whether the overnight run (reference bars before the futures open) swept the
 * prior session's high/low, and whether it reclaimed back inside before the open.
 * @param refDay      reference candles for the current trading day (sorted)
 * @param refPrev     reference candles for prior day(s) (sorted) — used for PDH/PDL
 * @param futuresOpenTime  UTC seconds of the first tradable (futures) bar
 */
export function detectOvernightSweep(
  refDay: Candle[],
  refPrev: Candle[],
  futuresOpenTime: number,
): SweepResult {
  const out: SweepResult = { sweptPrevHigh: false, sweptPrevLow: false, reclaimed: false };
  if (refPrev.length === 0) return out;

  // Prior-day H/L from the last calendar day present in refPrev.
  const lastPrevDay = dayKey(refPrev[refPrev.length - 1].time);
  let pdh = -Infinity, pdl = Infinity;
  for (const c of refPrev) {
    if (dayKey(c.time) !== lastPrevDay) continue;
    if (c.high > pdh) pdh = c.high;
    if (c.low < pdl) pdl = c.low;
  }
  if (pdh === -Infinity) return out;
  out.pdh = pdh; out.pdl = pdl;

  // Overnight = reference bars before the futures open.
  const overnight = refDay.filter(c => c.time < futuresOpenTime);
  if (overnight.length === 0) return out;

  let lastClose = overnight[overnight.length - 1].close;
  for (const c of overnight) {
    if (c.high > pdh) out.sweptPrevHigh = true;
    if (c.low < pdl) out.sweptPrevLow = true;
    lastClose = c.close;
  }
  // Reclaimed if a sweep occurred but price closed back inside the prior range by the open.
  if ((out.sweptPrevHigh || out.sweptPrevLow) && lastClose <= pdh && lastClose >= pdl) {
    out.reclaimed = true;
  }
  return out;
}

/** Build renderable reference-chart zones (non-persisted) from gaps + a sweep result. */
export function buildAutoZones(
  gaps: GapZone[],
  sweep: SweepResult,
  futuresOpenTime: number,
  dayEndTime: number,
): ChartBox[] {
  const boxes: ChartBox[] = gaps.map(g => ({
    id: g.id,
    startTime: g.startTime,
    endTime: g.endTime,
    startPrice: g.startPrice,
    endPrice: g.endPrice,
    fillColor: g.kind === 'session-gap' ? '#fbbf24' : '#a78bfa',
    borderColor: g.kind === 'session-gap' ? '#fbbf24' : '#a78bfa',
    opacity: 0.18,
    label: g.label,
    zoneTags: ['gap-context'],
    syncAcrossCharts: false, // reference-only overlay
  }));

  // Swept-liquidity level lines (thin zones) at PDH/PDL when taken out overnight.
  const sweptLevel = (price: number, tag: string) => ({
    id: `sweep-${tag}-${price.toFixed(1)}`,
    startTime: futuresOpenTime - 6 * 3600, // show across the overnight run up to the open
    endTime: dayEndTime,
    startPrice: price - 1,
    endPrice: price + 1,
    fillColor: '#f472b6',
    borderColor: '#f472b6',
    opacity: 0.5,
    label: `swept ${tag}${sweep.reclaimed ? ' (reclaimed)' : ''}`,
    zoneTags: ['swept-liquidity'],
    syncAcrossCharts: false,
  });
  if (sweep.sweptPrevHigh && sweep.pdh != null) boxes.push(sweptLevel(sweep.pdh, 'PDH'));
  if (sweep.sweptPrevLow && sweep.pdl != null) boxes.push(sweptLevel(sweep.pdl, 'PDL'));
  return boxes;
}

/** UTC day key (YYYY-DDD-ish) for grouping. */
function dayKey(utcSec: number): number {
  return Math.floor(utcSec / 86400);
}

/**
 * Reference-context tags for a trade at (price,time): which auto-zones it falls inside.
 * Mirrors detectZoneTags but operates on the non-persisted reference autoZones.
 */
export function detectReferenceTags(price: number, time: number, autoZones: ChartBox[]): string[] {
  const tags = new Set<string>();
  for (const z of autoZones) {
    const inTime = time >= Math.min(z.startTime, z.endTime) && time <= Math.max(z.startTime, z.endTime);
    const inPrice = price >= Math.min(z.startPrice, z.endPrice) && price <= Math.max(z.startPrice, z.endPrice);
    if (inTime && inPrice) z.zoneTags.forEach(t => tags.add(t));
  }
  return [...tags];
}

// "What time of day is this setup actually profitable?"
//
// Trades store `entryTime` as a Unix epoch (UTC), so the slot a trade belongs to is purely a
// display choice — the same trade sits in the 09:00 slot in Tokyo and the 00:00 slot in London.
// Bucketing is therefore done against the zone the user has selected in the toolbar, DST-aware
// per trade (a July and a January trade in New York land on different offsets).
//
// Slots are half-hours by default: setups cluster on the half-hour (an 08:45 entry is a different
// animal from an 08:15 one) and a whole-hour bucket blends the two together.

import type { Trade } from '../types';
import { getUtcOffsetHours } from './timezone';
import { summarizeTrades, type TradeBucket } from './tradeBuckets';

/** Default slot width in minutes. */
export const SLOT_MINUTES = 30;

const MINUTES_PER_DAY = 1440;

export interface SlotBucket extends TradeBucket {
  /** Minutes past local midnight the slot starts at — 510 is 08:30. */
  slot: number;
}

/** Minutes past local midnight an instant falls on in a zone (0-1439). */
export function minuteOfDayIn(epochSec: number, ianaZone: string): number {
  const shifted = epochSec + getUtcOffsetHours(epochSec, ianaZone) * 3600;
  // Math.floor keeps this correct for negative offsets, where a naive % can go negative.
  return ((Math.floor(shifted / 60) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

/** The slot an instant belongs to, as minutes past local midnight. */
export function entrySlotIn(epochSec: number, ianaZone: string, slotMinutes = SLOT_MINUTES): number {
  const width = slotMinutes > 0 ? slotMinutes : SLOT_MINUTES;
  return Math.floor(minuteOfDayIn(epochSec, ianaZone) / width) * width;
}

/**
 * Closed trades grouped by the time-of-day slot they were entered, in `ianaZone`.
 *
 * Only closed trades count — an unfilled (pending) or still-open (active) trade has no result to
 * attribute to a slot, and counting it would dilute every win rate.
 *
 * Returns only slots that actually contain trades, earliest first.
 */
export function groupTradesByEntrySlot(
  trades: Trade[],
  ianaZone: string,
  slotMinutes = SLOT_MINUTES,
): SlotBucket[] {
  const bySlot = new Map<number, Trade[]>();

  for (const t of trades) {
    if (t.status !== 'closed' || typeof t.entryTime !== 'number') continue;
    const slot = entrySlotIn(t.entryTime, ianaZone, slotMinutes);
    const list = bySlot.get(slot);
    if (list) list.push(t); else bySlot.set(slot, [t]);
  }

  return [...bySlot.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([slot, list]) => ({ slot, ...summarizeTrades(list) }));
}

/** "08:30" for 510. */
export function formatSlot(slot: number): string {
  const hh = String(Math.floor(slot / 60) % 24).padStart(2, '0');
  const mm = String(slot % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/** "08:30-09:00" — the slot's full span, for a tooltip. */
export function formatSlotRange(slot: number, slotMinutes = SLOT_MINUTES): string {
  return `${formatSlot(slot)}-${formatSlot((slot + slotMinutes) % MINUTES_PER_DAY)}`;
}

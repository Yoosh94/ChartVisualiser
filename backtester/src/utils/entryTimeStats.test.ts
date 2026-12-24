// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  minuteOfDayIn, entrySlotIn, groupTradesByEntrySlot, formatSlot, formatSlotRange, SLOT_MINUTES,
} from './entryTimeStats';
import type { Trade } from '../types';

// ---------------------------------------------------------------------------
// Test data helpers
// ---------------------------------------------------------------------------

/** A closed trade entered at a given UTC instant, with a P&L that decides win/loss. */
function makeTrade(utcIso: string, pnl: number, rMultiple: number, status: Trade['status'] = 'closed'): Trade {
  return {
    symbol: 'JP225_DUKA',
    direction: 'long',
    entryTime: Math.floor(Date.parse(utcIso) / 1000),
    pnl,
    rMultiple,
    status,
    backtestDate: utcIso.slice(0, 10),
    createdAt: new Date(utcIso),
  } as Trade;
}

const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

// ---------------------------------------------------------------------------
// minuteOfDayIn / entrySlotIn
// ---------------------------------------------------------------------------

describe('minuteOfDayIn', () => {
  it('places one instant at a different local time per zone', () => {
    const t = at('2026-05-26T00:45:00Z');

    expect(minuteOfDayIn(t, 'UTC')).toBe(45);              // 00:45
    expect(minuteOfDayIn(t, 'Asia/Tokyo')).toBe(9 * 60 + 45);   // 09:45
  });

  it('stays in range for zones behind UTC, where the naive shift goes negative', () => {
    expect(minuteOfDayIn(at('2026-05-26T02:15:00Z'), 'America/New_York')).toBe(22 * 60 + 15);
  });

  it('follows DST rather than a fixed offset', () => {
    expect(minuteOfDayIn(at('2026-07-15T12:00:00Z'), 'America/New_York')).toBe(8 * 60);   // EDT
    expect(minuteOfDayIn(at('2026-01-15T12:00:00Z'), 'America/New_York')).toBe(7 * 60);   // EST
  });
});

describe('entrySlotIn', () => {
  it('splits an hour into halves — the whole point of the change', () => {
    // 08:45 and 08:15 are different setups; an hourly bucket blended them together.
    expect(entrySlotIn(at('2026-05-26T00:15:00Z'), 'Asia/Tokyo')).toBe(9 * 60);        // 09:00 slot
    expect(entrySlotIn(at('2026-05-26T00:45:00Z'), 'Asia/Tokyo')).toBe(9 * 60 + 30);   // 09:30 slot
  });

  it('puts the slot boundary itself in the new slot', () => {
    expect(entrySlotIn(at('2026-05-26T00:30:00Z'), 'Asia/Tokyo')).toBe(9 * 60 + 30);
    expect(entrySlotIn(at('2026-05-26T00:29:00Z'), 'Asia/Tokyo')).toBe(9 * 60);
  });

  it('honours a different slot width', () => {
    const t = at('2026-05-26T00:50:00Z');   // 09:50 JST

    expect(entrySlotIn(t, 'Asia/Tokyo', 60)).toBe(9 * 60);
    expect(entrySlotIn(t, 'Asia/Tokyo', 15)).toBe(9 * 60 + 45);
  });

  it('falls back to the default width for a nonsensical one', () => {
    const t = at('2026-05-26T00:50:00Z');

    expect(entrySlotIn(t, 'Asia/Tokyo', 0)).toBe(entrySlotIn(t, 'Asia/Tokyo', SLOT_MINUTES));
  });
});

// ---------------------------------------------------------------------------
// groupTradesByEntrySlot
// ---------------------------------------------------------------------------

describe('groupTradesByEntrySlot', () => {
  it('separates trades that an hourly bucket would have merged', () => {
    const buckets = groupTradesByEntrySlot([
      makeTrade('2026-05-26T00:10:00Z', 100, 2),    // 09:10 JST -> 09:00 slot
      makeTrade('2026-05-26T00:40:00Z', -50, -1),   // 09:40 JST -> 09:30 slot
      makeTrade('2026-05-26T00:50:00Z', -50, -1),   // 09:50 JST -> 09:30 slot
    ], 'Asia/Tokyo');

    expect(buckets.map(b => b.slot)).toEqual([540, 570]);
    expect(buckets[0]).toMatchObject({ trades: 1, wins: 1, winRate: 100, totalR: 2 });
    expect(buckets[1]).toMatchObject({ trades: 2, wins: 0, losses: 2, winRate: 0, totalR: -2 });
  });

  it('re-buckets the same trades when the display zone changes', () => {
    const trades = [makeTrade('2026-05-26T00:10:00Z', 100, 2)];

    expect(groupTradesByEntrySlot(trades, 'Asia/Tokyo')[0].slot).toBe(9 * 60);
    expect(groupTradesByEntrySlot(trades, 'UTC')[0].slot).toBe(0);
  });

  it('ignores pending and active trades, which have no result to attribute', () => {
    const buckets = groupTradesByEntrySlot([
      makeTrade('2026-05-26T00:10:00Z', 100, 2, 'closed'),
      makeTrade('2026-05-26T00:20:00Z', 0, 0, 'pending'),
      makeTrade('2026-05-26T00:30:00Z', 0, 0, 'active'),
    ], 'Asia/Tokyo');

    expect(buckets).toHaveLength(1);
    expect(buckets[0].trades).toBe(1);
  });

  it('returns slots earliest first', () => {
    const buckets = groupTradesByEntrySlot([
      makeTrade('2026-05-26T06:10:00Z', 10, 1),
      makeTrade('2026-05-26T00:10:00Z', 10, 1),
      makeTrade('2026-05-26T03:40:00Z', 10, 1),
    ], 'Asia/Tokyo');

    expect(buckets.map(b => b.slot)).toEqual([540, 750, 900]);
  });

  it('skips a trade with no entryTime instead of bucketing it at the epoch', () => {
    const orphan = { ...makeTrade('2026-05-26T00:10:00Z', 100, 2), entryTime: undefined } as unknown as Trade;

    expect(groupTradesByEntrySlot([orphan], 'Asia/Tokyo')).toEqual([]);
  });

  it('returns nothing for no trades', () => {
    expect(groupTradesByEntrySlot([], 'UTC')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

describe('formatSlot', () => {
  it('renders minutes past midnight as HH:MM', () => {
    expect(formatSlot(0)).toBe('00:00');
    expect(formatSlot(510)).toBe('08:30');
    expect(formatSlot(1410)).toBe('23:30');
  });
});

describe('formatSlotRange', () => {
  it('shows the full span, wrapping the last slot of the day to midnight', () => {
    expect(formatSlotRange(510)).toBe('08:30-09:00');
    expect(formatSlotRange(1410)).toBe('23:30-00:00');
  });
});

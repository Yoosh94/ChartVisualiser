// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { computeWeeklyLevels } from './autoDrawings';
import type { Candle, ChartBox } from '../types';

/** Epoch seconds for a UTC wall-clock time. */
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const bar = (iso: string, price: number): Candle => ({ time: at(iso), open: price, high: price, low: price, close: price });
const level = (boxes: ChartBox[], label: string) => boxes.find((b) => b.label?.startsWith(label))?.startPrice;

// Two FX trading weeks — each opening on a Sunday evening (UTC) and closing on Friday — and the
// first hours of a third. 2026-11-22 is a Sunday.
const fx: Candle[] = [
  bar('2026-11-08T22:00:00Z', 1.1),   // week A opens
  bar('2026-11-13T21:59:00Z', 1.2),   // week A closes
  bar('2026-11-15T22:00:00Z', 1.3),   // week B opens
  bar('2026-11-18T10:00:00Z', 1.5),   // week B high
  bar('2026-11-20T21:59:00Z', 1.4),   // week B closes
  bar('2026-11-22T22:00:00Z', 1.9),   // week C opens, Sunday evening
  bar('2026-11-23T08:00:00Z', 2.0),   // Monday
];

describe('computeWeeklyLevels', () => {
  it("on London time, keeps the Sunday-evening open out of the week before it", () => {
    // London is UTC+0 in November; the Sunday 22:00 bar is on the Sunday before Monday the 23rd.
    const boxes = computeWeeklyLevels(fx, '2026-11-23', 0);

    expect(level(boxes, '1W C')).toBe(1.4);   // Friday's close, not Sunday evening's 1.9
    expect(level(boxes, '1W O')).toBe(1.3);
    expect(level(boxes, '1W H')).toBe(1.5);
    expect(level(boxes, '2W C')).toBe(1.2);
  });

  it('gives the same weeks on Tokyo time', () => {
    const boxes = computeWeeklyLevels(fx, '2026-11-23', 9);

    expect(level(boxes, '1W C')).toBe(1.4);
    expect(level(boxes, '2W C')).toBe(1.2);
  });

  it('on a London Sunday — the new week’s first hours — counts the week that just ended as 1W', () => {
    const boxes = computeWeeklyLevels(fx, '2026-11-22', 0);

    expect(level(boxes, '1W C')).toBe(1.4);
    expect(level(boxes, '2W C')).toBe(1.2);
  });

  it('prints each level with the decimals asked for', () => {
    expect(computeWeeklyLevels(fx, '2026-11-23', 0, 4, 5).map((b) => b.label)).toContain('1W C 1.40000');
    expect(computeWeeklyLevels(fx, '2026-11-23', 0).map((b) => b.label)).toContain('1W C 1');
  });
});

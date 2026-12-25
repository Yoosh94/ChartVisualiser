// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  TIMEZONE_OPTIONS, convertSpan, formatInZone, formatUtcOffset, fromZoneTime, getUtcOffsetHours,
  toZoneTime, zoneDayStart,
} from './timezone';

const at = (iso: string) => Date.parse(iso) / 1000;
const SYDNEY = 'Australia/Sydney';
const NEW_YORK = 'America/New_York';

describe('offset at an instant', () => {
  // Sydney moved from UTC+10 to UTC+11 at 16:00 UTC on Saturday 5 October 2024.
  it('changes at the minute the clocks change, whichever side is asked for first', () => {
    expect(getUtcOffsetHours(at('2024-10-05T16:00:00Z'), SYDNEY)).toBe(11);
    expect(getUtcOffsetHours(at('2024-10-05T15:59:00Z'), SYDNEY)).toBe(10);
    // New York: 06:00 UTC on 3 November 2024.
    expect(getUtcOffsetHours(at('2024-11-03T05:59:00Z'), NEW_YORK)).toBe(-4);
    expect(getUtcOffsetHours(at('2024-11-03T06:00:00Z'), NEW_YORK)).toBe(-5);
  });

  it('is right at midnight in the zone', () => {
    expect(getUtcOffsetHours(at('2024-01-15T00:00:00Z'), 'Europe/London')).toBe(0);
    expect(getUtcOffsetHours(at('2024-01-15T05:00:00Z'), NEW_YORK)).toBe(-5);
  });
});

describe('zone wall clock', () => {
  it('converts there and back in every zone offered, either side of a clock change', () => {
    for (const { ianaZone } of TIMEZONE_OPTIONS) {
      for (const iso of ['2024-03-08T21:59:00Z', '2024-03-10T21:00:00Z', '2024-10-04T20:59:00Z', '2024-10-06T21:00:00Z', '2024-11-01T20:59:00Z', '2024-11-03T22:00:00Z']) {
        expect(fromZoneTime(toZoneTime(at(iso), ianaZone), ianaZone)).toBe(at(iso));
      }
    }
  });

  it('shows a trade on 4 October at the same Sydney time as before the clocks changed', () => {
    expect(formatInZone(at('2024-10-04T01:00:00Z'), SYDNEY, true)).toBe('2024-10-04 11:00 (Fri)');
    expect(formatInZone(at('2024-10-07T01:00:00Z'), SYDNEY, true)).toBe('2024-10-07 12:00 (Mon)');
  });

  it('converts each end of a drawing on its own, so it can span a clock change', () => {
    const drawn = convertSpan({ startTime: at('2024-10-04T01:00:00Z'), endTime: at('2024-10-07T01:00:00Z') }, t => toZoneTime(t, SYDNEY));
    expect(drawn).toEqual({ startTime: at('2024-10-04T11:00:00Z'), endTime: at('2024-10-07T12:00:00Z') });
  });

  it('starts each day at that zone’s midnight', () => {
    expect(zoneDayStart('2024-10-04', SYDNEY)).toBe(at('2024-10-03T14:00:00Z'));
    expect(zoneDayStart('2024-10-07', SYDNEY)).toBe(at('2024-10-06T13:00:00Z'));
    // Sunday 3 November 2024 lasts 25 hours in New York.
    expect(zoneDayStart('2024-11-04', NEW_YORK) - zoneDayStart('2024-11-03', NEW_YORK)).toBe(25 * 3600);
  });
});

describe('formatUtcOffset', () => {
  it('names the offset in force', () => {
    expect(formatUtcOffset(at('2024-11-01T12:00:00Z'), NEW_YORK)).toBe('UTC-4');
    expect(formatUtcOffset(at('2024-11-04T12:00:00Z'), NEW_YORK)).toBe('UTC-5');
    expect(formatUtcOffset(at('2024-11-04T12:00:00Z'), 'Asia/Kolkata')).toBe('UTC+5:30');
    expect(formatUtcOffset(0, 'UTC')).toBe('UTC+0');
  });
});

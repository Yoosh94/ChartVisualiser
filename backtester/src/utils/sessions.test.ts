import { describe, expect, it } from 'vitest';
import type { Candle } from '../types';
import { ALL_SESSIONS_ON, sessionMarks, sessionsAt, type SessionMarkOptions } from './sessions';
import { formatInZone, isNyseRegularHours } from './timezone';

const SYDNEY = 'Australia/Sydney';
const at = (iso: string) => Date.parse(iso) / 1000;
const minutes = (from: string, to: string): Candle[] =>
  Array.from({ length: (at(to) - at(from)) / 60 }, (_, i) => ({ time: at(from) + i * 60, open: 1, high: 1, low: 1, close: 1 }));

// The hours that gold has prices in the app's files.
const november = [
  ...minutes('2024-10-31T22:00:00Z', '2024-11-01T21:00:00Z'),
  ...minutes('2024-11-03T23:00:00Z', '2024-11-04T22:00:00Z'),
  ...minutes('2024-11-04T23:00:00Z', '2024-11-05T22:00:00Z'),
];
const october = [
  ...minutes('2024-10-03T22:00:00Z', '2024-10-04T21:00:00Z'),
  ...minutes('2024-10-06T22:00:00Z', '2024-10-07T21:00:00Z'),
];

/** Marks as "London open 2024-11-01 19:00", in Sydney time. */
function marks(candles: Candle[], replayTime: string, options: Partial<SessionMarkOptions> = {}): string[] {
  return sessionMarks({
    candles, from: candles[0].time, replayTime: at(replayTime), timeframe: '15m', switches: ALL_SESSIONS_ON, ...options,
  }).map(m => `${m.session.name} ${m.kind} ${formatInZone(m.time, SYDNEY, true).slice(0, 16)}`);
}

describe('sessionMarks', () => {
  it('marks London and New York on 1 November 2024, in time order', () => {
    expect(marks(november, '2024-11-01T21:00:00Z')).toEqual([
      'Asia open 2024-11-01 09:00',
      'Asia close 2024-11-01 16:00',
      'London open 2024-11-01 19:00',
      'New York open 2024-11-02 00:30',
      'London close 2024-11-02 03:30',
      'New York close 2024-11-02 07:00',
    ]);
  });

  it('marks the session that began on 31 October in New York at 00:30 and 07:00 on 1 November', () => {
    const candles = minutes('2024-10-30T22:00:00Z', '2024-10-31T21:00:00Z');
    expect(marks(candles, '2024-10-31T21:00:00Z').filter(m => m.startsWith('New York')))
      .toEqual(['New York open 2024-11-01 00:30', 'New York close 2024-11-01 07:00']);
  });

  it('moves the New York open to 01:30 once the US clocks change', () => {
    expect(marks(november, '2024-11-05T22:00:00Z').filter(m => m.startsWith('New York open')))
      .toEqual(['New York open 2024-11-02 00:30', 'New York open 2024-11-05 01:30', 'New York open 2024-11-06 01:30']);
  });

  it('keeps the Asia open at 08:00 in Sydney when the Sydney clocks change', () => {
    const allDay = minutes('2024-10-03T12:00:00Z', '2024-10-07T12:00:00Z');
    expect(marks(allDay, '2024-10-07T12:00:00Z').filter(m => m.startsWith('Asia open')))
      .toEqual(['Asia open 2024-10-04 08:00', 'Asia open 2024-10-07 08:00']);
  });

  it('marks a late open on the first candle of the session', () => {
    const asiaOpen = (candles: Candle[]) =>
      marks(candles, '2024-10-07T01:00:00Z', { timeframe: '1m' }).filter(m => m.startsWith('Asia open 2024-10-07'));
    expect(asiaOpen(october)).toEqual(['Asia open 2024-10-07 09:00']);
    expect(asiaOpen(minutes('2024-10-06T21:03:00Z', '2024-10-07T21:00:00Z'))).toEqual(['Asia open 2024-10-07 08:03']);
  });

  it('marks an open once its candle is shown, and a close once replay reaches it', () => {
    const last = (replayTime: string) => marks(november, replayTime).at(-1);
    expect(last('2024-11-01T07:00:00Z')).toBe('Asia close 2024-11-01 16:00');
    expect(last('2024-11-01T08:00:00Z')).toBe('Asia close 2024-11-01 16:00');
    expect(last('2024-11-01T08:01:00Z')).toBe('London open 2024-11-01 19:00');
    expect(last('2024-11-01T16:29:00Z')).toBe('New York open 2024-11-02 00:30');
    expect(last('2024-11-01T16:30:00Z')).toBe('London close 2024-11-02 03:30');
  });

  it('marks no session on 25 December 2024, when gold has no prices in any', () => {
    const christmas = [
      ...minutes('2024-12-23T23:00:00Z', '2024-12-24T18:45:00Z'),
      ...minutes('2024-12-25T23:00:00Z', '2024-12-26T22:00:00Z'),
    ];
    // 21:00 UTC is still the close of the New York session dated 24 December.
    const found = marks(christmas, '2024-12-26T22:00:00Z', { from: at('2024-12-24T21:01:00Z') });
    expect(found[0]).toBe('Asia open 2024-12-26 10:00');
  });

  it('marks no Asia session on a Saturday, when gold trades until 09:00 in Sydney', () => {
    const friday = minutes('2024-11-07T23:00:00Z', '2024-11-08T22:00:00Z');
    expect(marks(friday, '2024-11-10T23:30:00Z').at(-1)).toBe('New York close 2024-11-09 08:00');
  });

  it('does not take the first candle of the history for an open', () => {
    // Midnight in Sydney, five hours into the London session.
    expect(marks(november, '2024-11-01T13:20:00Z', { from: at('2024-11-01T13:00:00Z') })).toEqual([]);
  });

  it('marks charts up to 1 hour', () => {
    const count = (timeframe: SessionMarkOptions['timeframe']) => marks(november, '2024-11-01T21:00:00Z', { timeframe }).length;
    expect([count('1m'), count('30m'), count('1h')]).toEqual([6, 6, 6]);
    expect([count('4h'), count('1d'), count('1w')]).toEqual([0, 0, 0]);
  });

  it('leaves out only the session that is switched off', () => {
    const found = marks(november, '2024-11-01T21:00:00Z', { switches: { ...ALL_SESSIONS_ON, london: false } });
    expect(found.map(m => m.slice(0, -17))).toEqual(['Asia open', 'Asia close', 'New York open', 'New York close']);
  });

  it('marks only what falls on a chart that hides pre-market and post-market candles', () => {
    expect(marks(november, '2024-11-01T21:00:00Z', { isShown: c => isNyseRegularHours(c.time) })).toEqual([
      'New York open 2024-11-02 00:30',
      'London close 2024-11-02 03:30',
      'New York close 2024-11-02 07:00',
    ]);
  });
});

describe('sessionsAt', () => {
  const names = (iso: string) => sessionsAt(at(iso)).map(s => s.name);

  it('counts the open and not the close', () => {
    expect(names('2024-07-10T06:59:00Z')).toEqual([]);           // 07:59 in London, on summer time
    expect(names('2024-07-10T07:00:00Z')).toEqual(['London']);
    expect(names('2024-07-10T15:29:00Z')).toEqual(['London', 'New York']);
    expect(names('2024-07-10T15:30:00Z')).toEqual(['New York']);
  });

  it('has no session at a weekend', () => {
    expect(names('2024-11-08T21:30:00Z')).toEqual([]);           // Saturday 08:30 in Sydney
    expect(names('2024-11-10T21:30:00Z')).toEqual(['Asia']);     // Monday 08:30
  });
});

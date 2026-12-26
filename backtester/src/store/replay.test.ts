import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from './useStore';
import { makeBacktest, makePlaybook } from '../test/backtests';
import { db } from '../db/database';
import { aggregateCandles } from '../utils/aggregation';
import type { Candle, Trade } from '../types';

const at = (iso: string) => Date.parse(iso) / 1000;
const iso = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 16);
/** One candle a minute at 100, with a range of 99.5 to 100.5. */
const flat = (from: string, to: string): Candle[] =>
  Array.from({ length: (at(to) - at(from)) / 60 }, (_, i) => ({ time: at(from) + i * 60, open: 100, high: 100.5, low: 99.5, close: 100 }));
/** The same candles with one minute reaching down to `low`. */
const dip = (candles: Candle[], time: string, low: number) =>
  candles.map(c => c.time === at(time) ? { ...c, low } : c);

const initial = useStore.getState();
const s = () => useStore.getState();
const now = () => iso(s().replayTime);

// Gold around the first weekend of November 2024. Sydney is UTC+11.
const week = [
  ...flat('2024-10-31T22:00:00Z', '2024-11-01T21:00:00Z'),
  ...flat('2024-11-03T23:00:00Z', '2024-11-04T22:00:00Z'),
  ...flat('2024-11-04T23:00:00Z', '2024-11-05T22:00:00Z'),
];

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no server in tests')));
  useStore.setState({ ...initial, autoScreenshotOnClose: false }, true);
  await db.trades.clear();
});
afterEach(() => { vi.unstubAllGlobals(); });

async function open(candles: Candle[], date: string, hours?: number) {
  s().loadData(candles, 'GOLD_DUKA');
  useStore.setState({ openBacktest: makeBacktest(), playbooks: [makePlaybook()] });
  await s().goToDate(date);
  if (hours !== undefined) await s().revealToTime(hours, 0);
}
async function buy(entry: number, stop: number, target: number) {
  s().startPlacement('long');
  s().setPlacementEntry(entry, s().visibleCandles.at(-1)!.time);
  s().setPlacementStopLoss(stop);
  s().setPlacementTakeProfit(target);
  s().setPlacementPlaybook('pb1');
  await s().confirmPlacement('test');
}
const savedTrade = async () => (await db.trades.toArray())[0];

describe('skipping to a time today', () => {
  it('shows every minute that ends by then and none after', async () => {
    await open(week, '2024-11-01', 11);
    await s().revealToTime(14, 0);
    expect(iso(s().visibleCandles.at(-1)!.time)).toBe('2024-11-01T02:59');
    expect(now()).toBe('2024-11-01T03:00');
  });

  it('refuses a time that has passed, and says so', async () => {
    await open(week, '2024-11-01', 14);
    await s().revealToTime(11, 0);
    expect(now()).toBe('2024-11-01T03:00');
    expect(s().replayNotice?.text).toContain('11:00');
  });

  it('keeps the replay time after the last price, and says so', async () => {
    await open(week, '2024-11-06', 8);
    await s().revealToTime(23, 0);
    expect(now()).toBe('2024-11-05T21:00');
    expect(s().replayNotice?.text).toContain('no prices');
  });
});

describe('skipping to the next day', () => {
  it('goes from Friday to Monday and keeps Saturday on the chart', async () => {
    await open(week, '2024-11-01', 14);
    await s().goToNextDayAtTime(14, 0);
    expect(now()).toBe('2024-11-04T03:00');
    expect(s().backtest.currentDate).toBe('2024-11-04');
    expect(s().previousDaysCandles.at(-1)!.time).toBe(at('2024-11-01T20:59:00Z'));   // Saturday 07:59 in Sydney
  });

  it('has no later day at the end of the data', async () => {
    await open(week, '2024-11-06', 8);
    await s().goToNextDayAtTime(14, 0);
    expect(now()).toBe('2024-11-05T21:00');
    expect(s().replayNotice).not.toBeNull();
  });
});

describe('skipping to midnight', () => {
  it('opens the new day, so the next skip goes on to the day after', async () => {
    useStore.setState({ displayTimezoneName: 'GMT', displayTimezoneZone: 'Europe/London' });
    await open(week, '2024-11-04', 8);
    await s().goToNextDayAtTime(0, 0);
    expect(now()).toBe('2024-11-05T00:00');
    expect(s().backtest.currentDate).toBe('2024-11-05');
    await s().revealToTime(8, 0);
    expect(now()).toBe('2024-11-05T08:00');
  });
});

describe('replay across a new year', () => {
  // Years load when needed. 2026 is loaded first, so without 2025 the candles have a hole.
  beforeEach(async () => {
    const csv: Record<string, Candle[]> = {
      2023: flat('2023-12-28T23:00:00Z', '2023-12-29T22:00:00Z'),
      2024: flat('2024-12-30T23:00:00Z', '2024-12-31T22:00:00Z'),
      2025: flat('2025-01-01T23:00:00Z', '2025-01-02T22:00:00Z'),
      2026: flat('2026-01-01T23:00:00Z', '2026-01-02T22:00:00Z'),
    };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const year = /\/(\d{4})\.csv$/.exec(url)?.[1];
      if (year) return new Response(['Date,Open,High,Low,Close', ...csv[year].map(c => `${iso(c.time).replace('T', ' ')}:00+00:00,${c.open},${c.high},${c.low},${c.close}`)].join('\n'));
      if (url.endsWith('dates.json')) return new Response(JSON.stringify({ offsetHours: 9, dates: ['2023-12-29', '2023-12-30', '2024-12-31', '2025-01-01', '2025-01-02', '2025-01-03', '2026-01-02', '2026-01-03'] }));
      throw new TypeError('no server in tests');
    }));
    useStore.setState({ availableTickers: [{ symbol: 'GOLD_DUKA', name: 'Gold', years: [2023, 2024, 2025, 2026], dataPath: '/data/GOLD_DUKA' }] });
    await s().selectTicker('GOLD_DUKA');
    await s().goToDate('2024-12-31');
    await s().revealToTime(14, 0);
    expect(Object.keys(s().loadedYears)).toEqual(['2023', '2024', '2026']);
  });

  it('skips to the next day in the next year', async () => {
    await s().goToNextDayAtTime(14, 0);
    // In Sydney, 1 January has prices until 09:00, so 14:00 moves on to the reopening.
    expect(now()).toBe('2025-01-01T23:01');
    expect(s().replayNotice).toBeNull();
  });

  it('stays stopped when the user stops while the year loads', async () => {
    const skip = s().goToNextDayAtTime(14, 0);
    s().stopBacktest();
    await skip;
    expect(s().backtest.isActive).toBe(false);
    expect(s().visibleCandles).toEqual([]);
    expect(s().replayNotice).toBeNull();
  });

  it('goes back into a year that is not in memory, not the earlier one that is', async () => {
    await s().goToDate('2026-01-02');
    await s().revealToTime(11, 0);
    useStore.setState({ loadedYears: { 2024: s().loadedYears[2024], 2026: s().loadedYears[2026] }, candles: [...s().loadedYears[2024], ...s().loadedYears[2026]] });
    s().setSkipInterval(240);
    const stops: string[] = [];
    for (let i = 0; i < 2; i++) { await s().goBack(); stops.push(now()); }
    expect(stops).toEqual(['2025-01-02T22:00', '2025-01-02T18:00']);
  });

  it('steps into the next year, not the later one in memory', async () => {
    s().setSkipInterval(240);
    const stops: string[] = [];
    for (let i = 0; i < 6; i++) { await s().revealNext(); stops.push(now()); }
    expect(stops).toEqual(['2024-12-31T06:00', '2024-12-31T10:00', '2024-12-31T14:00', '2024-12-31T18:00', '2024-12-31T22:00', '2025-01-02T02:00']);
  });
});

describe('an open trade while replay moves', () => {
  const ways: [string, () => Promise<void>][] = [
    ['a skip today', () => s().revealToTime(20, 0)],
    ['a skip to the next day', () => s().goToNextDayAtTime(14, 0)],
    ['the next-day button', () => s().nextDay()],
    ['the date picker', () => s().goToDate('2024-11-05')],
    ['a 4h step', async () => { s().setSkipInterval(240); await s().revealNext(); }],
    ['reveal all', () => s().revealAll()],
  ];

  it.each(ways)('stops at the minute the stop is hit: %s', async (_name, move) => {
    await open(dip(week, '2024-11-01T04:17:00Z', 90), '2024-11-01', 14);
    await buy(100, 95, 120);
    s().setAutoPlay(true);
    await move();
    expect(now()).toBe('2024-11-01T04:18');
    expect(s().activeTrade).toBeNull();
    expect(s().backtest.isAutoPlaying).toBe(false);
    expect(await savedTrade()).toMatchObject({ status: 'closed', closeReason: 'stop_loss', exitPrice: 95, exitTime: at('2024-11-01T04:17:00Z') });
  });

  it('fills a waiting order today and stops it out overnight in one skip', async () => {
    const candles = dip(dip(week, '2024-11-04T12:30:00Z', 97), '2024-11-04T16:45:00Z', 90);
    await open(candles, '2024-11-04', 14);
    await buy(98, 95, 120);
    expect(s().activeTrade!.status).toBe('pending');

    await s().goToNextDayAtTime(14, 0);

    expect(now()).toBe('2024-11-04T16:46');
    const trade = await savedTrade();
    expect(trade).toMatchObject({ status: 'closed', entryTime: at('2024-11-04T12:30:00Z'), exitTime: at('2024-11-04T16:45:00Z') });
    expect(s().currentDayTrades.map(t => t.id)).toEqual([trade.id]);
  });

  it('gives the same result by single steps as by one skip', async () => {
    const candles = dip(dip(week, '2024-11-04T12:30:00Z', 97), '2024-11-04T16:45:00Z', 90);
    const result = async (move: () => Promise<void>) => {
      useStore.setState({ ...initial, autoScreenshotOnClose: false }, true);
      await db.trades.clear();
      await open(candles, '2024-11-04', 23);
      await buy(98, 95, 120);
      await move();
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { id, uid, createdAt, updatedAt, legs, ...rest } = await savedTrade() as Trade;
      return { ...rest, legs: legs.map(l => ({ type: l.type, time: l.time, price: l.price, size: l.size })), replay: now() };
    };
    const stepped = await result(async () => { for (let i = 0; i < 400 && s().activeTrade; i++) await s().revealNext(); });
    const skipped = await result(() => s().goToNextDayAtTime(14, 0));

    expect(stepped.status).toBe('closed');
    expect(skipped).toEqual(stepped);
  });

  it('is still open on the new day when nothing is hit', async () => {
    await open(week, '2024-11-01', 14);
    await buy(100, 95, 120);
    await s().goToNextDayAtTime(14, 0);
    expect(now()).toBe('2024-11-04T03:00');
    expect(s().activeTrade).toMatchObject({ status: 'active' });
    expect(s().currentDayTrades).toHaveLength(1);
  });
});

describe('the most a trade held overnight could have made', () => {
  // Bought at 100 with a 5-point stop. Monday reaches 115, which is 3R; Tuesday falls to 90.
  const candles = dip(week, '2024-11-04T16:45:00Z', 90)
    .map(c => c.time === at('2024-11-04T05:00:00Z') ? { ...c, high: 115 } : c);

  it('counts every day held when the stop is hit', async () => {
    await open(candles, '2024-11-04', 14);
    await buy(100, 95, 130);
    await s().goToNextDayAtTime(14, 0);
    expect(await savedTrade()).toMatchObject({ closeReason: 'stop_loss', maxRR: 3, potentialMaxRR: 3 });
  });

  it('counts every day held when closed by hand', async () => {
    await open(candles, '2024-11-04', 14);
    await buy(100, 95, 130);
    await s().goToNextDayAtTime(1, 0);
    await s().manualCloseTrade(100, s().visibleCandles.at(-1)!.time);
    expect(await savedTrade()).toMatchObject({ closeReason: 'manual', potentialMaxRR: 3 });
  });
});

describe('acting on a trade as a move starts', () => {
  const trading = async (low: number) => {
    await open(dip(week, '2024-11-01T04:17:00Z', low), '2024-11-01', 14);
    await buy(100, 95, 120);
  };

  it('checks the new stop, not the old one', async () => {
    await trading(97);
    await Promise.all([s().adjustActiveTradeLevels({ stopLoss: 98 }), s().revealToTime(20, 0)]);
    expect(s().activeTrade).toBeNull();
    expect(await savedTrade()).toMatchObject({ status: 'closed', exitPrice: 98 });
  });

  it('keeps a manual close', async () => {
    await trading(90);
    await Promise.all([s().manualCloseTrade(100, at('2024-11-01T02:59:00Z')), s().revealToTime(20, 0)]);
    expect(await savedTrade()).toMatchObject({ closeReason: 'manual', exitPrice: 100 });
    expect(s().currentDayTrades[0]).toMatchObject({ closeReason: 'manual', exitPrice: 100 });
  });

  it('checks a partly closed trade at its new size', async () => {
    await trading(90);
    await Promise.all([s().partialExitTrade(101, at('2024-11-01T02:59:00Z'), 0.5), s().revealToTime(20, 0)]);
    expect((await savedTrade()).legs.map(l => [l.type, l.size])).toEqual([['entry', 1], ['partial_exit', 0.5], ['final_exit', 0.5]]);
  });

  it('checks a trade that is still being saved', async () => {
    await open(dip(week, '2024-11-01T04:17:00Z', 90), '2024-11-01', 14);
    await Promise.all([buy(100, 95, 120), s().revealToTime(20, 0)]);
    expect(now()).toBe('2024-11-01T04:18');
    expect(await savedTrade()).toMatchObject({ status: 'closed', exitPrice: 95 });
  });
});

describe('every candle is reachable', () => {
  it("steps from Friday's close into Sunday evening in New York time", async () => {
    useStore.setState({ displayTimezoneName: 'ET', displayTimezoneZone: 'America/New_York' });
    await open(week, '2024-11-01');
    await s().revealAll();
    expect(now()).toBe('2024-11-01T21:00');

    await s().revealNext();
    expect(s().backtest.currentDate).toBe('2024-11-03');
    expect(s().visibleCandles.map(c => iso(c.time))).toEqual(['2024-11-03T23:00']);
    await s().revealNext();
    expect(s().visibleCandles).toHaveLength(2);
  });
});

describe('changing the time zone', () => {
  it('keeps the last candle and the open trade', async () => {
    await open(week, '2024-11-04', 14);
    await buy(100, 95, 120);
    const [last, trade] = [s().visibleCandles.at(-1), s().activeTrade];

    s().setDisplayTimezone('ET', 'America/New_York');

    expect(s().backtest.currentDate).toBe('2024-11-03');
    expect(s().visibleCandles.at(-1)).toEqual(last);
    expect(s().activeTrade).toEqual(trade);
    expect(s().currentDayTrades).toHaveLength(1);
    expect(now()).toBe('2024-11-04T03:00');
  });

  it('shows the day that starts at that moment, in both zones', async () => {
    await open(week, '2024-11-05', 11);
    s().setDisplayTimezone('GMT', 'Europe/London');   // where it is midnight
    expect(s().backtest).toMatchObject({ currentDate: '2024-11-05', revealedCount: 0 });
    s().setDisplayTimezone('AEST', 'Australia/Sydney');
    expect(s().backtest).toMatchObject({ currentDate: '2024-11-05', revealedCount: 11 * 60 - 60 });   // less the daily break
  });
});

describe('going back', () => {
  const lastShown = () => iso(s().visibleCandles.at(-1)!.time);

  it('takes the last minute off with a one-minute step', async () => {
    await open(week, '2024-11-01', 10);
    await s().goBack();
    expect(lastShown()).toBe('2024-10-31T22:58');   // 09:58 in Sydney
    expect(now()).toBe('2024-10-31T22:59');
  });

  it('goes to the closes of the step size', async () => {
    await open(week, '2024-11-01');
    await s().revealToTime(11, 20);
    s().setSkipInterval(60);
    await s().goBack();
    expect(now()).toBe('2024-11-01T00:00');   // 11:00 in Sydney
    await s().goBack();
    expect(now()).toBe('2024-10-31T23:00');
  });

  it("goes from Monday's first minute to Saturday's last candle", async () => {
    await open(week, '2024-11-04');
    await s().revealNext();
    expect(lastShown()).toBe('2024-11-03T23:00');
    await s().goBack();
    expect(lastShown()).toBe('2024-11-01T20:59');
    expect(s().backtest.currentDate).toBe('2024-11-02');
  });

  it("goes from a day's first minute to the day before's last minute", async () => {
    await open(week, '2024-11-05');
    await s().revealNext();
    expect(lastShown()).toBe('2024-11-04T13:00');   // midnight in Sydney
    await s().goBack();
    expect(lastShown()).toBe('2024-11-04T12:59');
    expect(s().backtest.currentDate).toBe('2024-11-04');
  });

  it('undoes Next, including across the weekend', async () => {
    s().setSkipInterval(240);
    await open(week, '2024-11-01', 14);
    const forward: string[] = [];
    for (let i = 0; i < 8; i++) { await s().revealNext(); forward.push(now()); }
    const back = [now()];
    for (let i = 0; i < 7; i++) { await s().goBack(); back.push(now()); }
    expect(back.reverse()).toEqual(forward);
  });

  it('stays at the first price, and says so', async () => {
    await open(week, '2024-11-01', 9);   // the first minute of the data
    expect(s().replayNotice).toBeNull();
    await s().goBack();
    expect(now()).toBe('2024-10-31T22:01');
    expect(s().replayNotice?.text).toContain('no earlier prices');
  });

  it('keeps a closed trade and its result, back to before it', async () => {
    await open(dip(week, '2024-11-01T00:00:00Z', 90), '2024-11-01', 10);
    await buy(100, 95, 120);
    await s().revealToTime(12, 0);
    const closed = await savedTrade();
    expect(closed.status).toBe('closed');

    s().setSkipInterval(30);
    for (let i = 0; i < 4; i++) await s().goBack();
    expect(now()).toBe('2024-10-31T22:30');
    expect(await savedTrade()).toEqual(closed);
    expect(s().currentDayTrades).toHaveLength(1);
  });

  it('shows an overnight trade again on the day it began', async () => {
    await open(dip(week, '2024-11-04T13:05:00Z', 90), '2024-11-04', 23);
    await buy(100, 95, 120);
    await s().goToNextDayAtTime(14, 0);
    expect(s().backtest.currentDate).toBe('2024-11-05');
    s().setSkipInterval(60);
    await s().goBack();
    expect(s().backtest.currentDate).toBe('2024-11-04');
    expect(s().currentDayTrades).toMatchObject([{ status: 'closed', exitTime: at('2024-11-04T13:05:00Z') }]);
  });

  it('still shows an overnight trade on the day it closed after going back and forward', async () => {
    await open(dip(week, '2024-11-04T13:05:00Z', 90), '2024-11-04', 23);
    await buy(100, 95, 120);
    await s().goToNextDayAtTime(14, 0);
    s().setSkipInterval(60);
    await s().goBack();
    await s().revealNext();
    await s().revealNext();
    expect(s().backtest.currentDate).toBe('2024-11-05');
    expect(s().currentDayTrades).toMatchObject([{ status: 'closed', exitTime: at('2024-11-04T13:05:00Z') }]);
    // It was over before the next day, and not begun the day before.
    for (const date of ['2024-11-06', '2024-11-02']) {
      await s().goToDate(date);
      expect(s().currentDayTrades).toEqual([]);
    }
  });

  it("shows the earlier day's trades on going back into it", async () => {
    await open(dip(week, '2024-11-04T03:30:00Z', 90), '2024-11-04', 14);
    await buy(100, 95, 120);
    await s().revealToTime(20, 0);
    await s().goToDate('2024-11-05');
    await s().revealNext();
    expect(s().currentDayTrades).toEqual([]);
    await s().goBack();
    expect(s().currentDayTrades).toMatchObject([{ status: 'closed', exitTime: at('2024-11-04T03:30:00Z') }]);
  });

  it('drops a trade that is still being placed', async () => {
    await open(week, '2024-11-01', 14);
    s().startMarketPlacement('long');
    await s().goBack();
    expect(s().placement.step).toBe('idle');
  });

  const waysBack: [string, () => Promise<void>][] = [
    ['Back', () => s().goBack()],
    ['the previous-day button', () => s().prevDay()],
    ['an earlier date', () => s().goToDate('2024-11-01')],
    ['the current date again', () => s().goToDate('2024-11-04')],
  ];

  it.each(waysBack)('is refused with an open trade or a waiting order: %s', async (_name, move) => {
    for (const [entry, status, reason] of [[100, 'active', 'open trade'], [98, 'pending', 'waiting order']] as const) {
      useStore.setState({ ...initial, autoScreenshotOnClose: false }, true);
      await open(week, '2024-11-04', 14);
      await buy(entry, 95, 120);
      expect(s().activeTrade!.status).toBe(status);
      const [trade, view] = [s().activeTrade, s().visibleCandles];
      s().setAutoPlay(true);
      await move();
      expect(now()).toBe('2024-11-04T03:00');
      expect(s().visibleCandles).toEqual(view);
      expect(s().activeTrade).toEqual(trade);
      expect(s().replayNotice?.text).toContain(reason);
      expect(s().backtest.isAutoPlaying).toBe(false);
    }
  });

  it.each(waysBack)('is refused while a trade is still being saved: %s', async (_name, move) => {
    await open(week, '2024-11-04', 14);
    await Promise.all([buy(100, 95, 120), move()]);
    expect(now()).toBe('2024-11-04T03:00');
    expect(s().activeTrade?.status).toBe('active');
  });

  it('works again once the trade is closed', async () => {
    await open(week, '2024-11-04', 14);
    await buy(100, 95, 120);
    await s().manualCloseTrade(100, s().visibleCandles.at(-1)!.time);
    await s().goBack();
    expect(now()).toBe('2024-11-04T02:59');
    await s().prevDay();
    expect(s().backtest.currentDate).toBe('2024-11-02');
  });
});

describe('a one-minute step', () => {
  it('forms the open 30-minute candle minute by minute', async () => {
    const candles = flat('2024-11-01T00:00:00Z', '2024-11-01T10:00:00Z');
    const start = candles.findIndex(c => c.time === at('2024-11-01T03:00:00Z'));
    Object.assign(candles[start], { open: 100, high: 101, low: 99, close: 100.5 });
    Object.assign(candles[start + 1], { open: 100.5, high: 104, low: 100, close: 103 });
    Object.assign(candles[start + 2], { open: 103, high: 103, low: 97, close: 98 });
    await open(candles, '2024-11-01', 14);

    const seen = [];
    for (let i = 0; i < 3; i++) {
      await s().revealNext();
      const { high, low, close } = aggregateCandles(s().visibleCandles, '30m', 17).at(-1)!;
      seen.push([high, low, close]);
    }
    expect(seen).toEqual([[101, 99, 100.5], [104, 99, 103], [104, 97, 98]]);
  });
});

describe("an order placed before the day's first candle", () => {
  /** Tuesday 5 November in Sydney starts at 13:00 UTC, while gold trades. The last price shown is 100. */
  async function order(direction: 'long' | 'short', entry: number, stop: number) {
    await open(dip(week, '2024-11-04T13:05:00Z', 95), '2024-11-05');
    expect(s().visibleCandles).toHaveLength(0);
    s().startPlacement(direction);
    s().setPlacementEntry(entry, at('2024-11-04T12:59:00Z'));
    s().setPlacementStopLoss(stop);
    s().setPlacementPlaybook('pb1');
    await s().confirmPlacement('test');
  }

  it.each([['long', 96, 90], ['long', 104, 98], ['short', 104, 110], ['short', 96, 102]] as const)(
    'waits for its price: %s at %d', async (direction, entry, stop) => {
      await order(direction, entry, stop);
      expect(s().activeTrade).toMatchObject({ status: 'pending', legs: [] });
      expect((await savedTrade()).status).toBe('pending');
    });

  it('fills when a candle reaches its price', async () => {
    await order('long', 96, 90);
    await s().revealToTime(0, 5);
    expect(s().activeTrade!.status).toBe('pending');
    await s().revealToTime(0, 6);
    expect(s().activeTrade).toMatchObject({ status: 'active', entryPrice: 96, entryTime: at('2024-11-04T13:05:00Z') });
  });

  it('fills at once at the last price shown', async () => {
    await order('long', 100, 90);
    expect(s().activeTrade).toMatchObject({ status: 'active', entryPrice: 100 });
  });

  it('waits when no price was shown yet at all', async () => {
    await open(week, '2024-11-01');
    useStore.setState({ replayTime: week[0].time });
    s().startPlacement('long');
    s().setPlacementEntry(96, week[0].time);
    s().setPlacementStopLoss(90);
    s().setPlacementPlaybook('pb1');
    await s().confirmPlacement('test');
    expect(s().activeTrade!.status).toBe('pending');
  });
});

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BacktestList from '../components/Backtest/BacktestList';
import { db } from '../db/database';
import { FakeServer } from '../test/fakeServer';
import type { Backtest, Candle, Trade } from '../types';
import type { BacktestForm } from '../utils/backtestForm';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { useServerStatus } from '../utils/serverStatus';
import { resetServerStore, retryUnsaved, watchServer } from '../utils/serverStore';
import { useStore } from './useStore';

const at = (iso: string) => Date.parse(iso) / 1000;
const iso = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 16);
const flat = (from: string, to: string): Candle[] =>
  Array.from({ length: (at(to) - at(from)) / 60 }, (_, i) => ({ time: at(from) + i * 60, open: 100, high: 100.5, low: 99.5, close: 100 }));
/** The candles with some minutes changed. */
const withMinutes = (candles: Candle[], minutes: Record<string, Partial<Candle>>) =>
  candles.map(c => ({ ...c, ...minutes[iso(c.time)] }));
const csv = (candles: Candle[]) => ['Date,Open,High,Low,Close',
  ...candles.map(c => `${iso(c.time).replace('T', ' ')}:00+00:00,${c.open},${c.high},${c.low},${c.close}`)].join('\n');

// Gold around the first weekend of November 2024. Sydney is UTC+11.
const week = [
  ...flat('2024-10-31T22:00:00Z', '2024-11-01T21:00:00Z'),
  ...flat('2024-11-03T23:00:00Z', '2024-11-04T22:00:00Z'),
  ...flat('2024-11-04T23:00:00Z', '2024-11-05T22:00:00Z'),
];

const initial = useStore.getState();
const s = () => useStore.getState();
const now = () => iso(s().replayTime);
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
let server: FakeServer;

function setPrices(candles: Candle[]) {
  for (const symbol of ['GOLD_DUKA', 'EURUSD_DUKA']) {
    server.files.set(`/data/${symbol}/2024.csv`, csv(candles));
    server.files.set(`/data/${symbol}/dates.json`, JSON.stringify({ offsetHours: 9, dates: ['2024-11-01', '2024-11-02', '2024-11-04', '2024-11-05', '2024-11-06'] }));
  }
}

/** The page's memory is gone; the browser's database and the server stay. */
async function reload() {
  await settle();
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  useStore.setState({
    ...initial, autoScreenshotOnClose: false,
    availableTickers: ['GOLD_DUKA', 'EURUSD_DUKA'].map(symbol => ({ symbol, name: symbol, years: [2024], dataPath: `/data/${symbol}` })),
  }, true);
  await s().syncFromServer();
}
/** A fresh Chrome profile. */
async function otherProfile() {
  await settle();
  await Promise.all(db.tables.map(t => t.clear()));
  await reload();
}
const form = (over: Partial<BacktestForm> = {}): BacktestForm =>
  ({ name: 'First', symbol: 'GOLD_DUKA', startDate: '2024-11-04', commission: '7', ...over });
async function create(over: Partial<BacktestForm> = {}) {
  expect(await s().createBacktest(form(over))).toBeNull();
  return s().openBacktest!.uid;
}
async function buy(entry: number, stop: number, target: number, size = 1, playbook = 'pb1') {
  s().startPlacement('long');
  s().setPlacementEntry(entry, s().visibleCandles.at(-1)!.time);
  s().setPlacementStopLoss(stop);
  s().setPlacementTakeProfit(target);
  s().setPlacementPlaybook(playbook);
  await s().confirmPlacement('why', size);
}
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const savedBacktest = (uid: string) => server.get(`backtests/${uid}`) as unknown as Backtest;
const liveTrades = () => server.all('trades').filter(t => !t.deletedAt) as unknown as Trade[];

beforeEach(async () => {
  server = new FakeServer();
  setPrices(week);
  server.put('playbooks/pb1', { uid: 'pb1', name: 'raja banks', createdAt: new Date(), revision: 1 });
  server.put('playbooks/pb2', { uid: 'pb2', name: 'Other', createdAt: new Date(), revision: 1 });
  await otherProfile();
});
afterEach(() => vi.unstubAllGlobals());

describe('starting a backtest', () => {
  it('saves what was asked for, and opens at the start of the first day with prices', async () => {
    const uid = await create({ startDate: '2024-11-03', name: ' First ' });
    await settle();
    expect(savedBacktest(uid)).not.toHaveProperty('playbookUid');
    expect(savedBacktest(uid)).toMatchObject({
      name: 'First', symbol: 'GOLD_DUKA', startDate: '2024-11-03', commission: 7, replayTime: at('2024-11-03T13:00:00Z'),
    });
    for (const reopened of [false, true]) {
      if (reopened) {
        await reload();
        expect(iso(s().backtests![0].replayTime)).toBe('2024-11-03T13:00');
        expect(await s().openSavedBacktest(uid)).toBeNull();
      }
      expect(s().backtest).toMatchObject({ isActive: true, currentDate: '2024-11-04', revealedCount: 0 });
      expect(now()).toBe('2024-11-03T13:00');   // midnight in Sydney, at the start of Monday
      await s().revealNext();
      expect(now()).toBe('2024-11-03T23:01');
      await s().goBack();
      expect(s().backtest.currentDate).toBe('2024-11-02');
      await s().goToDate('2024-11-04');
      await settle();
    }
  });

  // Gold trades through midnight from Tuesday on, so the candle before the day ends exactly as it starts.
  // 10:00 in Sydney is in the daily break, so the first minute after it shows.
  it.each([
    ['Australia/Sydney', '2024-11-04T13:00', '2024-11-04T23:01'], ['Europe/London', '2024-11-05T00:00', '2024-11-05T10:00'],
  ])('opens on a Tuesday that prices run into without a break, in %s', async (zone, midnight, ten) => {
    useStore.setState({ displayTimezoneZone: zone });
    const uid = await create({ startDate: '2024-11-05' });
    for (const reopened of [false, true]) {
      if (reopened) {
        await reload();
        useStore.setState({ displayTimezoneZone: zone });
        expect(await s().openSavedBacktest(uid)).toBeNull();
      }
      expect(s().backtest).toMatchObject({ currentDate: '2024-11-05', revealedCount: 0 });
      expect([now(), s().visibleCandles]).toEqual([midnight, []]);
    }
    await s().revealToTime(10, 0);
    expect([now(), s().backtest.currentDate, s().replayNotice]).toEqual([ten, '2024-11-05', null]);
    await buy(100, 95, 120);
    expect(s().activeTrade!.backtestDate).toBe('2024-11-05');
  });

  it.each([
    [{ name: ' ' }, 'name'], [{ symbol: '' }, 'instrument'], [{ startDate: '' }, 'start date'],
    [{ commission: '' }, 'commission'], [{ commission: '-1' }, 'below zero'], [{ startDate: '2024-11-07' }, 'no prices on or after 2024-11-07'],
  ])('says what to correct and creates nothing: %o', async (wrong, text) => {
    expect(await s().createBacktest(form(wrong))).toContain(text);
    expect(server.all('backtests')).toEqual([]);
    expect(s().openBacktest).toBeNull();
    expect(s().backtest.isActive).toBe(false);
  });

  it('is not created while the server is down or too old', async () => {
    server.down = true;
    expect(await s().createBacktest(form())).toContain('not created');
    server.down = false;
    server.outdated = true;
    expect(await s().createBacktest(form())).toContain('not created');
    expect(server.all('backtests')).toEqual([]);
  });

  it('starts from the list, which names each backtest, its instrument and replay time', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    await create();
    await s().revealToTime(14, 37);
    s().stopBacktest();
    const page = document.createElement('div');
    const root = createRoot(page);
    await act(async () => { root.render(<BacktestList />); await settle(); });
    expect([...page.querySelectorAll('td')].map(td => td.textContent)).toEqual(['First', 'GOLD_DUKA', '2024-11-04 14:37 (Mon)', 'RenameDeleteOpen']);
    await act(async () => root.unmount());
  });
});

describe('opening it again', () => {
  it('shows the last minute shown before the page closed', async () => {
    const uid = await create({ symbol: 'EURUSD_DUKA' });
    await s().revealToTime(14, 37);
    await reload();
    await s().openSavedBacktest(uid);
    expect(s().symbol).toBe('EURUSD_DUKA');
    expect(iso(s().visibleCandles.at(-1)!.time)).toBe('2024-11-04T03:36');   // 14:36 in Sydney
    expect(now()).toBe('2024-11-04T03:37');
  });

  it('restores an open trade, and a waiting order, exactly', async () => {
    setPrices(withMinutes(week, { '2024-11-04T03:10': { high: 104 }, '2024-11-04T03:12': { low: 97 } }));
    const uid = await create();
    await s().revealToTime(14, 0);
    await buy(100, 95, 120);
    const act = () => s().visibleCandles.at(-1)!.time;
    await s().adjustActiveTradeLevels({ stopLoss: 96 });
    await s().partialExitTrade(101, act(), 0.5);
    await s().reenterTrade(100, act(), 0.25);
    await s().revealToTime(14, 30);
    const open = plain(s().activeTrade!);
    expect(open).toMatchObject({ status: 'active', stopLoss: 96, currentSize: 0.75, maxFavorableExcursion: 4, maxAdverseExcursion: 3 });
    expect(open.legs).toHaveLength(3);

    for (const nextPage of [reload, otherProfile]) {
      await nextPage();
      expect(s().activeTrade).toBeNull();
      await s().openSavedBacktest(uid);
      expect({ ...plain(s().activeTrade!), id: 0 }).toEqual({ ...open, id: 0 });
      expect(s().currentDayTrades).toHaveLength(1);
      expect(now()).toBe('2024-11-04T03:30');
    }

    await s().manualCloseTrade(100, act());
    await buy(98, 95, 120);
    const waiting = plain(s().activeTrade!);
    expect(waiting.status).toBe('pending');
    await reload();
    await s().openSavedBacktest(uid);
    expect(plain(s().activeTrade)).toEqual(waiting);
  });

  it('gives the same result as a run without a break', async () => {
    setPrices(withMinutes(week, { '2024-11-04T05:00': { high: 110 }, '2024-11-05T02:00': { low: 94 } }));
    const run = async (isBreak: (step: number) => boolean) => {
      const uid = await create();
      await s().revealToTime(14, 0);
      await buy(100, 95, 130);
      s().setSkipInterval(60);
      for (let i = 0; i < 40; i++) {
        await s().revealNext();
        if (!isBreak(i)) continue;
        await reload();
        await s().openSavedBacktest(uid);
        s().setSkipInterval(60);
        if (now() === '2024-11-04T13:00') expect(s().backtest).toMatchObject({ currentDate: '2024-11-05', revealedCount: 0 });
      }
      await settle();
      const { status, exitTime, pnl, rMultiple, maxRR, potentialMaxRR, maxAdverseExcursion, legs, backtestDate } = liveTrades().find(t => t.backtestUid === uid)!;
      return { status, exitTime, pnl, rMultiple, maxRR, potentialMaxRR, maxAdverseExcursion, backtestDate, legs: legs.length, replay: savedBacktest(uid).replayTime };
    };
    const unbroken = await run(() => false);
    expect(unbroken).toMatchObject({ status: 'closed', exitTime: at('2024-11-05T02:00:00Z'), maxRR: 2 });
    expect(await run(i => i % 7 === 3)).toEqual(unbroken);
    expect(await run(i => i === 9)).toEqual(unbroken);   // closed at midnight exactly
  });
});

describe('the replay time and the trades', () => {
  const minutes = { '2024-11-04T03:05': { low: 97 }, '2024-11-04T03:08': { low: 90 } };
  type Case = [string, () => Promise<void>, () => Promise<void>];
  const cases: Case[] = [
    ['a fill', () => buy(98, 80, 120), () => s().revealToTime(14, 6)],
    ['a partial close', () => buy(100, 80, 120), () => s().partialExitTrade(100, s().visibleCandles.at(-1)!.time, 0.5)],
    ['a stop hit', () => buy(100, 95, 120), () => s().revealToTime(14, 20)],
  ];

  it.each(cases)('are saved in one request: %s', async (_, prepare, change) => {
    setPrices(withMinutes(week, minutes));
    const uid = await create();
    await s().revealToTime(14, 1);
    await prepare();
    await settle();
    const before = { place: savedBacktest(uid).replayTime, trades: plain(liveTrades()) };
    const requests: string[] = [];
    server.delay = async (url, init) => { if (init?.method) requests.push(url); };
    await change();
    await settle();
    expect(requests).toEqual([`/api/store/backtests/${uid}`]);
    expect(liveTrades()).not.toEqual(before.trades);

    // The same change, with the page gone before anything arrives.
    server.put(`backtests/${uid}`, { ...savedBacktest(uid), replayTime: before.place, tradeChanges: [] });
    server.docs.set(`trades/${before.trades[0].uid}`, before.trades[0] as never);
    await reload();
    await s().openSavedBacktest(uid);
    server.down = true;
    await change();
    await settle();
    server.down = false;
    await reload();
    await s().openSavedBacktest(uid);
    expect(s().replayTime).toBe(before.place);
    expect({ ...plain(s().activeTrade!), id: 0 }).toEqual({ ...before.trades[0], id: 0 });
  });

  it('are all sent once the server is back, although only the last request is kept', async () => {
    const uid = await create();
    await s().revealToTime(14, 0);
    server.down = true;
    await buy(100, 95, 120);
    await s().manualCloseTrade(101, s().visibleCandles.at(-1)!.time);
    await buy(100, 95, 120);
    await s().revealNext();
    await settle();
    expect(useServerStatus.getState().unsaved).toBe(1);
    server.down = false;
    await retryUnsaved();
    expect(liveTrades().map(t => t.status)).toEqual(['closed', 'active']);
    expect(iso(savedBacktest(uid).replayTime)).toBe('2024-11-04T03:01');
    expect(useServerStatus.getState().unsaved).toBe(0);
  });

  it('do not hold replay up, and leave nothing out when the answers are slow', async () => {
    const uid = await create();
    let answer = () => {};
    const held = new Promise<void>(resolve => { answer = resolve; });
    let requests = 0;
    server.delay = (url, init) => { if (init?.method === 'PUT') requests++; return init?.method === 'PUT' ? held : undefined; };
    await s().revealToTime(14, 0);
    await buy(100, 95, 120);
    for (let i = 0; i < 20; i++) await s().revealNext();
    expect(now()).toBe('2024-11-04T03:20');
    expect(requests).toBe(1);
    answer();
    await settle();
    expect(requests).toBe(2);
    expect(iso(savedBacktest(uid).replayTime)).toBe('2024-11-04T03:20');
    expect(liveTrades()).toHaveLength(1);
  });

  it.each(['reaches the server', 'is cut off'])('are sent as the page closes, when the save on its way %s', async (first) => {
    const stop = watchServer(() => {});
    const uid = await create();
    await s().revealToTime(14, 0);
    await settle();
    const never = new Promise<void>(() => {});
    if (first === 'is cut off') server.delay = (_url, init) => init?.method === 'PUT' && !init.keepalive ? never : undefined;
    else server.holdAnswers = never;
    await s().revealNext();
    await buy(100, 95, 120);
    await settle();
    expect(liveTrades()).toEqual([]);
    window.dispatchEvent(new Event('pagehide'));
    stop();
    server.delay = null;
    server.holdAnswers = null;
    await reload();
    await s().openSavedBacktest(uid);
    expect(now()).toBe('2024-11-04T03:01');
    expect(s().activeTrade?.status).toBe('active');
  });

  it('survive a lost answer without being refused', async () => {
    const uid = await create();
    server.loseNextAnswer = true;
    await s().revealToTime(14, 0);
    await settle();
    await s().revealNext();
    await settle();
    expect(useServerStatus.getState()).toMatchObject({ refused: 0, unsaved: 0 });
    expect(iso(savedBacktest(uid).replayTime)).toBe('2024-11-04T03:01');
  });
});

describe('each backtest keeps to itself', () => {
  it('shows only its own trades, at its own minute, when switching', async () => {
    const first = await create();
    await s().revealToTime(14, 0);
    await buy(100, 95, 120);
    const second = await create({ name: 'Second' });
    expect([s().trades, s().currentDayTrades, s().activeTrade]).toEqual([[], [], null]);
    await s().revealToTime(16, 0);
    await buy(100, 90, 130, 1, 'pb2');
    await s().manualCloseTrade(100, s().visibleCandles.at(-1)!.time);
    await buy(100, 90, 130, 1, 'pb2');
    for (const [uid, time, statuses] of [[first, '2024-11-04T03:00', ['active']], [second, '2024-11-04T05:00', ['closed', 'active']], [first, '2024-11-04T03:00', ['active']]] as const) {
      await s().openSavedBacktest(uid);
      expect(now()).toBe(time);
      expect(s().trades.map(t => t.status)).toEqual(statuses);
      expect(s().currentDayTrades.map(t => t.status)).toEqual(statuses);
      expect(s().trades.every(t => t.backtestUid === uid)).toBe(true);
    }
    await s().refreshPlaybookStats();
    expect(s().playbookStats.map(p => [p.playbookName, p.totalTrades])).toEqual([['All Trades', 1], ['raja banks', 0], ['Other', 1]]);
    expect(s().trades).toHaveLength(1);   // the statistics cover all trades, the list only its own
  });

  it('keeps every trade on its instrument and in its backtest', async () => {
    await create();
    await s().revealToTime(14, 0);
    await buy(100, 95, 120);
    await s().editTradeById(s().activeTrade!.id!, { comment: 'edited', symbol: 'EURUSD_DUKA', backtestUid: 'x' });
    await s().revealNext();
    await settle();
    expect(liveTrades()).toMatchObject([{ comment: 'edited', symbol: 'GOLD_DUKA', playbookUid: 'pb1', playbookName: 'raja banks', backtestUid: s().openBacktest!.uid }]);
  });

  it('shows no trades and places none while none is open', async () => {
    await create();
    await s().revealToTime(14, 0);
    await buy(100, 95, 120);
    for (const close of [() => s().stopBacktest(), reload]) {
      await close();
      await s().refreshPlaybookStats();
      expect([s().trades, s().currentDayTrades, s().activeTrade]).toEqual([[], [], null]);
      s().startPlacement('long');
      s().startMarketPlacement('short');
      expect(s().placement.step).toBe('idle');
      useStore.setState({ placement: { step: 'confirm', direction: 'long', entryPrice: 100, stopLoss: 95 } });
      await s().confirmPlacement('x');
      s().cancelPlacement();
    }
    await settle();
    expect(liveTrades()).toHaveLength(1);
  });

  it('does not start to play because of a key pressed in the list, or in another one', async () => {
    const first = await create();
    s().stopBacktest();
    s().setAutoPlay(true);
    expect(s().backtest.isAutoPlaying).toBe(false);
    // Two are asked for at once, and auto-play starts in the first before the second shows.
    const stop = useStore.subscribe(({ openBacktest: open }) => { if (open?.uid === first && !s().backtest.isAutoPlaying) s().setAutoPlay(true); });
    const opening = [s().openSavedBacktest(first), s().createBacktest(form({ name: 'Second' }))];
    expect(await Promise.all(opening)).toEqual([null, null]);
    stop();
    expect([s().openBacktest!.name, s().backtest.isAutoPlaying]).toEqual(['Second', false]);
  });

  it('stays closed when a day was asked for just before', async () => {
    await create();
    for (const goTo of [() => s().goToDate('2024-11-05'), () => s().prevDay()]) {
      await s().openSavedBacktest(s().backtests![0].uid);
      const moves = [s().revealToTime(14, 0), goTo()];
      s().stopBacktest();
      await Promise.all(moves);
      expect([s().openBacktest, s().backtest.isActive, s().visibleCandles]).toEqual([null, false, []]);
    }
  });

  it('does not place a trade in the next backtest when it closes meanwhile', async () => {
    await create();
    await s().revealToTime(14, 0);
    const placing = buy(100, 95, 120);
    s().stopBacktest();
    await placing;
    expect(s().activeTrade).toBeNull();
    await settle();
    expect(liveTrades()).toEqual([]);
    expect(await db.trades.count()).toBe(0);
  });

  it('a cancelled order does not come back with the next minute', async () => {
    await create();
    await s().revealToTime(14, 0);
    await buy(98, 95, 120);
    await Promise.all([s().removeTradeById(s().activeTrade!.id!), s().revealNext()]);
    await settle();
    expect(liveTrades()).toEqual([]);
    expect(server.all('trades')).toHaveLength(1);   // its marker
    expect(await db.trades.count()).toBe(0);
  });
});

describe('two profiles', () => {
  it('a refused change does not come back, and the first profile\'s version stays', async () => {
    const uid = await create();
    await s().revealToTime(14, 0);
    await buy(100, 95, 120);
    await settle();
    // The other profile steps on.
    const theirs = plain(savedBacktest(uid)) as Backtest & { revision: number };
    server.put(`backtests/${uid}`, { ...theirs, revision: theirs.revision + 1, saveId: 'theirs', replayTime: at('2024-11-04T03:05:00Z'), tradeChanges: [] });

    await s().loadBacktests();   // seeing the list must not make this page's copy count as current
    await s().revealNext();
    await s().manualCloseTrade(100, s().visibleCandles.at(-1)!.time);
    await settle();
    expect(useServerStatus.getState().refused).toBe(1);
    expect(await s().openSavedBacktest(uid)).toContain('Reload the page');

    const writes = server.writes.length;
    for (let i = 0; i < 2; i++) {
      await reload();
      await settle();
      expect(await s().openSavedBacktest(uid)).toBeNull();
      expect(now()).toBe('2024-11-04T03:05');
      expect(s().activeTrade?.status).toBe('active');
      expect(liveTrades().map(t => t.status)).toEqual(['active']);
      expect((await db.trades.toArray()).map(t => t.status)).toEqual(['active']);
    }
    expect(server.writes).toHaveLength(writes);
  });

  it('takes trades changed and deleted in the other profile, and never sends its own copies', async () => {
    await create();
    await s().revealToTime(14, 0);
    await buy(100, 95, 120);
    await s().manualCloseTrade(100, s().visibleCandles.at(-1)!.time);
    await buy(100, 95, 120);
    await settle();
    const [one, two] = liveTrades();
    server.put(`trades/${one.uid}`, { ...one, deletedAt: new Date() });
    server.put(`trades/${two.uid}`, { ...two, comment: 'theirs', updatedAt: new Date(0) });   // whatever its date
    const writes = server.writes.length;
    await reload();
    expect((await db.trades.toArray()).map(t => t.comment)).toEqual(['theirs']);
    server.down = true;
    expect(await s().syncFromServer()).toBe(false);
    expect(await db.trades.count()).toBe(1);
    expect(server.writes).toHaveLength(writes);
  });

  it("does not send a trade again that a retry has saved, over the other profile's delete", async () => {
    const uid = await create();
    await s().revealToTime(14, 0);
    await settle();
    server.down = true;
    await buy(100, 95, 120);
    await settle();
    server.down = false;
    await retryUnsaved();
    s().stopBacktest();
    const saved = plain(savedBacktest(uid)) as Backtest & { revision: number };
    const removed = { ...liveTrades()[0], deletedAt: new Date() };
    server.put(`trades/${removed.uid}`, removed);
    server.put(`backtests/${uid}`, { ...saved, revision: saved.revision + 1, saveId: 'theirs', tradeChanges: [removed] });
    expect(await s().renameBacktest(uid, 'Renamed')).toBeNull();
    await s().openSavedBacktest(uid);
    await s().revealNext();
    await settle();
    expect(savedBacktest(uid).name).toBe('Renamed');
    expect(liveTrades()).toEqual([]);
  });

  it('leaves the open backtest alone when the server comes back', async () => {
    await create();
    await s().revealToTime(14, 0);
    server.down = true;
    await buy(100, 95, 120);
    server.down = false;
    await s().syncFromServer();
    await s().revealNext();
    await settle();
    expect(await db.trades.count()).toBe(1);
    expect(liveTrades()).toHaveLength(1);
  });
});

it('keeps a playbook that trades use, and names their backtests', async () => {
  for (const name of ['First', 'Second']) {
    await create({ name });
    await s().revealToTime(14, 0);
    await buy(100, 95, 120);
  }
  // Straight away, while the last trade is still on its way to the server.
  expect(await s().removePlaybook('pb1')).toMatch(/trades in the backtests "(First|Second)" and "(First|Second)" use it/);
  for (const collection of ['backtests', 'trades']) {
    server.unreadable.add(collection);
    expect(await s().removePlaybook('pb2')).toContain('could not say');
    server.unreadable.clear();
  }
  server.down = true;
  expect(await s().removePlaybook('pb2')).toContain('could not say');
  server.down = false;
  expect(s().playbooks).toHaveLength(2);
  expect(await s().removePlaybook('pb2')).toBeNull();
  await settle();
  expect(server.get('playbooks/pb1')?.deletedAt).toBeUndefined();
  expect(server.get('playbooks/pb2')?.deletedAt).toBeDefined();
});

describe('export and import', () => {
  /** Two backtests, the first with an open trade; returned as read from an export file. */
  async function exported() {
    const uid = await create();
    await s().revealToTime(14, 0);
    await buy(100, 95, 120);
    await create({ name: 'Second' });
    await s().revealToTime(16, 0);
    s().stopBacktest();
    return { uid, file: plain(await s().exportData()) };
  }
  const list = () => s().backtests!.map(b => [b.name, iso(b.replayTime)]).sort();
  const both = [['First', '2024-11-04T03:00'], ['Second', '2024-11-04T05:00']];

  it('restores every backtest with its place and trades into an empty server and a fresh profile', async () => {
    const { file } = await exported();
    server.docs.clear();
    await otherProfile();
    expect(await s().importData(file)).toEqual({ backtests: 2, tradesLeftOut: 0 });
    expect(list()).toEqual(both);
    expect(s().playbooks.map(p => p.name).sort()).toEqual(['Other', 'raja banks']);
    await s().openSavedBacktest(s().backtests!.find(b => b.name === 'First')!.uid);
    expect(now()).toBe('2024-11-04T03:00');
    const { id, uid, backtestUid, hasScreenshots, ...same } = plain(s().activeTrade!);
    expect(file.trades[0]).toMatchObject(same);
    expect([typeof id, hasScreenshots, backtestUid]).toEqual(['number', false, s().openBacktest!.uid]);
    expect(uid).not.toBe(file.trades[0].uid);
  });

  it('adds a separate copy when the original is there, each time', async () => {
    const { uid, file } = await exported();
    await s().importData(file);
    await s().importData(file);
    expect(list()).toEqual([both[0], both[0], both[0], both[1], both[1], both[1]]);
    const original = plain([savedBacktest(uid), server.all('trades').filter(t => t.backtestUid === uid)]);
    await s().openSavedBacktest(s().backtests!.find(b => b.name === 'First' && b.uid !== uid)!.uid);
    await s().revealToTime(15, 0);
    await s().manualCloseTrade(100, s().visibleCandles.at(-1)!.time);
    await settle();
    expect([savedBacktest(uid), server.all('trades').filter(t => t.backtestUid === uid)]).toEqual(original);
  });

  it('adds a copy when the backtest was deleted, and creates a deleted playbook again', async () => {
    const { uid, file } = await exported();
    expect(await s().deleteBacktest(uid, () => true)).toBeNull();
    server.put('playbooks/pb1', { ...server.get('playbooks/pb1'), deletedAt: new Date() });
    await reload();
    await s().importData(file);
    const copy = s().backtests!.find(b => b.name === 'First')!;
    expect(copy.uid).not.toBe(uid);
    expect(liveTrades().filter(t => t.backtestUid === copy.uid)).toHaveLength(1);
    expect(savedBacktest(uid)).toHaveProperty('deletedAt');
    const [trade] = liveTrades().filter(t => t.backtestUid === copy.uid);
    expect(s().playbooks.find(p => p.uid === trade.playbookUid)?.name).toBe('raja banks');
  });

  it('leaves out trades without a backtest, and counts them', async () => {
    const { file } = await exported();
    const old = { ...file.trades[0], backtestUid: undefined };
    expect(await s().importData({ playbooks: file.playbooks, trades: [old, { ...old, uid: 'x' }] })).toEqual({ backtests: 0, tradesLeftOut: 2 });
    expect(liveTrades()).toHaveLength(1);
  });

  it("keeps the server's version of a playbook that is already there", async () => {
    const { file } = await exported();
    await s().editPlaybook('pb1', { rules: 'newer' });
    await settle();
    await s().importData(file);
    expect(server.get('playbooks/pb1')?.rules).toBe('newer');
  });

  it('imports nothing while the server is down', async () => {
    const { file } = await exported();
    const writes = server.writes.length;
    server.down = true;
    await expect(s().importData(file)).rejects.toThrow('not running');
    server.down = false;
    await retryUnsaved();
    expect(server.writes).toHaveLength(writes);
  });

  it('exports nothing rather than leave a backtest out', async () => {
    await exported();
    server.unreadable.add('backtests');
    await expect(s().exportData()).rejects.toThrow();
    server.unreadable.clear();
    server.down = true;
    await expect(s().exportData()).rejects.toThrow('not running');
  });
});

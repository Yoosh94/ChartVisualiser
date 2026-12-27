// A trade keeps everything that happened to it, and every screen shows the results that follow.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PlaybookManager from '../components/Playbook/PlaybookManager';
import ServerNotice from '../components/ServerNotice';
import StrategyBuilder from '../components/Strategy/StrategyBuilder';
import TradeList from '../components/Trade/TradeList';
import TradePanel from '../components/Trade/TradePanel';
import { db } from '../test/oldDatabase';
import { makeBacktest, makePlaybook } from '../test/backtests';
import { FakeServer } from '../test/fakeServer';
import type { Trade } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { resetServerStore } from '../utils/serverStore';
import { useServerStatus } from '../utils/serverStatus';
import { useStore } from './useStore';
import { closeNotesAtOnce, placeTrade, addToTrade } from '../test/trades';

closeNotesAtOnce();

const at = (clock: string) => Date.parse(`2024-11-04T${clock}:00Z`) / 1000;
/** Gold on Monday 4 November 2024 at 100, except for the minutes given. */
function prices(moves: Record<string, [high: number, low: number]>) {
  return ['Date,Open,High,Low,Close', ...Array.from({ length: 20 * 60 }, (_, i) => {
    const iso = new Date((at('00:00') + i * 60) * 1000).toISOString();
    const [high, low] = moves[iso.slice(11, 16)] ?? [100.5, 99.5];
    return `${iso.slice(0, 19).replace('T', ' ')}+00:00,100,${high},${low},100`;
  })].join('\n');
}

const initial = useStore.getState();
const s = () => useStore.getState();
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
let server: FakeServer;
let page: HTMLElement;
let root: Root | undefined;

/** A fresh page, as in the other Chrome profile: nothing in memory or in the browser. */
async function reload() {
  await settle();
  await Promise.all(db.tables.map(t => t.clear()));
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  useStore.setState({
    ...initial, displayTimezoneZone: 'Europe/London', autoScreenshotOnClose: false,
    availableTickers: [{ symbol: 'GOLD_DUKA', name: 'Gold', years: [2024], dataPath: '/data/GOLD_DUKA' }],
  }, true);
  await s().syncFromServer();
}
const open = async () => expect(await s().openSavedBacktest('one')).toBeNull();
const to = (clock: string) => s().revealToTime(Number(clock.slice(0, 2)), Number(clock.slice(3)));
async function backTo(clock: string) {
  while (s().replayTime > at(clock)) await s().goBack();
}
async function place(entry: number | 'market', stop = 95, target = 130) {
  await placeTrade({ entry: entry === 'market' ? undefined : entry, stop, target });
}
const now = () => s().visibleCandles.at(-1)!.time;
const saved = () => server.all('trades').filter(t => !t.deletedAt) as unknown as Trade[];

/** An order for one at 99 with its stop at 95, partly closed at 110, added to at 105 and closed at 120. */
async function managedTrade() {
  await to('10:00');
  await place(99);
  await to('10:05');
  await s().adjustActiveTradeLevels({ stopLoss: 96 });
  await to('10:20');   // stops where the order fills
  await to('10:20');
  await s().adjustActiveTradeLevels({ takeProfit: 140 });
  await s().partialExitTrade(110, now(), 0.5);
  await to('10:30');
  await addToTrade(105, 0.5);
  await s().adjustActiveTradeLevels({ stopLoss: 97 });
  await to('10:45');
  await s().manualCloseTrade(120, now());
  await settle();
}
// The order is for 1 lot at 95 with 1R = $400. Moving its stop to 96 before it fills makes it 1.33 lots.
// In at 99: 0.5 out at +11, 0.5 in at 105, then 0.83 out at +21 and 0.5 at +15.
const PROFIT = 0.5 * 11 + 0.83 * 21 + 0.5 * 15;   // 30.43
const R = '7.61';                                 // $3,043 / $400

async function show(element: React.ReactElement) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root?.unmount();
  page?.remove();
  page = document.body.appendChild(document.createElement('div'));
  root = createRoot(page);
  useStore.setState({ showTradeList: true });
  await act(async () => { root!.render(element); await settle(); });
}
const step = (run: () => Promise<unknown>) => act(async () => { await run(); await settle(); });
const click = (element: Element) => act(async () => { (element as HTMLElement).click(); await settle(); });
const button = (text: string) => [...page.querySelectorAll('button')].find(b => b.textContent?.includes(text))!;
const rows = () => [...page.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent));
/** The rows of the entries-and-exits table: part, price, size, stop, profit. */
const parts = () => [...page.querySelectorAll('table[aria-label="Entries and exits"] tbody tr')]
  .map(r => [...r.querySelectorAll('td')].map((c, i) => (i === 0 ? c.firstElementChild!.textContent : c.textContent)));
/** List the trades of every status, not only the closed ones. */
const listAll = () => act(async () => {
  const status = page.querySelector('select')!;
  status.value = 'all';
  status.dispatchEvent(new Event('change', { bubbles: true }));
});
const ALL_PARTS = [
  ['Entry', '99.00', '1.33', '96.00', ''],
  ['Partial exit', '110.00', '0.50', '', '+5.50'],
  ['Addition', '105.00', '0.50', '96.00', ''],   // the trade's stop when it was added, not the one moved to after
  ['Exit', '120.00', '1.33', '', '+24.93'],
];

beforeEach(async () => {
  server = new FakeServer();
  server.files.set('/data/GOLD_DUKA/2024.csv', prices({ '10:10': [100.5, 98.9] }));
  server.files.set('/data/GOLD_DUKA/dates.json', JSON.stringify({ offsetHours: 9, dates: ['2024-11-04'] }));
  server.put('playbooks/pb1', { ...makePlaybook(), revision: 1 });
  server.put('backtests/one', { ...makeBacktest({ uid: 'one', replayTime: at('09:00') }), revision: 1 });
  await reload();
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  page?.remove();
  vi.unstubAllGlobals();
});

it('adds each thing done to the trade, with its market time, and the other profile finds the same', async () => {
  await open();
  await managedTrade();
  const [{ actions }] = saved();
  expect(actions!.map(a => [a.type, a.time, a.price, a.size])).toEqual([
    ['placed', at('09:59'), 99, 1],
    ['stopMoved', at('10:04'), 96, 1.33],   // the order is resized for its new stop
    ['filled', at('10:10'), 99, 1.33],
    ['targetMoved', at('10:19'), 140, undefined],
    ['partlyClosed', at('10:19'), 110, 0.5],
    ['added', at('10:29'), 105, 0.5],
    ['stopMoved', at('10:29'), 97, undefined],
    ['closed', at('10:44'), 120, 1.33],
  ]);
  // The entry's stop is the one it filled with; the addition risks its own loss against the first one's.
  expect(actions!.filter(a => a.type === 'filled' || a.type === 'added').map(a => [a.stop, a.risk])).toEqual([[96, 0.9975], [96, 1.125]]);

  await reload();
  await open();
  expect(s().trades[0].actions).toEqual(actions);
});

/** A level being dragged: shown, not yet released. */
const drag = (stopLoss: number) => s().previewTradeLevels({ stopLoss });

it('checks and stores the old stop while a new one is dragged, and saves it on release', async () => {
  await open();
  await to('10:00');
  await place('market');
  drag(99.8);   // past the 99.5 that every minute reaches
  await to('10:05');
  await settle();
  expect(saved()[0]).toMatchObject({ status: 'active', stopLoss: 95 });
  await s().adjustActiveTradeLevels({ stopLoss: 99.8 });
  await settle();
  expect(saved()[0].actions!.map(a => [a.type, a.price])).toEqual([['placed', 100], ['filled', 100], ['stopMoved', 99.8]]);
});

it('fills an order with the old stop while a new one is dragged', async () => {
  await open();
  await to('10:00');
  await place(99);
  drag(97);
  await to('10:15');
  await settle();
  expect(saved()[0].actions!.find(a => a.type === 'filled')).toMatchObject({ stop: 95 });
  expect(saved()[0].stopLoss).toBe(95);
});

it('says no trade was changed only when the server says so', async () => {
  await show(<ServerNotice />);
  await act(async () => { useServerStatus.setState({ conversionError: 'stopped', conversionChangedNothing: false }); });
  expect(page.textContent).not.toContain('No trade was changed');
  await act(async () => { useServerStatus.setState({ conversionChangedNothing: true }); });
  expect(page.textContent).toContain('No trade was changed');
  useServerStatus.setState({ conversionError: null, conversionChangedNothing: false });
});

it('adds nothing for a level dropped where it was, and reads a dragged level from the saved trade', async () => {
  await open();
  await to('10:00');
  await place('market');
  drag(97);
  await s().adjustActiveTradeLevels({ stopLoss: 97 });
  await s().adjustActiveTradeLevels({ stopLoss: 97 });
  await settle();
  expect(saved()[0].actions!.map(a => [a.type, a.price])).toEqual([['placed', 100], ['filled', 100], ['stopMoved', 97]]);
  expect(saved()[0]).toMatchObject({ stopLoss: 97, initialStopLoss: 95 });
});

it('keeps a cancelled order, and counts it in no result', async () => {
  await open();
  await to('10:00');
  await place('market');
  await s().manualCloseTrade(105, now());
  await place(90, 85);
  await show(<TradePanel />);
  await click(button('Cancel Order'));
  expect(s().activeTrade).toBeNull();
  expect(saved().map(t => t.status).sort()).toEqual(['cancelled', 'closed']);
  expect(saved().find(t => t.status === 'cancelled')!.actions!.map(a => a.type)).toEqual(['placed', 'cancelled']);

  await step(() => s().refreshPlaybookStats());
  expect(s().playbookStats.map(p => [p.playbookUid, p.totalTrades, p.winRate, p.expectancy])).toEqual([
    ['all', 1, 100, 1], ['pb1', 1, 100, 1],
  ]);
  await show(<TradeList />);
  await listAll();
  expect(rows()).toHaveLength(2);
  expect(page.textContent).toContain('Total:1Win Rate:100.0%');
});

it('shows one trade with the same profit and R in the panel, list, statistics and Strategy Builder', async () => {
  await open();
  await show(<TradePanel />);
  await step(() => managedTrade());
  expect(saved()[0]).toMatchObject({ status: 'closed', pnl: PROFIT });
  expect(page.textContent).toContain(`P&L+${PROFIT.toFixed(2)} pts`);
  expect(page.textContent).toContain(`R-Multiple+${R}R`);

  await show(<TradeList />);
  expect(rows()).toHaveLength(1);
  expect([rows()[0][7], rows()[0][10]]).toEqual([PROFIT.toFixed(2), R]);
  expect(page.textContent).toContain(`Total:1Win Rate:100.0%Total P&L:${PROFIT.toFixed(2)}Total R:${R}R`);

  await step(() => s().refreshPlaybookStats());
  expect(s().playbookStats[0]).toMatchObject({ totalTrades: 1, totalPnl: PROFIT });
  expect(s().playbookStats[0].expectancy.toFixed(2)).toBe(R);
  await act(async () => { useStore.setState({ showPlaybook: true }); });
  await show(<PlaybookManager />);
  expect(page.textContent).toContain(R);
  await act(async () => { useStore.setState({ showStrategyBuilder: true }); });
  await show(<StrategyBuilder />);
  expect(page.textContent).toContain(PROFIT.toFixed(2));
  expect(page.textContent).toContain(`${R}R`);
});

it('opens to every entry and exit in the list and in the panel', async () => {
  await open();
  await show(<TradePanel />);
  await step(() => managedTrade());
  expect(parts()).toEqual([]);
  await click(button('Entries and exits'));
  expect(parts()).toEqual(ALL_PARTS);

  await show(<TradeList />);
  await click(page.querySelector('tbody tr')!);
  expect(parts()).toEqual(ALL_PARTS);
});

it('shows no addition, moved stop or total from after the replay time', async () => {
  await open();
  await to('10:00');
  await place('market', 95);
  await to('10:30');
  await s().partialExitTrade(101, now(), 0.5);
  await to('10:45');
  await s().adjustActiveTradeLevels({ stopLoss: 96, takeProfit: 150 });
  await addToTrade(100, 0.5);
  await to('11:00');
  await s().manualCloseTrade(120, now());
  await settle();

  await show(<TradeList />);
  await listAll();
  await click(page.querySelector('tbody tr')!);
  await step(() => backTo('10:35'));
  expect(parts()).toEqual([['Entry', '100.00', '1.00', '95.00', ''], ['Partial exit', '101.00', '0.50', '', '+0.50']]);
  expect(page.textContent).toContain('Stop Loss:95.00Take Profit:130.00P&L:—R-Multiple:—');
  expect(page.textContent).toContain('Open Size:0.50');
  expect(page.textContent).not.toMatch(/96\.00|150\.00|120\.00/);
});

it('adds an earlier export file with the same entries and exits, and R by the new rule', async () => {
  const leg = (type: string, price: number, size: number) => ({ type, time: at('10:00'), price, size });
  await s().importData(JSON.parse(JSON.stringify({
    backtests: [makeBacktest({ uid: 'old', name: 'old' })],
    trades: [{
      uid: 't', backtestUid: 'old', datasetName: 'GOLD_DUKA', symbol: 'GOLD_DUKA', direction: 'long', status: 'closed',
      entryTime: at('10:00'), exitTime: at('10:00'), entryPrice: 100, exitPrice: 120, stopLoss: 90, initialStopLoss: 90,
      initialSize: 2, currentSize: 0, weightedEntryPrice: 100, pnl: 40, rMultiple: 4, backtestDate: '2024-11-04',
      legs: [leg('entry', 100, 2), leg('final_exit', 120, 2)], createdAt: new Date(), playbookUid: 'pb1',
    }],
  })));
  const [trade] = saved();
  expect([trade.rMultiple, trade.pnl]).toEqual([2, 40]);
  expect(trade.legs.map(l => [l.type, l.price, l.size])).toEqual([['entry', 100, 2], ['final_exit', 120, 2]]);
  expect(trade.actions!.map(a => a.type)).toEqual(['placed', 'filled', 'closed']);
});

it('asks for a restart and changes nothing while the previous server still runs', async () => {
  server.outdated = true;
  const before = [...server.docs];
  await reload();
  expect(await s().openSavedBacktest('one')).toBe('The server is an older version than the app.');
  await show(<ServerNotice />);
  expect(page.textContent).toContain('older version');
  expect([...server.docs]).toEqual(before);
});

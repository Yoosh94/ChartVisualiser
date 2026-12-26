// A closed trade shows nothing from after the replay time, also once replay has gone back.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TradeList from '../components/Trade/TradeList';
import TradePanel from '../components/Trade/TradePanel';
import { db } from '../db/database';
import { makeBacktest, makePlaybook } from '../test/backtests';
import { FakeServer } from '../test/fakeServer';
import type { Trade } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { resetServerStore } from '../utils/serverStore';
import { useStore } from './useStore';

vi.mock('lightweight-charts', () => ({
  ColorType: {}, CrosshairMode: {}, LineStyle: {}, CandlestickSeries: 'candles', LineSeries: 'line',
  createSeriesMarkers: () => {},
  createChart: () => ({
    addSeries: () => ({ setData: () => {}, createPriceLine: () => {} }),
    timeScale: () => ({ setVisibleLogicalRange: () => {} }),
    takeScreenshot: () => ({ toDataURL: () => 'data:image/png;base64,AA==' }),
    remove: () => {},
  }),
}));

const at = (clock: string, day = '04') => Date.parse(`2024-11-${day}T${clock}:00Z`) / 1000;
/** Gold on Friday 1, Monday 4 and Tuesday 5 November 2024 at 100, except for the minutes given. */
function prices(moves: Record<string, [high: number, low: number]> = {}) {
  const rows = ['Date,Open,High,Low,Close'];
  for (const [day, hours] of [['01', 21], ['04', 20], ['05', 20]] as const) {
    for (let i = 0; i < hours * 60; i++) {
      const iso = new Date((at('00:00', day) + i * 60) * 1000).toISOString();
      const [high, low] = (day === '04' && moves[iso.slice(11, 16)]) || [100.5, 99.5];
      rows.push(`${iso.slice(0, 19).replace('T', ' ')}+00:00,100,${high},${low},100`);
    }
  }
  return rows.join('\n');
}

const initial = useStore.getState();
const s = () => useStore.getState();
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
let server: FakeServer;
let page: HTMLElement;
let root: Root;

async function reload() {
  await settle();
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  useStore.setState({
    ...initial, displayTimezoneZone: 'Europe/London', autoScreenshotOnClose: false, skipInterval: 10,
    availableTickers: [{ symbol: 'GOLD_DUKA', name: 'Gold', years: [2024], dataPath: '/data/GOLD_DUKA' }],
  }, true);
  await s().syncFromServer();
}
async function start(moves?: Parameters<typeof prices>[0], replayTime = at('09:00')) {
  server.files.set('/data/GOLD_DUKA/2024.csv', prices(moves));
  server.put('backtests/one', { ...makeBacktest({ uid: 'one', replayTime }), revision: 1 });
  await reload();
  expect(await s().openSavedBacktest('one')).toBeNull();
}
const to = (clock: string) => s().revealToTime(Number(clock.slice(0, 2)), Number(clock.slice(3)));
async function backTo(clock: string) {
  while (s().replayTime > at(clock)) await s().goBack();
  expect(s().replayTime).toBe(at(clock));
}
/** Buy at 100 with 1R = 1 point. */
async function buy(target = 120) {
  s().startMarketPlacement('long');
  s().setPlacementStopLoss(99);
  s().setPlacementTakeProfit(target);
  s().setPlacementPlaybook('pb1');
  await s().confirmPlacement('');
}
const lastMinute = () => s().visibleCandles.at(-1)!.time;
async function close(price = 101) {
  await s().manualCloseTrade(price, lastMinute());
  await settle();
}
const saved = () => server.all('trades').filter(t => !t.deletedAt) as unknown as Trade[];

async function show(element: React.ReactElement) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  page = document.body.appendChild(document.createElement('div'));
  root = createRoot(page);
  await act(async () => root.render(element));
}
const click = (element: Element) => act(async () => { (element as HTMLElement).click(); await settle(); });
const button = (text: string) => [...page.querySelectorAll('button')].find(b => b.textContent?.startsWith(text))!;
const step = (move: () => Promise<unknown>) => act(async () => { await move(); await settle(); });
async function showList(status = 'all') {
  useStore.setState({ showTradeList: true });
  await show(<TradeList />);
  const select = page.querySelector('select')!;
  await act(async () => {
    select.value = status;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const rows = () => [...page.querySelectorAll('tbody tr')].map(r => [...r.querySelectorAll('td')].map(c => c.textContent));
/** Exit, P&L, Max RR, Potential Max RR, R and reason of the only row. */
const results = () => [4, 7, 8, 9, 10, 13].map(i => rows()[0][i]);
const HIDDEN = ['—', '—', '—', '—', '—', '—'];

beforeEach(async () => {
  server = new FakeServer();
  server.files.set('/data/GOLD_DUKA/dates.json', JSON.stringify({ offsetHours: 9, dates: ['2024-11-01', '2024-11-04', '2024-11-05'] }));
  server.put('playbooks/pb1', { ...makePlaybook(), revision: 1 });
  await Promise.all(db.tables.map(t => t.clear()));
});
afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined!;
  page?.remove();
  vi.unstubAllGlobals();
});

describe('Potential Max RR', () => {
  const statistics = async () => {
    await s().refreshPlaybookStats();
    return s().playbookStats.find(p => p.playbookUid === 'pb1')!.avgPotentialMaxRR;
  };

  it('has only what price reached by the replay time, then catches up, in the list and the statistics', async () => {
    await start({ '09:59': [101, 99.5], '13:59': [105, 99.5] });
    await buy();
    await to('10:00');
    await close();
    expect(saved()[0].potentialMaxRR).toBe(1);
    await to('14:00');
    await settle();
    expect(saved()[0].potentialMaxRR).toBe(5);
    await reload();
    expect(await s().openSavedBacktest('one')).toBeNull();
    expect(s().trades[0].potentialMaxRR).toBe(5);
    expect(await statistics()).toBe(5);

    await showList();
    expect(results()[3]).toBe('5.00');
    await step(() => backTo('10:00'));
    expect(results()[3]).toBe('1.00');   // what price had reached by 10:00
    expect(await statistics()).toBe(5);   // the statistics span backtests and keep the furthest value
    await step(() => to('14:00'));
    expect(results()[3]).toBe('5.00');
  });

  it('stays at the best reached before the first stop was hit', async () => {
    await start({ '10:59': [103, 99.5], '11:59': [100.5, 98.5], '12:59': [105, 99.5] });
    await buy();
    await to('10:00');
    await close();
    await to('14:00');
    await settle();
    expect(saved()[0].potentialMaxRR).toBe(3);
  });

  it('catches up when replay jumps to a later day, and stops at the end of the day it closed on', async () => {
    await start({ '15:00': [104, 99.5] });
    await buy();
    await to('10:00');
    await close();
    await s().goToDate('2024-11-05');
    await settle();
    expect(saved()[0].potentialMaxRR).toBe(4);
    expect(s().trades[0].potentialMaxRR).toBe(4);
  });

  it('is worked out for a trade closed by a partial close of everything', async () => {
    await start({ '09:04': [102, 99.5] });
    await buy();
    await to('10:00');
    await s().partialExitTrade(101, lastMinute(), 1);
    expect(s().trades[0]).toMatchObject({ status: 'closed', potentialMaxRR: 2 });
  });
});

describe('after going back', () => {
  /** A trade entered at 10:00 and closed at 11:00. */
  async function trade() {
    await start({}, at('10:00'));
    await buy();
    await to('11:00');
    await close();
  }

  it('hides the exit and result in the list and totals until replay reaches the exit again', async () => {
    await trade();
    await showList();
    const before = results();
    expect(before).toEqual(['101.00', '1.00', '0.50', '0.50', '1.00', 'manual']);
    await step(() => backTo('10:30'));
    expect(results()).toEqual(HIDDEN);
    expect(page.textContent).toContain('Total P&L:0.00Total R:0.00R');
    await step(() => to('11:00'));
    expect(results()).toEqual(before);
    expect(page.textContent).toContain('Total P&L:1.00Total R:1.00R');
    expect(saved()[0]).toMatchObject({ status: 'closed', exitPrice: 101 });
  });

  it('shows a partial close that replay has reached, with the size open at the time', async () => {
    await start({}, at('10:00'));
    await buy();
    await to('10:20');
    await s().partialExitTrade(102, lastMinute(), 0.5);
    await to('11:00');
    await close();
    await showList();
    await click(page.querySelector('tbody tr')!);
    await step(() => backTo('10:30'));
    expect(page.textContent).toContain('Partial Exit:2024-11-04 10:19 (Mon) at 102.00 x0.50');
    expect(page.textContent).toContain('Open Size:0.50');
    expect(results()).toEqual(HIDDEN);
    await step(() => backTo('10:10'));
    expect(page.textContent).not.toContain('Partial Exit');
    expect(page.textContent).toContain('Open Size:1.00');
  });

  it('leaves out a trade not yet entered, and does not delete it', async () => {
    await trade();
    await showList();
    await step(() => backTo('09:30'));
    expect(rows()).toEqual([['No trades match the current filters.']]);
    expect(page.textContent).toContain('Total:0');
    expect(saved()).toHaveLength(1);
    expect(s().trades).toHaveLength(1);
  });

  it('keeps the stored exit zone tags when the trade is edited meanwhile', async () => {
    await trade();
    const stored = s().trades[0];
    await s().editTrade(stored.uid!, { metadata: { ...stored.metadata!, exitZoneTags: ['zone'] } });
    await showList();
    await step(() => backTo('10:30'));
    await click(page.querySelector('tbody tr')!);
    expect(page.textContent).not.toContain('Exit Zones');
    await click(button('Edit Trade'));
    await click(button('Save'));
    expect(s().trades[0].metadata!.exitZoneTags).toEqual(['zone']);
  });

  it('takes the result out of the side panel', async () => {
    await start({}, at('10:00'));
    await buy();
    await to('11:00');
    useStore.setState({ showTradePanel: true });
    await show(<TradePanel />);
    await step(() => close());
    expect(page.textContent).toContain('TRADE CLOSED');
    await step(() => backTo('10:30'));
    expect(page.textContent).not.toContain('TRADE CLOSED');
  });
});

describe('screenshots', () => {
  const images = () => page.querySelectorAll('img').length;
  async function expand() {
    await showList();
    await click(page.querySelector('tbody tr')!);
  }
  /** As saved before screenshots recorded their end. */
  function olderShots() {
    const [{ uid, entryTime, exitTime }] = saved();
    server.put(`trade-screenshots/${uid}`, { chart1m: 'data:image/png;base64,AA==', entryTime, exitTime });
    useStore.setState({ trades: s().trades.map(t => ({ ...t, hasScreenshots: true })) });
  }

  it('taken now are hidden while replay is before the exit they end with', async () => {
    await start({}, at('10:00'));
    useStore.setState({ autoScreenshotOnClose: true });
    await buy();
    await to('11:00');
    await close();
    await vi.waitFor(() => expect(s().trades[0].hasScreenshots).toBe(true), { timeout: 3000 });
    expect(server.all('trade-screenshots')).toMatchObject([{ endTime: at('11:00') }]);
    await expand();
    expect(images()).toBe(3);
    await step(() => backTo('10:30'));
    expect(images()).toBe(0);
    expect(page.textContent).toContain('Hidden, because they show prices after the replay time');
    await step(() => to('11:00'));
    expect(images()).toBe(3);
  });

  it('saved earlier are hidden until a day has passed', async () => {
    await start({}, at('10:00'));
    await buy();
    await to('11:00');
    await close();
    olderShots();
    await expand();
    expect(images()).toBe(0);
    expect(page.textContent).toContain('Hidden');
    await step(() => s().goToDate('2024-11-05'));
    await step(() => to('11:00'));
    expect(images()).toBe(1);
  });

  it('saved earlier, just before a weekend, wait for the 240th minute after the exit', async () => {
    await start({}, at('20:00', '01'));
    await buy();
    await to('20:50');
    await close();
    olderShots();
    await expand();
    await step(() => s().goToDate('2024-11-04'));   // two days on, but only 9 minutes of prices
    expect(images()).toBe(0);
    await step(() => to('03:49'));
    expect(images()).toBe(0);
    await step(() => to('03:50'));   // 10 on Friday and 230 on Monday
    expect(images()).toBe(1);
  });
});

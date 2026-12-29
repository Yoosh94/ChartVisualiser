// Drawing a trade: one draft, on every chart, confirmed beside its box. Then moving its levels from any chart.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TradePanel from '../components/Trade/TradePanel';
import { db } from '../test/oldDatabase';
import { makeBacktest, makePlaybook } from '../test/backtests';
import { FakeChart } from '../test/chart';
import { yOf } from '../test/chartScale';
import { FakeServer } from '../test/fakeServer';
import { closeNotesAtOnce, placeTrade, addToTrade } from '../test/trades';
import type { Backtest, Trade } from '../types';
import { resetBacktestStore } from '../utils/backtestStore';
import { resetEmaStore } from '../utils/emaStore';
import { resetServerStore } from '../utils/serverStore';
import { moneyOf, useStore } from './useStore';

closeNotesAtOnce();

const at = (clock: string) => Date.parse(`2024-11-04T${clock}:00Z`) / 1000;
/** Monday 4 November 2024 at one price, except for the minutes given. */
function prices(price: number, moves: Record<string, [high: number, low: number]> = {}) {
  return ['Date,Open,High,Low,Close', ...Array.from({ length: 20 * 60 }, (_, i) => {
    const iso = new Date((at('00:00') + i * 60) * 1000).toISOString();
    const [high, low] = moves[iso.slice(11, 16)] ?? [price, price];
    return `${iso.slice(0, 19).replace('T', ' ')}+00:00,${price},${high},${low},${price}`;
  })].join('\n');
}

const initial = useStore.getState();
const s = () => useStore.getState();
const settle = () => new Promise(resolve => setTimeout(resolve, 10));
let server: FakeServer;
let page: HTMLElement;
let root: Root;

const ticker = (symbol: string) => ({ symbol, name: symbol, years: [2024], dataPath: `/data/${symbol}` });

/** A fresh page, as in the other Chrome profile: nothing in memory or in the browser. */
async function reload() {
  await settle();
  await Promise.all(db.tables.map(t => t.clear()));
  resetServerStore();
  resetBacktestStore();
  resetEmaStore();
  useStore.setState({
    ...initial, displayTimezoneZone: 'Europe/London', autoScreenshotOnClose: false,
    availableTickers: ['GOLD_DUKA', 'EURUSD_DUKA', 'JP225_DUKA', 'USDJPY_DUKA'].map(ticker),
  }, true);
  await s().syncFromServer();
}
/** A backtest at 10:00 with 1R = $100. */
async function open(symbol = 'GOLD_DUKA', over: Partial<Backtest> = {}) {
  server.put('backtests/one', {
    ...makeBacktest({ uid: 'one', symbol, replayTime: at('10:00'), riskAmount: 100, ...over }), revision: 1,
  });
  await act(async () => { expect(await s().openSavedBacktest('one')).toBeNull(); });
}
const step = (run: () => unknown) => act(async () => { await run(); await settle(); });
const saved = () => server.all('trades').filter(t => !t.deletedAt) as unknown as Trade[];
const savedBacktest = () => server.get('backtests/one') as unknown as Backtest;

const charts = ['left', 'main', 'right'];
const chart = (id: string) => page.querySelector<HTMLElement>(`[data-chart="${id}"]`)!;
const showCharts = () => act(async () => {
  root.render(<>{charts.map(id => <FakeChart key={id} chartId={id} isPrimary={id === 'main'} />)}<TradePanel /></>);
  await settle();
});
/** Press on a part of one chart's box and move the pointer from one price to another. */
async function drag(id: string, part: string, from: number, to: number) {
  await act(async () => {
    chart(id).querySelector(`[data-draft="${part}"]`)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientY: yOf(from) }));
    window.dispatchEvent(new PointerEvent('pointermove', { clientY: yOf(to) }));
    window.dispatchEvent(new PointerEvent('pointerup'));
  });
}
/** The levels as each chart draws them: the middle of each level's grab strip, as a price. */
const drawn = () => charts.map(id => ['entry', 'stop', 'target'].map(part => {
  const top = parseFloat(chart(id).querySelector<HTMLElement>(`[data-draft="${part}"]`)!.style.top);
  return 200 - (top + 4) / 4;
}));
const everywhere = (entry: number, stop: number, target: number) => charts.map(() => [entry, stop, target]);
const card = () => page.querySelector<HTMLElement>('[aria-label="Draft trade"]')!;
const cardButton = (text: string) => [...card().querySelectorAll('button')].find(b => b.textContent === text)!;
const click = (element: HTMLElement) => act(async () => { element.click(); await settle(); });
async function type(input: Element, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const field = (label: string) => card().querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
/** Press L or S and click a chart at 100, with the stop 10 away. */
const draw = (direction: 'long' | 'short' = 'long', chartId = 'left', price = 100, away = 10) => step(() => {
  s().startPlacement(direction);
  s().placeDraft(price, away, chartId);
});
const confirm = (atMarket?: boolean) => step(() => s().confirmPlacement({ atMarket }));
const choose = () => step(() => s().updateDraft({ playbookUid: 'pb1' }));

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  server = new FakeServer();
  server.files.set('/data/GOLD_DUKA/2024.csv', prices(100));
  server.files.set('/data/EURUSD_DUKA/2024.csv', prices(1.085, { '10:10': [1.085, 1.0829] }));
  server.files.set('/data/JP225_DUKA/2024.csv', prices(38000));
  // 150 until 10:00, and only afterwards something else.
  server.files.set('/data/USDJPY_DUKA/2024.csv', prices(150).split('\n')
    .map(line => (line > '2024-11-04 10:00' && line.startsWith('2024') ? line.replace(/150/g, '300') : line)).join('\n'));
  server.put('playbooks/pb1', { ...makePlaybook(), revision: 1 });
  page = document.body.appendChild(document.createElement('div'));
  root = createRoot(page);
  await reload();
});
afterEach(async () => {
  await act(async () => root.unmount());
  page.remove();
  vi.unstubAllGlobals();
});

describe('the draft on every chart', () => {
  it('is drawn on all of them by one click, long and short, and cancelled from all of them', async () => {
    await open();
    await showCharts();
    for (const id of charts) {
      await draw('long', id);
      expect(drawn()).toEqual(everywhere(100, 90, 120));
      expect(card().closest('[data-chart]')).toBe(chart(id));   // confirmed where it was clicked
      await click(cardButton('Cancel'));
      expect(page.querySelector('[data-draft]')).toBeNull();
    }
    await draw('short');
    expect(drawn()).toEqual(everywhere(100, 110, 80));
    await act(async () => { field('Stop').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(page.querySelector('[data-draft]')).toBeNull();
    await settle();
    expect([saved(), s().placement.step]).toEqual([[], 'idle']);
  });

  it('moves one level from any chart, or the whole of it by its body', async () => {
    await open();
    await showCharts();
    await draw();
    await drag('left', 'stop', 90, 95);
    expect(drawn()).toEqual(everywhere(100, 95, 120));
    await drag('right', 'target', 120, 130);
    expect(drawn()).toEqual(everywhere(100, 95, 130));
    await drag('main', 'entry', 100, 101);
    expect(drawn()).toEqual(everywhere(101, 95, 130));
    await drag('main', 'profit zone', 110, 115);
    expect(drawn()).toEqual(everywhere(106, 100, 135));
    await drag('left', 'loss zone', 103, 98);
    expect(drawn()).toEqual(everywhere(101, 95, 130));
  });

  it('leaves the pointer to a drawing tool', async () => {
    await open();
    await showCharts();
    await draw();
    const taking = () => [...page.querySelectorAll<HTMLElement>('[data-draft]')].map(e => e.style.pointerEvents);
    await step(() => useStore.setState({ drawingMode: true }));
    expect(new Set(taking())).toEqual(new Set(['none']));
    await step(() => useStore.setState({ drawingMode: false }));
    expect(new Set(taking())).toEqual(new Set(['auto']));
  });

  it('moves a level by the distance dragged, so that one grabbed beside its line does not jump', async () => {
    await open();
    await showCharts();
    await draw();
    await drag('left', 'stop', 91, 96);
    expect(s().placement.stopLoss).toBe(95);
  });

  it('shows its figures on each chart while it is dragged', async () => {
    await open();
    await showCharts();
    await draw();
    await act(async () => {
      chart('left').querySelector('[data-draft="target"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientY: yOf(120) }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientY: yOf(130) }));
    });
    // Still held: 10 points risked, 30 to the target.
    for (const id of charts) expect(chart(id).textContent).toContain('Risk 10.00 pts · Target 30.00 pts · R:R 3.00 · 1.00R · 0.10 lots');
    await act(async () => { window.dispatchEvent(new PointerEvent('pointerup')); });
  });
});

describe('the draft on a narrow chart', () => {
  it('folds its controls left of the box, and unfolds to say why it cannot be confirmed', async () => {
    await open();
    await act(async () => { root.render(<FakeChart width={200} />); await settle(); });
    await draw('long', 'main');
    const box = page.querySelector<HTMLElement>('[data-draft="profit zone"]')!;
    expect(parseFloat(card().style.left) + parseFloat(card().style.width)).toBeLessThanOrEqual(parseFloat(box.style.left));
    expect(card().querySelector('[aria-label="Playbook"]')).toBeNull();

    await click(cardButton('Buy now'));   // no playbook chosen

    const playbook = card().querySelector('[aria-label="Playbook"]')!;
    const reason = () => card().querySelector('[role="alert"]')!;
    expect(playbook).not.toBeNull();
    // Under the header, over everything else, so that a short chart shows it without scrolling.
    expect(card().children[1]).toBe(reason());

    card().scrollTop = 80;   // scrolled down to the buttons
    await click(cardButton('Buy now'));
    expect(card().scrollTop).toBe(0);

    await click(cardButton('Less'));
    expect(card().querySelector('[aria-label="Playbook"]')).toBeNull();
  });
});

describe('size and R', () => {
  it('sizes 0.7R, keeps the loss when the stop or the entry moves, and saves both', async () => {
    await open();
    await showCharts();
    await draw();
    await type(field('R'), '0.7');
    expect(card().textContent).toContain('0.70R · 0.07 lots');
    await drag('left', 'stop', 90, 95);
    expect(card().textContent).toContain('0.70R · 0.14 lots');
    await drag('left', 'entry', 100, 97.5);   // halves the distance to the stop
    expect(card().textContent).toContain('0.70R · 0.28 lots');
    await choose();
    await confirm(true);   // at the last price, 100, five points from the stop
    expect(saved()).toMatchObject([{ status: 'active', entryPrice: 100, initialSize: 0.14 }]);
    expect(saved()[0].actions!.find(a => a.type === 'filled')).toMatchObject({ size: 0.14, risk: 0.7 });
  });

  it('records the R that the rounded size really risks', async () => {
    await open();
    await draw('long', 'main', 100, 2.95);
    await step(() => s().updateDraft({ risk: 0.7 }));
    await choose();
    await confirm();
    expect(saved()[0]).toMatchObject({ initialSize: 0.23, actions: [{ risk: 0.6785 }, { risk: 0.6785 }] });
  });

  it('places nothing under 0.01 lots, worked out or typed', async () => {
    await open();
    await showCharts();
    await draw('long', 'left', 100, 99);
    await step(() => s().updateDraft({ risk: 0.4 }));
    await choose();
    await confirm();
    expect(card().querySelector('[role="alert"]')!.textContent).toBe('0.01 lots is the smallest size.');
    await type(field('Size (lots)'), '0.005');
    await confirm();
    expect(card().querySelector('[role="alert"]')!.textContent).toBe('0.01 lots is the smallest size.');
    expect([saved(), s().placement.size]).toEqual([[], 0.005]);
  });

  it('closes or adds no less than 0.01 lots either', async () => {
    await open();
    await draw();
    await step(() => s().updateDraft({ size: 0.2 }));
    await choose();
    await confirm();
    await step(() => s().partialExitTrade(100, at('09:59'), 0.005));
    expect(s().replayNotice!.text).toBe('Nothing was closed. 0.01 lots is the smallest size.');
    await step(() => addToTrade(100, 0.005));
    expect(s().placement.problem).toBe('Nothing was added. 0.01 lots is the smallest size.');
    expect(saved()[0].actions).toHaveLength(2);
  });

  it('gives a waiting order a new size when its stop moves, keeping the R chosen', async () => {
    await open();
    await draw('long', 'main', 90, 10);
    await step(() => s().updateDraft({ risk: 0.7 }));
    await choose();
    await confirm();
    expect(saved()[0]).toMatchObject({ status: 'pending', initialSize: 0.07 });
    await step(() => s().adjustActiveTradeLevels({ stopLoss: 87 }));   // 3 away: 0.233 lots
    expect(saved()[0]).toMatchObject({ initialSize: 0.23, currentSize: 0.23 });
    await step(() => s().adjustActiveTradeLevels({ stopLoss: 80 }));   // and from 0.7R again, not from 0.69
    expect(saved()[0]).toMatchObject({ initialSize: 0.07 });
    await step(() => s().adjustActiveTradeLevels({ stopLoss: -700 }));   // 790 away: under 0.01 lots
    expect(s().replayNotice!.text).toBe('The stop was not moved. 0.01 lots is the smallest size.');
    expect(saved()[0]).toMatchObject({ stopLoss: 80, initialSize: 0.07 });
  });

  it('uses the yen rate at the replay time for the Nikkei, and no later one', async () => {
    await open('JP225_DUKA');
    await showCharts();
    await draw('long', 'main', 38000, 100);
    expect(s().rateCandles.USDJPY_DUKA.length).toBeGreaterThan(0);
    await choose();
    await confirm();
    expect(saved()).toMatchObject([{ initialSize: 150 }]);   // 100 yen a lot at 150 to the dollar
  });

  it('says so when there is no rate', async () => {
    server.files.delete('/data/USDJPY_DUKA/2024.csv');
    useStore.setState({ availableTickers: [ticker('JP225_DUKA')] });
    await open('JP225_DUKA');
    await draw('long', 'main', 38000, 100);
    await choose();
    await confirm();
    expect(s().placement.problem).toContain('no JPY to US dollar price');
    expect(saved()).toEqual([]);
  });
});

describe('the yen rate file', () => {
  const rateNow = () => moneyOf(s()).usdPerQuote;

  it('is loaded for the replay year, though last year\'s close is still fresh', async () => {
    const newYear = (price: number) => `Date,Open,High,Low,Close\n2025-01-02 09:00:00+00:00,${price},${price},${price},${price}`;
    server.files.set('/data/JP225_DUKA/2025.csv', newYear(38000));
    server.files.set('/data/USDJPY_DUKA/2025.csv', newYear(200));
    useStore.setState({ availableTickers: ['JP225_DUKA', 'USDJPY_DUKA'].map(t => ({ ...ticker(t), years: [2024, 2025] })) });
    await open('JP225_DUKA', { replayTime: Date.parse('2025-01-02T10:00:00Z') / 1000 });
    const close = Date.parse('2024-12-31T20:00:00Z') / 1000;
    useStore.setState({ rateCandles: { USDJPY_DUKA: [{ time: close, open: 150, high: 150, low: 150, close: 150 }] } });
    await step(() => s().ensureRate());
    expect(rateNow()).toBe(1 / 200);
  });

  it('is loaded once when several drafts ask together', async () => {
    await open('JP225_DUKA');
    const fetched = vi.fn(fetch);
    vi.stubGlobal('fetch', fetched);
    await step(() => Promise.all([s().ensureRate(), s().ensureRate(), s().ensureRate()]));
    expect(fetched.mock.calls.filter(([url]) => url === '/data/USDJPY_DUKA/2024.csv')).toHaveLength(1);
    expect(rateNow()).toBe(1 / 150);
  });
});

describe('what 1R is worth', () => {
  it('is asked when a backtest is started, and is there in the other profile', async () => {
    const form = { name: 'New', symbol: 'GOLD_DUKA', startDate: '2024-11-04', commission: '0', riskAmount: '' };
    await step(async () => expect(await s().createBacktest(form)).toContain('1R'));
    await step(async () => expect(await s().createBacktest({ ...form, riskAmount: '100' })).toBeNull());
    const uid = s().openBacktest!.uid;
    await reload();
    await step(async () => expect(await s().openSavedBacktest(uid)).toBeNull());
    expect(s().openBacktest!.riskAmount).toBe(100);
    await step(() => s().setRiskAmount(250));
    await reload();
    await step(async () => expect(await s().openSavedBacktest(uid)).toBeNull());
    expect(s().openBacktest!.riskAmount).toBe(250);
  });

  it('is asked beside the box in an earlier backtest, before a trade can be placed', async () => {
    await open('GOLD_DUKA', { riskAmount: undefined });
    await showCharts();
    await draw();
    await choose();
    await confirm();
    expect(card().querySelector('[role="alert"]')!.textContent).toContain('Set what 1R is worth');
    expect(saved()).toEqual([]);
    const amount = field('1R (US dollars)');
    await type(amount, '100');
    await act(async () => { amount.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settle(); });
    await confirm();
    expect(saved()).toMatchObject([{ initialSize: 0.1 }]);
    expect(savedBacktest().riskAmount).toBe(100);
  });
});

describe('confirming', () => {
  it('needs a playbook, then places from the box', async () => {
    await open();
    useStore.setState({ showTradePanel: true });
    await showCharts();
    await draw();
    await click(cardButton('Buy now'));
    expect(card().querySelector('[role="alert"]')!.textContent).toContain('Choose a playbook');
    await choose();
    await click(cardButton('Buy now'));
    expect(saved()).toMatchObject([{ status: 'active' }]);
    expect(page.querySelector('[data-draft]')).toBeNull();
  });

  it('buys now even if a minute passes while the order is being placed', async () => {
    server.files.set('/data/GOLD_DUKA/2024.csv', prices(100).replace(/(10:00:00\+00:00,100,100,100,)100/, '$1101'));
    await open();
    await showCharts();
    await draw();
    await choose();
    useStore.setState({ ensureRate: async () => { await s().revealToTime(10, 1); } });
    await click(cardButton('Buy now'));
    expect(saved()).toMatchObject([{ status: 'active', entryPrice: 101 }]);
  });

  it('keeps Buy now in its place, apart from Place order', async () => {
    await open();
    await showCharts();
    await draw();
    const shown = () => [...card().querySelectorAll('button')]
      .filter(b => b.style.visibility !== 'hidden').map(b => b.textContent);
    const buyNow = cardButton('Buy now');
    expect(shown()).toEqual(['Buy now', 'Cancel']);
    await type(field('Entry'), '99');
    expect(shown()).toEqual(['Buy now', 'Place order', 'Cancel']);
    expect(cardButton('Buy now')).toBe(buyNow);
  });

  it('fills a market draft at once when the price file has a third decimal', async () => {
    server.files.set('/data/GOLD_DUKA/2024.csv', prices(2000.375));
    await open();
    await showCharts();
    await step(() => s().startMarketPlacement('long'));
    await choose();
    expect(cardButton('Place order').style.visibility).toBe('hidden');
    await confirm();
    expect(saved()).toMatchObject([{ status: 'active' }]);
  });

  it('refuses a stop or target on the wrong side and keeps the draft', async () => {
    await open();
    await showCharts();
    await draw();
    await choose();
    await drag('left', 'stop', 90, 105);
    await confirm();
    expect(card().querySelector('[role="alert"]')!.textContent).toContain('Move the stop below');
    await drag('left', 'stop', 105, 90);
    await drag('left', 'target', 120, 95);
    await confirm();
    expect(card().querySelector('[role="alert"]')!.textContent).toContain('Move the target above');
    expect([saved(), s().placement.step]).toEqual([[], 'draft']);
  });

  it('uses typed prices and size exactly, waits for its price, and records when it was placed', async () => {
    await open('EURUSD_DUKA');
    await showCharts();
    await draw('long', 'main', 1.084, 0.002);
    await type(field('Entry'), '1.08345');
    await type(field('Stop'), '1.0815');
    await type(field('Size (lots)'), '0.35');
    expect(s().placement).toMatchObject({ entryPrice: 1.08345, stopLoss: 1.0815, size: 0.35 });
    await type(field('Entry'), '1.083');
    await choose();
    await click(cardButton('Place order'));
    // 10:00: the last minute shown began at 09:59.
    expect(saved()).toMatchObject([{ status: 'pending', entryPrice: 1.083, initialSize: 0.35, actions: [{ type: 'placed', time: at('09:59') }] }]);
    await step(() => s().revealToTime(10, 10));
    expect(s().activeTrade!.status).toBe('pending');
    await step(() => s().revealToTime(10, 11));
    expect(s().activeTrade).toMatchObject({ status: 'active', entryTime: at('10:10') });
  });

  it('fills an order at the last price at once, but not one a few pips away', async () => {
    await open('EURUSD_DUKA');
    await draw('long', 'main', 1.085, 0.002);
    await choose();
    await confirm();
    expect(saved()).toMatchObject([{ status: 'active', entryPrice: 1.085, initialSize: 0.5 }]);
  });

  it('places one trade for two presses, and lets another be drawn while it is open', async () => {
    await open();
    await draw();
    await choose();
    await step(() => Promise.all([s().confirmPlacement(), s().confirmPlacement()]));
    expect(saved()).toHaveLength(1);
    await step(() => s().startPlacement('short'));
    expect([s().placement.step, s().replayNotice]).toEqual(['entry', null]);
  });
});

/** Where one chart draws the grab strip of a level of the trade, as a price. */
const strip = (id: string, level: string) => chart(id).querySelector<HTMLElement>(`[data-level="${level}"]`);
const levelsDrawn = () => charts.map(id => ['entry', 'stop', 'target'].map(level => {
  const top = strip(id, level)?.style.top;
  return top === undefined ? null : 200 - (parseFloat(top) + 4) / 4;
}));
const onEveryChart = (...levels: (number | null)[]) => charts.map(() => levels);
/** Press on a level of one chart and move the pointer to a price, without letting go. */
const hold = (id: string, level: string, from: number, to: number) => act(async () => {
  strip(id, level)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientY: yOf(from) }));
  window.dispatchEvent(new PointerEvent('pointermove', { clientY: yOf(to) }));
});
const release = () => step(() => { window.dispatchEvent(new PointerEvent('pointerup')); });
async function move(id: string, level: string, from: number, to: number) {
  await hold(id, level, from, to);
  await release();
}
/** A long with its stop at 95 and target at 120, bought at 100 or waiting at another price. */
async function long(entry?: number, stop = 95) {
  await step(async () => placeTrade({ entry, stop, target: 120 }));
}
const actionsSaved = () => saved()[0].actions!.map(a => [a.type, a.price]);
/** One price, and from 10:00 another. */
const risesAtTen = (to: number) => prices(100).split('\n')
  .map(line => (line > '2024-11-04 10:00' && line.startsWith('2024') ? line.replace(/,100/g, `,${to}`) : line)).join('\n');

describe('a trade on every chart', () => {
  it('shows a waiting order\'s three levels, and after it fills its stop and target, on all of them', async () => {
    server.files.set('/data/GOLD_DUKA/2024.csv', prices(100, { '10:02': [100, 90] }));
    await open();
    await showCharts();
    await long(92, 85);
    expect(levelsDrawn()).toEqual(onEveryChart(92, 85, 120));
    await step(() => s().revealToTime(10, 5));
    expect(s().activeTrade!.status).toBe('active');
    expect(levelsDrawn()).toEqual(onEveryChart(null, 85, 120));   // a filled entry cannot be dragged
  });

  it('moves the stop, target and waiting entry from different charts, for good', async () => {
    await open();
    await showCharts();
    await long();
    await move('left', 'stop', 95, 90);
    await move('right', 'target', 120, 130);
    expect(levelsDrawn()).toEqual(onEveryChart(null, 90, 130));
    expect(actionsSaved()).toEqual([['placed', 100], ['filled', 100], ['stopMoved', 90], ['targetMoved', 130]]);

    await step(() => s().manualCloseTrade(100, at('09:59')));
    await long(96, 90);
    await move('main', 'entry', 96, 94);
    expect(levelsDrawn()).toEqual(onEveryChart(94, 90, 120));

    await reload();
    await open();
    await showCharts();
    expect(levelsDrawn()).toEqual(onEveryChart(94, 90, 120));
    expect(saved().find(t => t.status === 'pending')!.actions!.map(a => [a.type, a.price]))
      .toEqual([['placed', 96], ['entryMoved', 94]]);
  });

  it('keeps the trade open, at its old stop, while the stop is held past the price', async () => {
    await open();
    await showCharts();
    await long();
    await hold('left', 'stop', 95, 105);
    expect(s().levelPreview).toEqual({ stopLoss: 105, uid: s().activeTrade!.uid });
    await step(() => s().revealToTime(10, 30));
    expect(saved()).toMatchObject([{ status: 'active', stopLoss: 95 }]);
    await release();
    expect(saved()).toMatchObject([{ status: 'active', stopLoss: 95 }]);
    expect(s().levelPreview).toBeNull();
  });

  it('refuses an open trade\'s stop or target past the last price, and says why', async () => {
    server.files.set('/data/GOLD_DUKA/2024.csv', risesAtTen(105));
    await open();
    await showCharts();
    await long();
    await step(() => s().revealToTime(10, 5));
    await move('left', 'stop', 95, 110);
    expect(s().replayNotice!.text).toBe('The stop was not moved. The last price, 105.00, is already past it.');
    await move('right', 'target', 120, 103);
    expect(s().replayNotice!.text).toBe('The target was not moved. The last price, 105.00, is already past it.');
    expect(levelsDrawn()).toEqual(onEveryChart(null, 95, 120));
    expect(actionsSaved()).toEqual([['placed', 100], ['filled', 100]]);
    await move('main', 'stop', 95, 104);
    expect(saved()).toMatchObject([{ status: 'active', stopLoss: 104 }]);
  });

  it('refuses the same from the side panel, which goes back to the old level', async () => {
    server.files.set('/data/GOLD_DUKA/2024.csv', risesAtTen(105));
    await open();
    useStore.setState({ showTradePanel: true });
    await showCharts();
    await long();
    await step(() => s().revealToTime(10, 5));
    const box = [...page.querySelectorAll<HTMLInputElement>('input[type="number"]')].find(i => i.value === '95')!;
    await type(box, '110');
    await act(async () => { box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settle(); });
    expect(s().replayNotice!.text).toContain('The stop was not moved.');
    expect(box.value).toBe('95');
    expect(saved()[0].stopLoss).toBe(95);
  });

  it('refuses a waiting order\'s level on the wrong side of another', async () => {
    await open();
    await showCharts();
    await long(90, 80);
    await move('left', 'entry', 90, 75);
    expect(s().replayNotice!.text).toBe('The entry was not moved. A long trade\'s stop stays below its entry.');
    await move('main', 'target', 120, 85);
    expect(s().replayNotice!.text).toBe('The target was not moved. A long trade\'s target stays above its entry.');
    await move('right', 'stop', 80, 92);
    expect(s().replayNotice!.text).toBe('The stop was not moved. A long trade\'s stop stays below its entry.');
    expect(levelsDrawn()).toEqual(onEveryChart(90, 80, 120));
    expect(actionsSaved()).toEqual([['placed', 90]]);
  });

  it('halves a waiting order\'s size when its entry is twice as far from its stop, and fills it there', async () => {
    server.files.set('/data/GOLD_DUKA/2024.csv', prices(100, { '10:02': [100, 94] }));
    await open();
    await showCharts();
    await draw('long', 'main', 85, 5);   // 5 away: 0.2 lots on $100
    await choose();
    await confirm();
    expect(saved()).toMatchObject([{ status: 'pending', initialSize: 0.2 }]);
    await move('right', 'target', 95, 130);   // above the price, so that the fill does not reach it
    await move('left', 'entry', 85, 90);
    expect(saved()).toMatchObject([{ entryPrice: 90, initialSize: 0.1, currentSize: 0.1 }]);
    expect(saved()[0].actions!.at(-1)).toMatchObject({ type: 'entryMoved', price: 90, size: 0.1, risk: 1 });
    await move('left', 'entry', 90, 94);   // 14 away: 0.0714 lots, so 0.07
    await step(() => s().revealToTime(10, 5));
    expect(saved()[0].actions!.find(a => a.type === 'filled')).toMatchObject({ price: 94, size: 0.07, stop: 80, risk: 0.98 });
    expect(saved()[0]).toMatchObject({ status: 'active', entryPrice: 94, initialStopLoss: 80 });
  });

  it('leaves the entry where it filled if the order fills while it is dragged', async () => {
    server.files.set('/data/GOLD_DUKA/2024.csv', prices(100, { '10:02': [100, 90] }));
    await open();
    await showCharts();
    await long(92, 85);
    await hold('left', 'entry', 92, 88);
    await step(() => s().revealToTime(10, 5));
    await release();
    expect(s().replayNotice!.text).toBe('The entry was not moved. The order has already filled.');
    expect(saved()).toMatchObject([{ status: 'active', entryPrice: 92 }]);
  });

  it('takes no pointer while a drawing tool is on', async () => {
    await open();
    await showCharts();
    await long();
    await step(() => useStore.setState({ drawingMode: true }));
    expect(page.querySelector('[data-level]')).toBeNull();
    await step(() => useStore.setState({ drawingMode: false }));
    expect(levelsDrawn()).toEqual(onEveryChart(null, 95, 120));
  });

  it('highlights a strip for the left button only', async () => {
    await open();
    await showCharts();
    await long();
    const press = (button: number) => act(async () => {
      strip('left', 'stop')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button, clientY: yOf(95) }));
    });
    await press(2);
    expect(strip('left', 'stop')!.style.background).toBe('transparent');
    await press(0);
    expect(strip('left', 'stop')!.style.background).not.toBe('transparent');
    await release();
  });
});

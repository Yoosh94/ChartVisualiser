import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useStore } from '../../store/useStore';
import DraftBox from './DraftBox';
import type { Spot } from './levelDrag';

let spot: Spot;
vi.mock('./levelDrag', () => ({ useSpot: () => spot, dragPrice: () => {} }));

const initial = useStore.getState();
const refs = { chartRef: { current: null }, seriesRef: { current: null }, containerRef: { current: null } };
let page: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no server in tests')));
  useStore.setState(initial, true);
  useStore.setState({
    placement: { step: 'draft', direction: 'long', entryPrice: 100, stopLoss: 97, takeProfit: 106, chartId: 'main' },
  });
  page = document.body.appendChild(document.createElement('div'));
  root = createRoot(page);
});
afterEach(async () => {
  await act(async () => root.unmount());
  page.remove();
  vi.unstubAllGlobals();
});

const show = (width: number, chartId: string) => act(async () => {
  spot = { ys: [80, 100, 40], width, plot: 152, height: 180 };
  root.render(<DraftBox {...refs} chartId={chartId} isPrimary={chartId === 'main'} />);
});

// A backtest with no 1R set has no size or R to show, so both are dashes.
const figures = ['Risk 3.00', 'Target 6.00', 'RR 2.00', '1.00R', 'lots'];

it.each([['with the controls', 'main'], ['without the controls', 'other']])(
  'shows every figure on a narrow chart %s, with nothing pressed', async (_, chartId) => {
    useStore.setState({ openBacktest: { ...useStore.getState().openBacktest!, symbol: 'GOLD_DUKA', riskAmount: 300 } });
    await show(200, chartId);
    for (const figure of figures) expect(page.textContent).toContain(figure);
  });

it('puts the figures above the choice of trade on a short wide chart', async () => {
  useStore.setState({
    openBacktest: { ...useStore.getState().openBacktest!, symbol: 'GOLD_DUKA', riskAmount: 300 },
    trades: [{ uid: 'u', direction: 'long', status: 'active', currentSize: 1, createdAt: new Date(0), legs: [] } as never],
  });
  await show(600, 'main');
  const text = page.textContent!;
  expect(text.indexOf('Risk 3.00 pts')).toBeGreaterThan(-1);
  expect(text.indexOf('Risk 3.00 pts')).toBeLessThan(text.indexOf('New trade'));
});

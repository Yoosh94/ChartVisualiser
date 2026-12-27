import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useStore } from '../../store/useStore';
import type { Trade } from '../../types';
import TradeLabels from './TradeLabels';
import type { Spot } from './levelDrag';

let spot: Spot;
vi.mock('./levelDrag', () => ({ useSpot: () => spot, leaveTypedBox: () => {} }));

const initial = useStore.getState();
const refs = { chartRef: { current: null }, seriesRef: { current: null }, containerRef: { current: null } };
const trade = (uid: string, created: number) => ({
  uid, direction: 'long', status: 'active', currentSize: 1, entryPrice: 100, createdAt: new Date(created), legs: [],
}) as unknown as Trade;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no server in tests')));
  useStore.setState(initial, true);
});
afterEach(() => vi.unstubAllGlobals());

// The layout itself needs a real browser: this holds what that layout rests on.
it.each([[198, 'wrap', '100%'], [600, '', '']])(
  'while closing on a %i px plot, keeps the trade named beside its exit price', async (width, wrap, nameWidth) => {
    // The entry is at the foot of the pane, where a second row would be cut off.
    spot = { ys: [20, 150], width, plot: 152, height: 180 };
    useStore.setState({ trades: [trade('a', 0), trade('b', 1)] });
    const page = document.body.appendChild(document.createElement('div'));
    const root = createRoot(page);
    await act(async () => root.render(<TradeLabels {...refs} />));
    const label = page.querySelector<HTMLElement>('[data-label=b]')!;
    await act(async () => label.querySelector<HTMLButtonElement>('button[aria-label="Close long trade"]')!.click());

    const name = label.querySelector('span')!;
    expect(name.textContent).toMatch(/^2 · LONG/);
    expect(label.style.flexWrap).toBe(wrap);
    expect(name.style.width).toBe(nameWidth);
    expect(parseFloat(label.style.top) + parseFloat(label.style.height)).toBeLessThanOrEqual(152);
    expect([...label.querySelectorAll('button')].map(b => b.textContent)).toEqual(['Confirm', 'Back']);
    expect(label.querySelector('input[aria-label="Exit price"]')).not.toBeNull();
    // Over a draft's panels, which are at 12.
    expect(Number(label.parentElement!.style.zIndex)).toBeGreaterThan(12);
    await act(async () => root.unmount());
    page.remove();
  });

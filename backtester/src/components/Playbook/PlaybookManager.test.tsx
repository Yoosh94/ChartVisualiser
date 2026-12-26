import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Trade } from '../../types';
import { calculatePlaybookStats } from '../../utils/tradeCalculations';
import { gatherContext } from '../Ai/analyzeContext';
import { useStore } from '../../store/useStore';
import PlaybookManager from './PlaybookManager';

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no server')));
});
afterEach(() => vi.unstubAllGlobals());

it('shows the win rate as a percentage, here and to the AI', async () => {
  const trades = [5, -5].map(pnl => ({ status: 'closed', pnl, legs: [], entryTime: 1, exitTime: 2, direction: 'long' }) as unknown as Trade);
  useStore.setState({
    showPlaybook: true,
    playbookStats: [calculatePlaybookStats('all', 'All Trades', trades)],
    refreshPlaybookStats: async () => {},
  });
  const page = document.createElement('div');
  const root = createRoot(page);
  await act(async () => root.render(<PlaybookManager />));

  expect([...page.querySelectorAll('td')].map(td => td.textContent)).toContain('50.0%');
  expect(gatherContext().stats).toContain('win rate 50%');
  await act(async () => root.unmount());
});

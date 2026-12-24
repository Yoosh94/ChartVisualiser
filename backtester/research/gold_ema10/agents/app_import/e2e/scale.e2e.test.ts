import { writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { useStore } from '../../../../../src/store/useStore';
import { db } from '../../../../../src/db/database';
import { calculatePlaybookStats } from '../../../../../src/utils/tradeCalculations';
import TradeList from '../../../../../src/components/Trade/TradeList';
import type { Trade } from '../../../../../src/types';

// ---------------------------------------------------------------------------
// Rough cost of N imported trades in the app (run by scale_check.py against a scratch server holding
// N trades). jsdom + fake-indexeddb, so absolute numbers are indicative only; fake-indexeddb slows
// down super-linearly, so the sync is only timed when E2E_SYNC is set (see idb_bench.py for Chrome).
// ---------------------------------------------------------------------------

const SERVER = process.env.E2E_SERVER!;
const N = Number(process.env.E2E_N);
let realFetch: typeof fetch;

beforeAll(() => {
  realFetch = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => realFetch(new URL(String(input), SERVER), init));
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const time = async (fn: () => unknown) => { const t0 = performance.now(); await fn(); return Math.round(performance.now() - t0); };

describe(`scale with ${N} trades`, () => {
  it('sync (optional), stats, and the trade list: first render and a re-render per store update', async () => {
    const s = useStore.getState();
    const report: Record<string, number> = {};
    if (process.env.E2E_SYNC) {
      report.firstTradeSyncMs = await time(() => s.syncTradesFromServer());
      report.secondTradeSyncMs = await time(() => s.syncTradesFromServer());
    } else {
      const docs: Trade[] = await (await realFetch(`${SERVER}/api/store/trades`)).json();
      await db.trades.bulkAdd(docs.map(d => ({ ...d, playbookId: 1 })));
    }
    const trades = await db.trades.toArray();
    expect(trades).toHaveLength(N);
    report.statsMs = await time(() => calculatePlaybookStats(1, '10ema', trades));
    useStore.setState({ playbooks: [{ id: 1, uid: 'pb', name: '10ema', createdAt: new Date() }] });
    report.refreshPlaybookStatsMs = await time(() => s.refreshPlaybookStats());

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    useStore.setState({ trades, showTradeList: true });
    report.tradeListFirstRenderMs = await time(() => act(async () => { root.render(createElement(TradeList)); }));
    report.tradeListRows = host.querySelectorAll('tbody tr').length;
    // The list subscribes to the whole store, so any update — e.g. each revealed candle during
    // autoplay — re-renders every row while it is open.
    report.tradeListRerenderMs = await time(() => act(async () => { useStore.setState({ defaultRR: 3 }); }));
    act(() => root.unmount());
    writeFileSync(process.env.E2E_OUT!, JSON.stringify({ N, ...report }));
  }, 600_000);
});

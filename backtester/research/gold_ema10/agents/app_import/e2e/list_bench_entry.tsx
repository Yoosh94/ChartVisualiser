// Bundled by list_bench.py and run in headless Chrome: the app's real TradeList + store with N trades.
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { useStore } from '../../../../../src/store/useStore';
import { db } from '../../../../../src/db/database';
import TradeList from '../../../../../src/components/Trade/TradeList';
import type { Trade } from '../../../../../src/types';

declare const TEMPLATE: Trade;
declare const SIZES: number[];

const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve(null)));

async function measure(n: number) {
  await db.trades.clear();
  await db.trades.bulkAdd(Array.from({ length: n }, (_, i) => {
    const t = { ...TEMPLATE, uid: `u${i}`, playbookId: 1, entryTime: TEMPLATE.entryTime - i * 3600 };
    delete t.id;
    return t;
  }));
  const trades = await db.trades.toArray();
  useStore.setState({ trades, playbooks: [{ id: 1, uid: 'pb', name: '10ema', createdAt: new Date() }], showTradeList: true });

  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  let t0 = performance.now();
  flushSync(() => root.render(createElement(TradeList)));
  void document.body.offsetHeight;                     // include style + layout
  await frame();
  const firstRenderMs = performance.now() - t0;
  const rows = host.querySelectorAll('tbody tr').length;

  // Any store update re-renders the open list (it subscribes to the whole store) — this is what
  // every revealed candle costs while the trade list is open.
  const rerenders: number[] = [];
  for (let i = 0; i < 5; i++) {
    t0 = performance.now();
    flushSync(() => useStore.setState({ defaultRR: 2 + (i % 2) }));
    void document.body.offsetHeight;
    rerenders.push(performance.now() - t0);
    await frame();
  }
  root.unmount();
  host.remove();
  rerenders.sort((a, b) => a - b);
  return { n, rows, firstRenderMs: Math.round(firstRenderMs), rerenderMedianMs: Math.round(rerenders[2]) };
}

(async () => {
  const out = [];
  for (const n of SIZES) out.push(await measure(n));
  await fetch('/result', { method: 'POST', body: JSON.stringify(out) });
})().catch(e => fetch('/result', { method: 'POST', body: JSON.stringify({ error: String(e && e.stack || e) }) }));

// Bundled by run_screenshots.py and run in headless Chrome: renders each imported trade's charts with
// the app's own screenshot code (src/utils/tradeScreenshot.ts), then hands them back to the Python
// side, which stores them where the app reads them (trade-screenshots/<uid>).
import { captureTradeScreenshots } from '../../../../../src/utils/tradeScreenshot';
import { loadYearData } from '../../../../../src/utils/dataLoader';
import { getUtcOffsetHours } from '../../../../../src/utils/timezone';
import type { Candle, Trade } from '../../../../../src/types';

// The strategy's own EMA, in the colour the app uses for the GOLD chart's EMA.
const EMAS = [{ period: 10, color: '#f0db4f' }];
const DAY = 86400;

async function post(path: string, body: unknown): Promise<void> {
  await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

async function main() {
  const trades: Trade[] = await (await fetch('/trades.json')).json();

  // Every year a chart window can reach: 15m looks back 3 days, the others ~8h; exits look ahead 1 day.
  const years = new Set<number>();
  for (const t of trades) {
    for (const ts of [t.entryTime - 4 * DAY, (t.exitTime ?? t.entryTime) + 2 * DAY]) {
      years.add(new Date(ts * 1000).getUTCFullYear());
    }
  }
  const candles: Candle[] = [];
  for (const y of [...years].sort((a, b) => a - b)) {
    for (const c of await loadYearData('/data/GOLD_DUKA', y)) candles.push(c);
  }
  await post('/progress', { stage: 'candles loaded', candles: candles.length });

  for (const t of trades) {
    try {
      // Time labels in London time (the trader's display timezone), DST-correct for that date.
      const offsetSec = getUtcOffsetHours(t.entryTime, 'Europe/London') * 3600;
      const s = await captureTradeScreenshots(candles, t, offsetSec, { emas: EMAS, format: 'image/webp', quality: 0.9 });
      await post('/result', {
        uid: t.uid, chart1m: s.chart1m ?? undefined, chart3m: s.chart3m ?? undefined,
        chart15m: s.chart15m ?? undefined, entryTime: t.entryTime, exitTime: t.exitTime,
      });
    } catch (e) {
      await post('/failed', { uid: t.uid, error: String((e as Error)?.stack ?? e) });
    }
  }
  await post('/done', {});
}

main().catch(e => post('/error', { error: String((e as Error)?.stack ?? e) }));

import { useStore } from '../../store/useStore';
import { reached } from '../../utils/drawings';
import { openTrades } from '../../utils/openTrades';
import { formatInZone } from '../../utils/timezone';

interface AnalyzeContext {
  symbol: string;
  date: string;
  tz: string;
  now: string | null;
  lastPrice: number | null;
  window: { t: string; o: number; h: number; l: number; c: number; v?: number }[];
  zones: string[];
  activeTrade: string | null;
  stats: string | null;
}

/** Snapshot the current chart/trade context from the store at click time. */
export function gatherContext(): AnalyzeContext {
  const s = useStore.getState();
  const clock = (t: number) => formatInZone(t, s.displayTimezoneZone, true);

  const window = [...s.previousDaysCandles, ...s.visibleCandles]
    .slice(-120)
    .map((c) => ({ t: clock(c.time), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume }));
  const last = s.visibleCandles[s.visibleCandles.length - 1];

  const zones = reached(s.boxes, s.replayTime).map((b) => {
    const lo = Math.min(b.startPrice, b.endPrice).toFixed(0);
    const hi = Math.max(b.startPrice, b.endPrice).toFixed(0);
    const tags = b.zoneTags?.length ? ` [${b.zoneTags.join(', ')}]` : '';
    return `${b.label || 'zone'} ${lo}-${hi}${tags}, drawn from ${clock(b.startTime)}`;
  });

  // Every open trade and waiting order.
  const activeTrade = openTrades(s.trades)
    .map(at => `${at.direction} entry ${at.entryPrice} at ${clock(at.entryTime)}, SL ${at.stopLoss}, TP ${at.takeProfit ?? '?'} (${at.status})`)
    .join('; ') || null;
  const st = s.playbookStats?.[0];
  const stats = st
    ? `${st.totalTrades} trades, win rate ${st.winRate.toFixed(0)}%, expectancy ${st.expectancy?.toFixed(2)}R`
    : null;

  return {
    symbol: s.symbol,
    date: s.backtest.currentDate,
    tz: s.displayTimezoneZone,
    now: last ? clock(last.time) : null,
    lastPrice: last?.close ?? null,
    window,
    zones,
    activeTrade,
    stats,
  };
}

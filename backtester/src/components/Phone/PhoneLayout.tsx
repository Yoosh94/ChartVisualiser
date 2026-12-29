// The app on a phone: one chart, and under it (beside it, held sideways) what it takes to replay and trade.
// Everything else is one tap away, in the menu and the trade details.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { openR } from '../../../server/tradeResults.mjs';
import { useStore } from '../../store/useStore';
import { TIMEFRAMES } from '../../utils/aggregation';
import type { Timeframe } from '../../types';
import { openTrades, tradeLabel } from '../../utils/openTrades';
import { pricePrecision } from '../../utils/pips';
import { playbookNameOf } from '../../utils/playbookStore';
import { lastEnded } from '../../utils/replay';
import { STEP_OPTIONS } from '../../utils/steps';
import { formatInZone, toZoneTime } from '../../utils/timezone';
import ChartContainer from '../Chart/ChartContainer';
import PartialForm from '../Trade/PartialForm';
import TradePanel from '../Trade/TradePanel';
import './phone.css';

/** A tap this soon after a button appears is the second of a double tap, and is not meant for it. */
const DOUBLE_TAP_MS = 500;

/** The day, month and time, such as "4 Nov 10:00 (Mon)". */
function clockOf(time: number, zone: string): string {
  const day = new Date(toZoneTime(time, zone) * 1000)
    .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${day} ${formatInZone(time, zone)}`;
}

interface Props {
  /** What is said over the chart: a trade closed, or why replay did not move. */
  notice: ReactNode;
  /** The computer's toolbars, which the menu shows whole. */
  toolbars: ReactNode;
}

export default function PhoneLayout({ notice, toolbars }: Props) {
  const [sheet, setSheet] = useState<'menu' | 'trade' | 'part' | null>(null);
  /** The trade a part is being closed from. */
  const [partOf, setPartOf] = useState<string | null>(null);
  const parted = useStore(s => s.trades.find(t => t.uid === partOf && t.status === 'active'));
  const timeframe = useStore(s => s.mainTimeframe);
  const clock = useStore(s => clockOf(s.replayTime, s.displayTimezoneZone));
  const showTradePanel = useStore(s => s.showTradePanel);
  const placing = useStore(s => s.placement.step !== 'idle');
  const { setMainTimeframe, stopBacktest, setShowTradePanel } = useStore.getState();

  // The details make way for a draft, which is confirmed on the chart, and go when their × is pressed.
  if (sheet === 'trade' && (placing || !showTradePanel)) setSheet(null);
  // Replay can close the trade while its form is open.
  if (sheet === 'part' && !parted) setSheet(null);

  return (
    <div className="phone">
      <div className="phone-top">
        <button onClick={stopBacktest} title="Close this backtest and go back to the list. Your place is saved">‹ Close</button>
        <select aria-label="Chart timeframe" value={timeframe} onChange={e => setMainTimeframe(e.target.value as Timeframe)}>
          {TIMEFRAMES.map(tf => <option key={tf} value={tf}>{tf} chart</option>)}
        </select>
        <span className="phone-clock" title="Replay time">{clock}</span>
        <button aria-label="Menu" onClick={() => setSheet('menu')}>☰</button>
      </div>
      <div className="phone-main">
        <div className="phone-chart">
          {notice}
          <ChartContainer chartId="main" timeframe={timeframe} showTradeOverlay={true} />
        </div>
        <div className="phone-controls">
          <ReplayRows />
          <TradeRows
            onDetails={() => { setShowTradePanel(true); setSheet('trade'); }}
            onPart={uid => { setPartOf(uid); setSheet('part'); }}
          />
        </div>
      </div>
      {sheet && (
        <div className="phone-sheet" role="dialog" aria-label={{ menu: 'Menu', trade: 'Trade details', part: 'Part close' }[sheet]}>
          {sheet === 'menu' ? (
            <>
              <button className="phone-back" onClick={() => setSheet(null)}>‹ Back to the chart</button>
              {toolbars}
              <button className="phone-back" onClick={() => { setShowTradePanel(true); setSheet('trade'); }}>Trade details</button>
            </>
          ) : (
            <>
              <button className="phone-back" onClick={() => setSheet(null)}>‹ Back to the chart</button>
              {sheet === 'trade' ? <div className="phone-panel"><TradePanel /></div> : parted && (
                <div className="phone-part"><PartialForm trade={parted} onDone={() => setSheet(null)} /></div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ReplayRows() {
  const step = useStore(s => s.skipInterval);
  const { revealedCount, totalCandlesForDay, currentDateIndex, availableDates, isAutoPlaying } = useStore(s => s.backtest);
  const { setSkipInterval, goBack, revealNext, setAutoPlay } = useStore.getState();
  const allRevealed = revealedCount >= totalCandlesForDay && totalCandlesForDay > 0;
  const atEnd = allRevealed && currentDateIndex >= availableDates.length - 1;
  return (
    <>
      <div className="phone-row" role="group" aria-label="Next moves by">
        <span className="phone-label">Next</span>
        {STEP_OPTIONS.map(({ minutes, label }) => (
          <button key={minutes} className={step === minutes ? 'on' : ''} aria-pressed={step === minutes}
            onClick={() => setSkipInterval(minutes)}>
            {label}
          </button>
        ))}
      </div>
      <div className="phone-row">
        <button className="big" onClick={goBack}>◀ Back</button>
        {isAutoPlaying && <button className="big sell" onClick={() => setAutoPlay(false)}>■ Stop</button>}
        <button className="big next" disabled={atEnd} onClick={() => void revealNext()}>
          {allRevealed ? '⏭ Next Day' : '▶ Next'}
        </button>
      </div>
    </>
  );
}

function TradeRows({ onDetails, onPart }: { onDetails: () => void; onPart: (uid: string) => void }) {
  const placing = useStore(s => s.placement.step !== 'idle');
  const trades = useStore(s => s.trades);
  const chosen = useStore(s => s.activeTrade);
  const playbooks = useStore(s => s.playbooks);
  const precision = pricePrecision(useStore(s => s.openBacktest?.symbol) ?? '');
  // The current price, which before the day's first candle is the day before's.
  const last = useStore(s => lastEnded(s.candles, s.replayTime));
  const { startMarketPlacement, startAddition, cancelPlacement, manualCloseTrade, cancelOrder, chooseTrade } = useStore.getState();
  /** The trade whose closing is waiting for a second tap. */
  const [closing, setClosing] = useState<string | null>(null);
  /** When the buttons that a double tap could press by mistake appeared. */
  const askedAt = useRef(0);
  const placedAt = useRef(0);
  useEffect(() => { if (placing) placedAt.current = performance.now(); }, [placing]);
  const meant = (shownAt: number) => performance.now() - shownAt >= DOUBLE_TAP_MS;

  if (placing) {
    return (
      <div className="phone-row">
        <span className="phone-label phone-grow">Drag the levels, then confirm on the chart.</span>
        <button className="big" onClick={() => { if (meant(placedAt.current)) cancelPlacement(); }}>Cancel trade</button>
      </div>
    );
  }

  const open = openTrades(trades);
  const at = open.findIndex(t => t.uid === chosen?.uid);
  const trade = at < 0 ? undefined : open[at];
  const active = trade?.status === 'active';
  const r = active && last ? (trade.rMultiple ?? 0) + openR(trade, last.close) : null;
  const confirming = trade !== undefined && closing === trade.uid;

  return (
    <>
      {trade && (
        <>
          <div className="phone-row phone-trade">
            <span className="phone-grow">
              <b className={trade.direction === 'long' ? 'up' : 'down'}>
                {tradeLabel(trade, playbookNameOf(trade, playbooks), open.length > 1 ? at + 1 : undefined)}
              </b>
              <span className="phone-label">
                {!active ? 'Waiting order' : r === null ? 'Open' : `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`}
                {` · Stop ${trade.stopLoss.toFixed(precision)} · Target ${trade.takeProfit?.toFixed(precision) ?? 'none'}`}
              </span>
            </span>
            {open.length > 1 && (
              <button onClick={() => chooseTrade(open[(at + 1) % open.length].uid)}>Other trade</button>
            )}
            <button onClick={onDetails}>Edit</button>
          </div>
          <div className="phone-row">
            {!active ? (
              <button className="big sell" onClick={() => void cancelOrder(trade.uid)}>Cancel order</button>
            ) : confirming ? (
              <>
                <button className="big sell" disabled={!last}
                  onClick={() => {
                    if (!meant(askedAt.current) || !last) return;
                    setClosing(null);
                    void manualCloseTrade(last.close, last.time, trade.uid);
                  }}>
                  Close at {last?.close.toFixed(precision)}
                </button>
                {/* Where "Close trade" was, so that a second tap there keeps it. */}
                <button className="big" onClick={() => setClosing(null)}>Keep it</button>
              </>
            ) : (
              <>
                <button className="big" onClick={() => startAddition(trade.uid, 'main')}>+ Add</button>
                <button className="big" onClick={() => onPart(trade.uid)}>Part close</button>
                <button className="big sell" onClick={() => { askedAt.current = performance.now(); setClosing(trade.uid); }}>Close trade</button>
              </>
            )}
          </div>
        </>
      )}
      <div className="phone-row">
        <button className="big buy" disabled={!last} onClick={() => startMarketPlacement('long')}>Long</button>
        <button className="big sell" disabled={!last} onClick={() => startMarketPlacement('short')}>Short</button>
      </div>
    </>
  );
}

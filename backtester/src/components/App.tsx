import { useEffect, useRef, useState, useCallback } from 'react';
import type { CSSProperties } from 'react';
import ChartContainer from './Chart/ChartContainer';
import TradePanel from './Trade/TradePanel';
import TradeList from './Trade/TradeList';
import PlaybookManager from './Playbook/PlaybookManager';
import StrategyBuilder from './Strategy/StrategyBuilder';
import SettingsModal from './Settings/SettingsModal';
import DrawingToolbar from './Controls/DrawingToolbar';
import AiPanel from './Ai/AiPanel';
import { useStore } from '../store/useStore';
import { dbLoadSetting } from '../db/database';
import { TIMEZONE_OPTIONS } from '../utils/timezone';

// ============================================================
// Constants
// ============================================================

// Reveal step for Next / auto-play: each press reveals up to the close of the next candle of this
// many minutes, so the candles on every pane close cleanly.
const STEP_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 1, label: '1m' },
  { minutes: 5, label: '5m' },
  { minutes: 15, label: '15m' },
  { minutes: 30, label: '30m' },
  { minutes: 60, label: '1h' },
  { minutes: 240, label: '4h' },
];

const SHORTCUT_HELP = [
  { keys: ['→', 'Space'], action: 'Reveal next candle' },
  { keys: ['Shift + →'], action: 'Next day' },
  { keys: ['Shift + ←'], action: 'Previous day' },
  { keys: ['Shift + Space'], action: 'Toggle auto-play' },
  { keys: ['L'], action: 'Start long placement' },
  { keys: ['S'], action: 'Start short placement' },
  { keys: ['Esc'], action: 'Cancel placement' },
];

// ============================================================
// Theme
// ============================================================

const C = {
  bg: '#0a0a0a',
  toolbar: '#111',
  border: '#222',
  text: '#ddd',
  muted: '#888',
  blue: '#4a9eff',
  green: '#4ade80',
  red: '#f87171',
  inputBg: '#0d0d0d',
} as const;

// ============================================================
// App Component
// ============================================================

export default function App() {
  const [showShortcuts, setShowShortcuts] = useState(false);

  // ---- Dual-symbol chart pan/zoom sync (shared visible time range) ----
  const [sharedRange, setSharedRange] = useState<{ from: number; to: number } | null>(null);
  const handleRangeSync = useCallback((r: { from: number; to: number } | null) => {
    if (r) setSharedRange(r);
  }, []);

  // ---- Resizable trade panel ----
  const [panelWidth, setPanelWidth] = useState(320);
  const [isDragging, setIsDragging] = useState(false);
  const isDraggingRef = useRef(false);

  // ---- Trade close notification ----
  const [notification, setNotification] = useState<{
    message: string;
    type: 'win' | 'loss' | 'info';
    visible: boolean;
  } | null>(null);
  const prevActiveTradeRef = useRef<ReturnType<typeof useStore.getState>['activeTrade']>(undefined);
  const notificationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dataLoaded = useStore((s) => s.dataLoaded);
  const symbol = useStore((s) => s.symbol);
  const backtest = useStore((s) => s.backtest);
  const startBacktest = useStore((s) => s.startBacktest);
  const stopBacktest = useStore((s) => s.stopBacktest);
  const goToDate = useStore((s) => s.goToDate);
  const revealNext = useStore((s) => s.revealNext);
  const revealAll = useStore((s) => s.revealAll);
  const revealToTime = useStore((s) => s.revealToTime);
  const lastRevealTime = useStore((s) => s.lastRevealTime);
  const goToNextDayAtTime = useStore((s) => s.goToNextDayAtTime);
  const timePresets = useStore((s) => s.timePresets);
  const addTimePreset = useStore((s) => s.addTimePreset);
  const removeTimePreset = useStore((s) => s.removeTimePreset);
  const skipInterval = useStore((s) => s.skipInterval);
  const setSkipInterval = useStore((s) => s.setSkipInterval);
  const setAutoPlay = useStore((s) => s.setAutoPlay);
  const setAutoPlayInterval = useStore((s) => s.setAutoPlayInterval);
  const previousDayCount = useStore((s) => s.previousDayCount);
  const setPreviousDayCount = useStore((s) => s.setPreviousDayCount);
  const displayTimezoneName = useStore((s) => s.displayTimezoneName);
  const setDisplayTimezone = useStore((s) => s.setDisplayTimezone);
  const prevDay = useStore((s) => s.prevDay);
  const nextDay = useStore((s) => s.nextDay);
  const cancelPlacement = useStore((s) => s.cancelPlacement);
  const startPlacement = useStore((s) => s.startPlacement);
  const loadPlaybooks = useStore((s) => s.loadPlaybooks);
  const loadTrades = useStore((s) => s.loadTrades);
  const loadTagCategories = useStore((s) => s.loadTagCategories);
  const loadTagDefinitions = useStore((s) => s.loadTagDefinitions);
  const showPlaybook = useStore((s) => s.showPlaybook);
  const setShowPlaybook = useStore((s) => s.setShowPlaybook);
  const showTradeList = useStore((s) => s.showTradeList);
  const setShowTradeList = useStore((s) => s.setShowTradeList);
  const showStrategyBuilder = useStore((s) => s.showStrategyBuilder);
  const setShowStrategyBuilder = useStore((s) => s.setShowStrategyBuilder);
  const setShowSettings = useStore((s) => s.setShowSettings);
  const setShowAiPanel = useStore((s) => s.setShowAiPanel);
  const activeTrade = useStore((s) => s.activeTrade);
  const currentDayTrades = useStore((s) => s.currentDayTrades);
  const splitView = useStore((s) => s.splitView);
  const mainTimeframe = useStore((s) => s.mainTimeframe);
  const isLoadingData = useStore((s) => s.isLoadingData);
  const availableTickers = useStore((s) => s.availableTickers);
  const selectTicker = useStore((s) => s.selectTicker);
  const referenceEnabled = useStore((s) => s.referenceEnabled);
  const reference = useStore((s) => s.reference);
  const availableReferenceSymbols = useStore((s) => s.availableReferenceSymbols);
  const activeReferenceSymbol = useStore((s) => s.activeReferenceSymbol);
  const setReferenceEnabled = useStore((s) => s.setReferenceEnabled);
  const setActiveReference = useStore((s) => s.setActiveReference);

  // Stable ref for interval callback
  const revealNextRef = useRef(revealNext);
  revealNextRef.current = revealNext;

  // Load playbooks + trades + manifest on mount
  useEffect(() => {
    loadPlaybooks();
    loadTrades();
    loadTagCategories();
    loadTagDefinitions();
    useStore.getState().loadTimePresets();
    // Load saved timezone preference (guard against the old { name, offsetHours } shape from
    // before zones became DST-aware — there's no reliable way to map a bare hour offset back to
    // a specific IANA zone, so an old record is just skipped and the JST default applies).
    dbLoadSetting<{ name: string; ianaZone: string }>('displayTimezone').then(tz => {
      if (tz?.ianaZone) useStore.getState().setDisplayTimezone(tz.name, tz.ianaZone);
    });
    useStore.getState().loadManifest(); // This auto-selects the first ticker
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Ensure trade panel is visible when backtest is active
  useEffect(() => {
    if (backtest.isActive) {
      useStore.getState().setShowTradePanel(true);
    }
  }, [backtest.isActive]);

  // ---- Keyboard shortcuts ----
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        cancelPlacement();
        return;
      }

      if (e.key === ' ' && e.shiftKey) {
        e.preventDefault();
        setAutoPlay(!backtest.isAutoPlaying);
        return;
      }

      if (e.key === ' ' && !e.shiftKey && backtest.isActive) {
        e.preventDefault();
        revealNext();
        return;
      }

      if (e.key === 'ArrowRight' && e.shiftKey) {
        e.preventDefault();
        nextDay();
        return;
      }

      if (e.key === 'ArrowLeft' && e.shiftKey) {
        e.preventDefault();
        prevDay();
        return;
      }

      if (e.key === 'ArrowRight' && !e.shiftKey && backtest.isActive) {
        e.preventDefault();
        revealNext();
        return;
      }

      if (e.key === 'l' || e.key === 'L') {
        startPlacement('long');
        return;
      }

      if (e.key === 's' || e.key === 'S') {
        startPlacement('short');
        return;
      }
    },
    [
      backtest.isActive,
      backtest.isAutoPlaying,
      revealNext,
      prevDay,
      nextDay,
      setAutoPlay,
      cancelPlacement,
      startPlacement,
    ]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // ---- Auto-play loop ----
  // Self-scheduling: await each revealNext() (which awaits its trade processing) before scheduling
  // the next tick. A blind setInterval stacks overlapping async reveals when one runs long (e.g. a
  // close triggers the off-screen screenshot render), which can race and revert a hit take-profit.
  useEffect(() => {
    if (!backtest.isAutoPlaying) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (cancelled) return;
      await revealNextRef.current();
      if (!cancelled) timer = setTimeout(tick, backtest.autoPlayInterval);
    };
    timer = setTimeout(tick, backtest.autoPlayInterval);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [backtest.isAutoPlaying, backtest.autoPlayInterval]);

  // ---- Resizable panel drag handlers ----
  const handleDragStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isDraggingRef.current = true;
    setIsDragging(true);

    const handleMouseMove = (ev: MouseEvent) => {
      if (!isDraggingRef.current) return;
      const newWidth = window.innerWidth - ev.clientX;
      const clamped = Math.min(600, Math.max(250, newWidth));
      setPanelWidth(clamped);
    };

    const handleMouseUp = () => {
      isDraggingRef.current = false;
      setIsDragging(false);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  }, []);

  // ---- Trade close notification ----
  useEffect(() => {
    const prevTrade = prevActiveTradeRef.current;
    prevActiveTradeRef.current = activeTrade;

    // Detect transition from non-null to null (trade just closed)
    if (prevTrade && prevTrade.status === 'active' && activeTrade === null) {
      // Find the most recently closed trade in currentDayTrades
      const closedTrades = currentDayTrades.filter((t) => t.status === 'closed');
      if (closedTrades.length > 0) {
        const lastClosed = closedTrades[closedTrades.length - 1];
        const pnlPts = lastClosed.pnl ?? 0;
        const rMult = lastClosed.rMultiple ?? 0;
        const isWin = pnlPts >= 0;
        const sign = isWin ? '+' : '';
        let reasonLabel = 'Closed';
        if (lastClosed.closeReason === 'stop_loss') reasonLabel = 'Stop Loss Hit';
        else if (lastClosed.closeReason === 'take_profit') reasonLabel = 'Take Profit Hit';
        else if (lastClosed.closeReason === 'manual') reasonLabel = 'Manual Close';
        else if (lastClosed.closeReason === 'timeout') reasonLabel = 'Timeout';

        const message = `TRADE CLOSED: ${sign}${pnlPts.toFixed(2)} pts (${sign}${rMult.toFixed(1)}R) - ${reasonLabel}`;

        // Clear any existing timer
        if (notificationTimerRef.current) {
          clearTimeout(notificationTimerRef.current);
        }

        setNotification({ message, type: isWin ? 'win' : 'loss', visible: true });

        notificationTimerRef.current = setTimeout(() => {
          setNotification(null);
          notificationTimerRef.current = null;
        }, 3000);
      }
    }
  }, [activeTrade, currentDayTrades]);

  // Cleanup notification timer on unmount
  useEffect(() => {
    return () => {
      if (notificationTimerRef.current) {
        clearTimeout(notificationTimerRef.current);
      }
    };
  }, []);

  // ---- Derived values ----
  const {
    isActive,
    currentDate,
    availableDates,
    currentDateIndex,
    revealedCount,
    totalCandlesForDay,
    isAutoPlaying,
    autoPlayInterval,
  } = backtest;

  const allRevealed = revealedCount >= totalCandlesForDay && totalCandlesForDay > 0;
  const progressPct = totalCandlesForDay > 0
    ? Math.round((revealedCount / totalCandlesForDay) * 100)
    : 0;
  const canGoPrev = isActive && currentDateIndex > 0;
  const canGoNext = isActive && currentDateIndex < availableDates.length - 1;
  const minDate = availableDates.length > 0 ? availableDates[0] : undefined;
  const maxDate = availableDates.length > 0 ? availableDates[availableDates.length - 1] : undefined;

  // ---- Handlers ----
  const handleToggleBacktest = useCallback(() => {
    if (isActive) stopBacktest();
    else startBacktest();
  }, [isActive, startBacktest, stopBacktest]);

  const handleDateChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const date = e.target.value;
      if (!date) return;
      if (availableDates.includes(date)) {
        goToDate(date);
      } else {
        const sorted = [...availableDates].sort(
          (a, b) =>
            Math.abs(new Date(a).getTime() - new Date(date).getTime()) -
            Math.abs(new Date(b).getTime() - new Date(date).getTime())
        );
        if (sorted.length > 0) goToDate(sorted[0]);
      }
    },
    [availableDates, goToDate]
  );

  const handleIntervalChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setAutoPlayInterval(Number(e.target.value));
    },
    [setAutoPlayInterval]
  );

  const handleCtxChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setPreviousDayCount(Number(e.target.value));
    },
    [setPreviousDayCount]
  );

  // ============================================================
  // Render
  // ============================================================

  return (
    <div style={styles.root}>
      {/* ===== TOOLBAR ===== */}
      <div style={styles.toolbar}>
        {/* -- Left section: start/stop, day nav -- */}
        <div style={styles.tbSection}>
          {dataLoaded && (
            <button
              onClick={handleToggleBacktest}
              style={{
                ...styles.tbBtn,
                background: isActive ? C.red : C.green,
                color: isActive ? '#fff' : '#000',
                fontWeight: 700,
                padding: '2px 8px',
              }}
            >
              {isActive ? 'Stop' : 'Start'}
            </button>
          )}

          {isActive && (
            <>
              <div style={styles.tbDivider} />
              <button
                onClick={prevDay}
                disabled={!canGoPrev}
                style={{
                  ...styles.tbBtn,
                  opacity: canGoPrev ? 1 : 0.3,
                  cursor: canGoPrev ? 'pointer' : 'not-allowed',
                }}
                title="Previous Day (Shift+Left)"
              >
                &#9664;
              </button>
              <input
                type="date"
                value={currentDate || ''}
                min={minDate}
                max={maxDate}
                onChange={handleDateChange}
                style={styles.dateInput}
              />
              <button
                onClick={nextDay}
                disabled={!canGoNext}
                style={{
                  ...styles.tbBtn,
                  opacity: canGoNext ? 1 : 0.3,
                  cursor: canGoNext ? 'pointer' : 'not-allowed',
                }}
                title="Next Day (Shift+Right)"
              >
                &#9654;
              </button>
              <span style={styles.tbMuted}>
                Day {currentDateIndex + 1}/{availableDates.length}
              </span>
            </>
          )}

          {!dataLoaded && (
            <span style={{ ...styles.tbMuted, fontSize: 12 }}>
              {isLoadingData ? 'Loading data...' : 'Loading manifest...'}
            </span>
          )}

          {dataLoaded && !isActive && (
            <>
              <select
                value={symbol}
                onChange={(e) => selectTicker(e.target.value)}
                style={styles.dateInput}
              >
                {availableTickers.filter(t => t.type !== 'reference').map(t => (
                  <option key={t.symbol} value={t.symbol}>{t.symbol} - {t.name}</option>
                ))}
              </select>
            </>
          )}
        </div>

        {/* -- Center section: candle controls -- */}
        {isActive && (
          <div style={styles.tbSection}>
            <div style={styles.tbDivider} />
            <button
              onClick={() => revealNext()}
              disabled={allRevealed && !canGoNext}
              style={{
                ...styles.tbBtn,
                background: (allRevealed && !canGoNext) ? C.border : C.blue,
                color: '#fff',
                fontWeight: 600,
                opacity: (allRevealed && !canGoNext) ? 0.4 : 1,
                cursor: (allRevealed && !canGoNext) ? 'not-allowed' : 'pointer',
                padding: '2px 8px',
              }}
              title={allRevealed ? 'Next Day (rolls into the next day)' : 'Next Candle (Right/Space)'}
            >
              {allRevealed ? '⏭ Next Day' : '▶ Next'}
            </button>
            <button
              onClick={revealAll}
              disabled={allRevealed}
              style={{
                ...styles.tbBtn,
                opacity: allRevealed ? 0.4 : 1,
                cursor: allRevealed ? 'not-allowed' : 'pointer',
              }}
              title="Reveal All"
            >
              &#9193; All
            </button>

            {/* Time presets */}
            {timePresets.map((p) => (
              <button
                key={p.label}
                onClick={() => revealToTime(p.hours, p.minutes)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (confirm(`Remove preset "${p.label}"?`)) removeTimePreset(p.label);
                }}
                disabled={allRevealed}
                style={{
                  ...styles.tbBtn,
                  background: C.border,
                  padding: '2px 6px',
                  opacity: allRevealed ? 0.4 : 1,
                  cursor: allRevealed ? 'not-allowed' : 'pointer',
                }}
                title={`Skip to ${p.label} (right-click to remove)`}
              >
                {p.label}
              </button>
            ))}

            {/* Skip to custom time */}
            <input
              type="time"
              disabled={allRevealed}
              onChange={(e) => {
                const val = e.target.value;
                if (!val) return;
                const [h, m] = val.split(':').map(Number);
                if (!isNaN(h) && !isNaN(m)) revealToTime(h, m);
              }}
              style={{
                ...styles.dateInput,
                width: 70,
                opacity: allRevealed ? 0.4 : 1,
              }}
              title="Skip to time"
            />

            {/* Save time as preset */}
            <button
              onClick={() => {
                const time = prompt('Enter time for preset (HH:MM):', '11:00');
                if (!time) return;
                const [h, m] = time.split(':').map(Number);
                if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) {
                  alert('Invalid time format. Use HH:MM (e.g., 11:00)');
                  return;
                }
                const label = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
                if (timePresets.some(p => p.label === label)) return; // Already exists
                addTimePreset(label, h, m);
              }}
              style={{
                ...styles.tbBtn,
                background: C.border,
                padding: '2px 5px',
                fontSize: 12,
                fontWeight: 700,
              }}
              title="Save a time preset"
            >
              +
            </button>

            {/* Skip to the SAME time on the NEXT day — step day-by-day at a set time */}
            <button
              onClick={() => { if (lastRevealTime) goToNextDayAtTime(lastRevealTime.hours, lastRevealTime.minutes); }}
              disabled={!canGoNext || !lastRevealTime}
              style={{
                ...styles.tbBtn,
                background: C.border,
                padding: '2px 8px',
                opacity: (!canGoNext || !lastRevealTime) ? 0.4 : 1,
                cursor: (!canGoNext || !lastRevealTime) ? 'not-allowed' : 'pointer',
              }}
              title={lastRevealTime
                ? `Skip to the next day at ${String(lastRevealTime.hours).padStart(2, '0')}:${String(lastRevealTime.minutes).padStart(2, '0')}`
                : 'Pick a time first (a preset or the time box), then jump to that same time on the next day'}
            >
              {lastRevealTime
                ? `⏭ Day @ ${String(lastRevealTime.hours).padStart(2, '0')}:${String(lastRevealTime.minutes).padStart(2, '0')}`
                : '⏭ Day @ time'}
            </button>

            <div style={styles.tbDivider} />

            {/* Step selector — how far each Next / auto-play tick reveals */}
            <div style={styles.speedGroup}>
              {STEP_OPTIONS.map(({ minutes, label }) => (
                <button
                  key={minutes}
                  onClick={() => setSkipInterval(minutes)}
                  title={`Next reveals up to the close of the next ${label} candle`}
                  style={{
                    ...styles.speedBtn,
                    background: skipInterval === minutes ? C.blue : C.inputBg,
                    color: skipInterval === minutes ? '#fff' : C.muted,
                    fontWeight: skipInterval === minutes ? 700 : 400,
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={styles.tbDivider} />

            {/* Auto-play */}
            <button
              onClick={() => setAutoPlay(!isAutoPlaying)}
              disabled={allRevealed}
              style={{
                ...styles.tbBtn,
                background: isAutoPlaying ? C.red : 'transparent',
                color: isAutoPlaying ? '#fff' : C.text,
                border: isAutoPlaying ? 'none' : `1px solid ${C.border}`,
                opacity: allRevealed ? 0.4 : 1,
                cursor: allRevealed ? 'not-allowed' : 'pointer',
                padding: '2px 6px',
              }}
              title="Toggle Auto-play (Shift+Space)"
            >
              {isAutoPlaying ? '■ Stop' : '▶ Auto'}
            </button>
            <input
              type="range"
              min={100}
              max={2000}
              step={50}
              value={autoPlayInterval}
              onChange={handleIntervalChange}
              style={styles.intervalSlider}
              title={`Interval: ${autoPlayInterval}ms`}
            />
            <span style={{ ...styles.tbMuted, fontVariantNumeric: 'tabular-nums', minWidth: 32, textAlign: 'right' }}>
              {autoPlayInterval}ms
            </span>
          </div>
        )}

        {/* -- Right section: progress, context, toggles -- */}
        <div style={styles.tbSection}>
          {isActive && (
            <>
              <div style={styles.tbDivider} />
              {/* Progress */}
              <span style={{ ...styles.tbMuted, fontVariantNumeric: 'tabular-nums' }}>
                {revealedCount}/{totalCandlesForDay}
              </span>
              <div style={styles.progressTrack}>
                <div
                  style={{
                    ...styles.progressFill,
                    width: `${progressPct}%`,
                    background: allRevealed ? C.green : C.blue,
                  }}
                />
              </div>

              <div style={styles.tbDivider} />

              {/* Context days dropdown */}
              <span style={{ ...styles.tbMuted, fontSize: 10 }}>Ctx:</span>
              <select
                value={previousDayCount}
                onChange={handleCtxChange}
                style={styles.ctxSelect}
                title="Previous days context"
              >
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </>
          )}

          <div style={styles.tbDivider} />

          {/* Timezone selector */}
          <span style={{ ...styles.tbMuted, fontSize: 10 }}>TZ:</span>
          <select
            value={displayTimezoneName}
            onChange={(e) => {
              const tz = TIMEZONE_OPTIONS.find(t => t.name === e.target.value);
              if (tz) setDisplayTimezone(tz.name, tz.ianaZone);
            }}
            style={styles.ctxSelect}
            title="Display timezone"
          >
            {TIMEZONE_OPTIONS.map((tz) => (
              <option key={tz.name} value={tz.name}>{tz.label}</option>
            ))}
          </select>

          {/* Reference (CFD) dual-symbol controls */}
          {availableReferenceSymbols.length > 0 && (
            <>
              <div style={styles.tbDivider} />
              <button
                onClick={() => setReferenceEnabled(!referenceEnabled)}
                style={{
                  ...styles.tbBtn,
                  color: referenceEnabled ? '#38bdf8' : C.muted,
                  border: `1px solid ${referenceEnabled ? '#38bdf8' : C.border}`,
                  padding: '1px 6px',
                }}
                title="Show the continuous CFD reference chart beside the tradable instrument"
              >
                CFD {referenceEnabled ? 'ON' : 'OFF'}
              </button>
              {referenceEnabled && availableReferenceSymbols.length > 1 && (
                <select
                  value={activeReferenceSymbol ?? ''}
                  onChange={(e) => setActiveReference(e.target.value)}
                  style={styles.ctxSelect}
                  title="Reference data source (CFD feed)"
                >
                  {availableReferenceSymbols.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              )}
            </>
          )}

          <div style={styles.tbDivider} />

          {/* Toggle buttons */}
          <button
            onClick={() => setShowAiPanel(true)}
            style={{ ...styles.tbBtn, color: '#a78bfa', fontWeight: 700 }}
            title="AI analysis of the current setup (needs the local proxy: npm run server)"
          >
            AI
          </button>
          <button
            onClick={() => setShowStrategyBuilder(!showStrategyBuilder)}
            style={{
              ...styles.tbBtn,
              color: showStrategyBuilder ? '#a78bfa' : C.muted,
              borderBottom: showStrategyBuilder ? '2px solid #a78bfa' : '2px solid transparent',
              borderRadius: 0,
            }}
          >
            Strategy
          </button>
          <button
            onClick={() => setShowPlaybook(!showPlaybook)}
            style={{
              ...styles.tbBtn,
              color: showPlaybook ? C.blue : C.muted,
              borderBottom: showPlaybook ? `2px solid ${C.blue}` : '2px solid transparent',
              borderRadius: 0,
            }}
          >
            Playbook
          </button>
          <button
            onClick={() => setShowTradeList(!showTradeList)}
            style={{
              ...styles.tbBtn,
              color: showTradeList ? C.blue : C.muted,
              borderBottom: showTradeList ? `2px solid ${C.blue}` : '2px solid transparent',
              borderRadius: 0,
            }}
          >
            Trades
          </button>
          <button
            onClick={() => setShowSettings(true)}
            style={{
              ...styles.tbBtn,
              color: C.muted,
              fontSize: 15,
            }}
            title="Settings — days of history per timeframe"
          >
            ⚙
          </button>
          <button
            onClick={() => setShowShortcuts((v) => !v)}
            style={{
              ...styles.tbBtn,
              color: showShortcuts ? C.blue : C.muted,
              fontWeight: 700,
              fontSize: 13,
            }}
            title="Keyboard shortcuts"
          >
            ?
          </button>
        </div>
      </div>

      <DrawingToolbar />

      {/* ===== SHORTCUTS OVERLAY ===== */}
      {showShortcuts && (
        <div style={styles.shortcutsPanel}>
          <div style={styles.shortcutsTitle}>Keyboard Shortcuts</div>
          {SHORTCUT_HELP.map((s) => (
            <div key={s.action} style={styles.shortcutRow}>
              <span style={styles.shortcutKeys}>
                {s.keys.map((k) => (
                  <kbd key={k} style={styles.kbd}>{k}</kbd>
                ))}
              </span>
              <span style={{ color: C.muted, fontSize: 11 }}>{s.action}</span>
            </div>
          ))}
        </div>
      )}

      {/* ===== MAIN CONTENT ===== */}
      {dataLoaded && !isActive && (
        <div style={styles.centerWrap}>
          <div style={{ textAlign: 'center', color: C.muted }}>
            <div style={{ fontSize: 16, fontWeight: 600, color: C.text, marginBottom: 8 }}>
              {symbol}
            </div>
            <div style={{ fontSize: 13, marginBottom: 16 }}>
              Data loaded. Click Start to begin backtesting.
            </div>
          </div>
        </div>
      )}

      {!dataLoaded && (
        <div style={styles.centerWrap}>
          <div style={{ textAlign: 'center', color: C.muted }}>
            {isLoadingData ? 'Loading data...' : 'Loading manifest...'}
          </div>
        </div>
      )}

      {dataLoaded && isActive && (
        <div style={styles.mainRow}>
          {/* Charts area */}
          <div style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>
            {/* Trade close notification */}
            {notification?.visible && (
              <div
                style={{
                  position: 'absolute',
                  top: 8,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  zIndex: 50,
                  padding: '8px 20px',
                  borderRadius: 6,
                  fontSize: 13,
                  fontWeight: 700,
                  color: '#fff',
                  background: notification.type === 'win' ? C.green : notification.type === 'loss' ? C.red : C.blue,
                  boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
                  whiteSpace: 'nowrap',
                  pointerEvents: 'none',
                  animation: 'fadeIn 0.2s ease-out',
                }}
              >
                {notification.message}
              </div>
            )}
            {referenceEnabled && reference ? (
              <>
                {/* Reference (continuous CFD) — context only, left */}
                <div style={{ flex: 1, borderRight: `1px solid ${C.border}`, overflow: 'hidden' }}>
                  <ChartContainer
                    chartId="left"
                    dataSource="reference"
                    showTradeOverlay={false}
                    onVisibleTimeRangeChange={handleRangeSync}
                    externalTimeRange={sharedRange}
                  />
                </div>
                {/* Primary (tradable) — trades placed here, right */}
                <div style={{ flex: 1, overflow: 'hidden' }}>
                  <ChartContainer
                    chartId="right"
                    dataSource="primary"
                    showTradeOverlay={true}
                    onVisibleTimeRangeChange={handleRangeSync}
                    externalTimeRange={sharedRange}
                  />
                </div>
              </>
            ) : splitView.enabled ? (
              <>
                {/* Left column — in 3-pane mode, optionally split into two stacked charts */}
                <div style={{ ...styles.splitColumn, borderRight: `1px solid ${C.border}` }}>
                  <div style={styles.splitCell}>
                    <ChartContainer
                      timeframe={splitView.leftTimeframe}
                      chartId="left"
                      showTradeOverlay={false}
                    />
                  </div>
                  {splitView.panes === 3 && splitView.stackedSide === 'left' && (
                    <div style={{ ...styles.splitCell, borderTop: `1px solid ${C.border}` }}>
                      <ChartContainer timeframe={splitView.stackedTimeframe} chartId="left-bottom" showTradeOverlay={false} />
                    </div>
                  )}
                </div>
                {/* Right column — the trade chart on top (full height unless the right side is stacked) */}
                <div style={styles.splitColumn}>
                  <div style={styles.splitCell}>
                    <ChartContainer
                      timeframe={splitView.rightTimeframe}
                      chartId="right"
                      showTradeOverlay={true}
                    />
                  </div>
                  {splitView.panes === 3 && splitView.stackedSide === 'right' && (
                    <div style={{ ...styles.splitCell, borderTop: `1px solid ${C.border}` }}>
                      <ChartContainer timeframe={splitView.stackedTimeframe} chartId="right-bottom" showTradeOverlay={false} />
                    </div>
                  )}
                </div>
              </>
            ) : (
              <ChartContainer chartId="main" timeframe={mainTimeframe} showTradeOverlay={true} />
            )}
          </div>
          {/* Drag handle */}
          <div
            onMouseDown={handleDragStart}
            style={{
              width: 4,
              cursor: 'col-resize',
              background: isDragging ? C.blue : C.border,
              flexShrink: 0,
              transition: isDragging ? 'none' : 'background 0.15s',
            }}
          />
          {/* Trade panel with dynamic width */}
          <div style={{ width: panelWidth, flexShrink: 0, borderLeft: `1px solid ${C.border}`, overflow: 'auto' }}>
            <TradePanel />
          </div>
        </div>
      )}

      {/* ===== TRADE LIST (collapsible) ===== */}
      {showTradeList && dataLoaded && (
        <div style={styles.tradeListArea}>
          <TradeList />
        </div>
      )}

      {/* ===== PLAYBOOK MODAL ===== */}
      {showPlaybook && <PlaybookManager />}

      {/* ===== STRATEGY BUILDER MODAL ===== */}
      <StrategyBuilder />

      {/* ===== SETTINGS MODAL ===== */}
      <SettingsModal />

      {/* ===== AI ANALYZE PANEL ===== */}
      <AiPanel />
    </div>
  );
}

// ============================================================
// Styles
// ============================================================

const styles: Record<string, CSSProperties> = {
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    overflow: 'hidden',
    background: C.bg,
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },

  // ---- Toolbar ----
  toolbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 36,
    minHeight: 36,
    maxHeight: 36,
    padding: '0 8px',
    background: C.toolbar,
    borderBottom: `1px solid ${C.border}`,
    flexShrink: 0,
    gap: 4,
    fontSize: 11,
    color: C.text,
    overflow: 'hidden',
  },
  tbSection: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  tbDivider: {
    width: 1,
    height: 18,
    background: C.border,
    margin: '0 3px',
    flexShrink: 0,
  },
  tbBtn: {
    padding: '2px 6px',
    fontSize: 11,
    background: 'transparent',
    border: 'none',
    borderRadius: 3,
    color: C.text,
    cursor: 'pointer',
    whiteSpace: 'nowrap' as const,
    lineHeight: '18px',
  },
  tbMuted: {
    fontSize: 11,
    color: C.muted,
    whiteSpace: 'nowrap' as const,
  },
  dateInput: {
    background: C.inputBg,
    border: `1px solid ${C.border}`,
    borderRadius: 3,
    color: C.text,
    padding: '1px 4px',
    fontSize: 11,
    height: 22,
    colorScheme: 'dark',
    cursor: 'pointer',
    outline: 'none',
  },
  speedGroup: {
    display: 'flex',
    borderRadius: 3,
    overflow: 'hidden',
    border: `1px solid ${C.border}`,
  },
  speedBtn: {
    padding: '1px 7px',
    border: 'none',
    fontSize: 11,
    cursor: 'pointer',
    lineHeight: '18px',
  },
  // Split view: each side is a column; a stacked side holds two cells sharing its height.
  splitColumn: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  splitCell: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
  },
  intervalSlider: {
    width: 60,
    height: 12,
    accentColor: C.blue,
    cursor: 'pointer',
  },
  ctxSelect: {
    background: C.inputBg,
    border: `1px solid ${C.border}`,
    borderRadius: 3,
    color: C.text,
    fontSize: 11,
    padding: '1px 2px',
    height: 22,
    cursor: 'pointer',
    outline: 'none',
    colorScheme: 'dark',
  },
  progressTrack: {
    width: 48,
    height: 4,
    background: C.inputBg,
    borderRadius: 2,
    overflow: 'hidden',
    flexShrink: 0,
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
    transition: 'width 0.15s ease-out',
  },

  // ---- Shortcuts ----
  shortcutsPanel: {
    position: 'absolute' as const,
    top: 40,
    right: 12,
    zIndex: 100,
    background: C.toolbar,
    border: `1px solid ${C.border}`,
    borderRadius: 6,
    padding: '10px 14px',
    width: 260,
    boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
  },
  shortcutsTitle: {
    fontSize: 12,
    fontWeight: 600,
    marginBottom: 6,
    color: C.text,
  },
  shortcutRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '2px 0',
    fontSize: 11,
  },
  shortcutKeys: {
    display: 'flex',
    gap: 3,
  },
  kbd: {
    background: C.bg,
    border: `1px solid ${C.border}`,
    borderRadius: 3,
    padding: '0px 5px',
    fontSize: 10,
    fontFamily: 'monospace',
    color: C.text,
  },

  // ---- Main content ----
  centerWrap: {
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  mainRow: {
    display: 'flex',
    flex: 1,
    overflow: 'hidden',
  },
  tradeListArea: {
    borderTop: `1px solid ${C.border}`,
    maxHeight: 220,
    overflow: 'auto',
    flexShrink: 0,
  },
};

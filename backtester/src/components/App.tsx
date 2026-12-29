import { useEffect, useRef, useState, useCallback } from 'react';
import type { CSSProperties } from 'react';
import ChartContainer from './Chart/ChartContainer';
import SplitPair from './Chart/SplitPair';
import TradePanel from './Trade/TradePanel';
import TradeList from './Trade/TradeList';
import NotePopup from './Trade/NotePopup';
import BacktestList from './Backtest/BacktestList';
import PlaybookManager from './Playbook/PlaybookManager';
import StrategyBuilder from './Strategy/StrategyBuilder';
import SettingsModal from './Settings/SettingsModal';
import DrawingToolbar from './Controls/DrawingToolbar';
import ServerNotice from './ServerNotice';
import PhoneLayout from './Phone/PhoneLayout';
import { usePhoneLayout } from '../utils/screen';
import { STEP_OPTIONS } from '../utils/steps';
import TagManager from './Tags/TagManager';
import { useTags } from '../utils/tagStore';
import { watchTagging } from '../utils/tagging';
import { useStore } from '../store/useStore';
import { sharesFor } from '../utils/chartSizes';
import { justClosed, openTrades } from '../utils/openTrades';
import { watchServer } from '../utils/serverStore';
import { loadPreference } from '../utils/preferences';
import { TIMEZONE_OPTIONS, formatInZone, formatUtcOffset } from '../utils/timezone';

// ============================================================
// Constants
// ============================================================

const SHORTCUT_HELP = [
  { keys: ['→', 'Space'], action: 'Reveal next candle' },
  { keys: ['←'], action: 'Go back one step' },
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
  const phone = usePhoneLayout();
  // The history to load depends on the charts shown, and the phone layout shows one.
  const wasPhone = useRef(phone);
  useEffect(() => {
    if (wasPhone.current === phone) return;
    wasPhone.current = phone;
    useStore.getState().syncContextWindow();
  }, [phone]);

  // ---- Resizable trade panel ----
  const [panelWidth, setPanelWidth] = useState(340);
  const [isDragging, setIsDragging] = useState(false);
  const isDraggingRef = useRef(false);

  // ---- Time to skip to, as typed. Kept until the user asks for the skip. ----
  const [skipTime, setSkipTime] = useState('');

  // ---- Trade close notification ----
  const [notification, setNotification] = useState<{
    message: string;
    type: 'win' | 'loss' | 'info';
    visible: boolean;
  } | null>(null);
  const prevOpenRef = useRef<ReturnType<typeof useStore.getState>['trades']>([]);
  const notificationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const backtest = useStore((s) => s.backtest);
  const stopBacktest = useStore((s) => s.stopBacktest);
  const goToDate = useStore((s) => s.goToDate);
  const revealNext = useStore((s) => s.revealNext);
  const goBack = useStore((s) => s.goBack);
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
  // The replay time in the chart's zone, with the zone's offset at that time.
  const replayClock = useStore((s) => s.backtest.isActive ? formatInZone(s.replayTime, s.displayTimezoneZone) : null);
  const utcOffset = useStore((s) => s.backtest.isActive ? formatUtcOffset(s.replayTime, s.displayTimezoneZone) : null);
  const replayNotice = useStore((s) => s.replayNotice);
  const askingForNote = useStore((s) => s.backtest.isActive && s.notePrompts.length > 0);
  const setDisplayTimezone = useStore((s) => s.setDisplayTimezone);
  const prevDay = useStore((s) => s.prevDay);
  const nextDay = useStore((s) => s.nextDay);
  const cancelPlacement = useStore((s) => s.cancelPlacement);
  const startPlacement = useStore((s) => s.startPlacement);
  const showPlaybook = useStore((s) => s.showPlaybook);
  const setShowPlaybook = useStore((s) => s.setShowPlaybook);
  const showTradeList = useStore((s) => s.showTradeList);
  const setShowTradeList = useStore((s) => s.setShowTradeList);
  const showStrategyBuilder = useStore((s) => s.showStrategyBuilder);
  const setShowStrategyBuilder = useStore((s) => s.setShowStrategyBuilder);
  const setShowSettings = useStore((s) => s.setShowSettings);
  const showTradePanel = useStore((s) => s.showTradePanel);
  const setShowTradePanel = useStore((s) => s.setShowTradePanel);
  const trades = useStore((s) => s.trades);
  const splitView = useStore((s) => s.splitView);
  const setChartShare = useStore((s) => s.setChartShare);
  const shares = sharesFor(splitView);
  const mainTimeframe = useStore((s) => s.mainTimeframe);

  // Stable ref for interval callback
  const revealNextRef = useRef(revealNext);
  revealNextRef.current = revealNext;

  // Load playbooks + manifest on mount
  useEffect(() => {
    useStore.getState().syncPlaybooksFromServer().catch(() => {});
    useStore.getState().loadTimePresets();
    // Load saved timezone preference (guard against the old { name, offsetHours } shape from
    // before zones became DST-aware — there's no reliable way to map a bare hour offset back to
    // a specific IANA zone, so an old record is just skipped and the default applies).
    loadPreference<{ name: string; ianaZone: string }>('displayTimezone').then(tz => {
      if (tz?.ianaZone) useStore.getState().setDisplayTimezone(tz.name, tz.ianaZone);
    });
    useStore.getState().loadManifest();
  }, []);

  // Bring everything in step when the server comes back after being away.
  useEffect(() => watchServer(() => {
    useStore.getState().syncFromServer().catch(() => {});
  }), []);

  // Tags the server makes from notes show up without a reload.
  useEffect(() => watchTagging(), []);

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
      // Replay must not move on while a note is asked for.
      if (useStore.getState().notePrompts.length) return;

      if (e.key === 'Escape') {
        // The help over the charts is closed first, and a draft under it is kept.
        if (showShortcuts) setShowShortcuts(false);
        else cancelPlacement();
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

      if (e.key === 'ArrowLeft' && !e.shiftKey && backtest.isActive) {
        e.preventDefault();
        goBack();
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
      goBack,
      prevDay,
      nextDay,
      setAutoPlay,
      cancelPlacement,
      startPlacement,
      showShortcuts,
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
      const clamped = Math.min(600, Math.max(300, newWidth));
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
    const before = prevOpenRef.current;
    prevOpenRef.current = openTrades(trades);

    // One skip can both fill a waiting order and close it, and one minute can close several trades.
    const closed = justClosed(before, trades);
    if (!closed.length) return;
    const signed = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
    const reasons: Record<string, string> = {
      stop_loss: 'Stop Loss Hit', take_profit: 'Take Profit Hit', manual: 'Manual Close', timeout: 'Timeout',
    };
    const results = closed.map(t =>
      `${signed(t.pnl ?? 0)} pts (${signed(t.rMultiple ?? 0)}R) - ${reasons[t.closeReason ?? ''] ?? 'Closed'}`);
    const message = closed.length === 1
      ? `TRADE CLOSED: ${results[0]}`
      : [`${closed.length} TRADES CLOSED:`, ...closed.map((t, i) => `${t.direction.toUpperCase()} ${results[i]}`)].join('\n');
    const isWin = closed.reduce((sum, t) => sum + (t.pnl ?? 0), 0) >= 0;

    // Clear any existing timer
    if (notificationTimerRef.current) {
      clearTimeout(notificationTimerRef.current);
    }

    setNotification({ message, type: isWin ? 'win' : 'loss', visible: true });

    notificationTimerRef.current = setTimeout(() => {
      setNotification(null);
      notificationTimerRef.current = null;
    }, 3000);
  }, [trades]);

  // ---- Why replay did not move ----
  useEffect(() => {
    if (!replayNotice) return;
    if (notificationTimerRef.current) clearTimeout(notificationTimerRef.current);
    setNotification({ message: replayNotice.text, type: 'info', visible: true });
    notificationTimerRef.current = setTimeout(() => {
      setNotification(null);
      notificationTimerRef.current = null;
    }, 4000);
  }, [replayNotice]);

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

  // The time box, or the last time used while the box is empty.
  const skipLabel = skipTime || (lastRevealTime
    ? `${String(lastRevealTime.hours).padStart(2, '0')}:${String(lastRevealTime.minutes).padStart(2, '0')}`
    : '');
  const skipWith = (skip: (hours: number, minutes: number) => void) => {
    if (!skipLabel) return;
    const [h, m] = skipLabel.split(':').map(Number);
    skip(h, m);
  };

  // ---- Handlers ----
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

  const notice = notification?.visible && (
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
                  // One line for each of several closes, and wrapped where the chart is narrower.
                  whiteSpace: 'pre-line',
                  width: 'max-content',
                  maxWidth: 'calc(100% - 16px)',
                  boxSizing: 'border-box',
                  textAlign: 'center',
                  pointerEvents: 'none',
                  animation: 'fadeIn 0.2s ease-out',
                }}
              >
                {notification.message}
              </div>
            );

  const toolbar = (
      <div style={styles.toolbar}>
        {/* -- Left section: start/stop, day nav -- */}
        <div style={styles.tbSection}>
          {isActive && (
            <button
              onClick={stopBacktest}
              style={{ ...styles.tbBtn, background: C.border, fontWeight: 700, padding: '2px 8px' }}
              title="Close this backtest and go back to the list. Your place is saved"
            >
              Close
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
        </div>

        {/* -- Center section: candle controls -- */}
        {isActive && (
          <div style={styles.tbSection}>
            <div style={styles.tbDivider} />
            <button
              onClick={goBack}
              style={{ ...styles.tbBtn, padding: '2px 8px' }}
              title="Back to the previous candle close of the step size (Left)"
            >
              ◀ Back
            </button>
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
                onClick={() => { setSkipTime(''); revealToTime(p.hours, p.minutes); }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (confirm(`Remove preset "${p.label}"?`)) removeTimePreset(p.label);
                }}
                style={{ ...styles.tbBtn, background: C.border, padding: '2px 6px' }}
                title={`Skip to ${p.label} (right-click to remove)`}
              >
                {p.label}
              </button>
            ))}

            {/* Skip to custom time */}
            <input
              type="time"
              value={skipTime}
              onChange={(e) => setSkipTime(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') skipWith(revealToTime); }}
              style={{ ...styles.dateInput, width: 96 }}
              title="Time to skip to. Enter skips to it today"
            />
            <button
              onClick={() => skipWith(revealToTime)}
              disabled={!skipLabel}
              style={{
                ...styles.tbBtn,
                background: C.border,
                padding: '2px 6px',
                opacity: skipLabel ? 1 : 0.4,
                cursor: skipLabel ? 'pointer' : 'not-allowed',
              }}
              title={skipLabel ? `Skip to ${skipLabel} today` : 'Pick a time first'}
            >
              Today
            </button>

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
              onClick={() => skipWith(goToNextDayAtTime)}
              disabled={!canGoNext || !skipLabel}
              style={{
                ...styles.tbBtn,
                background: C.border,
                padding: '2px 8px',
                opacity: (!canGoNext || !skipLabel) ? 0.4 : 1,
                cursor: (!canGoNext || !skipLabel) ? 'not-allowed' : 'pointer',
              }}
              title={skipLabel
                ? `Skip to ${skipLabel} on the next day, Monday to Friday`
                : 'Pick a time first (a preset or the time box), then jump to that same time on the next day'}
            >
              {skipLabel ? `⏭ Day @ ${skipLabel}` : '⏭ Day @ time'}
            </button>

            <div style={styles.tbDivider} />

            {/* Step selector — how far each Next / auto-play tick reveals */}
            <div style={styles.speedGroup}>
              {STEP_OPTIONS.map(({ minutes, label }) => (
                <button
                  key={minutes}
                  onClick={() => setSkipInterval(minutes)}
                  title={`Next reveals up to the close of the next ${label} candle. Back goes to the close before`}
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
              disabled={allRevealed && !canGoNext}
              style={{
                ...styles.tbBtn,
                background: isAutoPlaying ? C.red : 'transparent',
                color: isAutoPlaying ? '#fff' : C.text,
                border: isAutoPlaying ? 'none' : `1px solid ${C.border}`,
                opacity: (allRevealed && !canGoNext) ? 0.4 : 1,
                cursor: (allRevealed && !canGoNext) ? 'not-allowed' : 'pointer',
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
          {replayClock && (
            <span style={{ ...styles.tbMuted, fontVariantNumeric: 'tabular-nums' }} title="Replay time">{replayClock}</span>
          )}
          {utcOffset && (
            <span style={styles.tbMuted} title="UTC offset at the replay time">{utcOffset}</span>
          )}

          <div style={styles.tbDivider} />

          {/* Toggle buttons */}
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
            onClick={() => useTags.getState().setManagerOpen(true)}
            style={{ ...styles.tbBtn, color: C.muted }}
            title="Entry and exit tags"
          >
            Tags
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
          {/* A phone has "Trade details" in its menu. */}
          {isActive && !phone && (
            <button
              onClick={() => setShowTradePanel(!showTradePanel)}
              aria-pressed={showTradePanel}
              style={{
                ...styles.tbBtn,
                color: showTradePanel ? C.blue : C.muted,
                borderBottom: showTradePanel ? `2px solid ${C.blue}` : '2px solid transparent',
                borderRadius: 0,
              }}
            >
              Trade panel
            </button>
          )}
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
  );

  return (
    <>
    {/* The pop-up is beside the page, which is inert meanwhile so that the keyboard cannot reach it. */}
    {isActive && <NotePopup />}
    <div className={phone ? 'app-phone' : undefined} style={styles.root} inert={askingForNote}>
      <ServerNotice />
      <TagManager />
      {phone && isActive ? (
        <PhoneLayout notice={notice} toolbars={<>{toolbar}<DrawingToolbar /></>} />
      ) : (
        <>
          {toolbar}
          {!(phone && !isActive) && <DrawingToolbar />}
        </>
      )}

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
      {!isActive && <BacktestList />}

      {isActive && !phone && (
        <div style={styles.mainRow}>
          {/* Charts area */}
          <div style={{ flex: 1, display: 'flex', overflow: 'hidden', position: 'relative' }}>
            {/* Trade close notification */}
            {notice}
            {splitView.enabled ? (
              // The left column and the right, each of which holds two stacked charts when it is the stacked side.
              // The trade chart is on the right, at the top of it when that side is stacked.
              <SplitPair
                direction="row" share={shares.columns} onShare={(share) => setChartShare('columns', share)}
                first={
                  <SplitPair
                    direction="column" share={shares.rows} onShare={(share) => setChartShare('rows', share)}
                    first={<ChartContainer timeframe={splitView.leftTimeframe} chartId="left" showTradeOverlay={false} />}
                    second={splitView.panes === 3 && splitView.stackedSide === 'left' && (
                      <ChartContainer timeframe={splitView.stackedTimeframe} chartId="left-bottom" showTradeOverlay={false} />
                    )}
                  />
                }
                second={
                  <SplitPair
                    direction="column" share={shares.rows} onShare={(share) => setChartShare('rows', share)}
                    first={<ChartContainer timeframe={splitView.rightTimeframe} chartId="right" showTradeOverlay={true} />}
                    second={splitView.panes === 3 && splitView.stackedSide === 'right' && (
                      <ChartContainer timeframe={splitView.stackedTimeframe} chartId="right-bottom" showTradeOverlay={false} />
                    )}
                  />
                }
              />
            ) : (
              <ChartContainer chartId="main" timeframe={mainTimeframe} showTradeOverlay={true} />
            )}
          </div>
          {showTradePanel && (
            <>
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
              <div style={{ width: panelWidth, maxWidth: '50%', flexShrink: 0, borderLeft: `1px solid ${C.border}`, overflow: 'auto' }}>
                <TradePanel />
              </div>
            </>
          )}
        </div>
      )}

      {/* ===== TRADE LIST (collapsible) ===== */}
      {showTradeList && (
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
    </div>
    </>
  );
}

// ============================================================
// Styles
// ============================================================

const styles: Record<string, CSSProperties> = {
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100dvh',
    overflow: 'hidden',
    background: C.bg,
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },

  // ---- Toolbar ----
  toolbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    minHeight: 36,
    padding: '4px 8px',
    background: C.toolbar,
    borderBottom: `1px solid ${C.border}`,
    flexShrink: 0,
    gap: 4,
    fontSize: 11,
    color: C.text,
  },
  tbSection: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 4,
    minWidth: 0,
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
    // At the bottom, so that it never covers the "?" button on a top bar of several lines.
    bottom: 12,
    right: 12,
    zIndex: 950,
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

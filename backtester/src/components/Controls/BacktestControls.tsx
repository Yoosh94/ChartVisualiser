import React, { useCallback, useEffect } from 'react';
import type { CSSProperties } from 'react';
import { useStore } from '../../store/useStore';
import { TIMEFRAME_SECONDS } from '../../utils/aggregation';

// ============================================================
// Theme constants
// ============================================================

const colors = {
  bg: '#1a1a1a',
  text: '#e0e0e0',
  muted: '#a0a0a0',
  border: '#2a2a2a',
  inputBg: '#0f0f0f',
  green: '#4ade80',
  red: '#f87171',
  blue: '#4a9eff',
} as const;

// ============================================================
// Shared inline styles
// ============================================================

const baseButton: CSSProperties = {
  padding: '8px 16px',
  border: 'none',
  borderRadius: 4,
  cursor: 'pointer',
  fontWeight: 600,
  fontSize: 14,
  transition: 'opacity 0.15s',
};


// ============================================================
// Skip-interval options (minutes). Only those SMALLER than the current timeframe are offered.
// ============================================================

const SKIP_OPTIONS = [1, 2, 3, 5, 10, 15] as const;

// ============================================================
// Main component
// ============================================================

function BacktestControls() {
  const {
    backtest,
    revealNext,
    revealAll,
    setAutoPlay,
    setAutoPlayInterval,
    previousDayCount,
    setShowSettings,
    mainTimeframe,
    skipInterval,
    setSkipInterval,
  } = useStore();

  const {
    isActive,
    revealedCount,
    totalCandlesForDay,
    isAutoPlaying,
    autoPlayInterval,
    currentDateIndex,
    availableDates,
  } = backtest;

  const tfMinutes = TIMEFRAME_SECONDS[mainTimeframe] / 60;
  const skipChoices = SKIP_OPTIONS.filter((m) => m < tfMinutes);
  const hasNextDay = currentDateIndex >= 0 && currentDateIndex < availableDates.length - 1;

  // ---- Auto-play loop ----
  // Self-scheduling: wait for each revealNext() (which awaits its trade-processing) to FINISH
  // before scheduling the next tick. A plain setInterval fires blindly and, when a reveal runs
  // long (e.g. a close kicks off the off-screen screenshot render), stacks overlapping async
  // reveals — which can race and revert a hit take-profit. Awaiting serialises them.
  // At end of day revealNext() auto-advances to the next trading day (and stops autoplay itself
  // once there are no more days), so we don't gate on revealedCount.
  useEffect(() => {
    if (!(isAutoPlaying && isActive)) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (cancelled) return;
      await revealNext();
      if (!cancelled) timer = setTimeout(tick, autoPlayInterval);
    };
    timer = setTimeout(tick, autoPlayInterval);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isAutoPlaying, isActive, autoPlayInterval, revealNext]);

  // ---- Derived ----
  const allRevealed = revealedCount >= totalCandlesForDay;
  const progressPercent =
    totalCandlesForDay > 0
      ? Math.round((revealedCount / totalCandlesForDay) * 100)
      : 0;

  // ---- Handlers ----
  // Always call revealNext — at the end of a day it rolls over to the next trading day itself.
  const handleRevealNext = useCallback(() => {
    revealNext();
  }, [revealNext]);

  const handleRevealAll = useCallback(() => {
    revealAll();
  }, [revealAll]);

  const handleToggleAutoPlay = useCallback(() => {
    setAutoPlay(!isAutoPlaying);
  }, [isAutoPlaying, setAutoPlay]);

  const handleSkipChange = useCallback(
    (val: 'auto' | number) => {
      setSkipInterval(val);
    },
    [setSkipInterval]
  );

  const handleIntervalChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setAutoPlayInterval(Number(e.target.value));
    },
    [setAutoPlayInterval]
  );


  // ---- Disabled state ----
  if (!isActive) {
    return (
      <div
        style={{
          background: colors.bg,
          border: `1px solid ${colors.border}`,
          borderRadius: 6,
          padding: 16,
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        }}
      >
        <div
          style={{
            fontSize: 15,
            fontWeight: 700,
            color: colors.text,
            marginBottom: 8,
          }}
        >
          Candle Controls
        </div>
        <div
          style={{
            fontSize: 13,
            color: colors.muted,
            textAlign: 'center',
            padding: '12px 0',
          }}
        >
          Start a backtest to reveal candles.
        </div>
      </div>
    );
  }

  // ============================================================
  // Render
  // ============================================================
  return (
    <div
      style={{
        background: colors.bg,
        border: `1px solid ${colors.border}`,
        borderRadius: 6,
        padding: 16,
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 12,
        }}
      >
        <span
          style={{
            fontSize: 15,
            fontWeight: 700,
            color: colors.text,
          }}
        >
          Candle Controls
        </span>
        <span
          style={{
            fontSize: 13,
            color: colors.muted,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {revealedCount} / {totalCandlesForDay} candles
        </span>
      </div>

      {/* Progress bar */}
      <div
        style={{
          width: '100%',
          height: 6,
          background: colors.inputBg,
          borderRadius: 3,
          overflow: 'hidden',
          marginBottom: 14,
        }}
      >
        <div
          style={{
            width: `${progressPercent}%`,
            height: '100%',
            background: allRevealed ? colors.green : colors.blue,
            borderRadius: 3,
            transition: 'width 0.15s ease-out',
          }}
        />
      </div>

      {/* Primary action buttons */}
      <div
        style={{
          display: 'flex',
          gap: 8,
          marginBottom: 14,
        }}
      >
        {/* Next Candle — at day end this becomes "Next Day →" (revealNext rolls over) */}
        <button
          onClick={handleRevealNext}
          disabled={allRevealed && !hasNextDay}
          style={{
            ...baseButton,
            flex: 2,
            background: allRevealed && !hasNextDay ? colors.border : colors.blue,
            color: allRevealed && !hasNextDay ? colors.muted : '#fff',
            cursor: allRevealed && !hasNextDay ? 'not-allowed' : 'pointer',
            opacity: allRevealed && !hasNextDay ? 0.5 : 1,
            fontSize: 15,
            padding: '10px 16px',
          }}
        >
          {allRevealed ? 'Next Day →' : 'Next Candle'}
        </button>

        {/* Reveal All */}
        <button
          onClick={handleRevealAll}
          disabled={allRevealed}
          style={{
            ...baseButton,
            flex: 1,
            background: colors.border,
            color: allRevealed ? colors.muted : colors.text,
            cursor: allRevealed ? 'not-allowed' : 'pointer',
            opacity: allRevealed ? 0.5 : 1,
          }}
        >
          Reveal All
        </button>
      </div>

      {/* Auto-play toggle */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          marginBottom: 14,
        }}
      >
        <button
          onClick={handleToggleAutoPlay}
          disabled={allRevealed}
          style={{
            ...baseButton,
            background: isAutoPlaying ? colors.red : colors.green,
            color: isAutoPlaying ? '#fff' : '#000',
            cursor: allRevealed ? 'not-allowed' : 'pointer',
            opacity: allRevealed ? 0.5 : 1,
            fontSize: 13,
            padding: '6px 14px',
          }}
        >
          {isAutoPlaying ? 'Stop' : 'Auto-play'}
        </button>

        {/* Auto-play speed slider */}
        <div style={{ flex: 1 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginBottom: 2,
            }}
          >
            <span style={{ fontSize: 11, color: colors.muted }}>Interval</span>
            <span
              style={{
                fontSize: 11,
                color: colors.text,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {autoPlayInterval}ms
            </span>
          </div>
          <input
            type="range"
            min={100}
            max={2000}
            step={50}
            value={autoPlayInterval}
            onChange={handleIntervalChange}
            style={{
              width: '100%',
              accentColor: colors.blue,
              cursor: 'pointer',
            }}
          />
        </div>
      </div>

      {/* Divider */}
      <hr
        style={{
          border: 'none',
          borderTop: `1px solid ${colors.border}`,
          margin: '12px 0',
        }}
      />

      {/* Skip interval (how far each "Next" advances) */}
      <div style={{ marginBottom: 14 }}>
        <div
          style={{
            fontSize: 12,
            color: colors.muted,
            marginBottom: 6,
            display: 'flex',
            justifyContent: 'space-between',
          }}
        >
          <span>Skip interval</span>
          <span style={{ color: colors.text }}>
            {skipInterval === 'auto' ? `Auto → next ${mainTimeframe} close` : `+${skipInterval}m`}
          </span>
        </div>
        <div
          style={{
            display: 'flex',
            gap: 0,
            borderRadius: 4,
            overflow: 'hidden',
            border: `1px solid ${colors.border}`,
          }}
        >
          {(['auto', ...skipChoices] as ('auto' | number)[]).map((opt, idx, arr) => {
            const selected = skipInterval === opt;
            return (
              <button
                key={String(opt)}
                onClick={() => handleSkipChange(opt)}
                title={opt === 'auto' ? `Advance to the close of the next ${mainTimeframe} candle` : `Advance ${opt} minute${opt === 1 ? '' : 's'}`}
                style={{
                  flex: 1,
                  padding: '6px 0',
                  border: 'none',
                  background: selected ? colors.blue : colors.inputBg,
                  color: selected ? '#fff' : colors.text,
                  cursor: 'pointer',
                  fontWeight: selected ? 700 : 400,
                  fontSize: 12,
                  transition: 'background 0.1s',
                  borderRight: idx !== arr.length - 1 ? `1px solid ${colors.border}` : 'none',
                }}
              >
                {opt === 'auto' ? 'Auto' : `${opt}m`}
              </button>
            );
          })}
        </div>
      </div>

      {/* Context window — configured per-timeframe in Settings; here we just show the current
          loaded span and a shortcut to the config. */}
      <div style={{ marginBottom: 14 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 6,
          }}
        >
          <span style={{ fontSize: 12, color: colors.muted }}>Context window</span>
          <span
            style={{
              fontSize: 12,
              color: colors.text,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {previousDayCount} {previousDayCount === 1 ? 'day' : 'days'} loaded
          </span>
        </div>
        <button
          onClick={() => setShowSettings(true)}
          style={{
            ...baseButton,
            width: '100%',
            background: colors.inputBg,
            color: colors.text,
            border: `1px solid ${colors.border}`,
            fontSize: 12,
            padding: '7px 12px',
          }}
          title="Choose how many days of history each timeframe loads and shows"
        >
          ⚙ Days per timeframe…
        </button>
      </div>

      {/* Keyboard shortcut hints */}
      <div
        style={{
          textAlign: 'center',
          fontSize: 11,
          color: colors.muted,
          letterSpacing: 0.3,
          padding: '4px 0 0',
          borderTop: `1px solid ${colors.border}`,
          paddingTop: 10,
        }}
      >
        Space = Next | Shift+Space = Auto-play
      </div>
    </div>
  );
}

export default BacktestControls;

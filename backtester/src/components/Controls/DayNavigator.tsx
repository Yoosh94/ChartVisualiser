import React, { useCallback, useMemo } from 'react';
import type { CSSProperties } from 'react';
import { useStore } from '../../store/useStore';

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

const baseInput: CSSProperties = {
  background: colors.inputBg,
  border: `1px solid ${colors.border}`,
  borderRadius: 4,
  color: colors.text,
  padding: '6px 8px',
  fontSize: 13,
  boxSizing: 'border-box',
  outline: 'none',
};

// ============================================================
// Main component
// ============================================================

function DayNavigator() {
  const {
    backtest,
    dataLoaded,
    startBacktest,
    stopBacktest,
    goToDate,
    nextDay,
    prevDay,
  } = useStore();

  const { isActive, currentDate, availableDates, currentDateIndex } = backtest;

  // ---- Derived ----
  const dayLabel = useMemo(() => {
    if (!isActive || currentDateIndex < 0) return '';
    return `Day ${currentDateIndex + 1} of ${availableDates.length}`;
  }, [isActive, currentDateIndex, availableDates.length]);

  const canGoPrev = isActive && currentDateIndex > 0;
  const canGoNext = isActive && currentDateIndex < availableDates.length - 1;

  // ---- Date picker value (YYYY-MM-DD format for input[type=date]) ----
  const dateInputValue = currentDate || '';

  // ---- Min/max for date input ----
  const minDate = availableDates.length > 0 ? availableDates[0] : undefined;
  const maxDate =
    availableDates.length > 0
      ? availableDates[availableDates.length - 1]
      : undefined;

  // ---- Handlers ----
  const handleDateChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const date = e.target.value;
      if (!date) return;

      // Find the closest available date
      if (availableDates.includes(date)) {
        goToDate(date);
      } else {
        // Jump to the nearest available date
        const sorted = [...availableDates].sort(
          (a, b) =>
            Math.abs(new Date(a).getTime() - new Date(date).getTime()) -
            Math.abs(new Date(b).getTime() - new Date(date).getTime())
        );
        if (sorted.length > 0) {
          goToDate(sorted[0]);
        }
      }
    },
    [availableDates, goToDate]
  );

  const handleToggleBacktest = useCallback(() => {
    if (isActive) {
      stopBacktest();
    } else {
      startBacktest();
    }
  }, [isActive, startBacktest, stopBacktest]);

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
      {/* Header row */}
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
          Day Navigator
        </span>
        {isActive && (
          <span
            style={{
              fontSize: 12,
              color: colors.muted,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {dayLabel}
          </span>
        )}
      </div>

      {/* Start/Stop button */}
      <button
        onClick={handleToggleBacktest}
        disabled={!dataLoaded}
        style={{
          ...baseButton,
          width: '100%',
          marginBottom: 14,
          background: !dataLoaded
            ? colors.border
            : isActive
              ? colors.red
              : colors.green,
          color: !dataLoaded ? colors.muted : isActive ? '#fff' : '#000',
          cursor: !dataLoaded ? 'not-allowed' : 'pointer',
          opacity: !dataLoaded ? 0.5 : 1,
          fontSize: 15,
        }}
      >
        {isActive ? 'Stop Backtest' : 'Start Backtest'}
      </button>

      {/* Current date display */}
      {isActive && currentDate && (
        <div
          style={{
            textAlign: 'center',
            marginBottom: 14,
            padding: '10px 0',
            background: colors.inputBg,
            borderRadius: 4,
            border: `1px solid ${colors.border}`,
          }}
        >
          <div
            style={{
              fontSize: 11,
              color: colors.muted,
              textTransform: 'uppercase',
              letterSpacing: 0.5,
              marginBottom: 4,
            }}
          >
            Current Date
          </div>
          <div
            style={{
              fontSize: 20,
              fontWeight: 700,
              color: colors.text,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {currentDate}
          </div>
        </div>
      )}

      {/* Navigation row: Prev / Date Picker / Next */}
      {isActive && (
        <>
          <div
            style={{
              display: 'flex',
              gap: 8,
              alignItems: 'center',
              marginBottom: 10,
            }}
          >
            {/* Previous Day */}
            <button
              onClick={prevDay}
              disabled={!canGoPrev}
              style={{
                ...baseButton,
                padding: '8px 12px',
                background: colors.border,
                color: canGoPrev ? colors.text : colors.muted,
                cursor: canGoPrev ? 'pointer' : 'not-allowed',
                opacity: canGoPrev ? 1 : 0.4,
                fontSize: 16,
                flexShrink: 0,
              }}
              title="Previous Day"
            >
              &#9664;
            </button>

            {/* Date picker */}
            <input
              type="date"
              value={dateInputValue}
              min={minDate}
              max={maxDate}
              onChange={handleDateChange}
              style={{
                ...baseInput,
                flex: 1,
                textAlign: 'center',
                colorScheme: 'dark',
              }}
            />

            {/* Next Day */}
            <button
              onClick={nextDay}
              disabled={!canGoNext}
              style={{
                ...baseButton,
                padding: '8px 12px',
                background: colors.border,
                color: canGoNext ? colors.text : colors.muted,
                cursor: canGoNext ? 'pointer' : 'not-allowed',
                opacity: canGoNext ? 1 : 0.4,
                fontSize: 16,
                flexShrink: 0,
              }}
              title="Next Day"
            >
              &#9654;
            </button>
          </div>

          {/* Keyboard shortcut hints */}
          <div
            style={{
              textAlign: 'center',
              fontSize: 11,
              color: colors.muted,
              letterSpacing: 0.3,
            }}
          >
            &#8592; Prev Day | &#8594; Next Day
          </div>
        </>
      )}

      {/* Not active hint */}
      {!isActive && dataLoaded && (
        <div
          style={{
            textAlign: 'center',
            fontSize: 13,
            color: colors.muted,
            padding: '8px 0',
          }}
        >
          Press Start Backtest to begin navigating days.
        </div>
      )}

      {!dataLoaded && (
        <div
          style={{
            textAlign: 'center',
            fontSize: 13,
            color: colors.muted,
            padding: '8px 0',
          }}
        >
          Import data first to enable backtesting.
        </div>
      )}
    </div>
  );
}

export default DayNavigator;

import { useState, useEffect } from 'react';
import type { CSSProperties } from 'react';
import { useStore } from '../../store/useStore';
import type { Timeframe } from '../../types';
import { TIMEFRAMES } from '../../utils/aggregation';
import { barsForDays, MAX_CONTEXT_DAYS, DEFAULT_CONTEXT_DAYS, splitViewTimeframes } from '../../utils/contextWindow';

// ============================================================
// Theme (matches the Strategy Builder modal)
// ============================================================

const C = {
  bg: '#1a1a2e',
  panel: '#0f0f0f',
  text: '#e0e0e0',
  muted: '#a0a0a0',
  border: '#2a2a3e',
  blue: '#4a9eff',
} as const;

const overlay: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 9999,
  background: 'rgba(0,0,0,0.7)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const modal: CSSProperties = {
  background: C.bg,
  color: C.text,
  borderRadius: 8,
  width: '92vw',
  maxWidth: 560,
  maxHeight: '85vh',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
};

export default function SettingsModal() {
  const showSettings = useStore((s) => s.showSettings);
  const setShowSettings = useStore((s) => s.setShowSettings);
  const contextDaysByTimeframe = useStore((s) => s.contextDaysByTimeframe);
  const setContextDaysForTimeframe = useStore((s) => s.setContextDaysForTimeframe);
  const resetContextDays = useStore((s) => s.resetContextDays);
  const mainTimeframe = useStore((s) => s.mainTimeframe);
  const splitView = useStore((s) => s.splitView);
  const autoScreenshotOnClose = useStore((s) => s.autoScreenshotOnClose);
  const setAutoScreenshotOnClose = useStore((s) => s.setAutoScreenshotOnClose);

  // Local drafts so typing doesn't re-slice the context on every keystroke — commit on blur/Enter.
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!showSettings) return;
    const d: Record<string, string> = {};
    for (const tf of TIMEFRAMES) d[tf] = String(contextDaysByTimeframe[tf] ?? DEFAULT_CONTEXT_DAYS[tf]);
    setDrafts(d);
  }, [showSettings, contextDaysByTimeframe]);

  if (!showSettings) return null;

  const commit = (tf: Timeframe) => {
    const n = parseInt(drafts[tf], 10);
    if (isFinite(n)) setContextDaysForTimeframe(tf, n);
    // Restore a valid value if the field was left blank / invalid.
    else setDrafts((d) => ({ ...d, [tf]: String(contextDaysByTimeframe[tf] ?? DEFAULT_CONTEXT_DAYS[tf]) }));
  };

  // Timeframes currently on screen — highlighted so it's clear which ones matter right now.
  const activeTfs: Timeframe[] = splitView.enabled ? splitViewTimeframes(splitView) : [mainTimeframe];

  return (
    <div style={overlay} onClick={() => setShowSettings(false)}>
      <div style={modal} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '14px 18px',
            borderBottom: `1px solid ${C.border}`,
          }}
        >
          <span style={{ fontSize: 16, fontWeight: 700 }}>Settings</span>
          <button
            onClick={() => setShowSettings(false)}
            style={{ background: 'transparent', border: 'none', color: C.muted, fontSize: 22, cursor: 'pointer', lineHeight: 1 }}
            title="Close"
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '16px 18px', overflowY: 'auto' }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
            Context window — days of history per timeframe
          </div>
          <div style={{ fontSize: 12, color: C.muted, marginBottom: 14, lineHeight: 1.5 }}>
            How many trading days of history each timeframe loads. 1m to 1h charts open on the last two
            trading days, and you can scroll left for the rest. In split view, the
            larger of the two panes' timeframes decides how much data is loaded. Range 1–{MAX_CONTEXT_DAYS} days.
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {TIMEFRAMES.map((tf) => {
              const isActive = activeTfs.includes(tf);
              const daysNum = parseInt(drafts[tf] ?? '', 10);
              const approxBars = isFinite(daysNum) ? barsForDays(daysNum, tf) : 0;
              return (
                <div
                  key={tf}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '6px 10px',
                    borderRadius: 6,
                    background: isActive ? 'rgba(74,158,255,0.08)' : C.panel,
                    border: `1px solid ${isActive ? C.blue : C.border}`,
                  }}
                >
                  <span style={{ width: 42, fontWeight: 700, color: isActive ? C.blue : C.text }}>{tf}</span>
                  <input
                    type="number"
                    min={1}
                    max={MAX_CONTEXT_DAYS}
                    step={1}
                    value={drafts[tf] ?? ''}
                    onChange={(e) => setDrafts((d) => ({ ...d, [tf]: e.target.value }))}
                    onBlur={() => commit(tf)}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                    style={{
                      width: 72,
                      background: C.bg,
                      color: C.text,
                      border: `1px solid ${C.border}`,
                      borderRadius: 4,
                      padding: '5px 8px',
                      fontSize: 13,
                    }}
                  />
                  <span style={{ fontSize: 12, color: C.muted }}>days</span>
                  <span style={{ marginLeft: 'auto', fontSize: 11, color: C.muted, fontVariantNumeric: 'tabular-nums' }}>
                    ≈ {approxBars.toLocaleString()} candles
                  </span>
                </div>
              );
            })}
          </div>

          {/* Trade screenshots */}
          <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 18, paddingTop: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>Trade screenshots</div>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={autoScreenshotOnClose}
                onChange={(e) => setAutoScreenshotOnClose(e.target.checked)}
                style={{ marginTop: 2, accentColor: C.blue, width: 16, height: 16, cursor: 'pointer' }}
              />
              <span style={{ fontSize: 12, color: C.muted, lineHeight: 1.5 }}>
                Auto-capture <strong style={{ color: C.text }}>15m</strong>, <strong style={{ color: C.text }}>3m</strong> and{' '}
                <strong style={{ color: C.text }}>1m</strong> charts, from before the entry up to the exit, when a
                trade closes. View them per trade in the Trades panel.
              </span>
            </label>
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '12px 18px',
            borderTop: `1px solid ${C.border}`,
          }}
        >
          <button
            onClick={resetContextDays}
            style={{ background: 'transparent', border: `1px solid ${C.border}`, color: C.muted, borderRadius: 4, padding: '7px 14px', fontSize: 12, cursor: 'pointer' }}
            title="Restore the default day counts for every timeframe"
          >
            Reset to defaults
          </button>
          <button
            onClick={() => setShowSettings(false)}
            style={{ background: C.blue, border: 'none', color: '#fff', borderRadius: 4, padding: '7px 18px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

import React, { useState, useMemo, useEffect, useRef } from 'react';
import type { CSSProperties } from 'react';
import PlaybookSelect from '../Playbook/PlaybookSelect';
import { playbookNameOf, playbookOf } from '../../utils/playbookStore';
import { useStore } from '../../store/useStore';
import type { PlacementStep, Trade, TradeLeg, TradeMetadata, TagDefinition } from '../../types';
import { lastEnded } from '../../utils/replay';
import { tradeAsOf } from '../../utils/tradeAsOf';
import { formatInZone } from '../../utils/timezone';

// ============================================================
// Theme constants
// ============================================================

const colors = {
  bg: '#1a1a2e',
  text: '#e0e0e0',
  muted: '#a0a0a0',
  border: '#2a2a2a',
  inputBg: '#0f0f0f',
  green: '#4ade80',
  red: '#f87171',
  blue: '#4a9eff',
  orange: '#fb923c',
  pink: '#f472b6',
  purple: '#a78bfa',
} as const;

// ============================================================
// Helpers
// ============================================================

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0m';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0 || parts.length === 0) parts.push(`${minutes}m`);
  return parts.join(' ');
}

function fmtPrice(price: number | undefined): string {
  if (price == null) return '--';
  return price.toFixed(2);
}

// ============================================================
// Step metadata
// ============================================================

const STEP_LABELS: { key: PlacementStep; label: string }[] = [
  { key: 'entry', label: '1. Entry' },
  { key: 'stopLoss', label: '2. Stop Loss' },
  { key: 'confirm', label: '3. Confirm' },
];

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
  width: '100%',
  boxSizing: 'border-box',
  outline: 'none',
};

const smallButton: CSSProperties = {
  ...baseButton,
  padding: '5px 10px',
  fontSize: 12,
};

const tagButton = (isSelected: boolean, tagColor?: string): CSSProperties => ({
  padding: '3px 8px',
  fontSize: 10,
  fontWeight: isSelected ? 700 : 400,
  border: `1px solid ${isSelected ? (tagColor || colors.blue) : colors.border}`,
  borderRadius: 3,
  cursor: 'pointer',
  background: isSelected ? (tagColor || colors.blue) : 'transparent',
  color: isSelected ? '#000' : colors.muted,
  whiteSpace: 'nowrap',
});

// ============================================================
// Sub-components
// ============================================================

function StepIndicator({ currentStep }: { currentStep: PlacementStep }) {
  const currentIdx = STEP_LABELS.findIndex((s) => s.key === currentStep);
  return (
    <div style={{ display: 'flex', gap: 4, marginBottom: 16 }}>
      {STEP_LABELS.map((step, idx) => {
        const isActive = idx === currentIdx;
        const isComplete = idx < currentIdx;
        return (
          <div key={step.key} style={{ flex: 1, textAlign: 'center' }}>
            <div
              style={{
                height: 4,
                borderRadius: 2,
                background: isComplete ? colors.blue : isActive ? colors.blue : colors.border,
                opacity: isActive ? 1 : isComplete ? 0.6 : 0.3,
                marginBottom: 4,
              }}
            />
            <span style={{ fontSize: 11, color: isActive ? colors.blue : isComplete ? colors.muted : colors.border, fontWeight: isActive ? 600 : 400 }}>
              {step.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function PriceRow({ label, value, color, editable, onChange }: {
  label: string; value: number | undefined; color?: string;
  editable?: boolean; onChange?: (val: number) => void;
}) {
  const [localValue, setLocalValue] = useState<string>(value != null ? String(value) : '');
  React.useEffect(() => { if (value != null) setLocalValue(String(value)); }, [value]);
  const handleBlur = () => {
    const parsed = parseFloat(localValue);
    if (!isNaN(parsed) && parsed > 0 && onChange) onChange(parsed);
  };
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0' }}>
      <span style={{ fontSize: 13, color: colors.muted }}>{label}</span>
      {editable && value != null ? (
        <input type="number" step="any" value={localValue}
          onChange={(e) => setLocalValue(e.target.value)}
          onBlur={handleBlur}
          onKeyDown={(e) => { if (e.key === 'Enter') handleBlur(); }}
          style={{ ...baseInput, width: 120, textAlign: 'right', color: color ?? colors.text }}
        />
      ) : (
        <span style={{ fontSize: 14, fontWeight: 600, color: color ?? colors.text, fontVariantNumeric: 'tabular-nums' }}>
          {fmtPrice(value)}
        </span>
      )}
    </div>
  );
}

function StatRow({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '3px 0' }}>
      <span style={{ fontSize: 12, color: colors.muted }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: 600, color: color ?? colors.text, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
    </div>
  );
}

function Divider() {
  return <hr style={{ border: 'none', borderTop: `1px solid ${colors.border}`, margin: '12px 0' }} />;
}

/** Single leg display row */
function LegRow({ leg }: { leg: TradeLeg }) {
  const timezone = useStore((s) => s.displayTimezoneZone);
  const isExit = leg.type === 'partial_exit' || leg.type === 'final_exit';
  const typeLabel = leg.type === 'entry' ? 'Entry' : leg.type === 'reentry' ? 'Re-entry' : leg.type === 'partial_exit' ? 'Partial Exit' : 'Final Exit';
  const typeColor = isExit ? (leg.pnl != null && leg.pnl >= 0 ? colors.green : colors.red) : colors.blue;

  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      padding: '4px 0', fontSize: 12, borderBottom: `1px solid ${colors.border}`,
    }}>
      <div>
        <span style={{ color: typeColor, fontWeight: 600 }}>{typeLabel}</span>
        <span style={{ color: colors.muted, marginLeft: 6 }}>{formatInZone(leg.time, timezone)}</span>
      </div>
      <div style={{ textAlign: 'right' }}>
        <span style={{ color: colors.text }}>{fmtPrice(leg.price)}</span>
        <span style={{ color: colors.muted, marginLeft: 6 }}>x{leg.size.toFixed(2)}</span>
        {leg.pnl != null && (
          <span style={{ color: leg.pnl >= 0 ? colors.green : colors.red, marginLeft: 6 }}>
            {leg.pnl >= 0 ? '+' : ''}{leg.pnl.toFixed(2)}
          </span>
        )}
      </div>
    </div>
  );
}

/** Tag multi-select picker */
function TagPicker({ label, labelColor, tags, selectedIds, onToggle, onAdd, addPlaceholder }: {
  label: string;
  labelColor: string;
  tags: TagDefinition[];
  selectedIds: string[];
  onToggle: (id: string) => void;
  onAdd?: (name: string) => void;
  addPlaceholder?: string;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');

  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: labelColor, fontWeight: 600 }}>{label}</span>
        {onAdd && (
          <button onClick={() => setShowAdd(!showAdd)}
            style={{ background: 'none', border: 'none', color: colors.muted, cursor: 'pointer', fontSize: 10, padding: '0 2px' }}>
            {showAdd ? 'done' : '+ new'}
          </button>
        )}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
        {tags.map((tag) => (
          <button key={tag.id} onClick={() => onToggle(tag.id)}
            style={tagButton(selectedIds.includes(tag.id), tag.color)}>
            {tag.name}
          </button>
        ))}
      </div>
      {showAdd && onAdd && (
        <div style={{ display: 'flex', gap: 3, marginTop: 4 }}>
          <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)}
            placeholder={addPlaceholder || 'New tag...'}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newName.trim()) {
                onAdd(newName.trim());
                setNewName('');
              }
            }}
            style={{ ...baseInput, fontSize: 10, padding: '3px 6px', flex: 1 }} />
          <button onClick={() => { if (newName.trim()) { onAdd(newName.trim()); setNewName(''); } }}
            style={{ ...smallButton, padding: '3px 6px', fontSize: 10, background: colors.blue, color: '#fff' }}>
            Add
          </button>
        </div>
      )}
    </div>
  );
}

/** Read-only tag display */
function TagDisplay({ label, labelColor, tagIds, allTags }: {
  label: string;
  labelColor: string;
  tagIds: string[];
  allTags: TagDefinition[];
}) {
  if (tagIds.length === 0) return null;
  return (
    <div style={{ marginBottom: 4 }}>
      <span style={{ fontSize: 9, color: labelColor, fontWeight: 600, display: 'block', marginBottom: 2 }}>{label}</span>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
        {tagIds.map((id) => {
          const tag = allTags.find(t => t.id === id);
          return (
            <span key={id} style={{
              padding: '2px 6px', fontSize: 9, fontWeight: 600,
              background: tag?.color || colors.blue, color: '#000', borderRadius: 2,
            }}>
              {tag?.name || id}
            </span>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// Main component
// ============================================================

function TradePanel() {
  const timezone = useStore((s) => s.displayTimezoneZone);
  const lastPrice = useStore((s) => lastEnded(s.candles, s.replayTime)?.close);
  const {
    placement, activeTrade, playbooks, visibleCandles, defaultRR,
    showTradePanel, startPlacement, startMarketPlacement,
    setPlacementEntry, setPlacementStopLoss, setPlacementTakeProfit, setPlacementPlaybook,
    confirmPlacement, cancelPlacement, manualCloseTrade,
    partialExitTrade, reenterTrade, adjustActiveTradeLevels, editTradeById,
    setDefaultRR, setShowTradePanel,
    tagDefinitions, zoneTags, patternTags, interactionTags,
    addTagDefinition, removeTagDefinition,
    currentDayTrades,
  } = useStore();

  const [comment, setComment] = useState('');
  const [positionSize, setPositionSize] = useState(1.0);
  const [riskAmount, setRiskAmount] = useState<number>(0);
  const [showTagManager, setShowTagManager] = useState(false);

  // New tag state
  const [selectedPatternTags, setSelectedPatternTags] = useState<string[]>([]);
  const [selectedInteractionTags, setSelectedInteractionTags] = useState<string[]>([]);

  // Close dialog
  const [showCloseDialog, setShowCloseDialog] = useState(false);
  const [manualExitPrice, setManualExitPrice] = useState('');

  // Partial exit dialog
  const [showPartialDialog, setShowPartialDialog] = useState(false);
  const [partialExitPrice, setPartialExitPrice] = useState('');
  const [partialExitSize, setPartialExitSize] = useState('0.5');
  const [partialExitComment, setPartialExitComment] = useState('');

  // Re-entry dialog
  const [showReentryDialog, setShowReentryDialog] = useState(false);
  const [reentryPrice, setReentryPrice] = useState('');
  const [reentrySize, setReentrySize] = useState('0.5');
  const [reentryComment, setReentryComment] = useState('');

  // Last closed trade display
  const [lastClosedTrade, setLastClosedTrade] = useState<Trade | null>(null);
  const [closedTradeCountdown, setClosedTradeCountdown] = useState(0);
  const prevActiveTradeRef = useRef<Trade | null>(null);

  // When activeTrade transitions from non-null to null, capture the last closed trade
  useEffect(() => {
    const prev = prevActiveTradeRef.current;
    prevActiveTradeRef.current = activeTrade;

    // One skip can both fill a waiting order and close it. An order closed by hand never traded.
    if (prev && activeTrade === null) {
      const lastClosed = currentDayTrades.find(t => t.id === prev.id && t.status === 'closed');
      if (lastClosed && (prev.status === 'active' || lastClosed.closeReason !== 'manual')) {
        setLastClosedTrade(lastClosed);
        setClosedTradeCountdown(5);
      }
    }
  }, [activeTrade, currentDayTrades]);

  // Countdown timer for last closed trade display
  useEffect(() => {
    if (closedTradeCountdown <= 0) {
      if (lastClosedTrade) setLastClosedTrade(null);
      return;
    }
    const timer = setTimeout(() => {
      setClosedTradeCountdown(prev => prev - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [closedTradeCountdown, lastClosedTrade]);

  const lastCandle = visibleCandles.length > 0 ? visibleCandles[visibleCandles.length - 1] : null;
  // Replay can go back while the result of the last trade is still up.
  const resultHasHappened = useStore((s) => !s.openBacktest || !lastClosedTrade
    || tradeAsOf(lastClosedTrade, s.replayTime)?.status === 'closed');

  // Risk calculations during placement
  const riskCalc = useMemo(() => {
    const entry = placement.entryPrice;
    const sl = placement.stopLoss;
    const tp = placement.takeProfit;
    if (entry == null || sl == null) return null;
    const riskPoints = Math.abs(entry - sl);
    const rewardPoints = tp != null ? Math.abs(tp - entry) : 0;
    const rr = riskPoints > 0 && rewardPoints > 0 ? rewardPoints / riskPoints : 0;
    const riskPercent = entry > 0 ? (riskPoints / entry) * 100 : 0;
    return { riskPoints, rewardPoints, rr, riskPercent };
  }, [placement.entryPrice, placement.stopLoss, placement.takeProfit]);

  // Auto-calculate position size when risk amount is set
  useEffect(() => {
    if (riskAmount > 0 && placement.entryPrice != null && placement.stopLoss != null) {
      const riskPerUnit = Math.abs(placement.entryPrice - placement.stopLoss);
      if (riskPerUnit > 0) {
        const calculatedSize = riskAmount / riskPerUnit;
        setPositionSize(Math.round(calculatedSize * 100) / 100);
      }
    }
  }, [riskAmount, placement.entryPrice, placement.stopLoss]);

  // Active trade live calculations
  const liveStats = useMemo(() => {
    if (!activeTrade || !lastCandle) return null;
    const currentPrice = lastCandle.close;
    const wEntry = activeTrade.weightedEntryPrice || activeTrade.entryPrice;
    const sl = activeTrade.stopLoss;
    const risk = Math.abs(wEntry - sl);
    const rawPnl = activeTrade.direction === 'long'
      ? (currentPrice - wEntry) * activeTrade.currentSize
      : (wEntry - currentPrice) * activeTrade.currentSize;
    const rMultiple = risk > 0 ? rawPnl / (risk * activeTrade.initialSize) : 0;
    const totalPnl = (activeTrade.realizedPnl || 0) + rawPnl;
    const elapsed = lastCandle.time - activeTrade.entryTime;
    return { unrealizedPnl: rawPnl, totalPnl, rMultiple, duration: elapsed };
  }, [activeTrade, lastCandle]);

  // Toggle tag helper
  const toggleTag = (_list: string[], setList: React.Dispatch<React.SetStateAction<string[]>>, id: string) => {
    setList(prev => prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id]);
  };

  // Handlers
  const handleConfirm = async () => {
    const metadata: TradeMetadata = {
      patternTags: selectedPatternTags,
      entryZoneTags: [], // Auto-detected in store
      exitZoneTags: [],
      interactionTags: selectedInteractionTags,
    };
    await confirmPlacement(comment, positionSize, metadata);
    if (useStore.getState().placement.problem) return;   // not placed, so keep what was typed
    setComment('');
    setPositionSize(1.0);
    setSelectedPatternTags([]);
    setSelectedInteractionTags([]);
  };

  const handleCancel = () => {
    cancelPlacement();
    setComment('');
    setSelectedPatternTags([]);
    setSelectedInteractionTags([]);
  };

  const handleCloseTrade = () => {
    if (!lastCandle) return;
    setManualExitPrice(String(lastCandle.close));
    setShowCloseDialog(true);
  };

  const handleConfirmClose = async () => {
    if (!lastCandle) return;
    const exitPrice = manualExitPrice ? parseFloat(manualExitPrice) : lastCandle.close;
    if (isNaN(exitPrice) || exitPrice <= 0) return;
    await manualCloseTrade(exitPrice, lastCandle.time);
    setShowCloseDialog(false);
    setManualExitPrice('');
  };

  const handlePartialExit = () => {
    if (!lastCandle || !activeTrade) return;
    setPartialExitPrice(String(lastCandle.close));
    setPartialExitSize(String(Math.min(0.5, activeTrade.currentSize)));
    setPartialExitComment('');
    setShowPartialDialog(true);
  };

  const handleConfirmPartialExit = async () => {
    if (!lastCandle) return;
    const price = parseFloat(partialExitPrice);
    const size = parseFloat(partialExitSize);
    if (isNaN(price) || isNaN(size) || price <= 0 || size <= 0) return;
    await partialExitTrade(price, lastCandle.time, size, partialExitComment || undefined);
    setShowPartialDialog(false);
  };

  const handleReentry = () => {
    if (!lastCandle || !activeTrade) return;
    setReentryPrice(String(lastCandle.close));
    const maxReentry = activeTrade.initialSize - activeTrade.currentSize;
    setReentrySize(String(Math.min(0.5, maxReentry)));
    setReentryComment('');
    setShowReentryDialog(true);
  };

  const handleConfirmReentry = async () => {
    if (!lastCandle) return;
    const price = parseFloat(reentryPrice);
    const size = parseFloat(reentrySize);
    if (isNaN(price) || isNaN(size) || price <= 0 || size <= 0) return;
    await reenterTrade(price, lastCandle.time, size, reentryComment || undefined);
    setShowReentryDialog(false);
  };

  if (!showTradePanel) return null;

  const isPlacing = placement.step !== 'idle';
  const hasActiveTrade = activeTrade != null && activeTrade.status === 'active';
  const hasPendingTrade = activeTrade != null && activeTrade.status === 'pending';
  const hasAnyTrade = hasActiveTrade || hasPendingTrade;
  const canPartialExit = hasActiveTrade && activeTrade!.currentSize > 0;
  const canReenter = hasActiveTrade && activeTrade!.currentSize < activeTrade!.initialSize;

  const activeTradePlaybook = activeTrade && (
    <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginTop: 4 }}>
      Playbook
      <PlaybookSelect
        value={playbookOf(activeTrade, playbooks)?.uid} placeholder={playbookNameOf(activeTrade, playbooks)}
        onChange={(playbookUid) => void editTradeById(activeTrade.id!, { playbookUid })}
        style={{ ...baseInput, marginTop: 4 }}
      />
    </label>
  );

  return (
    <>
    <style>{`
      @keyframes tradePanelPulseDot {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.4; transform: scale(0.75); }
      }
      @keyframes tradePanelBorderPulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.7; }
      }
    `}</style>
    <div style={{
      width: 350, minWidth: 350, maxWidth: 350, height: '100%',
      background: colors.bg, borderLeft: `1px solid ${colors.border}`,
      display: 'flex', flexDirection: 'column', color: colors.text,
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      overflow: 'hidden',
    }}>
      {/* Header */}
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        padding: '12px 16px', borderBottom: `1px solid ${colors.border}`, flexShrink: 0,
      }}>
        <span style={{ fontSize: 15, fontWeight: 700 }}>Trade Panel</span>
        <button onClick={() => setShowTradePanel(false)}
          style={{ background: 'none', border: 'none', color: colors.muted, cursor: 'pointer', fontSize: 18, lineHeight: 1, padding: '2px 4px' }}
          title="Close panel">&times;</button>
      </div>

      {/* Scrollable body */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 16 }}>

        {/* ===== Last Closed Trade Result ===== */}
        {!hasAnyTrade && lastClosedTrade && resultHasHappened && (
          <div style={{
            marginBottom: 16,
            border: `2px solid ${(lastClosedTrade.pnl ?? 0) >= 0 ? colors.green : colors.red}`,
            borderRadius: 8,
            overflow: 'hidden',
          }}>
            <div style={{
              padding: '10px 12px',
              background: (lastClosedTrade.pnl ?? 0) >= 0
                ? 'rgba(74, 222, 128, 0.15)'
                : 'rgba(248, 113, 113, 0.15)',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            }}>
              <span style={{
                fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1,
                color: (lastClosedTrade.pnl ?? 0) >= 0 ? colors.green : colors.red,
              }}>
                TRADE CLOSED
              </span>
              <span style={{ fontSize: 11, color: colors.muted }}>
                {closedTradeCountdown}s
              </span>
            </div>

            <div style={{ padding: '10px 12px' }}>
              <div style={{ textAlign: 'center', marginBottom: 10 }}>
                <span style={{
                  fontSize: 14, fontWeight: 700,
                  color: lastClosedTrade.closeReason === 'stop_loss' ? colors.red
                    : lastClosedTrade.closeReason === 'take_profit' ? colors.green
                    : lastClosedTrade.closeReason === 'manual' ? colors.blue
                    : colors.muted,
                }}>
                  {lastClosedTrade.closeReason === 'stop_loss' ? 'Stop Loss Hit'
                    : lastClosedTrade.closeReason === 'take_profit' ? 'Take Profit Hit'
                    : lastClosedTrade.closeReason === 'manual' ? 'Manual Close'
                    : lastClosedTrade.closeReason === 'timeout' ? 'Timeout'
                    : 'Closed'}
                </span>
              </div>

              <StatRow label="P&L"
                value={`${(lastClosedTrade.pnl ?? 0) >= 0 ? '+' : ''}${(lastClosedTrade.pnl ?? 0).toFixed(2)} pts`}
                color={(lastClosedTrade.pnl ?? 0) >= 0 ? colors.green : colors.red} />
              <StatRow label="R-Multiple"
                value={`${(lastClosedTrade.rMultiple ?? 0) >= 0 ? '+' : ''}${(lastClosedTrade.rMultiple ?? 0).toFixed(2)}R`}
                color={(lastClosedTrade.rMultiple ?? 0) >= 0 ? colors.green : colors.red} />
              <StatRow label="Max RR"
                value={`${(lastClosedTrade.maxRR ?? 0).toFixed(2)}R`}
                color={colors.blue} />
              <StatRow label="Potential Max RR"
                value={`${(lastClosedTrade.potentialMaxRR ?? lastClosedTrade.maxRR ?? 0).toFixed(2)}R`}
                color={colors.purple} />
              <StatRow label="Duration"
                value={formatDuration(lastClosedTrade.duration ?? 0)} />

              {/* Show trade tags on closed trade */}
              {lastClosedTrade.metadata && (
                <div style={{ marginTop: 6 }}>
                  <TagDisplay label="Entry Zones" labelColor={colors.green} tagIds={lastClosedTrade.metadata.entryZoneTags || []} allTags={zoneTags} />
                  <TagDisplay label="Exit Zones" labelColor={colors.red} tagIds={lastClosedTrade.metadata.exitZoneTags || []} allTags={zoneTags} />
                  <TagDisplay label="Patterns" labelColor={colors.blue} tagIds={lastClosedTrade.metadata.patternTags || []} allTags={patternTags} />
                  <TagDisplay label="Interactions" labelColor={colors.pink} tagIds={lastClosedTrade.metadata.interactionTags || []} allTags={interactionTags} />
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===== Pending Order Display ===== */}
        {hasPendingTrade && activeTrade && (
          <div style={{
            marginBottom: 16, border: `2px dashed ${colors.orange}`, borderRadius: 8, overflow: 'hidden',
          }}>
            <div style={{
              padding: '10px 12px',
              background: 'rgba(251, 146, 60, 0.12)',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{
                  width: 8, height: 8, borderRadius: '50%', background: colors.orange,
                  animation: 'tradePanelPulseDot 1.5s ease-in-out infinite',
                }} />
                <span style={{ fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, color: colors.orange }}>
                  ORDER PENDING
                </span>
              </div>
              <span style={{
                fontSize: 12, fontWeight: 700,
                color: activeTrade.direction === 'long' ? colors.green : colors.red,
              }}>
                {activeTrade.direction.toUpperCase()}
              </span>
            </div>
            <div style={{ padding: '10px 12px' }}>
              <StatRow label="Order Type"
                value={(() => {
                  const isLong = activeTrade.direction === 'long';
                  const side = isLong ? 'Buy' : 'Sell';
                  if (lastPrice === undefined) return side;
                  return `${isLong === activeTrade.entryPrice < lastPrice ? 'Limit' : 'Stop'} ${side}`;
                })()}
                color={colors.orange} />
              <PriceRow label="Entry Price" value={activeTrade.entryPrice} />
              <PriceRow label="Stop Loss" value={activeTrade.stopLoss} color={colors.red}
                editable onChange={(val) => adjustActiveTradeLevels({ stopLoss: val })} />
              <PriceRow label="Take Profit" value={activeTrade.takeProfit} color={colors.green}
                editable onChange={(val) => adjustActiveTradeLevels({ takeProfit: val })} />
              {activeTradePlaybook}
              <Divider />
              <div style={{ fontSize: 12, color: colors.muted, fontStyle: 'italic' }}>
                Waiting for next candle to reach entry price...
              </div>
              <Divider />
              <button onClick={() => { if (activeTrade.id) void useStore.getState().removeTradeById(activeTrade.id); }}
                style={{ ...baseButton, width: '100%', background: colors.red, color: '#fff', fontSize: 13 }}>
                Cancel Order
              </button>
            </div>
          </div>
        )}

        {/* ===== Active Trade Display ===== */}
        {hasActiveTrade && activeTrade && (
          <>
            {/* Status banner */}
            <div style={{
              padding: '10px 12px',
              marginBottom: 12,
              borderRadius: 6,
              border: `2px solid ${activeTrade.direction === 'long' ? colors.green : colors.red}`,
              background: activeTrade.direction === 'long'
                ? 'rgba(74, 222, 128, 0.08)'
                : 'rgba(248, 113, 113, 0.08)',
              animation: 'tradePanelBorderPulse 2s ease-in-out infinite',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="trade-panel-pulse-dot" style={{
                    width: 8, height: 8, borderRadius: '50%',
                    background: activeTrade.direction === 'long' ? colors.green : colors.red,
                    display: 'inline-block',
                    animation: 'tradePanelPulseDot 1.5s ease-in-out infinite',
                  }} />
                  <span style={{
                    fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1,
                    color: colors.text,
                  }}>
                    TRADE ACTIVE
                  </span>
                </div>
                <span style={{
                  fontSize: 14, fontWeight: 700, textTransform: 'uppercase',
                  color: activeTrade.direction === 'long' ? colors.green : colors.red,
                }}>
                  {activeTrade.direction === 'long' ? 'LONG' : 'SHORT'}
                </span>
              </div>

              <div style={{ marginTop: 6, fontSize: 12, color: colors.muted }}>
                Position: {activeTrade.currentSize.toFixed(2)} @ {activeTrade.entryPrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                {activeTrade.currentSize !== activeTrade.initialSize && (
                  <span style={{ marginLeft: 6, color: colors.orange }}>
                    (init: {activeTrade.initialSize.toFixed(2)})
                  </span>
                )}
              </div>
              {riskAmount > 0 && (
                <div style={{ marginTop: 4, fontSize: 11, color: colors.orange }}>
                  Risk Amount: ${riskAmount.toFixed(2)}
                </div>
              )}
            </div>

            <PriceRow label="Entry" value={activeTrade.entryPrice} />
            <PriceRow label="Weighted Entry" value={activeTrade.weightedEntryPrice} color={colors.blue} />
            <PriceRow label="Stop Loss" value={activeTrade.stopLoss} color={colors.red}
              editable onChange={(val) => adjustActiveTradeLevels({ stopLoss: val })} />
            <PriceRow label="Take Profit" value={activeTrade.takeProfit} color={colors.green}
              editable onChange={(val) => adjustActiveTradeLevels({ takeProfit: val })} />

            <Divider />

            {liveStats && (
              <>
                <div style={{
                  padding: '6px 8px',
                  marginBottom: 6,
                  borderRadius: 4,
                  background: liveStats.totalPnl >= 0
                    ? 'rgba(74, 222, 128, 0.1)'
                    : 'rgba(248, 113, 113, 0.1)',
                }}>
                  <StatRow label="Unrealized P&L"
                    value={`${liveStats.unrealizedPnl >= 0 ? '+' : ''}${liveStats.unrealizedPnl.toFixed(2)} pts`}
                    color={liveStats.unrealizedPnl >= 0 ? colors.green : colors.red} />
                  <StatRow label="Realized P&L"
                    value={`${(activeTrade.realizedPnl || 0) >= 0 ? '+' : ''}${(activeTrade.realizedPnl || 0).toFixed(2)} pts`}
                    color={(activeTrade.realizedPnl || 0) >= 0 ? colors.green : colors.red} />
                  <StatRow label="Total P&L"
                    value={`${liveStats.totalPnl >= 0 ? '+' : ''}${liveStats.totalPnl.toFixed(2)} pts`}
                    color={liveStats.totalPnl >= 0 ? colors.green : colors.red} />
                </div>
                <StatRow label="R-Multiple"
                  value={`${liveStats.rMultiple >= 0 ? '+' : ''}${liveStats.rMultiple.toFixed(2)}R`}
                  color={liveStats.rMultiple >= 0 ? colors.green : colors.red} />
                <StatRow label="MFE" value={`${fmtPrice(activeTrade.maxFavorableExcursion)} pts`} color={colors.green} />
                <StatRow label="MAE" value={`${fmtPrice(activeTrade.maxAdverseExcursion)} pts`} color={colors.red} />
                <StatRow label="Max RR" value={`${(activeTrade.maxRR ?? 0).toFixed(2)}R`} color={colors.blue} />
                <StatRow label="Duration" value={formatDuration(liveStats.duration)} />
              </>
            )}

            {/* Trade legs history */}
            {activeTrade.legs.length > 1 && (
              <>
                <Divider />
                <div style={{ fontSize: 12, fontWeight: 600, color: colors.muted, marginBottom: 6 }}>Position Legs</div>
                {activeTrade.legs.map((leg, i) => (
                  <LegRow key={i} leg={leg} />
                ))}
              </>
            )}

            {activeTrade.comment && (
              <>
                <Divider />
                <div style={{ fontSize: 12, color: colors.muted }}>
                  <span style={{ fontWeight: 600 }}>Note:</span> {activeTrade.comment}
                </div>
              </>
            )}

            {activeTradePlaybook}

            {/* Metadata tags display */}
            {activeTrade.metadata && (
              <>
                <Divider />
                <TagDisplay label="Entry Zones (auto)" labelColor={colors.green}
                  tagIds={activeTrade.metadata.entryZoneTags || []} allTags={zoneTags} />
                <TagDisplay label="Patterns" labelColor={colors.blue}
                  tagIds={activeTrade.metadata.patternTags || []} allTags={patternTags} />
                <TagDisplay label="Interactions" labelColor={colors.pink}
                  tagIds={activeTrade.metadata.interactionTags || []} allTags={interactionTags} />
                <div style={{ fontSize: 10, color: colors.muted, marginTop: 2 }}>
                  Entry: {formatInZone(activeTrade.entryTime, timezone)}
                </div>
              </>
            )}

            <Divider />

            {/* Action buttons */}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {canPartialExit && (
                <button onClick={handlePartialExit}
                  style={{ ...smallButton, flex: 1, background: colors.orange, color: '#000' }}>
                  Partial Exit
                </button>
              )}
              {canReenter && (
                <button onClick={handleReentry}
                  style={{ ...smallButton, flex: 1, background: colors.blue, color: '#fff' }}>
                  Re-enter
                </button>
              )}
              <button onClick={handleCloseTrade}
                style={{ ...smallButton, flex: canPartialExit ? undefined : 1, background: colors.red, color: '#fff', minWidth: canPartialExit ? 'auto' : '100%' }}>
                Close All
              </button>
            </div>

            {/* Partial Exit Dialog */}
            {showPartialDialog && (
              <div style={{ background: colors.inputBg, border: `1px solid ${colors.border}`, borderRadius: 6, padding: 12, marginTop: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: colors.orange, marginBottom: 8 }}>Partial Exit</div>
                <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 4 }}>Exit Price</label>
                <input type="number" step="any" value={partialExitPrice}
                  onChange={(e) => setPartialExitPrice(e.target.value)}
                  style={{ ...baseInput, marginBottom: 8 }} />
                <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 4 }}>
                  Size to Exit (current: {activeTrade.currentSize.toFixed(2)})
                </label>
                <input type="number" step="0.1" min="0.1" max={activeTrade.currentSize}
                  value={partialExitSize}
                  onChange={(e) => setPartialExitSize(e.target.value)}
                  style={{ ...baseInput, marginBottom: 8 }} />
                <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
                  {[0.25, 0.33, 0.5, 0.75].map(frac => {
                    const size = Math.min(frac * activeTrade.initialSize, activeTrade.currentSize);
                    return (
                      <button key={frac} onClick={() => setPartialExitSize(size.toFixed(2))}
                        style={{ ...smallButton, flex: 1, background: colors.border, color: colors.text, fontSize: 11 }}>
                        {Math.round(frac * 100)}%
                      </button>
                    );
                  })}
                </div>
                <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 4 }}>Comment (optional)</label>
                <input type="text" value={partialExitComment}
                  onChange={(e) => setPartialExitComment(e.target.value)}
                  placeholder="e.g., Taking profit at resistance"
                  style={{ ...baseInput, marginBottom: 10 }} />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={handleConfirmPartialExit}
                    style={{ ...smallButton, flex: 1, background: colors.orange, color: '#000' }}>
                    Confirm Exit
                  </button>
                  <button onClick={() => setShowPartialDialog(false)}
                    style={{ ...smallButton, flex: 1, background: colors.border, color: colors.text }}>
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Re-entry Dialog */}
            {showReentryDialog && (
              <div style={{ background: colors.inputBg, border: `1px solid ${colors.border}`, borderRadius: 6, padding: 12, marginTop: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: colors.blue, marginBottom: 8 }}>Re-enter Position</div>
                <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 4 }}>Entry Price</label>
                <input type="number" step="any" value={reentryPrice}
                  onChange={(e) => setReentryPrice(e.target.value)}
                  style={{ ...baseInput, marginBottom: 8 }} />
                <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 4 }}>
                  Size to Add (max: {(activeTrade.initialSize - activeTrade.currentSize).toFixed(2)})
                </label>
                <input type="number" step="0.1" min="0.1"
                  max={activeTrade.initialSize - activeTrade.currentSize}
                  value={reentrySize}
                  onChange={(e) => setReentrySize(e.target.value)}
                  style={{ ...baseInput, marginBottom: 8 }} />
                <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
                  {[0.25, 0.5, 0.75, 1.0].map(frac => {
                    const available = activeTrade.initialSize - activeTrade.currentSize;
                    const size = Math.min(frac * activeTrade.initialSize, available);
                    if (size <= 0) return null;
                    return (
                      <button key={frac} onClick={() => setReentrySize(size.toFixed(2))}
                        style={{ ...smallButton, flex: 1, background: colors.border, color: colors.text, fontSize: 11 }}>
                        {Math.round(frac * 100)}%
                      </button>
                    );
                  })}
                </div>
                <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 4 }}>Comment (optional)</label>
                <input type="text" value={reentryComment}
                  onChange={(e) => setReentryComment(e.target.value)}
                  placeholder="e.g., Re-entering on pullback"
                  style={{ ...baseInput, marginBottom: 10 }} />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={handleConfirmReentry}
                    style={{ ...smallButton, flex: 1, background: colors.blue, color: '#fff' }}>
                    Confirm Re-entry
                  </button>
                  <button onClick={() => setShowReentryDialog(false)}
                    style={{ ...smallButton, flex: 1, background: colors.border, color: colors.text }}>
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Full Close Dialog */}
            {showCloseDialog && (
              <div style={{ background: colors.inputBg, border: `1px solid ${colors.border}`, borderRadius: 6, padding: 12, marginTop: 10 }}>
                <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 6 }}>Exit Price (closes all {activeTrade.currentSize.toFixed(2)})</label>
                <input type="number" step="any" value={manualExitPrice}
                  onChange={(e) => setManualExitPrice(e.target.value)}
                  placeholder={lastCandle ? String(lastCandle.close) : ''}
                  style={{ ...baseInput, marginBottom: 10 }} />
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={handleConfirmClose}
                    style={{ ...smallButton, flex: 1, background: colors.red, color: '#fff' }}>Confirm Close</button>
                  <button onClick={() => { setShowCloseDialog(false); setManualExitPrice(''); }}
                    style={{ ...smallButton, flex: 1, background: colors.border, color: colors.text }}>Cancel</button>
                </div>
              </div>
            )}
          </>
        )}

        {/* ===== Placement Flow ===== */}
        {!hasAnyTrade && (
          <>
            {placement.step === 'idle' && (
              <>
                <div style={{ marginBottom: 12, fontSize: 13, color: colors.muted }}>Start a new trade:</div>

                {/* Market orders — fill immediately at the current price */}
                <div style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
                  <button onClick={() => startMarketPlacement('long')} disabled={!lastCandle}
                    title={lastCandle ? `Buy now at ${fmtPrice(lastCandle.close)}` : 'Reveal a candle first'}
                    style={{ ...baseButton, flex: 1, background: colors.green, color: '#000', opacity: lastCandle ? 1 : 0.4, cursor: lastCandle ? 'pointer' : 'not-allowed' }}>
                    ⚡ Market Long
                  </button>
                  <button onClick={() => startMarketPlacement('short')} disabled={!lastCandle}
                    title={lastCandle ? `Sell now at ${fmtPrice(lastCandle.close)}` : 'Reveal a candle first'}
                    style={{ ...baseButton, flex: 1, background: colors.red, color: '#fff', opacity: lastCandle ? 1 : 0.4, cursor: lastCandle ? 'pointer' : 'not-allowed' }}>
                    ⚡ Market Short
                  </button>
                </div>
                <div style={{ fontSize: 10, color: colors.muted, marginBottom: 12, textAlign: 'center' }}>
                  {lastCandle ? `Fills now @ ${fmtPrice(lastCandle.close)}, then set your stop` : 'Reveal a candle to enable market orders'}
                </div>

                {/* Limit / stop orders — click the chart to set the entry level */}
                <div style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
                  <button onClick={() => startPlacement('long')}
                    style={{ ...baseButton, flex: 1, background: 'transparent', color: colors.green, border: `1px solid ${colors.green}` }}>Long (limit)</button>
                  <button onClick={() => startPlacement('short')}
                    style={{ ...baseButton, flex: 1, background: 'transparent', color: colors.red, border: `1px solid ${colors.red}` }}>Short (limit)</button>
                </div>
                <div style={{ fontSize: 10, color: colors.muted, marginBottom: 16, textAlign: 'center' }}>
                  Click the chart to set your entry price
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <div style={{ flex: 1 }}>
                    <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 4 }}>Default R:R</label>
                    <input type="number" step="0.1" min="0.1" value={defaultRR}
                      onChange={(e) => { const val = parseFloat(e.target.value); if (!isNaN(val) && val > 0) setDefaultRR(val); }}
                      style={{ ...baseInput, width: '100%' }} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 4 }}>Risk Amt</label>
                    <input type="number" step="1" min="0" value={riskAmount}
                      onChange={(e) => { const val = parseFloat(e.target.value); if (!isNaN(val) && val >= 0) setRiskAmount(val); }}
                      style={{ ...baseInput, width: '100%' }}
                      title="Dollar/points risk amount. Set > 0 to auto-calculate position size." />
                  </div>
                  <div style={{ flex: 1, position: 'relative' }}>
                    <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 4 }}>
                      Position Size
                      {riskAmount > 0 && (
                        <span style={{
                          marginLeft: 4, fontSize: 9, fontWeight: 700,
                          background: colors.blue, color: '#fff',
                          padding: '1px 4px', borderRadius: 3, verticalAlign: 'middle',
                        }}>AUTO</span>
                      )}
                    </label>
                    <input type="number" step="0.1" min="0.1" max="10" value={positionSize}
                      onChange={(e) => { const val = parseFloat(e.target.value); if (!isNaN(val) && val > 0) setPositionSize(val); }}
                      readOnly={riskAmount > 0}
                      style={{
                        ...baseInput, width: '100%',
                        ...(riskAmount > 0 ? { background: '#1a1a2e', color: colors.blue, cursor: 'default' } : {}),
                      }} />
                  </div>
                </div>
              </>
            )}

            {isPlacing && (
              <>
                <div style={{ marginBottom: 8 }}>
                  <span style={{
                    fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1,
                    color: placement.direction === 'long' ? colors.green : colors.red,
                  }}>Placing {placement.isMarket ? 'market ' : ''}{placement.direction}</span>
                </div>

                <StepIndicator currentStep={placement.step} />

                {placement.isMarket && (
                  <div style={{ fontSize: 12, color: colors.muted, marginBottom: 8 }}>
                    Market entry @ {fmtPrice(placement.entryPrice)} — fills immediately on confirm.
                  </div>
                )}

                <div style={{ fontSize: 13, color: colors.blue, marginBottom: 12, fontStyle: 'italic' }}>
                  {placement.step === 'entry' && 'Step 1: Click on the chart to set your entry price.'}
                  {placement.step === 'stopLoss' && 'Click on the chart to set your stop loss.'}
                  {placement.step === 'confirm' && 'TP auto-set. Click chart to adjust TP, or confirm below.'}
                </div>

                {/* Prominent confirm button, with the playbook it needs */}
                {placement.step === 'confirm' && (
                  <div style={{ marginBottom: 12 }}>
                    <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 10 }}>
                      Playbook
                      <PlaybookSelect value={placement.playbookUid} onChange={setPlacementPlaybook}
                        style={{ ...baseInput, marginTop: 4, ...(placement.problem && { border: `1px solid ${colors.red}` }) }} />
                    </label>
                    {placement.problem && (
                      <div role="alert" style={{ fontSize: 12, color: colors.red, marginBottom: 10 }}>{placement.problem}</div>
                    )}
                    <button onClick={handleConfirm}
                      style={{
                        ...baseButton, width: '100%', padding: '12px 16px', fontSize: 16,
                        background: placement.direction === 'long' ? colors.green : colors.red,
                        color: placement.direction === 'long' ? '#000' : '#fff',
                        fontWeight: 700, letterSpacing: 0.5,
                        boxShadow: `0 0 12px ${placement.direction === 'long' ? 'rgba(74,222,128,0.3)' : 'rgba(248,113,113,0.3)'}`,
                      }}>
                      CONFIRM {placement.direction.toUpperCase()} TRADE
                    </button>
                    <button onClick={handleCancel}
                      style={{ ...baseButton, width: '100%', marginTop: 6, background: 'transparent', color: colors.muted, border: `1px solid ${colors.border}`, fontSize: 12 }}>
                      Cancel
                    </button>
                  </div>
                )}

                <PriceRow label="Entry" value={placement.entryPrice}
                  editable={placement.step === 'confirm'}
                  onChange={(val) => { if (placement.entryTime != null) setPlacementEntry(val, placement.entryTime); }} />
                <PriceRow label="Stop Loss" value={placement.stopLoss} color={colors.red}
                  editable={placement.step === 'confirm'}
                  onChange={(val) => setPlacementStopLoss(val)} />
                <PriceRow label="Take Profit" value={placement.takeProfit} color={colors.green}
                  editable={placement.step === 'confirm'}
                  onChange={(val) => setPlacementTakeProfit(val)} />

                {riskCalc && (
                  <>
                    <Divider />
                    <StatRow label="Risk" value={`${riskCalc.riskPoints.toFixed(2)} pts`} color={colors.red} />
                    <StatRow label="Reward" value={riskCalc.rewardPoints > 0 ? `${riskCalc.rewardPoints.toFixed(2)} pts` : '--'} color={colors.green} />
                    <StatRow label="R:R" value={riskCalc.rr > 0 ? `1:${riskCalc.rr.toFixed(2)}` : '--'} color={colors.blue} />
                    <StatRow label="Risk %" value={`${riskCalc.riskPercent.toFixed(2)}%`} />
                    <StatRow label="Risk per Unit" value={`${riskCalc.riskPoints.toFixed(2)} pts`} />
                    {riskAmount > 0 && (
                      <>
                        <Divider />
                        <StatRow label="Risk Amount" value={`$${riskAmount.toFixed(2)}`} color={colors.orange} />
                        <StatRow label="Calculated Size" value={`${positionSize}`} color={colors.blue} />
                      </>
                    )}
                  </>
                )}

                {placement.step === 'confirm' && (
                  <>
                    <Divider />
                    {/* ===== TAG SECTION ===== */}
                    <div style={{
                      marginBottom: 10, padding: 10, background: colors.inputBg,
                      borderRadius: 6, border: `1px solid ${colors.border}`,
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: colors.text }}>Trade Tags</span>
                        <button onClick={() => setShowTagManager(!showTagManager)}
                          style={{ ...smallButton, background: 'transparent', color: colors.muted, padding: '1px 6px', fontSize: 10 }}>
                          {showTagManager ? 'Done' : 'Manage'}
                        </button>
                      </div>

                      {/* Pattern Tags */}
                      <TagPicker
                        label="Patterns"
                        labelColor={colors.blue}
                        tags={patternTags}
                        selectedIds={selectedPatternTags}
                        onToggle={(id) => toggleTag(selectedPatternTags, setSelectedPatternTags, id)}
                        onAdd={showTagManager ? (name) => addTagDefinition(name, 'pattern', colors.blue) : undefined}
                        addPlaceholder="e.g., Engulfing, BOS..."
                      />

                      {/* Interaction Tags */}
                      <TagPicker
                        label="Interactions"
                        labelColor={colors.pink}
                        tags={interactionTags}
                        selectedIds={selectedInteractionTags}
                        onToggle={(id) => toggleTag(selectedInteractionTags, setSelectedInteractionTags, id)}
                        onAdd={showTagManager ? (name) => addTagDefinition(name, 'interaction', colors.pink) : undefined}
                        addPlaceholder="e.g., 1st Touch, Q2..."
                      />

                      {/* Entry Zone Tags (auto-detected, shown as info) */}
                      <div style={{ marginTop: 4, padding: '4px 0', borderTop: `1px solid ${colors.border}` }}>
                        <span style={{ fontSize: 9, color: colors.green, fontWeight: 600 }}>
                          Entry Zone Tags (auto-detected on confirm)
                        </span>
                        <div style={{ fontSize: 9, color: colors.muted, fontStyle: 'italic', marginTop: 2 }}>
                          Zone tags from boxes containing the entry point will be auto-applied.
                        </div>
                      </div>

                      {/* Tag management: remove tags */}
                      {showTagManager && (
                        <div style={{ marginTop: 8, padding: 8, background: colors.bg, borderRadius: 4, border: `1px solid ${colors.border}` }}>
                          <div style={{ fontSize: 10, color: colors.muted, marginBottom: 4 }}>Remove Tags (click to delete)</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
                            {tagDefinitions.filter(t => t.type === 'pattern' || t.type === 'interaction').map(tag => (
                              <button key={tag.id}
                                onClick={() => removeTagDefinition(tag.id)}
                                style={{
                                  padding: '2px 6px', fontSize: 9,
                                  background: 'transparent', border: `1px solid ${colors.red}`,
                                  color: colors.red, borderRadius: 2, cursor: 'pointer',
                                }}
                                title={`Delete ${tag.name}`}>
                                {tag.name} x
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div style={{ marginBottom: 12 }}>
                      <label style={{ display: 'block', fontSize: 12, color: colors.muted, marginBottom: 4 }}>Comment</label>
                      <textarea value={comment} onChange={(e) => setComment(e.target.value)}
                        placeholder="Trade notes..." rows={3}
                        style={{ ...baseInput, resize: 'vertical', fontFamily: 'inherit' }} />
                    </div>
                  </>
                )}

                {placement.step !== 'confirm' && (
                  <div style={{ marginTop: 16 }}>
                    <button onClick={handleCancel}
                      style={{ ...baseButton, width: '100%', background: colors.border, color: colors.text }}>
                      Cancel Placement
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
    </>
  );
}

export default TradePanel;

import { useState, useMemo, useCallback, useEffect } from 'react';
import type { CSSProperties } from 'react';
import { playbookOf } from '../../utils/playbookStore';
import { useStore } from '../../store/useStore';
import { loadSavedTrades } from '../../utils/backtestStore';
import { useServerStatus } from '../../utils/serverStatus';
import { calculatePlaybookStats } from '../../utils/tradeCalculations';
import { groupTradesByEntrySlot, formatSlot, formatSlotRange, SLOT_MINUTES } from '../../utils/entryTimeStats';
import { groupTradesBySymbol, symbolsIn } from '../../utils/tradeBuckets';
import { useTags } from '../../utils/tagStore';
import { breakdownByTag, filterByTags } from '../../utils/tags';
import type { Trade, PlaybookStats } from '../../types';

// ============================================================
// Theme
// ============================================================

const C = {
  bg: '#1a1a2e',
  text: '#e0e0e0',
  muted: '#a0a0a0',
  border: '#2a2a3e',
  inputBg: '#0f0f0f',
  green: '#4ade80',
  red: '#f87171',
  blue: '#4a9eff',
  orange: '#fb923c',
  pink: '#f472b6',
  purple: '#a78bfa',
} as const;

// ============================================================
// Styles
// ============================================================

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
  width: '95vw',
  maxWidth: 1200,
  height: '85vh',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
};

const tagBtn = (isSelected: boolean, color?: string): CSSProperties => ({
  padding: '4px 10px',
  fontSize: 11,
  fontWeight: isSelected ? 700 : 400,
  border: `1px solid ${isSelected ? (color || C.blue) : C.border}`,
  borderRadius: 4,
  cursor: 'pointer',
  background: isSelected ? (color || C.blue) : 'transparent',
  color: isSelected ? '#000' : C.muted,
  whiteSpace: 'nowrap',
  transition: 'all 0.1s',
});

const statCard: CSSProperties = {
  background: C.inputBg,
  borderRadius: 6,
  padding: '12px 16px',
  textAlign: 'center',
  border: `1px solid ${C.border}`,
};

// ============================================================
// Helpers
// ============================================================

function fmt(n: number, decimals = 2): string {
  if (!isFinite(n)) return '--';
  return n.toFixed(decimals);
}

function formatDuration(seconds: number): string {
  if (!seconds || !isFinite(seconds)) return '--';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

// ============================================================
// Component
// ============================================================

export default function StrategyBuilder() {
  const {
    showStrategyBuilder, setShowStrategyBuilder,
    playbooks, loadPlaybooks,
    displayTimezoneName, displayTimezoneZone,
  } = useStore();

  /** The saved trades; null when the server cannot say. */
  const [saved, setSaved] = useState<Trade[] | null>([]);
  const allTrades = useMemo(() => saved ?? [], [saved]);
  const connection = useServerStatus(s => s.connection);
  const [selectedPlaybook, setSelectedPlaybook] = useState<string>('all'); // 'all' | 'none' | playbook uid
  const [selectedSymbol, setSelectedSymbol] = useState<string>('all');     // 'all' | instrument symbol
  const tags = useTags(s => s.tags);
  const tradeTags = useTags(s => s.tradeTags);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  // A tag deleted meanwhile no longer filters.
  const chosen = useMemo(() => tags.filter(t => selectedTags.includes(t.uid)), [tags, selectedTags]);

  // Load the playbooks and tags when opened, those of the other window included.
  useEffect(() => {
    if (showStrategyBuilder) {
      loadPlaybooks();
      void useTags.getState().load();
    }
  }, [showStrategyBuilder, loadPlaybooks]);

  // Again when the server comes back or goes away.
  useEffect(() => {
    if (showStrategyBuilder) void loadSavedTrades().then(setSaved);
  }, [showStrategyBuilder, connection]);

  const toggleTag = useCallback((uid: string) => {
    setSelectedTags(prev => prev.includes(uid) ? prev.filter(t => t !== uid) : [...prev, uid]);
  }, []);

  const hasAnyTagFilter = chosen.length > 0;
  const hasPlaybookFilter = selectedPlaybook !== 'all';
  const hasSymbolFilter = selectedSymbol !== 'all';
  const hasAnyFilter = hasAnyTagFilter || hasPlaybookFilter || hasSymbolFilter;

  // Filter trades by playbook first, then by selected tags. Deliberately NOT by instrument: the
  // per-ticker breakdown needs every instrument the selection covers, or picking one would leave
  // it with a single row and nothing to compare against.
  const tradesBeforeSymbol = useMemo(() => {
    let base = allTrades;
    if (selectedPlaybook === 'none') {
      base = base.filter(t => !t.playbookUid && !t.playbookName);
    } else if (selectedPlaybook !== 'all') {
      base = base.filter(t => playbookOf(t, playbooks)?.uid === selectedPlaybook);
    }
    return filterByTags(base, tradeTags, chosen.map(t => t.uid));
  }, [allTrades, playbooks, selectedPlaybook, tradeTags, chosen]);

  // Everything except the ticker breakdown works off the instrument-filtered set.
  const filteredTrades = useMemo(
    () => (selectedSymbol === 'all'
      ? tradesBeforeSymbol
      : tradesBeforeSymbol.filter(t => (t.symbol || t.datasetName) === selectedSymbol)),
    [tradesBeforeSymbol, selectedSymbol],
  );

  /** Instruments to offer in the picker — every one present in the data. */
  const availableSymbols = useMemo(() => symbolsIn(allTrades), [allTrades]);

  /** Per-instrument scoreboard for the current playbook/tag selection. */
  const bySymbol = useMemo(() => groupTradesBySymbol(tradesBeforeSymbol), [tradesBeforeSymbol]);

  // Calculate stats for filtered trades
  const stats: PlaybookStats | null = useMemo(() => {
    const closed = filteredTrades.filter(t => t.status === 'closed');
    if (closed.length === 0) return null;
    return calculatePlaybookStats('all', 'Strategy', filteredTrades);
  }, [filteredTrades]);

  const breakdowns = useMemo(
    () => (['entry', 'exit'] as const).map(side => ({ side, rows: breakdownByTag(filteredTrades, tradeTags, tags, side) })),
    [filteredTrades, tradeTags, tags],
  );

  // Entry-time breakdown in half-hour slots, bucketed in whichever zone the TZ picker is on.
  const slots = useMemo(
    () => groupTradesByEntrySlot(filteredTrades, displayTimezoneZone),
    [filteredTrades, displayTimezoneZone],
  );
  // A full session can run to 48 slots; past ~16 columns every label no longer fits, so only the
  // on-the-hour ones are drawn and the half-hours keep their bar.
  const labelEverySlot = slots.length <= 16;

  const clearAll = () => {
    setSelectedPlaybook('all');
    setSelectedSymbol('all');
    setSelectedTags([]);
  };

  if (!showStrategyBuilder) return null;

  const closedCount = filteredTrades.filter(t => t.status === 'closed').length;
  const totalClosed = allTrades.filter(t => t.status === 'closed').length;

  return (
    <div style={overlay} onClick={() => setShowStrategyBuilder(false)}>
      <div style={modal} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          padding: '16px 24px', borderBottom: `1px solid ${C.border}`, flexShrink: 0,
        }}>
          <div>
            <span style={{ fontSize: 18, fontWeight: 700 }}>Strategy Builder</span>
            <span style={{ fontSize: 12, color: C.muted, marginLeft: 12 }}>
              Select tags to define a strategy and see aggregated stats
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {hasAnyFilter && (
              <button onClick={clearAll}
                style={{ padding: '4px 12px', fontSize: 11, background: C.border, border: 'none', borderRadius: 4, color: C.text, cursor: 'pointer' }}>
                Clear All
              </button>
            )}
            <button onClick={() => setShowStrategyBuilder(false)}
              style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: 20, lineHeight: 1 }}>
              &times;
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 24px' }}>
          {saved === null ? (
            <div role="status" style={{ textAlign: 'center', padding: 40, color: C.red, fontSize: 14 }}>
              Results cannot be loaded, because the server cannot be reached.
            </div>
          ) : (<>
          {/* Playbook filter — scope the analysis to one playbook, then compare variations with tags */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
            marginBottom: 16, padding: 12, background: C.inputBg,
            borderRadius: 6, border: `1px solid ${C.border}`,
          }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: C.purple }}>Playbook</span>
            <select
              value={selectedPlaybook}
              onChange={(e) => setSelectedPlaybook(e.target.value)}
              style={{
                background: C.bg, color: C.text, border: `1px solid ${C.border}`,
                borderRadius: 4, padding: '6px 10px', fontSize: 13, minWidth: 220,
              }}
            >
              <option value="all">All playbooks</option>
              {playbooks.map(p => (
                <option key={p.uid} value={p.uid}>{p.name}</option>
              ))}
              <option value="none">— No playbook —</option>
            </select>
            <span style={{ fontSize: 12, fontWeight: 600, color: C.orange }}>Ticker</span>
            <select
              value={selectedSymbol}
              onChange={(e) => setSelectedSymbol(e.target.value)}
              style={{
                background: C.bg, color: C.text, border: `1px solid ${C.border}`,
                borderRadius: 4, padding: '6px 10px', fontSize: 13, minWidth: 160,
              }}
            >
              <option value="all">All tickers</option>
              {availableSymbols.map(sym => (
                <option key={sym} value={sym}>{sym}</option>
              ))}
            </select>
            <span style={{ fontSize: 11, color: C.muted }}>
              Scope to one playbook (e.g. “8:45 Short”), then layer tags to compare A+ vs B+ variations.
            </span>
          </div>

          {/* Tag Selection */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 24 }}>
            {(['entry', 'exit'] as const).map(side => {
              const offered = tags.filter(t => t.side === side);
              const colour = side === 'entry' ? C.green : C.red;
              const title = side === 'entry' ? 'Entry Tags' : 'Exit Tags';
              return (
                <div key={side} role="group" aria-label={title} style={{ background: C.inputBg, borderRadius: 6, padding: 12, border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: colour, marginBottom: 8 }}>{title}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {offered.map(tag => (
                      <button key={tag.uid} onClick={() => toggleTag(tag.uid)} aria-pressed={selectedTags.includes(tag.uid)}
                        style={tagBtn(selectedTags.includes(tag.uid), colour)}>
                        {tag.name}
                      </button>
                    ))}
                    {offered.length === 0 && (
                      <span style={{ fontSize: 11, color: C.muted, fontStyle: 'italic' }}>No {side} tags yet</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Match count */}
          <div style={{
            marginBottom: 16, padding: '8px 16px', background: C.inputBg,
            borderRadius: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center',
            border: `1px solid ${C.border}`,
          }}>
            <span style={{ fontSize: 13, color: C.text }}>
              <strong>{closedCount}</strong> closed trades match
              {hasAnyFilter && <span style={{ color: C.muted }}> (out of {totalClosed} total)</span>}
            </span>
            {hasAnyFilter && (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {hasPlaybookFilter && (
                  <span style={{ padding: '2px 6px', fontSize: 9, background: C.purple, color: '#000', borderRadius: 2, fontWeight: 600 }}>
                    {selectedPlaybook === 'none'
                      ? 'No playbook'
                      : (playbooks.find(p => p.uid === selectedPlaybook)?.name || 'Playbook')}
                  </span>
                )}
                {hasSymbolFilter && (
                  <span style={{ padding: '2px 6px', fontSize: 9, background: C.orange, color: '#000', borderRadius: 2, fontWeight: 600 }}>
                    {selectedSymbol}
                  </span>
                )}
                {chosen.map(tag => (
                  <span key={tag.uid} style={{ padding: '2px 6px', fontSize: 9, background: tag.side === 'entry' ? C.green : C.red, color: '#000', borderRadius: 2, fontWeight: 600 }}>
                    {tag.side === 'entry' ? 'Entry' : 'Exit'}: {tag.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Stats */}
          {stats && closedCount > 0 ? (
            <>
              {/* Key metrics grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10, marginBottom: 20 }}>
                <div style={statCard}>
                  <div style={{ fontSize: 24, fontWeight: 700, color: stats.winRate >= 50 ? C.green : C.red }}>
                    {fmt(stats.winRate, 1)}%
                  </div>
                  <div style={{ fontSize: 10, color: C.muted, marginTop: 2 }}>Win Rate</div>
                </div>
                <div style={statCard}>
                  <div style={{ fontSize: 24, fontWeight: 700, color: stats.profitFactor >= 1 ? C.green : C.red }}>
                    {fmt(stats.profitFactor, 2)}
                  </div>
                  <div style={{ fontSize: 10, color: C.muted, marginTop: 2 }}>Profit Factor</div>
                </div>
                <div style={statCard}>
                  <div style={{ fontSize: 24, fontWeight: 700, color: stats.expectancy >= 0 ? C.green : C.red }}>
                    {fmt(stats.expectancy, 2)}R
                  </div>
                  <div style={{ fontSize: 10, color: C.muted, marginTop: 2 }}>Expectancy</div>
                </div>
                <div style={statCard}>
                  <div style={{ fontSize: 24, fontWeight: 700, color: C.blue }}>
                    {fmt(stats.avgMaxRR, 2)}R
                  </div>
                  <div style={{ fontSize: 10, color: C.muted, marginTop: 2 }}>Avg Max RR</div>
                </div>
                <div style={statCard}>
                  <div style={{ fontSize: 24, fontWeight: 700, color: C.purple }}>
                    {fmt(stats.avgPotentialMaxRR, 2)}R
                  </div>
                  <div style={{ fontSize: 10, color: C.muted, marginTop: 2 }}>Avg Potential RR</div>
                </div>
              </div>

              {/* Detailed stats table */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
                {/* Left column */}
                <div style={{ background: C.inputBg, borderRadius: 6, padding: 14, border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 10 }}>Performance</div>
                  <StatLine label="Total Trades" value={String(stats.totalTrades)} />
                  <StatLine label="Wins" value={String(stats.wins)} color={C.green} />
                  <StatLine label="Losses" value={String(stats.losses)} color={C.red} />
                  <StatLine label="Breakeven" value={String(stats.breakeven)} />
                  <StatLine label="Total P&L" value={`${stats.totalPnl >= 0 ? '+' : ''}${fmt(stats.totalPnl)} pts`}
                    color={stats.totalPnl >= 0 ? C.green : C.red} />
                  <StatLine label="Avg Win" value={`+${fmt(stats.avgWin)} pts`} color={C.green} />
                  <StatLine label="Avg Loss" value={`-${fmt(stats.avgLoss)} pts`} color={C.red} />
                  <StatLine label="Largest Win" value={`+${fmt(stats.largestWin)} pts`} color={C.green} />
                  <StatLine label="Largest Loss" value={`${fmt(stats.largestLoss)} pts`} color={C.red} />
                </div>

                {/* Right column */}
                <div style={{ background: C.inputBg, borderRadius: 6, padding: 14, border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 10 }}>R-Multiple & Duration</div>
                  <StatLine label="Avg RR" value={`${fmt(stats.avgRR)}R`} color={C.blue} />
                  <StatLine label="Max RR" value={`${fmt(stats.maxRR)}R`} color={C.blue} />
                  <StatLine label="Avg Max RR" value={`${fmt(stats.avgMaxRR)}R`} color={C.blue} />
                  <StatLine label="Avg Potential Max RR" value={`${fmt(stats.avgPotentialMaxRR)}R`} color={C.purple} />
                  <StatLine label="Avg Duration" value={formatDuration(stats.avgDuration)} />
                  <StatLine label="Consec. Wins" value={String(stats.consecutiveWins)} color={C.green} />
                  <StatLine label="Consec. Losses" value={String(stats.consecutiveLosses)} color={C.red} />
                </div>
              </div>

              {/* Max RR Distribution */}
              {stats.maxRRDistribution.length > 0 && (
                <div style={{ background: C.inputBg, borderRadius: 6, padding: 14, border: `1px solid ${C.border}`, marginBottom: 20 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 10 }}>
                    Max RR Distribution
                    <span style={{ fontSize: 10, color: C.muted, fontWeight: 400, marginLeft: 8 }}>
                      How far could you have held?
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 100 }}>
                    {stats.maxRRDistribution.filter(b => b.count > 0 || stats.maxRRDistribution.indexOf(b) < 10).slice(0, 12).map((bucket) => {
                      const maxCount = Math.max(...stats.maxRRDistribution.map(b => b.count), 1);
                      const height = maxCount > 0 ? (bucket.count / maxCount) * 80 : 0;
                      return (
                        <div key={bucket.bucket} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                          <div style={{ fontSize: 9, color: C.muted, marginBottom: 2 }}>{bucket.count || ''}</div>
                          <div style={{
                            width: '100%',
                            height: Math.max(height, bucket.count > 0 ? 4 : 0),
                            background: bucket.count > 0 ? C.blue : 'transparent',
                            borderRadius: '2px 2px 0 0',
                            transition: 'height 0.3s',
                          }} />
                          <div style={{ fontSize: 8, color: C.muted, marginTop: 2, whiteSpace: 'nowrap' }}>
                            {bucket.bucket}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* By ticker — the same setup can print on one instrument and bleed on another */}
              {bySymbol.length > 1 && (
                <div style={{ background: C.inputBg, borderRadius: 6, padding: 14, border: `1px solid ${C.border}`, marginBottom: 20 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 10 }}>
                    By Ticker
                    <span style={{ fontSize: 10, color: C.muted, fontWeight: 400, marginLeft: 8 }}>
                      Every instrument this selection covers{hasSymbolFilter && ' — the picked one is highlighted'}
                    </span>
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                      <thead>
                        <tr style={{ color: C.muted, textAlign: 'right' }}>
                          <th style={{ textAlign: 'left', padding: '4px 6px', fontWeight: 600 }}>Ticker</th>
                          <th style={{ padding: '4px 6px', fontWeight: 600 }}>Trades</th>
                          <th style={{ padding: '4px 6px', fontWeight: 600 }}>W/L</th>
                          <th style={{ padding: '4px 6px', fontWeight: 600 }}>Win %</th>
                          <th style={{ padding: '4px 6px', fontWeight: 600 }}>Avg R</th>
                          <th style={{ padding: '4px 6px', fontWeight: 600 }}>Total R</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bySymbol.map(b => {
                          const picked = hasSymbolFilter && b.symbol === selectedSymbol;
                          return (
                            <tr
                              key={b.symbol}
                              onClick={() => setSelectedSymbol(picked ? 'all' : b.symbol)}
                              title={picked ? 'Click to clear the ticker filter' : `Click to filter to ${b.symbol}`}
                              style={{
                                borderTop: `1px solid ${C.border}`, textAlign: 'right', cursor: 'pointer',
                                background: picked ? 'rgba(251,146,60,0.12)' : 'transparent',
                              }}
                            >
                              <td style={{ textAlign: 'left', padding: '4px 6px', color: picked ? C.orange : C.text, fontWeight: picked ? 700 : 400 }}>
                                {b.symbol}
                              </td>
                              <td style={{ padding: '4px 6px', color: C.text }}>{b.trades}</td>
                              <td style={{ padding: '4px 6px', color: C.muted }}>{b.wins}/{b.losses}</td>
                              <td style={{ padding: '4px 6px', color: b.winRate >= 50 ? C.green : C.red }}>{b.winRate.toFixed(0)}%</td>
                              <td style={{ padding: '4px 6px', color: b.avgR >= 0 ? C.green : C.red }}>{b.avgR.toFixed(2)}R</td>
                              <td style={{ padding: '4px 6px', color: b.totalR >= 0 ? C.green : C.red }}>{b.totalR >= 0 ? '+' : ''}{b.totalR.toFixed(2)}R</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Entry time — which part of the session this setup actually works */}
              {slots.length > 0 && (
                <div style={{ background: C.inputBg, borderRadius: 6, padding: 14, border: `1px solid ${C.border}`, marginBottom: 20 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 10 }}>
                    Entry Time
                    <span style={{ fontSize: 10, color: C.muted, fontWeight: 400, marginLeft: 8 }}>
                      Win rate by {SLOT_MINUTES}-minute slot &middot; times shown in {displayTimezoneName} (change with the TZ picker)
                    </span>
                  </div>

                  {/* Win-rate bars, one column per slot that has trades */}
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 110, marginBottom: 12 }}>
                    {slots.map(b => (
                      <div key={b.slot} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 0 }}>
                        <div style={{ fontSize: 9, color: C.muted, marginBottom: 2 }}>{Math.round(b.winRate)}%</div>
                        <div
                          title={`${formatSlotRange(b.slot)} — ${b.trades} trades, ${b.wins}W/${b.losses}L, ${b.totalR >= 0 ? '+' : ''}${b.totalR.toFixed(2)}R`}
                          style={{
                            width: '100%',
                            height: Math.max((b.winRate / 100) * 80, 3),
                            background: b.winRate >= 50 ? C.green : C.red,
                            borderRadius: '2px 2px 0 0',
                            transition: 'height 0.3s',
                          }}
                        />
                        <div style={{ fontSize: 8, color: C.muted, marginTop: 3, whiteSpace: 'nowrap', height: 10 }}>
                          {labelEverySlot || b.slot % 60 === 0 ? formatSlot(b.slot) : ''}
                        </div>
                        <div style={{ fontSize: 8, color: C.muted }}>n={b.trades}</div>
                      </div>
                    ))}
                  </div>

                  {/* The same data as numbers — a bar can't show sample size and expectancy at once */}
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                      <thead>
                        <tr style={{ color: C.muted, textAlign: 'right' }}>
                          <th style={{ textAlign: 'left', padding: '4px 6px', fontWeight: 600 }}>Slot</th>
                          <th style={{ padding: '4px 6px', fontWeight: 600 }}>Trades</th>
                          <th style={{ padding: '4px 6px', fontWeight: 600 }}>W/L</th>
                          <th style={{ padding: '4px 6px', fontWeight: 600 }}>Win %</th>
                          <th style={{ padding: '4px 6px', fontWeight: 600 }}>Avg R</th>
                          <th style={{ padding: '4px 6px', fontWeight: 600 }}>Total R</th>
                        </tr>
                      </thead>
                      <tbody>
                        {slots.map(b => (
                          <tr key={b.slot} style={{ borderTop: `1px solid ${C.border}`, textAlign: 'right' }}>
                            <td style={{ textAlign: 'left', padding: '4px 6px', color: C.text }}>{formatSlotRange(b.slot)}</td>
                            <td style={{ padding: '4px 6px', color: C.text }}>{b.trades}</td>
                            <td style={{ padding: '4px 6px', color: C.muted }}>{b.wins}/{b.losses}</td>
                            <td style={{ padding: '4px 6px', color: b.winRate >= 50 ? C.green : C.red }}>{b.winRate.toFixed(0)}%</td>
                            <td style={{ padding: '4px 6px', color: b.avgR >= 0 ? C.green : C.red }}>{b.avgR.toFixed(2)}R</td>
                            <td style={{ padding: '4px 6px', color: b.totalR >= 0 ? C.green : C.red }}>{b.totalR >= 0 ? '+' : ''}{b.totalR.toFixed(2)}R</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Tag Breakdown */}
              {breakdowns.some(b => b.rows.length > 0) && (
                <div style={{ background: C.inputBg, borderRadius: 6, padding: 14, border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 10 }}>Tag Breakdown</div>
                  {breakdowns.map(({ side, rows }) => {
                    if (rows.length === 0) return null;
                    const colour = side === 'entry' ? C.green : C.red;
                    const head: CSSProperties = { padding: '3px 8px', color: C.muted, fontWeight: 600, borderBottom: `1px solid ${C.border}`, textAlign: 'right' };
                    const cell: CSSProperties = { padding: '3px 8px', borderBottom: `1px solid ${C.border}`, textAlign: 'right' };
                    return (
                      <div key={side} style={{ marginBottom: 12 }}>
                        <div style={{ fontSize: 11, fontWeight: 600, color: colour, marginBottom: 4 }}>{side === 'entry' ? 'Entry Tags' : 'Exit Tags'}</div>
                        <table aria-label={`${side === 'entry' ? 'Entry' : 'Exit'} tag results`} style={{ width: '100%', fontSize: 11, borderCollapse: 'collapse' }}>
                          <thead>
                            <tr>
                              <th style={{ ...head, textAlign: 'left' }}>Tag</th>
                              <th style={head}>Count</th>
                              <th style={head}>Win Rate</th>
                              <th style={head}>Avg RR</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map(data => (
                              <tr key={data.tag.uid}>
                                <td style={{ ...cell, textAlign: 'left' }}>
                                  <span style={{ padding: '1px 5px', fontSize: 9, fontWeight: 600, background: colour, color: '#000', borderRadius: 2 }}>
                                    {data.tag.name}
                                  </span>
                                </td>
                                <td style={cell}>{data.count}</td>
                                <td style={{ ...cell, color: data.winRate >= 50 ? C.green : C.red }}>{fmt(data.winRate, 1)}%</td>
                                <td style={{ ...cell, color: data.avgRR >= 0 ? C.green : C.red }}>{fmt(data.avgRR, 2)}R</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div style={{
              textAlign: 'center', padding: 40, color: C.muted,
            }}>
              {totalClosed === 0 ? (
                <>
                  <div style={{ fontSize: 16, marginBottom: 8 }}>No closed trades yet</div>
                  <div style={{ fontSize: 13 }}>Start backtesting and closing trades to see strategy analytics.</div>
                </>
              ) : closedCount === 0 ? (
                <>
                  <div style={{ fontSize: 16, marginBottom: 8 }}>No trades match these filters</div>
                  <div style={{ fontSize: 13 }}>Try adjusting your tag selection or clear filters to see all trades.</div>
                </>
              ) : null}
            </div>
          )}
          </>)}
        </div>
      </div>
    </div>
  );
}

function StatLine({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', fontSize: 12 }}>
      <span style={{ color: C.muted }}>{label}</span>
      <span style={{ fontWeight: 600, color: color || C.text, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
    </div>
  );
}

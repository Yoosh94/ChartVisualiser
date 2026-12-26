import React, { useState, useMemo, useCallback, useEffect } from 'react';
import type { CSSProperties } from 'react';
import { playbookOf } from '../../utils/playbookStore';
import { useStore } from '../../store/useStore';
import { loadSavedTrades } from '../../utils/backtestStore';
import { useServerStatus } from '../../utils/serverStatus';
import { filterTradesByTags, calculatePlaybookStats } from '../../utils/tradeCalculations';
import { groupTradesByEntrySlot, formatSlot, formatSlotRange, SLOT_MINUTES } from '../../utils/entryTimeStats';
import { groupTradesBySymbol, symbolsIn } from '../../utils/tradeBuckets';
import { buildTagFilterOptions } from '../../utils/tagOptions';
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
    tagDefinitions,
    playbooks, loadPlaybooks,
    addTagDefinition,
    displayTimezoneName, displayTimezoneZone,
  } = useStore();

  /** The saved trades; null when the server cannot say. */
  const [saved, setSaved] = useState<Trade[] | null>([]);
  const allTrades = useMemo(() => saved ?? [], [saved]);
  const connection = useServerStatus(s => s.connection);
  const [selectedPlaybook, setSelectedPlaybook] = useState<string>('all'); // 'all' | 'none' | playbook uid
  const [selectedSymbol, setSelectedSymbol] = useState<string>('all');     // 'all' | instrument symbol
  const [selectedPatterns, setSelectedPatterns] = useState<string[]>([]);
  const [selectedEntryZones, setSelectedEntryZones] = useState<string[]>([]);
  const [selectedExitZones, setSelectedExitZones] = useState<string[]>([]);
  const [selectedInteractions, setSelectedInteractions] = useState<string[]>([]);

  const [showNewEntryZoneInput, setShowNewEntryZoneInput] = useState(false);
  const [newEntryZoneName, setNewEntryZoneName] = useState('');
  const [showNewExitZoneInput, setShowNewExitZoneInput] = useState(false);
  const [newExitZoneName, setNewExitZoneName] = useState('');
  const [showNewPatternInput, setShowNewPatternInput] = useState(false);
  const [newPatternName, setNewPatternName] = useState('');
  const [showNewInteractionInput, setShowNewInteractionInput] = useState(false);
  const [newInteractionName, setNewInteractionName] = useState('');

  // Load all trades + playbooks when opened, and refresh the tag definitions so every tag the
  // trades use can be filtered on (tags added on the server since page load included).
  useEffect(() => {
    if (showStrategyBuilder) {
      loadPlaybooks();
      useStore.getState().syncTagDefinitionsFromServer().catch(() => {});
    }
  }, [showStrategyBuilder, loadPlaybooks]);

  // Again when the server comes back or goes away.
  useEffect(() => {
    if (showStrategyBuilder) void loadSavedTrades().then(setSaved);
  }, [showStrategyBuilder, connection]);

  const toggleTag = useCallback((_list: string[], setList: React.Dispatch<React.SetStateAction<string[]>>, id: string) => {
    setList(prev => prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id]);
  }, []);

  const hasAnyTagFilter = selectedPatterns.length > 0 || selectedEntryZones.length > 0
    || selectedExitZones.length > 0 || selectedInteractions.length > 0;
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
    if (!hasAnyTagFilter) return base;
    return filterTradesByTags(base, {
      patternTags: selectedPatterns.length > 0 ? selectedPatterns : undefined,
      entryZoneTags: selectedEntryZones.length > 0 ? selectedEntryZones : undefined,
      exitZoneTags: selectedExitZones.length > 0 ? selectedExitZones : undefined,
      interactionTags: selectedInteractions.length > 0 ? selectedInteractions : undefined,
    });
  }, [allTrades, playbooks, selectedPlaybook, hasAnyTagFilter, selectedPatterns, selectedEntryZones, selectedExitZones, selectedInteractions]);

  // Everything except the ticker breakdown works off the instrument-filtered set.
  const filteredTrades = useMemo(
    () => (selectedSymbol === 'all'
      ? tradesBeforeSymbol
      : tradesBeforeSymbol.filter(t => (t.symbol || t.datasetName) === selectedSymbol)),
    [tradesBeforeSymbol, selectedSymbol],
  );

  /** Instruments to offer in the picker — every one present in the data. */
  const availableSymbols = useMemo(() => symbolsIn(allTrades), [allTrades]);

  /** Tags each filter group offers: every defined tag plus any tag the trades carry (see tagOptions.ts). */
  const tagOptions = useMemo(() => buildTagFilterOptions(allTrades, tagDefinitions), [allTrades, tagDefinitions]);

  /** Per-instrument scoreboard for the current playbook/tag selection. */
  const bySymbol = useMemo(() => groupTradesBySymbol(tradesBeforeSymbol), [tradesBeforeSymbol]);

  // Calculate stats for filtered trades
  const stats: PlaybookStats | null = useMemo(() => {
    const closed = filteredTrades.filter(t => t.status === 'closed');
    if (closed.length === 0) return null;
    return calculatePlaybookStats('all', 'Strategy', filteredTrades);
  }, [filteredTrades]);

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
    setSelectedPatterns([]);
    setSelectedEntryZones([]);
    setSelectedExitZones([]);
    setSelectedInteractions([]);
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
            {/* Entry Zone Tags */}
            <div style={{ background: C.inputBg, borderRadius: 6, padding: 12, border: `1px solid ${C.border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: C.green }}>Entry Zone Tags</span>
                <button onClick={() => setShowNewEntryZoneInput(!showNewEntryZoneInput)}
                  style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: 10, padding: 0 }}>
                  {showNewEntryZoneInput ? 'done' : '+ new'}
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {tagOptions.entryZone.map(tag => (
                  <button key={tag.id}
                    onClick={() => toggleTag(selectedEntryZones, setSelectedEntryZones, tag.id)}
                    style={tagBtn(selectedEntryZones.includes(tag.id), tag.color)}>
                    {tag.name}
                  </button>
                ))}
                {tagOptions.entryZone.length === 0 && (
                  <span style={{ fontSize: 11, color: C.muted, fontStyle: 'italic' }}>No zone tags defined</span>
                )}
              </div>
              {showNewEntryZoneInput && (
                <div style={{ display: 'flex', gap: 3, marginTop: 6 }}>
                  <input type="text" value={newEntryZoneName} onChange={(e) => setNewEntryZoneName(e.target.value)}
                    placeholder="e.g., Support, Resistance..."
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newEntryZoneName.trim()) {
                        addTagDefinition(newEntryZoneName.trim(), 'zone', C.green);
                        setNewEntryZoneName('');
                        setShowNewEntryZoneInput(false);
                      }
                    }}
                    style={{ background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 4, padding: '4px 8px', fontSize: 11, flex: 1 }} />
                  <button onClick={() => {
                    if (newEntryZoneName.trim()) {
                      addTagDefinition(newEntryZoneName.trim(), 'zone', C.green);
                      setNewEntryZoneName('');
                      setShowNewEntryZoneInput(false);
                    }
                  }}
                    style={{ background: C.green, color: '#000', border: 'none', borderRadius: 3, padding: '4px 10px', fontSize: 10, fontWeight: 600, cursor: 'pointer' }}>
                    Add
                  </button>
                </div>
              )}
            </div>

            {/* Exit Zone Tags */}
            <div style={{ background: C.inputBg, borderRadius: 6, padding: 12, border: `1px solid ${C.border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: C.red }}>Exit Zone Tags</span>
                <button onClick={() => setShowNewExitZoneInput(!showNewExitZoneInput)}
                  style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: 10, padding: 0 }}>
                  {showNewExitZoneInput ? 'done' : '+ new'}
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {tagOptions.exitZone.map(tag => (
                  <button key={tag.id}
                    onClick={() => toggleTag(selectedExitZones, setSelectedExitZones, tag.id)}
                    style={tagBtn(selectedExitZones.includes(tag.id), tag.color)}>
                    {tag.name}
                  </button>
                ))}
                {tagOptions.exitZone.length === 0 && (
                  <span style={{ fontSize: 11, color: C.muted, fontStyle: 'italic' }}>No zone tags defined</span>
                )}
              </div>
              {showNewExitZoneInput && (
                <div style={{ display: 'flex', gap: 3, marginTop: 6 }}>
                  <input type="text" value={newExitZoneName} onChange={(e) => setNewExitZoneName(e.target.value)}
                    placeholder="e.g., Supply, Demand..."
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newExitZoneName.trim()) {
                        addTagDefinition(newExitZoneName.trim(), 'zone', C.red);
                        setNewExitZoneName('');
                        setShowNewExitZoneInput(false);
                      }
                    }}
                    style={{ background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 4, padding: '4px 8px', fontSize: 11, flex: 1 }} />
                  <button onClick={() => {
                    if (newExitZoneName.trim()) {
                      addTagDefinition(newExitZoneName.trim(), 'zone', C.red);
                      setNewExitZoneName('');
                      setShowNewExitZoneInput(false);
                    }
                  }}
                    style={{ background: C.red, color: '#fff', border: 'none', borderRadius: 3, padding: '4px 10px', fontSize: 10, fontWeight: 600, cursor: 'pointer' }}>
                    Add
                  </button>
                </div>
              )}
            </div>

            {/* Pattern Tags */}
            <div style={{ background: C.inputBg, borderRadius: 6, padding: 12, border: `1px solid ${C.border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: C.blue }}>Pattern Tags</span>
                <button onClick={() => setShowNewPatternInput(!showNewPatternInput)}
                  style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: 10, padding: 0 }}>
                  {showNewPatternInput ? 'done' : '+ new'}
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {tagOptions.pattern.map(tag => (
                  <button key={tag.id}
                    onClick={() => toggleTag(selectedPatterns, setSelectedPatterns, tag.id)}
                    style={tagBtn(selectedPatterns.includes(tag.id), tag.color)}>
                    {tag.name}
                  </button>
                ))}
                {tagOptions.pattern.length === 0 && (
                  <span style={{ fontSize: 11, color: C.muted, fontStyle: 'italic' }}>No pattern tags defined</span>
                )}
              </div>
              {showNewPatternInput && (
                <div style={{ display: 'flex', gap: 3, marginTop: 6 }}>
                  <input type="text" value={newPatternName} onChange={(e) => setNewPatternName(e.target.value)}
                    placeholder="e.g., Engulfing, BOS..."
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newPatternName.trim()) {
                        addTagDefinition(newPatternName.trim(), 'pattern', C.blue);
                        setNewPatternName('');
                        setShowNewPatternInput(false);
                      }
                    }}
                    style={{ background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 4, padding: '4px 8px', fontSize: 11, flex: 1 }} />
                  <button onClick={() => {
                    if (newPatternName.trim()) {
                      addTagDefinition(newPatternName.trim(), 'pattern', C.blue);
                      setNewPatternName('');
                      setShowNewPatternInput(false);
                    }
                  }}
                    style={{ background: C.blue, color: '#000', border: 'none', borderRadius: 3, padding: '4px 10px', fontSize: 10, fontWeight: 600, cursor: 'pointer' }}>
                    Add
                  </button>
                </div>
              )}
            </div>

            {/* Interaction Tags */}
            <div style={{ background: C.inputBg, borderRadius: 6, padding: 12, border: `1px solid ${C.border}` }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: C.pink }}>Interaction Tags</span>
                <button onClick={() => setShowNewInteractionInput(!showNewInteractionInput)}
                  style={{ background: 'none', border: 'none', color: C.muted, cursor: 'pointer', fontSize: 10, padding: 0 }}>
                  {showNewInteractionInput ? 'done' : '+ new'}
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {tagOptions.interaction.map(tag => (
                  <button key={tag.id}
                    onClick={() => toggleTag(selectedInteractions, setSelectedInteractions, tag.id)}
                    style={tagBtn(selectedInteractions.includes(tag.id), tag.color)}>
                    {tag.name}
                  </button>
                ))}
                {tagOptions.interaction.length === 0 && (
                  <span style={{ fontSize: 11, color: C.muted, fontStyle: 'italic' }}>No interaction tags defined</span>
                )}
              </div>
              {showNewInteractionInput && (
                <div style={{ display: 'flex', gap: 3, marginTop: 6 }}>
                  <input type="text" value={newInteractionName} onChange={(e) => setNewInteractionName(e.target.value)}
                    placeholder="e.g., 1st Touch, Q2..."
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newInteractionName.trim()) {
                        addTagDefinition(newInteractionName.trim(), 'interaction', C.pink);
                        setNewInteractionName('');
                        setShowNewInteractionInput(false);
                      }
                    }}
                    style={{ background: C.bg, color: C.text, border: `1px solid ${C.border}`, borderRadius: 4, padding: '4px 8px', fontSize: 11, flex: 1 }} />
                  <button onClick={() => {
                    if (newInteractionName.trim()) {
                      addTagDefinition(newInteractionName.trim(), 'interaction', C.pink);
                      setNewInteractionName('');
                      setShowNewInteractionInput(false);
                    }
                  }}
                    style={{ background: C.pink, color: '#000', border: 'none', borderRadius: 3, padding: '4px 10px', fontSize: 10, fontWeight: 600, cursor: 'pointer' }}>
                    Add
                  </button>
                </div>
              )}
            </div>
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
                {selectedEntryZones.map(id => {
                  const tag = tagOptions.entryZone.find(t => t.id === id);
                  return <span key={`ez-${id}`} style={{ padding: '2px 6px', fontSize: 9, background: tag?.color || C.green, color: '#000', borderRadius: 2, fontWeight: 600 }}>Entry: {tag?.name || id}</span>;
                })}
                {selectedExitZones.map(id => {
                  const tag = tagOptions.exitZone.find(t => t.id === id);
                  return <span key={`xz-${id}`} style={{ padding: '2px 6px', fontSize: 9, background: tag?.color || C.red, color: '#000', borderRadius: 2, fontWeight: 600 }}>Exit: {tag?.name || id}</span>;
                })}
                {selectedPatterns.map(id => {
                  const tag = tagOptions.pattern.find(t => t.id === id);
                  return <span key={`p-${id}`} style={{ padding: '2px 6px', fontSize: 9, background: C.blue, color: '#000', borderRadius: 2, fontWeight: 600 }}>{tag?.name || id}</span>;
                })}
                {selectedInteractions.map(id => {
                  const tag = tagOptions.interaction.find(t => t.id === id);
                  return <span key={`i-${id}`} style={{ padding: '2px 6px', fontSize: 9, background: C.pink, color: '#000', borderRadius: 2, fontWeight: 600 }}>{tag?.name || id}</span>;
                })}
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
              {Object.keys(stats.tagBreakdown).length > 0 && (
                <div style={{ background: C.inputBg, borderRadius: 6, padding: 14, border: `1px solid ${C.border}` }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: C.text, marginBottom: 10 }}>Tag Breakdown</div>
                  {Object.entries(stats.tagBreakdown).map(([groupKey, tags]) => {
                    const entries = Object.entries(tags);
                    if (entries.length === 0) return null;
                    const groupLabel = groupKey === 'pattern' ? 'Patterns'
                      : groupKey === 'entryZone' ? 'Entry Zones'
                      : groupKey === 'exitZone' ? 'Exit Zones'
                      : groupKey === 'interaction' ? 'Interactions'
                      : groupKey;
                    const groupColor = groupKey === 'pattern' ? C.blue
                      : groupKey === 'entryZone' ? C.green
                      : groupKey === 'exitZone' ? C.red
                      : groupKey === 'interaction' ? C.pink
                      : C.muted;

                    return (
                      <div key={groupKey} style={{ marginBottom: 12 }}>
                        <div style={{ fontSize: 11, fontWeight: 600, color: groupColor, marginBottom: 4 }}>{groupLabel}</div>
                        <table style={{ width: '100%', fontSize: 11, borderCollapse: 'collapse' }}>
                          <thead>
                            <tr>
                              <th style={{ textAlign: 'left', padding: '3px 8px', color: C.muted, fontWeight: 600, borderBottom: `1px solid ${C.border}` }}>Tag</th>
                              <th style={{ textAlign: 'right', padding: '3px 8px', color: C.muted, fontWeight: 600, borderBottom: `1px solid ${C.border}` }}>Count</th>
                              <th style={{ textAlign: 'right', padding: '3px 8px', color: C.muted, fontWeight: 600, borderBottom: `1px solid ${C.border}` }}>Win Rate</th>
                              <th style={{ textAlign: 'right', padding: '3px 8px', color: C.muted, fontWeight: 600, borderBottom: `1px solid ${C.border}` }}>Avg RR</th>
                            </tr>
                          </thead>
                          <tbody>
                            {entries.map(([tagId, data]) => {
                              const tag = tagDefinitions.find(t => t.id === tagId);
                              return (
                                <tr key={tagId}>
                                  <td style={{ padding: '3px 8px', borderBottom: `1px solid ${C.border}` }}>
                                    <span style={{
                                      padding: '1px 5px', fontSize: 9, fontWeight: 600,
                                      background: tag?.color || groupColor, color: '#000', borderRadius: 2,
                                    }}>
                                      {tag?.name || tagId}
                                    </span>
                                  </td>
                                  <td style={{ padding: '3px 8px', textAlign: 'right', borderBottom: `1px solid ${C.border}` }}>{data.count}</td>
                                  <td style={{
                                    padding: '3px 8px', textAlign: 'right', borderBottom: `1px solid ${C.border}`,
                                    color: data.winRate >= 50 ? C.green : C.red,
                                  }}>
                                    {fmt(data.winRate, 1)}%
                                  </td>
                                  <td style={{
                                    padding: '3px 8px', textAlign: 'right', borderBottom: `1px solid ${C.border}`,
                                    color: data.avgRR >= 0 ? C.green : C.red,
                                  }}>
                                    {fmt(data.avgRR, 2)}R
                                  </td>
                                </tr>
                              );
                            })}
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

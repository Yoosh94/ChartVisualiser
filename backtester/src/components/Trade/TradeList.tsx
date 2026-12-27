import React, { useEffect, useState, useMemo, useCallback } from 'react';
import PlaybookSelect from '../Playbook/PlaybookSelect';
import TradeParts from './TradeParts';
import { cannotBeSaved, COPY_AND_RELOAD } from '../../utils/backtestStore';
import { playbookNameOf, playbookOf } from '../../utils/playbookStore';
import { useStore, type TradeShots } from '../../store/useStore';
import { hasHappened, screenshotsEnd, tradesAsOf } from '../../utils/tradeAsOf';
import { NOTE_PLACEHOLDERS, noteParts, noteText } from '../../utils/tradeNotes';
import type { Trade, TradeMetadata } from '../../types';
import { formatInZone } from '../../utils/timezone';
import { checkServer, useServerStatus } from '../../utils/serverStatus';

// ============================================================
// Helpers
// ============================================================

function formatDuration(seconds: number | undefined): string {
  if (!seconds || !isFinite(seconds)) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function formatDate(timestamp: number | undefined, ianaZone: string): string {
  if (!timestamp) return '—';
  return formatInZone(timestamp, ianaZone, true);
}

function fmt(n: number | undefined, decimals = 2): string {
  if (n === undefined || n === null || !isFinite(n)) return '—';
  return n.toFixed(decimals);
}

function truncate(s: string | undefined, max: number): string {
  if (!s) return '—';
  return s.length > max ? s.slice(0, max) + '...' : s;
}

type SortKey = keyof Trade | 'none';
type SortDir = 'asc' | 'desc';

function getSortValue(trade: Trade, key: SortKey): number | string {
  if (key === 'none') return 0;
  const val = trade[key];
  if (val === undefined || val === null) return '';
  if (val instanceof Date) return val.getTime();
  return val as number | string;
}

// ============================================================
// Styles
// ============================================================

const panelStyle: React.CSSProperties = {
  background: '#1a1a1a',
  color: '#e0e0e0',
  borderTop: '2px solid #333',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '10px 16px',
  borderBottom: '1px solid #333',
  flexShrink: 0,
};

const filterBarStyle: React.CSSProperties = {
  display: 'flex',
  gap: 10,
  alignItems: 'center',
  padding: '8px 16px',
  borderBottom: '1px solid #2a2a2a',
  flexShrink: 0,
  flexWrap: 'wrap',
};

const selectStyle: React.CSSProperties = {
  background: '#2a2a3e',
  border: '1px solid #444',
  borderRadius: 4,
  padding: '4px 8px',
  color: '#e0e0e0',
  fontSize: 12,
};

const inputStyle: React.CSSProperties = {
  background: '#2a2a3e',
  border: '1px solid #444',
  borderRadius: 4,
  padding: '4px 8px',
  color: '#e0e0e0',
  fontSize: 12,
  width: 120,
};

const tableStyle: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 12,
};

const thStyle: React.CSSProperties = {
  textAlign: 'left',
  padding: '6px 8px',
  borderBottom: '1px solid #444',
  color: '#a0a0a0',
  fontWeight: 600,
  whiteSpace: 'nowrap',
  cursor: 'pointer',
  userSelect: 'none',
};

const tdStyle: React.CSSProperties = {
  padding: '5px 8px',
  borderBottom: '1px solid #2a2a2a',
  whiteSpace: 'nowrap',
};

const btnDanger: React.CSSProperties = {
  background: '#f87171',
  color: '#fff',
  border: 'none',
  borderRadius: 3,
  padding: '2px 8px',
  cursor: 'pointer',
  fontSize: 11,
};

const closeBtn: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#a0a0a0',
  fontSize: 20,
  cursor: 'pointer',
  lineHeight: 1,
  padding: '2px 6px',
};

const summaryStyle: React.CSSProperties = {
  display: 'flex',
  gap: 20,
  padding: '8px 16px',
  borderBottom: '1px solid #333',
  fontSize: 13,
  flexShrink: 0,
};

const summaryItem: React.CSSProperties = {
  display: 'flex',
  gap: 6,
  alignItems: 'center',
};

const summaryLabel: React.CSSProperties = {
  color: '#a0a0a0',
};

const expandedRowStyle: React.CSSProperties = {
  background: '#222',
  padding: '10px 16px',
  fontSize: 12,
  lineHeight: 1.8,
};

const detailGrid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))',
  gap: '4px 24px',
};

const detailLabel: React.CSSProperties = {
  color: '#a0a0a0',
  marginRight: 6,
};

// ============================================================
// Component
// ============================================================

// ============================================================
// Editable expanded row
// ============================================================

function TradeExpandedRow({ trade }: { trade: Trade }) {
  const { playbooks, zoneTags, patternTags, interactionTags, saveTradeNotes, loadTradeScreenshots, addTagDefinition, displayTimezoneZone: timezone } = useStore();
  const { trades, candles, replayTime, selectedTicker } = useStore();
  // `trade` is what may be shown at the replay time. Screenshots and saves go by what is stored.
  const stored = trades.find(t => t.uid === trade.uid) ?? trade;
  const [isEditing, setIsEditing] = useState(false);
  // The notes that may be shown: going back hides one with the addition or exit it is about.
  const notes = noteParts(stored).filter(p => trade === stored || p.at === null || hasHappened(p.time, replayTime));
  /** What has been typed in the note boxes since the edit began, by the note's `at`. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<'failed' | 'refused' | null>(null);
  const [saving, setSaving] = useState(false);
  /** Whether the last save left out a note that was hidden. */
  const [leftOut, setLeftOut] = useState(false);
  /** The playbook chosen since the edit began, or undefined to leave it as it is. */
  const [editPlaybookUid, setEditPlaybookUid] = useState<string>();
  // Lazy-load the (potentially large) screenshots from the server only when this row is expanded.
  const [shots, setShots] = useState<TradeShots | null>(null);
  const [loadingShots, setLoadingShots] = useState(false);
  const [shotsFailed, setShotsFailed] = useState(false);
  const connection = useServerStatus(s => s.connection);   // to try again once the server is back
  const [enlarged, setEnlarged] = useState<{ url: string; label: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (trade.hasScreenshots) {
      setLoadingShots(true);
      loadTradeScreenshots(trade)
        .then((rec) => { if (!cancelled) { setShots(rec); setShotsFailed(false); setLoadingShots(false); } })
        .catch(() => {
          void checkServer();
          if (!cancelled) { setShotsFailed(true); setLoadingShots(false); }
        });
    }
    return () => { cancelled = true; };
  }, [trade.uid, trade.hasScreenshots, loadTradeScreenshots, connection]);
  const [editPatternTags, setEditPatternTags] = useState<string[]>(
    trade.metadata?.patternTags || []
  );
  const [editInteractionTags, setEditInteractionTags] = useState<string[]>(
    trade.metadata?.interactionTags || []
  );

  const [showNewPatternInput, setShowNewPatternInput] = useState(false);
  const [newPatternName, setNewPatternName] = useState('');
  const [showNewInteractionInput, setShowNewInteractionInput] = useState(false);
  const [newInteractionName, setNewInteractionName] = useState('');

  const toggleTag = (_list: string[], setList: React.Dispatch<React.SetStateAction<string[]>>, id: string) => {
    setList(prev => prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id]);
  };

  /** Notes typed before replay went back past what they are about. They have no box until it is there again. */
  const hidden = Object.keys(typed).filter(at => !notes.some(p => String(p.at) === at));

  // They can draw prices that replay has gone back to before.
  const shotsHidden = shots !== null
    && replayTime < screenshotsEnd(shots, stored.exitTime, candles, selectedTicker?.years.at(-1));

  const handleSave = async () => {
    const existingMeta = stored.metadata || { patternTags: [], entryZoneTags: [], exitZoneTags: [], interactionTags: [] };
    const metadata: TradeMetadata = {
      ...existingMeta,
      patternTags: editPatternTags,
      interactionTags: editInteractionTags,
    };

    const changed = notes.flatMap(p => (typed[String(p.at)] === undefined ? [] : [{ at: p.at, text: typed[String(p.at)] }]));
    setProblem(null);
    setSaving(true);
    const uid = useStore.getState().openBacktest?.uid;
    const saved = await saveTradeNotes(trade.uid, { metadata, playbookUid: editPlaybookUid }, changed);
    setSaving(false);
    if (!saved) {
      setProblem(uid && cannotBeSaved(uid) ? 'refused' : 'failed');
      return;
    }
    setEditPlaybookUid(undefined);
    setLeftOut(hidden.length > 0);
    setTyped(Object.fromEntries(hidden.map(at => [at, typed[at]])));
    if (!hidden.length) setIsEditing(false);
  };

  const handleCancel = () => {
    setTyped({});
    setProblem(null);
    setLeftOut(false);
    setEditPlaybookUid(undefined);
    setEditPatternTags(trade.metadata?.patternTags || []);
    setEditInteractionTags(trade.metadata?.interactionTags || []);
    setIsEditing(false);
  };

  const pnlColor = (trade.pnl ?? 0) >= 0 ? '#4ade80' : '#f87171';
  const dirColor = trade.direction === 'long' ? '#4ade80' : '#f87171';

  return (
    <div style={expandedRowStyle}>
      {/* Read-only stats grid */}
      <div style={detailGrid}>
        <div><span style={detailLabel}>Entry Time:</span>{formatDate(trade.entryTime, timezone)}</div>
        <div><span style={detailLabel}>Exit Time:</span>{formatDate(trade.exitTime, timezone)}</div>
        <div><span style={detailLabel}>Duration:</span>{formatDuration(trade.duration)}</div>
        <div><span style={detailLabel}>Direction:</span><span style={{ color: dirColor }}>{trade.direction.toUpperCase()}</span></div>
        <div><span style={detailLabel}>Entry:</span>{fmt(trade.entryPrice)}</div>
        <div><span style={detailLabel}>Exit:</span>{fmt(trade.exitPrice)}</div>
        <div><span style={detailLabel}>Stop Loss:</span>{fmt(trade.stopLoss)}</div>
        <div><span style={detailLabel}>Take Profit:</span>{fmt(trade.takeProfit)}</div>
        <div><span style={detailLabel}>P&L:</span><span style={{ color: pnlColor, fontWeight: 600 }}>{fmt(trade.pnl)}</span></div>
        <div><span style={detailLabel}>R-Multiple:</span>{fmt(trade.rMultiple)}</div>
        <div><span style={detailLabel}>Max R:R:</span>{fmt(trade.maxRR)}</div>
        <div><span style={detailLabel}>Potential Max RR:</span>{fmt(trade.potentialMaxRR)}</div>
        <div><span style={detailLabel}>Close Reason:</span>{trade.closeReason || '—'}</div>
        {trade.status === 'active' && <div><span style={detailLabel}>Open Size:</span>{fmt(trade.currentSize)}</div>}
      </div>

      <TradeParts trade={trade} />

      {/* Auto-captured chart screenshots */}
      {trade.hasScreenshots && (
        <div style={{ borderTop: '1px solid #333', marginTop: 8, paddingTop: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: '#a0a0a0', marginBottom: 6 }}>📷 Charts</div>
          {loadingShots && !shots ? (
            <div style={{ fontSize: 12, color: '#888' }}>Loading…</div>
          ) : shotsHidden ? (
            <div style={{ fontSize: 12, color: '#888' }}>Hidden, because they show prices after the replay time. Move replay on to see them.</div>
          ) : shots && (shots.chart15m || shots.chart3m || shots.chart1m) ? (
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {shots.chart15m && (
                <div onClick={() => setEnlarged({ url: shots.chart15m!, label: '15m — from 3 days before entry' })}
                  style={{ cursor: 'zoom-in' }} title="Click to enlarge">
                  <img src={shots.chart15m} alt="15m chart" style={{ width: 340, height: 'auto', display: 'block', border: '1px solid #333', borderRadius: 4 }} />
                  <div style={{ fontSize: 10, color: '#888', marginTop: 2 }}>15m · from 3d before entry</div>
                </div>
              )}
              {shots.chart3m && (
                <div onClick={() => setEnlarged({ url: shots.chart3m!, label: '3m — from ~8 hours before entry' })}
                  style={{ cursor: 'zoom-in' }} title="Click to enlarge">
                  <img src={shots.chart3m} alt="3m chart" style={{ width: 340, height: 'auto', display: 'block', border: '1px solid #333', borderRadius: 4 }} />
                  <div style={{ fontSize: 10, color: '#888', marginTop: 2 }}>3m · from ~8h before entry</div>
                </div>
              )}
              {shots.chart1m && (
                <div onClick={() => setEnlarged({ url: shots.chart1m!, label: '1m — from ~5 hours before entry' })}
                  style={{ cursor: 'zoom-in' }} title="Click to enlarge">
                  <img src={shots.chart1m} alt="1m chart" style={{ width: 340, height: 'auto', display: 'block', border: '1px solid #333', borderRadius: 4 }} />
                  <div style={{ fontSize: 10, color: '#888', marginTop: 2 }}>1m · from ~5h before entry</div>
                </div>
              )}
            </div>
          ) : shotsFailed ? (
            <div style={{ fontSize: 12, color: '#888' }}>Screenshots cannot be loaded because the server cannot be reached.</div>
          ) : (
            <div style={{ fontSize: 12, color: '#888' }}>No screenshots stored.</div>
          )}
        </div>
      )}

      {/* Full-screen image viewer */}
      {enlarged && !shotsHidden && (
        <div onClick={() => setEnlarged(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,0.88)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 20, cursor: 'zoom-out' }}>
          <div style={{ color: '#e0e0e0', marginBottom: 8, fontSize: 13 }}>{enlarged.label} — click anywhere to close</div>
          <img src={enlarged.url} alt="chart" style={{ maxWidth: '96vw', maxHeight: '86vh', border: '1px solid #333', borderRadius: 4 }} />
        </div>
      )}

      <div style={{ borderTop: '1px solid #333', marginTop: 8, paddingTop: 8 }}>
        {!isEditing ? (
          <>
            {/* Display mode */}
            <div style={{ marginBottom: 6 }}>
              <span style={detailLabel}>Playbook: </span>
              <span>{playbookNameOf(trade, playbooks) || '—'}</span>
            </div>
            {(['entry', 'exit'] as const).map(side => (
              <div key={side} style={{ marginBottom: 6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                <span style={detailLabel}>{side === 'entry' ? 'Entry note: ' : 'Exit note: '}</span>
                <span>{noteText(notes, side) || '—'}</span>
              </div>
            ))}
            {/* Show metadata tags */}
            {trade.metadata && (
              <div style={{ marginBottom: 6 }}>
                {(trade.metadata.entryZoneTags || []).length > 0 && (
                  <div style={{ marginBottom: 3 }}>
                    <span style={{ fontSize: 9, color: '#4ade80', fontWeight: 600 }}>Entry Zones: </span>
                    {trade.metadata.entryZoneTags.map(id => {
                      const tag = zoneTags.find(t => t.id === id);
                      return <span key={id} style={{ padding: '1px 5px', fontSize: 9, background: tag?.color || '#4ade80', color: '#000', borderRadius: 2, fontWeight: 600, marginRight: 3 }}>{tag?.name || id}</span>;
                    })}
                  </div>
                )}
                {(trade.metadata.exitZoneTags || []).length > 0 && (
                  <div style={{ marginBottom: 3 }}>
                    <span style={{ fontSize: 9, color: '#f87171', fontWeight: 600 }}>Exit Zones: </span>
                    {trade.metadata.exitZoneTags.map(id => {
                      const tag = zoneTags.find(t => t.id === id);
                      return <span key={id} style={{ padding: '1px 5px', fontSize: 9, background: tag?.color || '#f87171', color: '#000', borderRadius: 2, fontWeight: 600, marginRight: 3 }}>{tag?.name || id}</span>;
                    })}
                  </div>
                )}
                {(trade.metadata.patternTags || []).length > 0 && (
                  <div style={{ marginBottom: 3 }}>
                    <span style={{ fontSize: 9, color: '#4a9eff', fontWeight: 600 }}>Patterns: </span>
                    {trade.metadata.patternTags.map(id => {
                      const tag = patternTags.find(t => t.id === id);
                      return <span key={id} style={{ padding: '1px 5px', fontSize: 9, background: tag?.color || '#4a9eff', color: '#000', borderRadius: 2, fontWeight: 600, marginRight: 3 }}>{tag?.name || id}</span>;
                    })}
                  </div>
                )}
                {(trade.metadata.interactionTags || []).length > 0 && (
                  <div style={{ marginBottom: 3 }}>
                    <span style={{ fontSize: 9, color: '#f472b6', fontWeight: 600 }}>Interactions: </span>
                    {trade.metadata.interactionTags.map(id => {
                      const tag = interactionTags.find(t => t.id === id);
                      return <span key={id} style={{ padding: '1px 5px', fontSize: 9, background: tag?.color || '#f472b6', color: '#000', borderRadius: 2, fontWeight: 600, marginRight: 3 }}>{tag?.name || id}</span>;
                    })}
                  </div>
                )}
                <div style={{ fontSize: 9, color: '#a0a0a0', marginTop: 2 }}>
                  Entry: {formatInZone(trade.entryTime, timezone)}
                  {trade.exitTime && ` | Exit: ${formatInZone(trade.exitTime, timezone)}`}
                </div>
              </div>
            )}
            <button onClick={() => setIsEditing(true)} style={{
              background: '#4a9eff', color: '#fff', border: 'none', borderRadius: 4,
              padding: '5px 14px', fontSize: 12, fontWeight: 600, cursor: 'pointer',
            }}>
              Edit Trade
            </button>
          </>
        ) : (
          <>
            {/* Edit mode */}
            <label style={{ display: 'block', fontSize: 11, color: '#a0a0a0', marginBottom: 8 }}>
              Playbook{' '}
              <PlaybookSelect
                value={editPlaybookUid ?? playbookOf(trade, playbooks)?.uid} placeholder={playbookNameOf(trade, playbooks)}
                onChange={setEditPlaybookUid} style={selectStyle}
              />
            </label>
            {/* Pattern tags */}
            <div style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                <label style={{ fontSize: 11, color: '#4a9eff', fontWeight: 600 }}>Patterns</label>
                <button onClick={() => setShowNewPatternInput(!showNewPatternInput)}
                  style={{ background: 'none', border: 'none', color: '#a0a0a0', cursor: 'pointer', fontSize: 10, padding: 0 }}>
                  {showNewPatternInput ? 'done' : '+ new'}
                </button>
              </div>
              <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
                {patternTags.map(tag => {
                  const sel = editPatternTags.includes(tag.id);
                  return (
                    <button key={tag.id} onClick={() => toggleTag(editPatternTags, setEditPatternTags, tag.id)}
                      style={{
                        padding: '2px 7px', fontSize: 10, fontWeight: sel ? 600 : 400,
                        border: `1px solid ${sel ? (tag.color || '#4a9eff') : '#444'}`,
                        borderRadius: 3, cursor: 'pointer',
                        background: sel ? (tag.color || '#4a9eff') : 'transparent',
                        color: sel ? '#000' : '#a0a0a0',
                      }}>
                      {tag.name}
                    </button>
                  );
                })}
              </div>
              {showNewPatternInput && (
                <div style={{ display: 'flex', gap: 3, marginTop: 4 }}>
                  <input type="text" value={newPatternName} onChange={(e) => setNewPatternName(e.target.value)}
                    placeholder="e.g., Engulfing, BOS..."
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newPatternName.trim()) {
                        addTagDefinition(newPatternName.trim(), 'pattern', '#4a9eff');
                        setNewPatternName('');
                        setShowNewPatternInput(false);
                      }
                    }}
                    style={{ ...selectStyle, fontSize: 10, padding: '3px 6px', flex: 1 }} />
                  <button onClick={() => {
                    if (newPatternName.trim()) {
                      addTagDefinition(newPatternName.trim(), 'pattern', '#4a9eff');
                      setNewPatternName('');
                      setShowNewPatternInput(false);
                    }
                  }}
                    style={{ background: '#4a9eff', color: '#fff', border: 'none', borderRadius: 3, padding: '3px 8px', fontSize: 10, cursor: 'pointer' }}>
                    Add
                  </button>
                </div>
              )}
            </div>

            {/* Interaction tags */}
            <div style={{ marginBottom: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 }}>
                <label style={{ fontSize: 11, color: '#f472b6', fontWeight: 600 }}>Interactions</label>
                <button onClick={() => setShowNewInteractionInput(!showNewInteractionInput)}
                  style={{ background: 'none', border: 'none', color: '#a0a0a0', cursor: 'pointer', fontSize: 10, padding: 0 }}>
                  {showNewInteractionInput ? 'done' : '+ new'}
                </button>
              </div>
              <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
                {interactionTags.map(tag => {
                  const sel = editInteractionTags.includes(tag.id);
                  return (
                    <button key={tag.id} onClick={() => toggleTag(editInteractionTags, setEditInteractionTags, tag.id)}
                      style={{
                        padding: '2px 7px', fontSize: 10, fontWeight: sel ? 600 : 400,
                        border: `1px solid ${sel ? (tag.color || '#f472b6') : '#444'}`,
                        borderRadius: 3, cursor: 'pointer',
                        background: sel ? (tag.color || '#f472b6') : 'transparent',
                        color: sel ? '#000' : '#a0a0a0',
                      }}>
                      {tag.name}
                    </button>
                  );
                })}
              </div>
              {showNewInteractionInput && (
                <div style={{ display: 'flex', gap: 3, marginTop: 4 }}>
                  <input type="text" value={newInteractionName} onChange={(e) => setNewInteractionName(e.target.value)}
                    placeholder="e.g., 1st Touch, Q2..."
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newInteractionName.trim()) {
                        addTagDefinition(newInteractionName.trim(), 'interaction', '#f472b6');
                        setNewInteractionName('');
                        setShowNewInteractionInput(false);
                      }
                    }}
                    style={{ ...selectStyle, fontSize: 10, padding: '3px 6px', flex: 1 }} />
                  <button onClick={() => {
                    if (newInteractionName.trim()) {
                      addTagDefinition(newInteractionName.trim(), 'interaction', '#f472b6');
                      setNewInteractionName('');
                      setShowNewInteractionInput(false);
                    }
                  }}
                    style={{ background: '#f472b6', color: '#fff', border: 'none', borderRadius: 3, padding: '3px 8px', fontSize: 10, cursor: 'pointer' }}>
                    Add
                  </button>
                </div>
              )}
            </div>

            {/* Auto-detected zones (read-only) */}
            {trade.metadata && (
              <div style={{ marginBottom: 8 }}>
                {(trade.metadata.entryZoneTags || []).length > 0 && (
                  <div style={{ marginBottom: 2 }}>
                    <span style={{ fontSize: 9, color: '#4ade80', fontWeight: 600 }}>Entry Zones (auto): </span>
                    {trade.metadata.entryZoneTags.map(id => {
                      const tag = zoneTags.find(t => t.id === id);
                      return <span key={id} style={{ padding: '1px 5px', fontSize: 9, background: tag?.color || '#4ade80', color: '#000', borderRadius: 2, fontWeight: 600, marginRight: 2 }}>{tag?.name || id}</span>;
                    })}
                  </div>
                )}
                {(trade.metadata.exitZoneTags || []).length > 0 && (
                  <div>
                    <span style={{ fontSize: 9, color: '#f87171', fontWeight: 600 }}>Exit Zones (auto): </span>
                    {trade.metadata.exitZoneTags.map(id => {
                      const tag = zoneTags.find(t => t.id === id);
                      return <span key={id} style={{ padding: '1px 5px', fontSize: 9, background: tag?.color || '#f87171', color: '#000', borderRadius: 2, fontWeight: 600, marginRight: 2 }}>{tag?.name || id}</span>;
                    })}
                  </div>
                )}
              </div>
            )}

            {/* One box for the entry note, and one for each addition and exit */}
            {notes.map(p => {
              const label = p.kind === 'entry' ? 'Entry note' : p.kind === 'exit' ? 'Exit note'
                : `Note on the ${p.kind === 'addition' ? 'addition' : 'part closed'}, ${formatInZone(p.time, timezone, true)}`;
              return (
                <label key={String(p.at)} style={{ display: 'block', fontSize: 11, color: '#a0a0a0', marginBottom: 8 }}>
                  {label}
                  <textarea value={typed[String(p.at)] ?? p.text} readOnly={saving} placeholder={NOTE_PLACEHOLDERS[p.kind]}
                    onChange={e => setTyped({ ...typed, [String(p.at)]: e.target.value })}
                    rows={3} style={{ ...selectStyle, display: 'block', width: '100%', marginTop: 3, resize: 'vertical', fontFamily: 'inherit', fontSize: 11 }} />
                </label>
              );
            })}

            {problem && (
              <div role="alert" style={{ color: '#f87171', fontSize: 12, marginBottom: 6 }}>
                {problem === 'refused' ? COPY_AND_RELOAD
                  : 'Your changes could not be saved yet. Your text is still here, and the app keeps trying to save it, also if you press Cancel.'}
              </div>
            )}
            {leftOut && hidden.length > 0 && (
              <div role="alert" style={{ color: '#f87171', fontSize: 12, marginBottom: 6 }}>
                A note you typed is about something after the replay time, so it was not saved. Move replay on and save again, or press Cancel to drop it.
              </div>
            )}

            {/* Save/Cancel */}
            <div style={{ display: 'flex', gap: 6 }}>
              <button onClick={handleSave} disabled={saving} style={{
                background: '#4ade80', color: '#000', border: 'none', borderRadius: 4,
                padding: '5px 14px', fontSize: 12, fontWeight: 600, cursor: 'pointer',
              }}>Save</button>
              <button onClick={handleCancel} style={{
                background: '#333', color: '#e0e0e0', border: '1px solid #555', borderRadius: 4,
                padding: '5px 14px', fontSize: 12, cursor: 'pointer',
              }}>Cancel</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ============================================================
// Main component
// ============================================================

const TradeList: React.FC = () => {
  const {
    trades: storedTrades,
    candles,
    replayTime,
    openBacktest,
    displayTimezoneZone,
    playbooks,
    showTradeList,
    setShowTradeList,
    loadPlaybooks,
    removeTrade,
  } = useStore();

  // ---- Panel height ----
  const [panelHeight, setPanelHeight] = useState(400);
  const [isResizing, setIsResizing] = useState(false);

  // ---- Filters ----
  const [filterDirection, setFilterDirection] = useState<string>('all');
  const [filterResult, setFilterResult] = useState<string>('all');
  // Defaults to 'closed' to match the historical behavior (this list was hardcoded to closed-only
  // trades) — 'all'/'active'/'pending'/'cancelled' let you find a trade that never got closed
  // (e.g. the app closed mid-trade), which the old hardcoded filter made impossible to locate here.
  const [filterStatus, setFilterStatus] = useState<string>('closed');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');

  // ---- Sort ----
  const [sortKey, setSortKey] = useState<SortKey>('entryTime');
  const [sortDir, setSortDir] = useState<SortDir>('desc');

  // ---- Expanded row ----
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // ---- Delete confirmation ----
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // ---- Load on mount ----
  useEffect(() => {
    if (showTradeList) {
      loadPlaybooks();
    }
  }, [showTradeList, loadPlaybooks]);

  // ---- Resize handling ----
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
    const startY = e.clientY;
    const startHeight = panelHeight;

    const onMouseMove = (ev: MouseEvent) => {
      const delta = startY - ev.clientY;
      setPanelHeight(Math.max(200, Math.min(window.innerHeight - 100, startHeight + delta)));
    };

    const onMouseUp = () => {
      setIsResizing(false);
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }, [panelHeight]);

  // Replay can have gone back to before a trade closed or began.
  const trades = useMemo(
    () => (openBacktest ? tradesAsOf(storedTrades, candles, replayTime, displayTimezoneZone) : storedTrades),
    [openBacktest, storedTrades, candles, replayTime, displayTimezoneZone],
  );

  // ---- Filtering ----
  const filteredTrades = useMemo(() => {
    let result = [...trades];

    if (filterStatus !== 'all') {
      result = result.filter((t) => t.status === filterStatus);
    }

    if (filterDirection !== 'all') {
      result = result.filter((t) => t.direction === filterDirection);
    }

    if (filterResult === 'win') {
      result = result.filter((t) => (t.pnl ?? 0) > 0);
    } else if (filterResult === 'loss') {
      result = result.filter((t) => (t.pnl ?? 0) < 0);
    }

    if (filterDateFrom) {
      result = result.filter((t) => t.backtestDate >= filterDateFrom);
    }
    if (filterDateTo) {
      result = result.filter((t) => t.backtestDate <= filterDateTo);
    }

    return result;
  }, [trades, filterStatus, filterDirection, filterResult, filterDateFrom, filterDateTo]);

  // ---- Sorting ----
  const sortedTrades = useMemo(() => {
    if (sortKey === 'none') return filteredTrades;

    return [...filteredTrades].sort((a, b) => {
      const va = sortKey === 'playbookName' ? playbookNameOf(a, playbooks) ?? '' : getSortValue(a, sortKey);
      const vb = sortKey === 'playbookName' ? playbookNameOf(b, playbooks) ?? '' : getSortValue(b, sortKey);
      if (va < vb) return sortDir === 'asc' ? -1 : 1;
      if (va > vb) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filteredTrades, playbooks, sortKey, sortDir]);

  // ---- Summary ----
  const summary = useMemo(() => {
    const counted = filteredTrades.filter((t) => t.status !== 'cancelled');   // a cancelled order is no result
    const total = counted.length;
    const wins = counted.filter((t) => (t.pnl ?? 0) > 0).length;
    const winRate = total > 0 ? wins / total : 0;
    const totalPnl = counted.reduce((sum, t) => sum + (t.pnl ?? 0), 0);
    const totalR = counted.reduce((sum, t) => sum + (t.rMultiple ?? 0), 0);
    const avgPotentialMaxRR = total > 0
      ? counted.reduce((sum, t) => sum + (t.potentialMaxRR ?? 0), 0) / total
      : 0;
    return { total, wins, winRate, totalPnl, totalR, avgPotentialMaxRR };
  }, [filteredTrades]);

  // ---- Sort handler ----
  const handleSort = useCallback((key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  }, [sortKey]);

  const sortIndicator = (key: SortKey) => {
    if (sortKey !== key) return '';
    return sortDir === 'asc' ? ' \u25B2' : ' \u25BC';
  };

  // ---- Delete handler ----
  const handleDelete = useCallback(async (uid: string) => {
    await removeTrade(uid);
    setDeleteConfirmId(null);
    setExpandedId(null);
  }, [removeTrade]);

  // ---- Render ----
  if (!showTradeList) return null;

  return (
    <div
      style={{
        ...panelStyle,
        height: panelHeight,
        position: 'fixed',
        bottom: 0,
        left: 0,
        right: 0,
        zIndex: 1000,
      }}
    >
      {/* Resize handle */}
      <div
        style={{
          height: 5,
          cursor: 'ns-resize',
          background: isResizing ? '#4a9eff' : 'transparent',
          flexShrink: 0,
        }}
        onMouseDown={handleMouseDown}
      />

      {/* Header */}
      <div style={headerStyle}>
        <h3 style={{ margin: 0, fontSize: 16 }}>Trade List</h3>
        <button style={closeBtn} onClick={() => setShowTradeList(false)} title="Close">&times;</button>
      </div>

      {/* Summary row */}
      <div style={summaryStyle}>
        <div style={summaryItem}>
          <span style={summaryLabel}>Total:</span>
          <span style={{ fontWeight: 600 }}>{summary.total}</span>
        </div>
        <div style={summaryItem}>
          <span style={summaryLabel}>Win Rate:</span>
          <span style={{ fontWeight: 600, color: summary.winRate >= 0.5 ? '#4ade80' : '#f87171' }}>
            {(summary.winRate * 100).toFixed(1)}%
          </span>
        </div>
        <div style={summaryItem}>
          <span style={summaryLabel}>Total P&amp;L:</span>
          <span style={{ fontWeight: 600, color: summary.totalPnl >= 0 ? '#4ade80' : '#f87171' }}>
            {fmt(summary.totalPnl)}
          </span>
        </div>
        <div style={summaryItem}>
          <span style={summaryLabel} title="Sum of realized R-multiple across the filtered trades">Total R:</span>
          <span style={{ fontWeight: 600, color: summary.totalR >= 0 ? '#4ade80' : '#f87171' }}>
            {fmt(summary.totalR)}R
          </span>
        </div>
        <div style={summaryItem}>
          <span style={summaryLabel} title="Best R the trade could have reached if held to its stop, even past when you actually exited">Avg Pot. Max RR:</span>
          <span style={{ fontWeight: 600 }}>{fmt(summary.avgPotentialMaxRR)}</span>
        </div>
      </div>

      {/* Filter bar */}
      <div style={filterBarStyle}>
        <label style={{ fontSize: 11, color: '#a0a0a0' }}>Status:</label>
        <select style={selectStyle} value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
          <option value="closed">Closed</option>
          <option value="active">Active</option>
          <option value="pending">Pending</option>
          <option value="cancelled">Cancelled</option>
          <option value="all">All</option>
        </select>

        <label style={{ fontSize: 11, color: '#a0a0a0' }}>Direction:</label>
        <select style={selectStyle} value={filterDirection} onChange={(e) => setFilterDirection(e.target.value)}>
          <option value="all">All</option>
          <option value="long">Long</option>
          <option value="short">Short</option>
        </select>

        <label style={{ fontSize: 11, color: '#a0a0a0' }}>Result:</label>
        <select style={selectStyle} value={filterResult} onChange={(e) => setFilterResult(e.target.value)}>
          <option value="all">All</option>
          <option value="win">Wins</option>
          <option value="loss">Losses</option>
        </select>

        <label style={{ fontSize: 11, color: '#a0a0a0' }}>From:</label>
        <input type="date" style={inputStyle} value={filterDateFrom} onChange={(e) => setFilterDateFrom(e.target.value)} />

        <label style={{ fontSize: 11, color: '#a0a0a0' }}>To:</label>
        <input type="date" style={inputStyle} value={filterDateTo} onChange={(e) => setFilterDateTo(e.target.value)} />
      </div>

      {/* Table */}
      <div style={{ flex: 1, overflowY: 'auto', overflowX: 'auto' }}>
        <table style={tableStyle}>
          <thead>
            <tr>
              <th style={thStyle} onClick={() => handleSort('backtestDate')}>Date{sortIndicator('backtestDate')}</th>
              <th style={thStyle} onClick={() => handleSort('symbol')}>Symbol{sortIndicator('symbol')}</th>
              <th style={thStyle} onClick={() => handleSort('direction')}>Dir{sortIndicator('direction')}</th>
              <th style={thStyle} onClick={() => handleSort('entryPrice')}>Entry{sortIndicator('entryPrice')}</th>
              <th style={thStyle} onClick={() => handleSort('exitPrice')}>Exit{sortIndicator('exitPrice')}</th>
              <th style={thStyle} onClick={() => handleSort('stopLoss')}>SL{sortIndicator('stopLoss')}</th>
              <th style={thStyle} onClick={() => handleSort('takeProfit')}>TP{sortIndicator('takeProfit')}</th>
              <th style={thStyle} onClick={() => handleSort('pnl')}>P&amp;L{sortIndicator('pnl')}</th>
              <th style={thStyle} onClick={() => handleSort('maxRR')}>Max RR{sortIndicator('maxRR')}</th>
              <th style={thStyle} onClick={() => handleSort('potentialMaxRR')} title="Best R the trade could have reached if held to its stop, even past when you actually exited">Pot. Max RR{sortIndicator('potentialMaxRR')}</th>
              <th style={thStyle} onClick={() => handleSort('rMultiple')}>R-Mult{sortIndicator('rMultiple')}</th>
              <th style={thStyle} onClick={() => handleSort('duration')}>Duration{sortIndicator('duration')}</th>
              <th style={thStyle} onClick={() => handleSort('playbookName')}>Playbook{sortIndicator('playbookName')}</th>
              <th style={thStyle} onClick={() => handleSort('closeReason')}>Reason{sortIndicator('closeReason')}</th>
              <th style={thStyle}>Entry note</th>
              <th style={{ ...thStyle, cursor: 'default' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {sortedTrades.length === 0 && (
              <tr>
                <td colSpan={16} style={{ ...tdStyle, textAlign: 'center', color: '#a0a0a0', padding: 24 }}>
                  No trades match the current filters.
                </td>
              </tr>
            )}
            {sortedTrades.map((trade) => {
              const isExpanded = expandedId === trade.uid;
              const pnlColor = (trade.pnl ?? 0) >= 0 ? '#4ade80' : '#f87171';
              const dirColor = trade.direction === 'long' ? '#4ade80' : '#f87171';

              return (
                <React.Fragment key={trade.uid}>
                  <tr
                    style={{ cursor: 'pointer', background: isExpanded ? '#252540' : undefined }}
                    onClick={() => setExpandedId(isExpanded ? null : trade.uid)}
                  >
                    <td style={tdStyle}>
                      {trade.backtestDate}
                      {trade.hasScreenshots && trade.status === 'closed' && <span title="Chart screenshots saved — expand to view" style={{ marginLeft: 4 }}>📷</span>}
                    </td>
                    <td style={tdStyle}>{trade.symbol}</td>
                    <td style={{ ...tdStyle, color: dirColor, textTransform: 'uppercase', fontWeight: 500 }}>{trade.direction}</td>
                    <td style={tdStyle}>{fmt(trade.entryPrice)}</td>
                    <td style={tdStyle}>{fmt(trade.exitPrice)}</td>
                    <td style={tdStyle}>{fmt(trade.stopLoss)}</td>
                    <td style={tdStyle}>{fmt(trade.takeProfit)}</td>
                    <td style={{ ...tdStyle, color: pnlColor, fontWeight: 600 }}>{fmt(trade.pnl)}</td>
                    <td style={tdStyle}>{fmt(trade.maxRR)}</td>
                    <td style={tdStyle}>{fmt(trade.potentialMaxRR)}</td>
                    <td style={tdStyle}>{fmt(trade.rMultiple)}</td>
                    <td style={tdStyle}>{formatDuration(trade.duration)}</td>
                    <td style={tdStyle}>{playbookNameOf(trade, playbooks) || '—'}</td>
                    <td style={tdStyle}>{trade.closeReason || '—'}</td>
                    <td style={{ ...tdStyle, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis' }} title={noteText(noteParts(trade), 'entry')}>
                      {truncate(noteText(noteParts(trade), 'entry'), 30)}
                    </td>
                    <td style={tdStyle} onClick={(e) => e.stopPropagation()}>
                      {deleteConfirmId === trade.uid ? (
                        <>
                          <button style={btnDanger} onClick={() => handleDelete(trade.uid)}>Yes</button>
                          <button
                            style={{ background: '#333', color: '#e0e0e0', border: '1px solid #555', borderRadius: 3, padding: '2px 6px', cursor: 'pointer', fontSize: 11, marginLeft: 4 }}
                            onClick={() => setDeleteConfirmId(null)}
                          >
                            No
                          </button>
                        </>
                      ) : (
                        <button style={btnDanger} onClick={() => setDeleteConfirmId(trade.uid)}>Delete</button>
                      )}
                    </td>
                  </tr>

                  {/* Expanded details with edit capability */}
                  {isExpanded && (
                    <tr>
                      <td colSpan={16} style={{ padding: 0, borderBottom: '1px solid #333' }}>
                        <TradeExpandedRow trade={trade} />
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default TradeList;

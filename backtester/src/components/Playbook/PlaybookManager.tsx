import React, { useEffect, useState, useCallback } from 'react';
import { useStore } from '../../store/useStore';
import { useServerStatus } from '../../utils/serverStatus';
import type { Playbook } from '../../types';

// ============================================================
// Helpers
// ============================================================

/** When a playbook was last changed, to notice a newer copy arriving while its form is open. */
const lastChange = (pb: Playbook) => new Date(pb.updatedAt ?? pb.createdAt).getTime();

function formatDuration(seconds: number): string {
  if (!seconds || !isFinite(seconds)) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function fmt(n: number | undefined, decimals = 2): string {
  if (n === undefined || n === null || !isFinite(n)) return '—';
  return n.toFixed(decimals);
}

function pct(n: number | undefined): string {
  if (n === undefined || n === null || !isFinite(n)) return '—';
  return `${n.toFixed(1)}%`;
}

// ============================================================
// Styles
// ============================================================

const overlay: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 9999,
  background: 'rgba(0,0,0,0.7)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const modal: React.CSSProperties = {
  background: '#1a1a2e',
  color: '#e0e0e0',
  borderRadius: 8,
  width: '95vw',
  maxWidth: 1400,
  height: '90vh',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '16px 24px',
  borderBottom: '1px solid #333',
  flexShrink: 0,
};

const bodyStyle: React.CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  padding: '16px 24px',
};

const sectionTitle: React.CSSProperties = {
  fontSize: 16,
  fontWeight: 600,
  margin: '20px 0 10px',
  color: '#4a9eff',
};

const tableStyle: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 13,
};

const thStyle: React.CSSProperties = {
  textAlign: 'left',
  padding: '8px 10px',
  borderBottom: '1px solid #444',
  color: '#a0a0a0',
  fontWeight: 600,
  whiteSpace: 'nowrap',
};

const tdStyle: React.CSSProperties = {
  padding: '6px 10px',
  borderBottom: '1px solid #2a2a3e',
  whiteSpace: 'nowrap',
};

const btnPrimary: React.CSSProperties = {
  background: '#4a9eff',
  color: '#fff',
  border: 'none',
  borderRadius: 4,
  padding: '6px 14px',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 500,
};

const btnDanger: React.CSSProperties = {
  background: '#f87171',
  color: '#fff',
  border: 'none',
  borderRadius: 4,
  padding: '4px 10px',
  cursor: 'pointer',
  fontSize: 12,
};

const btnSecondary: React.CSSProperties = {
  background: '#333',
  color: '#e0e0e0',
  border: '1px solid #555',
  borderRadius: 4,
  padding: '6px 14px',
  cursor: 'pointer',
  fontSize: 13,
};

const inputStyle: React.CSSProperties = {
  background: '#2a2a3e',
  border: '1px solid #444',
  borderRadius: 4,
  padding: '6px 10px',
  color: '#e0e0e0',
  fontSize: 13,
  width: '100%',
  boxSizing: 'border-box',
};

const closeBtn: React.CSSProperties = {
  background: 'none',
  border: 'none',
  color: '#a0a0a0',
  fontSize: 24,
  cursor: 'pointer',
  lineHeight: 1,
  padding: '4px 8px',
};

// ============================================================
// Component
// ============================================================

const PlaybookManager: React.FC = () => {
  const {
    playbooks,
    playbookStats,
    statsUnavailable,
    showPlaybook,
    setShowPlaybook,
    loadPlaybooks,
    addPlaybook,
    editPlaybook,
    removePlaybook,
    refreshPlaybookStats,
    exportData,
    importData,
  } = useStore();

  // ---- Local state ----
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newRules, setNewRules] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingFrom, setEditingFrom] = useState(0);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editRules, setEditRules] = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [importDone, setImportDone] = useState<string | null>(null);

  const connection = useServerStatus((s) => s.connection);

  // ---- Load on mount, and again when the server comes back or goes away ----
  useEffect(() => {
    if (showPlaybook) {
      loadPlaybooks().then(() => refreshPlaybookStats());
    }
  }, [showPlaybook, connection, loadPlaybooks, refreshPlaybookStats]);

  // ---- Handlers ----
  const handleAdd = useCallback(async () => {
    const name = newName.trim();
    if (!name) return;
    await addPlaybook(name, newDesc.trim() || undefined, newRules.trim() || undefined);
    setNewName('');
    setNewDesc('');
    setNewRules('');
    await refreshPlaybookStats();
  }, [newName, newDesc, newRules, addPlaybook, refreshPlaybookStats]);

  const startEdit = useCallback((pb: Playbook) => {
    setMessage(null);
    setEditingFrom(lastChange(pb));
    setEditingId(pb.uid);
    setEditName(pb.name);
    setEditDesc(pb.description ?? '');
    setEditRules(pb.rules ?? '');
  }, []);

  const saveEdit = useCallback(async () => {
    if (editingId === null) return;
    const current = playbooks.find((p) => p.uid === editingId);
    if (!current || lastChange(current) !== editingFrom) {
      setMessage('This playbook was changed in another window while you were editing it. Cancel to see the latest version, then edit again.');
      return;
    }
    await editPlaybook(editingId, {
      name: editName.trim(),
      description: editDesc.trim() || undefined,
      rules: editRules.trim() || undefined,
    });
    setEditingId(null);
    await refreshPlaybookStats();
  }, [editingId, editingFrom, playbooks, editName, editDesc, editRules, editPlaybook, refreshPlaybookStats]);

  const cancelEdit = useCallback(() => setEditingId(null), []);

  const handleDelete = useCallback(async (uid: string) => {
    setMessage(await removePlaybook(uid));
    setDeleteConfirmId(null);
    await refreshPlaybookStats();
  }, [removePlaybook, refreshPlaybookStats]);

  const handleExport = useCallback(async () => {
    setMessage(null);
    let data;
    try {
      data = await exportData();
    } catch (err) {
      setMessage(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    let json;
    try {
      json = JSON.stringify(data, null, 2);
    } catch {
      setMessage('Export failed: there is too much to put in one file.');
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backtester-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [exportData]);

  const handleImport = useCallback(() => {
    setMessage(null);
    setImportDone(null);
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data.backtests && !data.trades && !data.playbooks) {
          setMessage('Invalid file: it holds no backtests, trades or playbooks.');
          return;
        }
        setEditingId(null);
        const { backtests, tradesLeftOut } = await importData(data);
        setImportDone(`Imported ${backtests} ${backtests === 1 ? 'backtest' : 'backtests'}.${
          tradesLeftOut > 0 ? ` ${tradesLeftOut} ${tradesLeftOut === 1 ? 'trade was' : 'trades were'} left out, because they belong to no backtest.` : ''}`);
        await refreshPlaybookStats();
      } catch (err) {
        setMessage(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    input.click();
  }, [importData, refreshPlaybookStats]);

  // ---- Render ----
  if (!showPlaybook) return null;

  return (
    <div style={overlay} onClick={() => setShowPlaybook(false)}>
      <div style={modal} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={headerStyle}>
          <h2 style={{ margin: 0, fontSize: 20 }}>Playbook Manager</h2>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button style={btnPrimary} onClick={handleExport}>Export JSON</button>
            <button style={btnSecondary} onClick={handleImport}>Import JSON</button>
            <button style={closeBtn} onClick={() => setShowPlaybook(false)} title="Close">&times;</button>
          </div>
        </div>

        <div style={bodyStyle}>
          {message && (
            <div style={{ background: '#3b1111', border: '1px solid #f87171', borderRadius: 4, padding: '8px 12px', marginBottom: 12, color: '#f87171', fontSize: 13 }}>
              {message}
            </div>
          )}

          {importDone && <div role="status" style={{ marginBottom: 12, color: '#4ade80', fontSize: 13 }}>{importDone}</div>}

          {/* ---- Add playbook form ---- */}
          <div style={sectionTitle}>Add Playbook</div>
          <div className="playbook-add" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr auto', gap: 8, alignItems: 'end', marginBottom: 20 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11, color: '#a0a0a0', marginBottom: 3 }}>Name *</label>
              <input style={inputStyle} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Morning Breakout" />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, color: '#a0a0a0', marginBottom: 3 }}>Description</label>
              <input style={inputStyle} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Brief description" />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, color: '#a0a0a0', marginBottom: 3 }}>Rules</label>
              <input style={inputStyle} value={newRules} onChange={(e) => setNewRules(e.target.value)} placeholder="Entry rules, criteria, etc." />
            </div>
            <button style={btnPrimary} onClick={handleAdd} disabled={!newName.trim()}>Add</button>
          </div>

          {/* ---- Playbook list ---- */}
          <div style={sectionTitle}>Playbooks ({playbooks.length})</div>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>Name</th>
                <th style={thStyle}>Description</th>
                <th style={thStyle}>Rules</th>
                <th style={thStyle}>Trades</th>
                <th style={{ ...thStyle, textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {playbooks.length === 0 && (
                <tr>
                  <td colSpan={5} style={{ ...tdStyle, textAlign: 'center', color: '#a0a0a0', padding: 20 }}>
                    No playbooks yet. Add one above.
                  </td>
                </tr>
              )}
              {playbooks.map((pb) => {
                const stats = playbookStats.find((s) => s.playbookUid === pb.uid);
                const isEditing = editingId === pb.uid;

                if (isEditing) {
                  return (
                    <tr key={pb.uid}>
                      <td style={tdStyle}>
                        <input style={{ ...inputStyle, width: 140 }} value={editName} onChange={(e) => setEditName(e.target.value)} />
                      </td>
                      <td style={tdStyle}>
                        <input style={{ ...inputStyle, width: 180 }} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
                      </td>
                      <td style={tdStyle}>
                        <input style={{ ...inputStyle, width: 260 }} value={editRules} onChange={(e) => setEditRules(e.target.value)} />
                      </td>
                      <td style={tdStyle}>{statsUnavailable ? '—' : stats?.totalTrades ?? 0}</td>
                      <td style={{ ...tdStyle, textAlign: 'right' }}>
                        <button style={{ ...btnPrimary, marginRight: 4, padding: '4px 10px', fontSize: 12 }} onClick={saveEdit}>Save</button>
                        <button style={{ ...btnSecondary, padding: '4px 10px', fontSize: 12 }} onClick={cancelEdit}>Cancel</button>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={pb.uid}>
                    <td style={{ ...tdStyle, fontWeight: 500 }}>{pb.name}</td>
                    <td style={{ ...tdStyle, color: '#a0a0a0' }}>{pb.description || '—'}</td>
                    <td style={{ ...tdStyle, color: '#a0a0a0', maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis' }}>{pb.rules || '—'}</td>
                    <td style={tdStyle}>{statsUnavailable ? '—' : stats?.totalTrades ?? 0}</td>
                    <td style={{ ...tdStyle, textAlign: 'right' }}>
                      {deleteConfirmId === pb.uid ? (
                        <>
                          <span style={{ color: '#f87171', fontSize: 12, marginRight: 6 }}>Delete?</span>
                          <button style={{ ...btnDanger, marginRight: 4 }} onClick={() => handleDelete(pb.uid)}>Yes</button>
                          <button style={{ ...btnSecondary, padding: '4px 10px', fontSize: 12 }} onClick={() => setDeleteConfirmId(null)}>No</button>
                        </>
                      ) : (
                        <>
                          <button style={{ ...btnSecondary, padding: '4px 10px', fontSize: 12, marginRight: 4 }} onClick={() => startEdit(pb)}>Edit</button>
                          <button style={{ ...btnDanger }} onClick={() => setDeleteConfirmId(pb.uid)}>Delete</button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {/* ---- Statistics table ---- */}
          <div style={sectionTitle}>Statistics</div>
          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>Playbook</th>
                  <th style={thStyle}>Trades</th>
                  <th style={thStyle}>Wins</th>
                  <th style={thStyle}>Losses</th>
                  <th style={thStyle}>Win Rate</th>
                  <th style={thStyle}>Avg Win</th>
                  <th style={thStyle}>Avg Loss</th>
                  <th style={thStyle}>Profit Factor</th>
                  <th style={thStyle}>Avg R:R</th>
                  <th style={thStyle}>Max R:R</th>
                  <th style={thStyle}>Avg Max R:R</th>
                  <th style={thStyle}>Expectancy</th>
                  <th style={thStyle}>Largest Win</th>
                  <th style={thStyle}>Largest Loss</th>
                  <th style={thStyle}>Consec. Wins</th>
                  <th style={thStyle}>Consec. Losses</th>
                  <th style={thStyle}>Avg Duration</th>
                  <th style={thStyle}>Total P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {playbookStats.length === 0 && (
                  <tr>
                    <td colSpan={18} style={{ ...tdStyle, textAlign: 'center', color: statsUnavailable ? '#f87171' : '#a0a0a0', padding: 20 }}>
                      {statsUnavailable
                        ? 'Results cannot be loaded, because the server cannot be reached.'
                        : 'No statistics available. Complete some trades first.'}
                    </td>
                  </tr>
                )}
                {playbookStats.map((s) => {
                  const isAllRow = s.playbookUid === 'all';
                  const rowBg = isAllRow ? 'rgba(74, 158, 255, 0.08)' : undefined;
                  const rowWeight = isAllRow ? 600 : 400;

                  return (
                    <tr key={s.playbookUid} style={{ background: rowBg, fontWeight: rowWeight }}>
                      <td style={{ ...tdStyle, fontWeight: 500, color: isAllRow ? '#4a9eff' : '#e0e0e0' }}>{s.playbookName}</td>
                      <td style={tdStyle}>{s.totalTrades}</td>
                      <td style={{ ...tdStyle, color: '#4ade80' }}>{s.wins}</td>
                      <td style={{ ...tdStyle, color: '#f87171' }}>{s.losses}</td>
                      <td style={tdStyle}>{pct(s.winRate)}</td>
                      <td style={{ ...tdStyle, color: '#4ade80' }}>{fmt(s.avgWin)}</td>
                      <td style={{ ...tdStyle, color: '#f87171' }}>{fmt(s.avgLoss)}</td>
                      <td style={tdStyle}>{fmt(s.profitFactor)}</td>
                      <td style={tdStyle}>{fmt(s.avgRR)}</td>
                      <td style={tdStyle}>{fmt(s.maxRR)}</td>
                      <td style={tdStyle}>{fmt(s.avgMaxRR)}</td>
                      <td style={{ ...tdStyle, color: s.expectancy >= 0 ? '#4ade80' : '#f87171' }}>{fmt(s.expectancy)}</td>
                      <td style={{ ...tdStyle, color: '#4ade80' }}>{fmt(s.largestWin)}</td>
                      <td style={{ ...tdStyle, color: '#f87171' }}>{fmt(s.largestLoss)}</td>
                      <td style={tdStyle}>{s.consecutiveWins}</td>
                      <td style={tdStyle}>{s.consecutiveLosses}</td>
                      <td style={tdStyle}>{formatDuration(s.avgDuration)}</td>
                      <td style={{ ...tdStyle, color: s.totalPnl >= 0 ? '#4ade80' : '#f87171', fontWeight: 600 }}>{fmt(s.totalPnl)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PlaybookManager;

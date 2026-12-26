import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { useStore } from '../../store/useStore';
import type { BacktestForm } from '../../utils/backtestForm';
import { useServerStatus } from '../../utils/serverStatus';
import { formatInZone } from '../../utils/timezone';

const muted = '#a0a0a0';
const page: CSSProperties = { flex: 1, overflowY: 'auto', padding: '24px 32px', color: '#e0e0e0', fontSize: 13 };
const panel: CSSProperties = { maxWidth: 960, margin: '0 auto' };
const cell: CSSProperties = { textAlign: 'left', padding: '8px 10px', borderBottom: '1px solid #2a2a2a' };
const headCell: CSSProperties = { ...cell, color: muted, fontWeight: 600 };
const input: CSSProperties = {
  background: '#0d0d0d', border: '1px solid #333', borderRadius: 4, padding: '6px 8px', color: '#e0e0e0', fontSize: 13,
  width: '100%', colorScheme: 'dark',
};
const button: CSSProperties = {
  background: '#4a9eff', color: '#fff', border: 'none', borderRadius: 4, padding: '6px 14px', fontSize: 13, fontWeight: 600,
};
const quietButton: CSSProperties = { ...button, background: 'transparent', color: '#ddd', border: '1px solid #333', marginRight: 8 };
const field: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, color: muted, fontSize: 12 };

const emptyForm: BacktestForm = { name: '', symbol: '', playbookUid: '', startDate: '', commission: '' };

/** The first screen: the saved backtests, to open, rename or delete, and the form to start one. */
export default function BacktestList() {
  const {
    backtests, playbooks, availableTickers, displayTimezoneZone, loadBacktests, createBacktest, openSavedBacktest,
    renameBacktest, deleteBacktest,
  } = useStore();
  const connection = useServerStatus((s) => s.connection);
  const [form, setForm] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);
  /** What the user is waiting for, or null. */
  const [busy, setBusy] = useState<string | null>(null);
  /** The backtest being renamed, and its new name as typed. */
  const [renaming, setRenaming] = useState<{ uid: string; name: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => { void loadBacktests(); }, [loadBacktests]);

  const run = async (doing: string, action: () => Promise<string | null>) => {
    setBusy(doing);
    setProblem(null);
    const failed = await action();
    setProblem(failed);
    setBusy(null);
    return failed === null;
  };
  const rename = async () => {
    if (!renaming || busy) return;
    if (await run('Renaming...', () => renameBacktest(renaming.uid, renaming.name))) setRenaming(null);
  };
  const cancelRename = () => {
    setRenaming(null);
    setProblem(null);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run('Opening...', () => createBacktest(form));
  };
  const set = (key: keyof BacktestForm) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const cursor = busy ? 'wait' : 'pointer';

  return (
    <div style={page}>
      <div style={panel}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <h2 style={{ fontSize: 18 }}>Backtests</h2>
          <button style={{ ...button, cursor }} disabled={!!busy} onClick={() => { setShowForm(!showForm); setProblem(null); }}>
            {showForm ? 'Cancel' : 'New backtest'}
          </button>
        </div>

        {showForm && (
          <form onSubmit={submit} noValidate style={{ border: '1px solid #2a2a2a', borderRadius: 6, padding: 16, marginBottom: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 2fr 2fr', gap: 12, marginBottom: 12 }}>
              <label style={field}>Name<input style={input} value={form.name} onChange={set('name')} autoFocus /></label>
              <label style={field}>Instrument
                <select style={input} value={form.symbol} onChange={set('symbol')}>
                  <option value="">Choose</option>
                  {availableTickers.map(t => <option key={t.symbol} value={t.symbol}>{t.symbol} - {t.name}</option>)}
                </select>
              </label>
              <label style={field}>Playbook
                <select style={input} value={form.playbookUid} onChange={set('playbookUid')}>
                  <option value="">Choose</option>
                  {playbooks.map(p => <option key={p.uid} value={p.uid}>{p.name}</option>)}
                </select>
              </label>
              <label style={field}>Start date<input style={input} type="date" value={form.startDate} onChange={set('startDate')} /></label>
              <label style={field}>Commission (US dollars per lot, round trip)
                <input style={input} type="number" step="any" value={form.commission} onChange={set('commission')} />
              </label>
            </div>
            {playbooks.length === 0 && <p style={{ color: muted, marginBottom: 12 }}>Add a playbook first, with the Playbook button above.</p>}
            <button type="submit" style={{ ...button, cursor }} disabled={!!busy}>Start</button>
          </form>
        )}

        {problem && <div role="alert" style={{ color: '#f87171', marginBottom: 12 }}>{problem}</div>}
        {busy && <div style={{ color: muted, marginBottom: 12 }}>{busy}</div>}

        {backtests === null && (
          <p style={{ color: muted }}>{connection === 'down' ? 'The backtests could not be loaded.' : 'Loading backtests...'}</p>
        )}
        {backtests?.length === 0 && !showForm && <p style={{ color: muted }}>No backtests yet.</p>}
        {backtests && backtests.length > 0 && (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                {['Name', 'Instrument', 'Playbook', 'Replay time', ''].map(h => <th key={h} style={headCell}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {backtests.map(b => (
                <tr key={b.uid}>
                  <td style={{ ...cell, fontWeight: 600 }}>
                    {renaming?.uid === b.uid ? (
                      <input
                        style={input} value={renaming.name} aria-label="New name" autoFocus
                        onChange={e => setRenaming({ uid: b.uid, name: e.target.value })}
                        onKeyDown={e => {
                          if (e.key === 'Enter') void rename();
                          if (e.key === 'Escape') cancelRename();
                        }}
                      />
                    ) : b.name}
                  </td>
                  <td style={cell}>{b.symbol}</td>
                  <td style={cell}>{playbooks.find(p => p.uid === b.playbookUid)?.name ?? '—'}</td>
                  <td style={cell}>{formatInZone(b.replayTime, displayTimezoneZone, true)}</td>
                  <td style={{ ...cell, textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {renaming?.uid === b.uid ? (
                      <>
                        <button style={{ ...quietButton, cursor }} disabled={!!busy} onClick={cancelRename}>Cancel</button>
                        <button style={{ ...button, cursor }} disabled={!!busy} onClick={() => void rename()}>Save</button>
                      </>
                    ) : (
                      <>
                        <button style={{ ...quietButton, cursor }} disabled={!!busy} onClick={() => { setRenaming({ uid: b.uid, name: b.name }); setProblem(null); }}>Rename</button>
                        <button style={{ ...quietButton, cursor }} disabled={!!busy} onClick={() => void run('Deleting...', () => deleteBacktest(b.uid, q => window.confirm(q)))}>Delete</button>
                        <button style={{ ...button, cursor }} disabled={!!busy} onClick={() => void run('Opening...', () => openSavedBacktest(b.uid))}>Open</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

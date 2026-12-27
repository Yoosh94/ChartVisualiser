// Tags from notes: the check of 20 notes, accepting it, and what is waiting.

import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useTagging, type CheckItem, type CheckRun } from '../../utils/tagging';

const button: CSSProperties = {
  background: '#2a2a3e', color: '#e0e0e0', border: '1px solid #444', borderRadius: 4, padding: '3px 10px', fontSize: 11, cursor: 'pointer',
};
const cell: CSSProperties = { borderTop: '1px solid #333', padding: '4px 6px', verticalAlign: 'top', textAlign: 'left' };

const keyOf = (item: CheckItem) => `${item.side}\n${item.text}`;

function result(run: CheckRun, note: CheckItem): string {
  const item = run.items.find(i => keyOf(i) === keyOf(note));
  if (!item) return '';
  if (item.error) return `Not tagged: ${item.error}`;
  if (!item.tags) return run.problem ? '' : '…';
  return item.tags.length ? item.tags.join(', ') : 'No tags';
}

export default function TaggingPanel() {
  const status = useTagging(s => s.status);
  const check = useTagging(s => s.check);
  const error = useTagging(s => s.error);
  const [chosen, setChosen] = useState('');
  const running = check?.running ?? false;

  useEffect(() => {
    useTagging.setState({ error: null });
    void useTagging.getState().loadStatus();
    void useTagging.getState().loadCheck();
  }, []);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void useTagging.getState().loadCheck(), 1000);
    return () => clearInterval(timer);
  }, [running]);

  if (!status) return null;
  const runs = check?.runs ?? [];
  const latest = runs.at(-1);
  const names = [...new Set([status.model, ...(check?.models ?? []).map(m => m.replace(/:latest$/, ''))])];
  const model = chosen || status.model;
  const failed = Object.values(status.failed).reduce((n, notes) => n + notes.length, 0);
  const lastError = Object.values(status.failed).flat().at(-1)?.error;
  const unchecked = status.problem?.kind === 'unchecked';
  const problem = error ?? status.problem?.message ?? latest?.problem ?? check?.problem;

  return (
    <section aria-label="Tags from notes" style={{ borderTop: '1px solid #333', marginTop: 12, paddingTop: 12, fontSize: 12 }}>
      <h3 style={{ fontSize: 13, margin: '0 0 6px' }}>Tags from notes</h3>
      <p style={{ margin: '0 0 8px', color: '#bbb' }}>
        {status.accepted && !unchecked
          ? `On, with ${status.model}. ${status.waiting === 0 ? 'No note is waiting.' : `${status.waiting} ${status.waiting === 1 ? 'note is' : 'notes are'} waiting to be tagged.`}`
          : unchecked ? 'Paused.' : 'Off. No trade is tagged until you have checked the tags for 20 notes and accepted them. The check adds nothing to your tags or trades.'}
      </p>
      {failed > 0 && (
        <p style={{ margin: '0 0 8px', color: '#fbbf24' }}>
          {failed} {failed === 1 ? 'note was' : 'notes were'} not tagged after three tries{lastError ? ` (last error: ${lastError})` : ''}.{' '}
          <button style={button} onClick={() => void useTagging.getState().retry()}>Retry all</button>
        </p>
      )}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <label>
          Model{' '}
          <select value={model} onChange={e => setChosen(e.target.value)} disabled={running} style={button}>
            {names.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <button style={button} disabled={running} onClick={() => void useTagging.getState().startCheck(model)}>
          {running && latest ? `Checking ${latest.done} of ${latest.total}…` : 'Check 20 notes'}
        </button>
      </div>
      {status.envModel && <p style={{ margin: '6px 0 0', color: '#888' }}>TAGGING_MODEL in backtester/.env sets the model used: {status.envModel}.</p>}
      {problem && <div role="alert" style={{ color: '#f87171', marginTop: 8 }}>{problem}</div>}
      {latest && (
        <>
          <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
            <thead>
              <tr>
                <th style={cell}>Note</th>
                {runs.map(run => <th key={run.model} style={cell}>{run.model}</th>)}
              </tr>
            </thead>
            <tbody>
              {latest.items.map((note, i) => (
                <tr key={i}>
                  <td style={{ ...cell, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    <span style={{ color: note.side === 'entry' ? '#4ade80' : '#f87171' }}>{note.side === 'entry' ? 'Entry' : 'Exit'}</span>
                    {note.sample && <span style={{ color: '#888' }}> (sample)</span>}: {note.text}
                  </td>
                  {runs.map(run => <td key={run.model} style={cell}>{result(run, note)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {runs.filter(run => run.done === run.total).map(run => (
              <button key={run.model} style={{ ...button, borderColor: '#4ade80' }} onClick={() => {
                if (!confirm(`Tag every trade that has a note, with ${run.model}?`)) return;
                void useTagging.getState().accept(run.model);
              }}>
                Tags are good: tag my trades with {run.model}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

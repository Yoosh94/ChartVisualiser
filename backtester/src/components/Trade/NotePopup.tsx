// Asks for the note that is due, over the charts. Several are asked for one after another. While it is up
// nothing behind it can be used, so replay cannot move on before the note is written.

import { useEffect, useState, type CSSProperties } from 'react';
import { useStore } from '../../store/useStore';
import { playbookNameOf } from '../../utils/playbookStore';
import { loadReminders, saveReminders } from '../../utils/reminderStore';
import { formatInZone } from '../../utils/timezone';
import type { NotePrompt, PromptKind } from '../../utils/tradeNotes';

const TITLES: Record<PromptKind, string> = {
  entry: 'Entry note', addition: 'Note on the addition', stopOut: 'Note on the stop-out', exit: 'Exit note',
};

const field: CSSProperties = {
  width: '100%', boxSizing: 'border-box', background: '#0d0d0d', border: '1px solid #444', borderRadius: 4,
  color: '#e0e0e0', fontSize: 13, fontFamily: 'inherit', padding: 8, resize: 'vertical',
};
const button: CSSProperties = {
  border: '1px solid #444', borderRadius: 4, background: '#222', color: '#ddd', fontSize: 12, fontWeight: 600,
  padding: '6px 14px', cursor: 'pointer',
};

/** The user's reminder list, beside the box, and the way to change it. */
function Reminders() {
  /** Null until it is loaded. */
  const [items, setItems] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [typed, setTyped] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadReminders().then(
      list => { if (!cancelled) setItems(list); },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => { cancelled = true; };
  }, []);

  return (
    <div aria-label="Reminders" role="group" style={{ width: 180, flexShrink: 0, fontSize: 12, color: '#bbb' }}>
      <div style={{ fontWeight: 600, color: '#888', marginBottom: 4 }}>Reminders</div>
      {failed && <div>The list could not be loaded.</div>}
      {typed !== null ? (
        <>
          <textarea aria-label="Reminder list, one to a line" rows={6} value={typed} autoFocus
            onChange={e => setTyped(e.target.value)} style={field} />
          <button style={{ ...button, marginTop: 4 }} onClick={() => { setItems(saveReminders(typed)); setTyped(null); }}>
            Save list
          </button>
        </>
      ) : items && (
        <>
          <ul style={{ margin: '0 0 6px', paddingLeft: 18, overflowWrap: 'anywhere' }}>
            {items.map((item, i) => <li key={i}>{item}</li>)}
          </ul>
          <button style={button} onClick={() => setTyped(items.join('\n'))}>Change list</button>
        </>
      )}
    </div>
  );
}

function Ask({ prompt }: { prompt: NotePrompt }) {
  const trade = useStore(s => s.trades.find(t => t.uid === prompt.uid));
  const playbooks = useStore(s => s.playbooks);
  const zone = useStore(s => s.displayTimezoneZone);
  const [text, setText] = useState('');
  const [state, setState] = useState<'typing' | 'saving' | 'failed'>('typing');
  const dismiss = () => useStore.getState().dismissNote(prompt.id);

  if (!trade) return null;
  const action = prompt.at === null ? trade.actions?.find(a => a.type === 'filled') : trade.actions?.[prompt.at];
  const size = trade.legs?.reduce((sum, l) => (l.type === 'entry' || l.type === 'reentry' ? sum + l.size : sum), 0) ?? 0;
  const name = `${trade.direction.toUpperCase()} ${size.toFixed(2)} · ${playbookNameOf(trade, playbooks) ?? 'No playbook'}`;
  const forEntry = prompt.kind === 'entry' || prompt.kind === 'addition';

  const save = async () => {
    if (!text.trim()) return dismiss();
    setState('saving');
    if (await useStore.getState().saveNote(prompt.id, text)) dismiss();
    else setState('failed');
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(0,0,0,0.2)' }}>
      <div
        role="dialog" aria-modal="true" aria-label={`${TITLES[prompt.kind]}: ${name}`}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save();
          // Not once something is typed, which it would throw away.
          else if (e.key === 'Escape' && !text) dismiss();
        }}
        style={{
          position: 'absolute', top: '18%', left: '50%', transform: 'translateX(-50%)', width: forEntry ? 560 : 420,
          maxWidth: 'calc(100% - 32px)', maxHeight: '70%', overflowY: 'auto', boxSizing: 'border-box', padding: 16,
          background: '#161616', border: '1px solid #444', borderRadius: 8, color: '#e0e0e0',
          boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
        }}
      >
        <div style={{ fontSize: 14, fontWeight: 700 }}>{TITLES[prompt.kind]}</div>
        <div style={{ fontSize: 12, color: trade.direction === 'long' ? '#4ade80' : '#f87171', margin: '2px 0 10px' }}>
          {name}
          {action && <span style={{ color: '#888' }}> · {action.price?.toFixed(2)} at {formatInZone(action.time, zone, true)}</span>}
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <textarea aria-label={TITLES[prompt.kind]} autoFocus rows={7} value={text}
            placeholder={forEntry ? 'What do you think now?' : 'What happened, and how did it feel?'}
            onChange={e => setText(e.target.value)} style={{ ...field, flex: 1, minWidth: 0 }} />
          {forEntry && <Reminders />}
        </div>
        {state === 'failed' && (
          <div role="alert" style={{ color: '#f87171', fontSize: 12, marginTop: 8 }}>
            The note could not be saved. Your text is still here: try again.
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button style={button} onClick={dismiss}>Close</button>
          <button style={{ ...button, background: '#4a9eff', borderColor: '#4a9eff', color: '#fff' }}
            disabled={state === 'saving'} onClick={() => void save()}>
            Save note
          </button>
        </div>
      </div>
    </div>
  );
}

export default function NotePopup() {
  const prompt = useStore(s => s.notePrompts[0]);
  return prompt ? <Ask key={prompt.id} prompt={prompt} /> : null;
}

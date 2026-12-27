// The shared list of entry and exit tags: add, rename and delete.

import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useTags } from '../../utils/tagStore';
import TaggingPanel from './TaggingPanel';
import type { TagSide } from '../../types';

const input: CSSProperties = {
  flex: 1, minWidth: 0, background: '#0f0f0f', color: '#e0e0e0', border: '1px solid #444', borderRadius: 4, padding: '4px 8px', fontSize: 12,
};
const button: CSSProperties = {
  background: '#2a2a3e', color: '#e0e0e0', border: '1px solid #444', borderRadius: 4, padding: '3px 10px', fontSize: 11, cursor: 'pointer',
};
const row: CSSProperties = { display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 };

function Column({ side }: { side: TagSide }) {
  const all = useTags(s => s.tags);
  const tags = all.filter(t => t.side === side);
  const [name, setName] = useState('');
  /** The tag being renamed, with what has been typed. */
  const [editing, setEditing] = useState<{ uid: string; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const title = side === 'entry' ? 'Entry tags' : 'Exit tags';

  /** The typed text stays unless the server saved it. */
  const run = async (save: () => Promise<boolean>, done: () => void) => {
    setSaving(true);
    if (await save()) done();
    setSaving(false);
  };

  return (
    <section aria-label={title} style={{ flex: 1, minWidth: 0 }}>
      <h3 style={{ fontSize: 13, margin: '0 0 8px', color: side === 'entry' ? '#4ade80' : '#f87171' }}>{title}</h3>
      {tags.length === 0 && <div style={{ fontSize: 12, color: '#888', marginBottom: 6 }}>None yet.</div>}
      {tags.map(tag => editing?.uid === tag.uid ? (
        <form key={tag.uid} style={row} onSubmit={e => {
          e.preventDefault();
          void run(() => useTags.getState().renameTag(tag.uid, editing.name), () => setEditing(null));
        }}>
          <input autoFocus aria-label={`New name for ${tag.name}`} value={editing.name}
            onChange={e => setEditing({ uid: tag.uid, name: e.target.value })} style={input} />
          <button type="submit" disabled={saving} style={button}>Save</button>
          <button type="button" onClick={() => setEditing(null)} style={button}>Cancel</button>
        </form>
      ) : (
        <div key={tag.uid} style={row}>
          <span style={{ flex: 1, fontSize: 12, overflowWrap: 'anywhere' }}>{tag.name}</span>
          <button onClick={() => setEditing({ uid: tag.uid, name: tag.name })} style={button} aria-label={`Rename ${tag.name}`}>Rename</button>
          <button disabled={saving} style={button} aria-label={`Delete ${tag.name}`} onClick={() => {
            if (!confirm(`Delete the ${side} tag "${tag.name}"? It goes from every trade that has it.`)) return;
            void run(() => useTags.getState().deleteTag(tag.uid), () => {});
          }}>Delete</button>
        </div>
      ))}
      <form style={row} onSubmit={e => {
        e.preventDefault();
        void run(() => useTags.getState().createTag(side, name), () => setName(''));
      }}>
        <input aria-label={`New ${side} tag`} placeholder={`New ${side} tag`} value={name} onChange={e => setName(e.target.value)} style={input} />
        <button type="submit" disabled={saving || !name.trim()} style={button}>Add</button>
      </form>
    </section>
  );
}

export default function TagManager() {
  const open = useTags(s => s.managerOpen);
  const error = useTags(s => s.error);
  const close = () => useTags.getState().setManagerOpen(false);

  // To show what the other window has changed.
  useEffect(() => { if (open) void useTags.getState().load(); }, [open]);

  if (!open) return null;
  return (
    <div onClick={close} style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div role="dialog" aria-label="Tags" onClick={e => e.stopPropagation()}
        style={{ background: '#1a1a2e', color: '#e0e0e0', borderRadius: 8, padding: 20, width: 620, maxWidth: '95vw', maxHeight: '85vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <span style={{ fontSize: 16, fontWeight: 700 }}>Tags</span>
          <button onClick={close} aria-label="Close tags" style={{ ...button, border: 'none', background: 'none', fontSize: 20 }}>&times;</button>
        </div>
        {error && <div role="alert" style={{ color: '#f87171', fontSize: 12, marginBottom: 10 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 20 }}>
          <Column side="entry" />
          <Column side="exit" />
        </div>
        <TaggingPanel />
      </div>
    </div>
  );
}

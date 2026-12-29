// Asks for the note that is due, over the charts. Several are asked for one after another. While it is up
// nothing behind it can be used, so replay cannot move on before the note is written. It can be dragged by
// its heading to see the chart underneath. On an exit or stop-out it can show the candles that came after.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useStore } from '../../store/useStore';
import { canLookFrom, hasLaterPrices, lookUntilOf } from '../../utils/lookAhead';
import { cannotBeSaved, COPY_AND_RELOAD } from '../../utils/backtestStore';
import { playbookNameOf } from '../../utils/playbookStore';
import { keepInWindow, type Point } from '../../utils/popupPosition';
import { loadReminders, saveReminders } from '../../utils/reminderStore';
import { formatInZone, isNyseRegularHours } from '../../utils/timezone';
import { NOTE_PLACEHOLDERS, type NotePrompt, type PromptKind } from '../../utils/tradeNotes';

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

/** Where the pop-up was last dragged to. The next one opens there, until the page is reloaded. */
let movedTo: Point | null = null;

/** Lets the pop-up be dragged by its heading. `at` stays null until it has been. */
function useDrag() {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(movedTo);
  /** Where the pointer holds the box, from its top left, while it is being dragged. */
  const held = useRef<Point | null>(null);

  const inWindow = (point: Point) => keepInWindow(point,
    { width: box.current?.offsetWidth ?? 0, height: box.current?.offsetHeight ?? 0 },
    { width: window.innerWidth, height: window.innerHeight });

  // A pop-up of another width, one that grows, or a smaller window, must not leave it over the edge. This
  // leaves `movedTo` alone, so that it goes back there when there is room again.
  useLayoutEffect(() => {
    const fit = () => { if (movedTo) setAt(inWindow(movedTo)); };
    fit();
    window.addEventListener('resize', fit);
    const grown = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    if (box.current) grown?.observe(box.current);
    return () => { window.removeEventListener('resize', fit); grown?.disconnect(); };
  }, []);

  const release = () => { held.current = null; };
  const handle = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !box.current) return;
      // Leaves the cursor in the note, and selects no text while dragging.
      e.preventDefault();
      const { left, top } = box.current.getBoundingClientRect();
      held.current = { x: e.clientX - left, y: e.clientY - top };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!held.current) return;
      movedTo = inWindow({ x: e.clientX - held.current.x, y: e.clientY - held.current.y });
      setAt(movedTo);
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
  };
  return { box, at, handle };
}

/** The user's reminder list, beside the box, and the way to change it. `typed` is the list being changed. */
function Reminders({ typed, setTyped }: { typed: string | null; setTyped: (typed: string | null) => void }) {
  /** Null until it is loaded. */
  const [items, setItems] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadReminders().then(
      list => { if (!cancelled) setItems(list); },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => { cancelled = true; };
  }, []);

  const saveList = () => {
    if (typed === null) return;
    setItems(saveReminders(typed));
    setTyped(null);
  };

  return (
    <div aria-label="Reminders" role="group" style={{ width: 180, flexShrink: 0, fontSize: 12, color: '#bbb' }}>
      <div style={{ fontWeight: 600, color: '#888', marginBottom: 4 }}>Reminders</div>
      {failed && <div>The list could not be loaded.</div>}
      {typed !== null ? (
        <>
          <textarea aria-label="Reminder list, one to a line" rows={6} value={typed} autoFocus
            onChange={e => setTyped(e.target.value)} style={field}
            // These keys are about the list, not about the pop-up around it.
            onKeyDown={e => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveList();
              // Not once the list is changed, which it would throw away.
              else if (e.key === 'Escape') { if (typed === items?.join('\n')) setTyped(null); }
              else return;
              e.stopPropagation();
            }} />
          <button style={{ ...button, marginTop: 4 }} onClick={saveList}>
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
  const [state, setState] = useState<'typing' | 'saving' | 'failed' | 'refused'>('typing');
  /** The reminder list while it is being changed. */
  const [list, setList] = useState<string | null>(null);
  const dismiss = () => useStore.getState().dismissNote(prompt.id);
  const { box, at, handle } = useDrag();
  const looks = canLookFrom(prompt.kind);
  const looking = useStore(s => lookUntilOf(s) !== null);
  const more = useStore(s => looks && hasLaterPrices(s.candles, lookUntilOf(s) ?? s.replayTime,
    c => s.showExtendedHours || isNyseRegularHours(c.time), s.selectedTicker?.years, s.loadedYears));
  const [lookState, setLookState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const lookFurther = async () => {
    setLookState('loading');
    setLookState(await useStore.getState().showNextCandles() ? 'idle' : 'failed');
  };

  if (!trade) return null;
  const action = prompt.at === null ? trade.actions?.find(a => a.type === 'filled') : trade.actions?.[prompt.at];
  const size = trade.legs?.reduce((sum, l) => (l.type === 'entry' || l.type === 'reentry' ? sum + l.size : sum), 0) ?? 0;
  const name = `${trade.direction.toUpperCase()} ${size.toFixed(2)} · ${playbookNameOf(trade, playbooks) ?? 'No playbook'}`;
  const forEntry = prompt.kind === 'entry' || prompt.kind === 'addition';

  const save = async () => {
    if (state === 'saving') return;
    // Closing the pop-up would drop a list still being changed.
    if (list !== null) saveReminders(list);
    setList(null);
    if (!text.trim()) return dismiss();
    setState('saving');
    const uid = useStore.getState().openBacktest?.uid;
    if (await useStore.getState().saveNote(prompt.id, text)) dismiss();
    else setState(uid && cannotBeSaved(uid) ? 'refused' : 'failed');
  };

  return (
    // Not dimmed while looking, so that the candles are read as they are.
    <div style={{ position: 'fixed', inset: 0, zIndex: 10001, background: looking ? 'transparent' : 'rgba(0,0,0,0.2)' }}>
      <div
        ref={box} role="dialog" aria-modal="true" aria-label={`${TITLES[prompt.kind]}: ${name}`}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save();
          // Not once something is typed, which it would throw away.
          else if (e.key === 'Escape' && !text && list === null) dismiss();
        }}
        style={{
          // While looking it goes to the bottom left, off the later candles, unless it has been dragged.
          position: 'absolute', top: at?.y ?? (looking ? undefined : '18%'), bottom: !at && looking ? 12 : undefined,
          left: at?.x ?? (looking ? 12 : '50%'), transform: at || looking ? undefined : 'translateX(-50%)',
          width: forEntry ? 560 : looking ? 'min(420px, max(40%, 300px))' : 420, maxWidth: 'calc(100% - 32px)', maxHeight: '70%', overflowY: 'auto', boxSizing: 'border-box', padding: 16,
          background: '#161616', border: '1px solid #444', borderRadius: 8, color: '#e0e0e0',
          boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
        }}
      >
        {/* The heading is the handle to drag it by. */}
        <div {...handle} title="Drag to move" style={{ cursor: 'move', userSelect: 'none', touchAction: 'none', margin: '-16px -16px 0', padding: '16px 16px 10px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, fontWeight: 700 }}>
            {TITLES[prompt.kind]}
            <span aria-hidden="true" style={{ color: '#666' }}>⠿</span>
          </div>
          <div style={{ fontSize: 12, color: trade.direction === 'long' ? '#4ade80' : '#f87171', marginTop: 2 }}>
            {name}
            {action && <span style={{ color: '#888' }}> · {action.price?.toFixed(2)} at {formatInZone(action.time, zone, true)}</span>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <textarea aria-label={TITLES[prompt.kind]} autoFocus rows={looking ? 3 : 7} value={text} readOnly={state === 'saving'}
            placeholder={NOTE_PLACEHOLDERS[prompt.kind]}
            onChange={e => setText(e.target.value)} style={{ ...field, flex: 1, minWidth: 0 }} />
          {forEntry && <Reminders typed={list} setTyped={setList} />}
        </div>
        {(state === 'failed' || state === 'refused') && (
          <div role="alert" style={{ color: '#f87171', fontSize: 12, marginTop: 8 }}>
            {state === 'refused' ? COPY_AND_RELOAD : 'The note could not be saved. Your text is still here: try again.'}
          </div>
        )}
        {lookState === 'failed' && (
          <div role="alert" style={{ color: '#f87171', fontSize: 12, marginTop: 8 }}>The later prices could not be loaded.</div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          {looks && (
            <button style={{ ...button, marginRight: 'auto', ...(!more && { opacity: 0.5, cursor: 'default' }) }}
              disabled={!more || lookState === 'loading'} title={more ? undefined : 'There are no later prices'}
              onClick={() => void lookFurther()}>
              Show next candles
            </button>
          )}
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

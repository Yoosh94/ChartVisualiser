import type { CSSProperties } from 'react';
import { useStore } from '../../store/useStore';

/** Choose one playbook. Once one is chosen there is no way back to none. */
export default function PlaybookSelect({ value, onChange, placeholder = 'Choose', style }: {
  value: string | undefined;
  onChange: (uid: string) => void;
  /** Shown while no playbook in the list is chosen. */
  placeholder?: string;
  style?: CSSProperties;
}) {
  const playbooks = useStore((s) => s.playbooks);
  const chosen = playbooks.some(p => p.uid === value) ? value : '';
  return (
    <select
      aria-label="Playbook" style={style} value={chosen}
      onChange={e => {
        // Keeping the focus would let the next arrow key change the playbook instead of moving replay.
        e.target.blur();
        onChange(e.target.value);
      }}
    >
      {!chosen && <option value="" disabled>{placeholder}</option>}
      {playbooks.map(p => <option key={p.uid} value={p.uid}>{p.name}</option>)}
    </select>
  );
}

import { describe, expect, it } from 'vitest';
import type { Trade, TradeAction } from '../types';
import { noteParts, noteText, withNote } from './tradeNotes';

/** Two entries, and one close that took from both: the form's comment is on each of its actions. */
const actions: TradeAction[] = [
  { type: 'filled', time: 100, price: 100, size: 1 },
  { type: 'added', time: 200, price: 101, size: 1 },
  { type: 'partlyClosed', time: 300, price: 105, size: 1, entry: 0, comment: 'out' },
  { type: 'closed', time: 300, price: 105, size: 1, entry: 1, comment: 'out' },
];
const trade = {
  status: 'closed', entryTime: 100, comment: 'in', actions,
  legs: actions.map(a => ({ type: 'entry', time: a.time, price: a.price!, size: a.size!, ...(a.comment && { comment: a.comment }) })),
} as Trade;

describe('notes of a trade', () => {
  it('has one note for a close that took from several entries', () => {
    const parts = noteParts(trade);
    expect(parts.map(p => [p.at, p.kind, p.text])).toEqual([[null, 'entry', 'in'], [1, 'addition', ''], [3, 'exit', 'out']]);
    expect(noteText(parts, 'exit')).toBe('out');
  });

  it('writes it once, and empties it', () => {
    const changed = withNote(trade, 3, ' out, calmly ');
    expect(changed.actions!.map(a => a.comment)).toEqual([undefined, undefined, undefined, 'out, calmly']);
    expect(changed.legs.map(l => l.comment)).toEqual([undefined, undefined, undefined, 'out, calmly']);
    expect(noteText(noteParts(withNote(changed, 3, '')), 'exit')).toBe('');
    expect(withNote(trade, null, '').comment).toBeUndefined();
  });
});

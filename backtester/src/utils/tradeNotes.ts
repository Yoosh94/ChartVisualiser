// A trade's entry and exit notes. The first entry note is the trade's `comment`, where trades from before
// notes kept theirs. What was written about an addition or an exit is the `comment` of that action, so it
// has the action's time, and going back past that time hides it with the action.

import type { Trade, TradeAction } from '../types';
import { gaveUp } from './tradeStep';

export type NoteSide = 'entry' | 'exit';

export interface NotePart {
  /** The action the note is kept on, by its place in `actions`; null for the trade's own entry note. */
  at: number | null;
  side: NoteSide;
  kind: 'entry' | 'addition' | 'partial' | 'exit';
  time: number;
  text: string;
}

/** Why a note is being asked for. */
export type PromptKind = 'entry' | 'addition' | 'stopOut' | 'exit';

export interface NotePrompt {
  id: number;
  uid: string;
  at: number | null;
  kind: PromptKind;
  /** What the note held before this prompt wrote to it. Set by the first save. */
  before?: string;
}

const ENTRY_EXAMPLE = 'e.g. Supply zone, demand zone, weekly gap';
const EXIT_EXAMPLE = 'What happened, and how did it feel?\ne.g. Reached the supply zone, closed early';

/** Shown in an empty note box, to say what could be written there. It is never saved. */
export const NOTE_PLACEHOLDERS: Record<PromptKind | NotePart['kind'], string> = {
  entry: `What do you think now?\n${ENTRY_EXAMPLE}`,
  addition: 'Why add here?\ne.g. Retest of the demand zone, weekly gap filled',
  stopOut: EXIT_EXAMPLE, partial: EXIT_EXAMPLE, exit: EXIT_EXAMPLE,
};

const isExit = (a: TradeAction) => a.type === 'partlyClosed' || a.type === 'closed';

const joined = (texts: (string | undefined)[]) => [...new Set(texts.filter(Boolean))].join('\n');

/** The actions that share the note kept at `at`, in order. A null `at` is the entry's. */
function actionsOf(actions: TradeAction[], at: number | null): number[] {
  const all = actions.map((_, i) => i);
  if (at === null) return all.filter(i => actions[i].type === 'filled');
  if (!isExit(actions[at])) return [at];
  // One close can take from several entries, each its own action.
  return all.filter(i => isExit(actions[i]) && actions[i].time === actions[at].time);
}

/** The notes a trade can have, the entry's first and each exit's after those of the entries. */
export function noteParts(trade: Trade): NotePart[] {
  if (trade.status === 'pending' || trade.status === 'cancelled') {
    return trade.comment ? [{ at: null, side: 'entry', kind: 'entry', time: trade.entryTime, text: trade.comment }] : [];
  }
  const actions = trade.actions ?? [];
  const textAt = (at: number | null) => actionsOf(actions, at).map(i => actions[i].comment);
  const entries: NotePart[] = [{
    at: null, side: 'entry', kind: 'entry', time: trade.entryTime, text: joined([trade.comment, ...textAt(null)]),
  }];
  const exits: NotePart[] = [];
  actions.forEach((action, i) => {
    if (action.type === 'added') {
      entries.push({ at: i, side: 'entry', kind: 'addition', time: action.time, text: action.comment ?? '' });
    } else if (isExit(action)) {
      const group = actionsOf(actions, i);
      if (group.at(-1) !== i) return;
      exits.push({
        at: i, side: 'exit', kind: group.some(k => actions[k].type === 'closed') ? 'exit' : 'partial',
        time: action.time, text: joined(textAt(i)),
      });
    }
  });
  return [...entries, ...exits];
}

/** The whole entry or exit note, its parts in order. */
export const noteText = (parts: NotePart[], side: NoteSide): string =>
  parts.filter(p => p.side === side && p.text).map(p => p.text).join('\n');

/** The trade with one note written. Nothing else about it changes. */
export function withNote(trade: Trade, at: number | null, text: string): Trade {
  const actions = trade.actions ?? [];
  const note = text.trim() || undefined;
  const changed = new Set(actionsOf(actions, at));
  const set = <T extends { comment?: string }>(item: T, comment: string | undefined): T => {
    const out = { ...item, comment };
    if (comment === undefined) delete out.comment;
    return out;
  };
  // There is one leg for each entry and exit, in the order of their actions.
  const legOf = actions.map((_, i) => i).filter(i => ['filled', 'added', 'partlyClosed', 'closed'].includes(actions[i].type));
  return {
    ...trade,
    ...(at === null && { comment: note }),
    actions: actions.map((a, i) => (changed.has(i) ? set(a, i === at ? note : undefined) : a)),
    legs: (trade.legs ?? []).map((leg, k) => (changed.has(legOf[k]) ? set(leg, legOf[k] === at ? note : undefined) : leg)),
  };
}

const lastIndex = (trade: Trade, type: TradeAction['type']) => trade.actions!.findLastIndex(a => a.type === type);

/** The notes due after replay changed these trades: every entry's before any exit's. */
export function notesDue(before: Trade[], after: Trade[]): Omit<NotePrompt, 'id'>[] {
  const pairs = after.map(now => ({ now, was: before.find(b => b.uid === now.uid)! }));
  const entries = pairs
    .filter(({ was, now }) => was.status === 'pending' && now.status !== 'pending')
    .map(({ now }) => ({ uid: now.uid, at: null, kind: 'entry' as const }));
  const exits = pairs.flatMap(({ was, now }): Omit<NotePrompt, 'id'>[] => {
    if (now.status === 'closed') return [{ uid: now.uid, at: lastIndex(now, 'closed'), kind: 'exit' }];
    if (now.status === 'active' && gaveUp(was, now)) return [{ uid: now.uid, at: lastIndex(now, 'partlyClosed'), kind: 'stopOut' }];
    return [];
  });
  return [...entries, ...exits];
}

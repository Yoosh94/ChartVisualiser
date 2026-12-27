// Rules for tags, shared by the browser and the server. Pure: no files, no DOM. Types: tagRules.d.mts.
//
// The tag list is one record for each tag (server collection `tags`). The tags of a trade are one record
// for each trade, kept apart from it (`trade-tags/<trade uid>`).

export const TAG_SIDES = ['entry', 'exit'];
export const MAX_TAG_NAME = 60;

/** A tag name as saved: trimmed, with single spaces. */
export const cleanTagName = (name) => String(name ?? '').trim().replace(/\s+/g, ' ');

/** The live tag of a side with this name, whatever its letter case. */
export function tagNamed(tags, side, name) {
  const wanted = cleanTagName(name).toLowerCase();
  return tags.find((t) => !t.deletedAt && t.side === side && cleanTagName(t.name).toLowerCase() === wanted);
}

/** Why a tag cannot have this name, or null. `uid` is the tag being renamed. */
export function tagNameProblem(tags, side, name, uid) {
  const clean = cleanTagName(name);
  if (!clean) return 'Give the tag a name.';
  if (clean.length > MAX_TAG_NAME) return `A tag name can be ${MAX_TAG_NAME} characters at most.`;
  const same = tagNamed(tags, side, clean);
  if (same && same.uid !== uid) return `There is already an ${side} tag named "${same.name}".`;
  return null;
}

/**
 * A trade's tags after one change by hand. `add` is `{ tag, at? }`, with `at` the time of the exit or
 * addition it is about; `remove` is a tag's uid. A removal is kept in `removed`, so that nothing puts the
 * tag back.
 */
export function withTagChange(record, { add, remove }) {
  let tags = record.tags ?? [];
  let removed = record.removed ?? [];
  if (remove !== undefined) {
    tags = tags.filter((t) => t.tag !== remove);
    removed = [...removed.filter((uid) => uid !== remove), remove];
  }
  if (add !== undefined) {
    tags = [...tags.filter((t) => t.tag !== add.tag), { tag: add.tag, by: 'hand', ...(add.at !== undefined && { at: add.at }) }];
    removed = removed.filter((uid) => uid !== add.tag);
  }
  return { ...record, tags, removed };
}

// ---- The tags from before the shared list ----------------------------------
// Trades carried them in `metadata` and `tags`, drawn boxes in `zoneTags`. They are removed.

/** Tags the app gave a box for the time it starts. Older versions left them out of the box's label. */
const TIME_TAGS = ['asia-session', 'london-session', 'us-session', 'am-session', 'pm-session'];

export const hasOldTradeTags = (trade) => Boolean(trade) && (trade.metadata !== undefined || trade.tags !== undefined);

export function withoutTradeTags(trade) {
  if (!hasOldTradeTags(trade)) return trade;
  const rest = { ...trade };
  delete rest.metadata;
  delete rest.tags;
  return rest;
}

/** Each tag id with every name it is known by, from any lists of definitions and of such names. */
export function tagNames(definitions = [], known = {}) {
  const names = new Map(Object.entries(known ?? {}).map(([id, list]) => [id, new Set(list)]));
  for (const { id, name } of definitions) {
    if (typeof id !== 'string' || typeof name !== 'string') continue;
    if (!names.has(id)) names.set(id, new Set());
    names.get(id).add(name);
  }
  return Object.fromEntries([...names].map(([id, list]) => [id, [...list]]));
}

/**
 * Whether the app made a box's label from its tags: their names in order, joined with ", ". Anything else
 * was typed, and stays.
 */
export function isTagLabel(label, zoneTags, names = {}) {
  if (!label) return false;
  const matches = (rest, i) => {
    if (i === zoneTags.length) return rest === '';
    const id = zoneTags[i];
    const isTime = TIME_TAGS.includes(id);
    if (isTime && matches(rest, i + 1)) return true;
    return [id, ...(names[id] ?? [])].some((name) => (rest === name && matches('', i + 1))
      || (rest.startsWith(`${name}, `) && matches(rest.slice(name.length + 2), i + 1)));
  };
  return matches(label, 0);
}

export const hasOldDrawingTags = (drawings) => Boolean(drawings?.boxes?.some((box) => box?.zoneTags !== undefined));

/** Drawings whose boxes carry no tags, nor the labels made from them. */
export function withoutDrawingTags(drawings, names = {}) {
  if (!hasOldDrawingTags(drawings)) return drawings;
  return {
    ...drawings,
    boxes: drawings.boxes.map((box) => {
      if (box?.zoneTags === undefined) return box;
      const rest = { ...box };
      delete rest.zoneTags;
      if (isTagLabel(rest.label, box.zoneTags ?? [], names)) delete rest.label;
      return rest;
    }),
  };
}

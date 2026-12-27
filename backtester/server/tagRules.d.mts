// Types for tagRules.mjs. Keep the two in step.

import type { Tag, TagSide, TradeTags } from '../src/types';

export const TAG_SIDES: readonly TagSide[];
export const MAX_TAG_NAME: number;

export function cleanTagName(name: string): string;
export function tagNamed(tags: readonly Tag[], side: TagSide, name: string): Tag | undefined;
export function tagNameProblem(tags: readonly Tag[], side: TagSide, name: string, uid?: string): string | null;
export function withTagChange(record: TradeTags, change: { add?: { tag: string; at?: number }; remove?: string }): TradeTags;

export type TagNames = Record<string, string[]>;
export function hasOldTradeTags(trade: object | null | undefined): boolean;
export function withoutTradeTags<T extends object>(trade: T): T;
export function tagNames(definitions?: readonly { id?: unknown; name?: unknown }[], known?: TagNames): TagNames;
export function isTagLabel(label: string | undefined, zoneTags: string[], names?: TagNames): boolean;
export function hasOldDrawingTags(drawings: object | null | undefined): boolean;
export function withoutDrawingTags<T extends object>(drawings: T, names?: TagNames): T;

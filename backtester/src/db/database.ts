import Dexie, { type Table } from 'dexie';
import type { Trade, Playbook, TagCategory, TagDefinition, ChartDrawings } from '../types';
import { DELETED_TAGS_SETTING } from '../utils/tagSync';
import { DELETED_TRADES_SETTING } from '../utils/tradeSync';

/** A playbook as browsers stored it before the server held the only copy. */
export type BrowserPlaybook = Omit<Playbook, 'uid'> & { id?: number; uid?: string };

/** Playbooks deleted in this browser before the server held the only copy. */
const DELETED_PLAYBOOKS_SETTING = 'deletedPlaybookUids';

interface DrawingsRecord {
  symbol: string;
  data: ChartDrawings;
}

interface SettingsRecord {
  key: string;
  value: unknown;
}

/** Auto-captured chart images for a closed trade (PNG data URLs). Kept in their own table so the
 *  (potentially large) images don't bloat every getAllTrades() read. */
export interface TradeScreenshotsRecord {
  tradeId: number;
  chart1m?: string;   // PNG data URL — 1m intraday: entry-4h … exit+4h
  chart3m?: string;   // image data URL — 3m setup view: ~8h of trading before entry … ~4h after exit
  chart15m?: string;  // PNG data URL — 15m context: entry-3d … exit+1d
  entryTime: number;
  exitTime?: number;
  createdAt: Date;
}

class BacktesterDB extends Dexie {
  trades!: Table<Trade>;
  /** Only what is still to be moved to the server; see movePlaybooksToServer(). */
  playbooks!: Table<BrowserPlaybook>;
  tagCategories!: Table<TagCategory>;
  tagDefinitions!: Table<TagDefinition>;
  drawings!: Table<DrawingsRecord>;
  settings!: Table<SettingsRecord>;
  tradeScreenshots!: Table<TradeScreenshotsRecord>;

  constructor() {
    super('BacktesterDB');

    this.version(1).stores({
      trades: '++id, datasetName, symbol, backtestDate, playbookId, status, createdAt',
      playbooks: '++id, name, createdAt',
    });

    this.version(2).stores({
      trades: '++id, datasetName, symbol, backtestDate, playbookId, status, createdAt',
      playbooks: '++id, name, createdAt',
      tagCategories: 'id, name',
    });

    this.version(3).stores({
      trades: '++id, datasetName, symbol, backtestDate, playbookId, status, createdAt',
      playbooks: '++id, name, createdAt',
      tagCategories: 'id, name',
      drawings: 'symbol',
    });

    this.version(4).stores({
      trades: '++id, datasetName, symbol, backtestDate, playbookId, status, createdAt',
      playbooks: '++id, name, createdAt',
      tagCategories: 'id, name',
      drawings: 'symbol',
      settings: 'key',
    });

    // v5: Add tagDefinitions table, clear old trades/tagCategories/drawings
    this.version(5).stores({
      trades: '++id, datasetName, symbol, backtestDate, playbookId, status, createdAt',
      playbooks: '++id, name, createdAt',
      tagCategories: 'id, name',
      tagDefinitions: 'id, name, type',
      drawings: 'symbol',
      settings: 'key',
    }).upgrade(async tx => {
      // Clear old data that's incompatible with the new tag system
      await tx.table('trades').clear();
      await tx.table('tagCategories').clear();
      await tx.table('drawings').clear();
    });

    // v6: per-trade auto-captured chart screenshots (own table; keyed by trade id).
    this.version(6).stores({
      trades: '++id, datasetName, symbol, backtestDate, playbookId, status, createdAt',
      playbooks: '++id, name, createdAt',
      tagCategories: 'id, name',
      tagDefinitions: 'id, name, type',
      drawings: 'symbol',
      settings: 'key',
      tradeScreenshots: 'tradeId',
    });

    // v7: index trades by `uid` (stable cross-browser id) for server sync reconciliation.
    this.version(7).stores({
      trades: '++id, uid, datasetName, symbol, backtestDate, playbookId, status, createdAt',
      playbooks: '++id, name, createdAt',
      tagCategories: 'id, name',
      tagDefinitions: 'id, name, type',
      drawings: 'symbol',
      settings: 'key',
      tradeScreenshots: 'tradeId',
    });

    // v8: index playbooks by `uid`.
    this.version(8).stores({
      trades: '++id, uid, datasetName, symbol, backtestDate, playbookId, status, createdAt',
      playbooks: '++id, uid, name, createdAt',
      tagCategories: 'id, name',
      tagDefinitions: 'id, name, type',
      drawings: 'symbol',
      settings: 'key',
      tradeScreenshots: 'tradeId',
    });
  }
}

export const db = new BacktesterDB();

// ============================================================
// Trade operations
// ============================================================

export async function saveTrade(trade: Trade): Promise<number> {
  trade.updatedAt = new Date();
  if (!trade.createdAt) trade.createdAt = new Date();
  return db.trades.add(trade);
}

export async function updateTrade(id: number, updates: Partial<Trade>): Promise<void> {
  updates.updatedAt = new Date();
  await db.trades.update(id, updates);
}

/** Insert or update a trade by its stable `uid`, WITHOUT bumping updatedAt (server sync supplies the
 *  authoritative timestamps — bumping here would make reconciliation ping-pong). Returns local id. */
export async function upsertTradeByUid(trade: Trade): Promise<number> {
  const existing = trade.uid ? await db.trades.where('uid').equals(trade.uid).first() : undefined;
  if (existing?.id != null) {
    await db.trades.update(existing.id, { ...trade, id: existing.id });
    return existing.id;
  }
  const rest = { ...trade };
  delete rest.id;   // let IndexedDB assign a fresh local id
  return db.trades.add(rest);
}

/** Link a trade to its playbook. Not an edit by the user, so `updatedAt` stays: a newer date would beat an
 *  edit that another browser has not sent yet. */
export async function linkTrade(id: number, playbookUid: string): Promise<void> {
  await db.trades.update(id, { playbookUid });
}

export async function deleteTrade(id: number): Promise<void> {
  await db.trades.delete(id);
}

/** The trades placed on a day, and the closed ones held during any of it. `dayStart` and `dayEnd` are
 *  the day's UTC bounds, end exclusive. */
export async function getTradesOnDay(symbol: string, date: string, dayStart: number, dayEnd: number): Promise<Trade[]> {
  return db.trades
    .where({ symbol })
    .filter(t => t.backtestDate === date
      || (t.status === 'closed' && t.exitTime !== undefined && t.exitTime >= dayStart && t.entryTime < dayEnd))
    .toArray();
}

export async function getTradesBySymbol(symbol: string): Promise<Trade[]> {
  return db.trades
    .where({ symbol })
    .toArray();
}

export async function getAllTrades(): Promise<Trade[]> {
  return db.trades.toArray();
}

// ============================================================
// Tag Category operations (legacy, kept for migration)
// ============================================================

const defaultTagCategories: TagCategory[] = [];

export async function saveTagCategory(category: TagCategory): Promise<string> {
  await db.tagCategories.put(category);
  return category.id;
}

export async function deleteTagCategory(id: string): Promise<void> {
  await db.tagCategories.delete(id);
}

export async function updateTagCategory(id: string, updates: Partial<TagCategory>): Promise<void> {
  await db.tagCategories.update(id, updates);
}

export async function getAllTagCategories(): Promise<TagCategory[]> {
  return db.tagCategories.toArray();
}

export async function getOrSeedTagCategories(): Promise<TagCategory[]> {
  const existing = await db.tagCategories.toArray();
  if (existing.length > 0) return existing;
  if (defaultTagCategories.length > 0) {
    await db.tagCategories.bulkAdd(defaultTagCategories);
  }
  return [...defaultTagCategories];
}

// ============================================================
// Tag Definition operations (new system)
// ============================================================

const defaultTagDefinitions: TagDefinition[] = [
  // Zone tags
  { id: '1m-supply', name: '1m Supply', type: 'zone', color: '#f87171' },
  { id: '1m-demand', name: '1m Demand', type: 'zone', color: '#4ade80' },
  { id: '5m-supply', name: '5m Supply', type: 'zone', color: '#ef4444' },
  { id: '5m-demand', name: '5m Demand', type: 'zone', color: '#22c55e' },
  { id: '15m-supply', name: '15m Supply', type: 'zone', color: '#dc2626' },
  { id: '15m-demand', name: '15m Demand', type: 'zone', color: '#16a34a' },
  { id: '30m-supply', name: '30m Supply', type: 'zone', color: '#b91c1c' },
  { id: '30m-demand', name: '30m Demand', type: 'zone', color: '#15803d' },
  { id: '1h-supply', name: '1h Supply', type: 'zone', color: '#991b1b' },
  { id: '1h-demand', name: '1h Demand', type: 'zone', color: '#166534' },
  { id: 'consolidation', name: 'Consolidation', type: 'zone', color: '#a78bfa' },
  { id: 'am-session', name: 'AM', type: 'zone', color: '#fbbf24' },
  { id: 'pm-session', name: 'PM', type: 'zone', color: '#f97316' },
  { id: 'asia-session', name: 'Asia', type: 'zone', color: '#38bdf8' },
  { id: 'london-session', name: 'London', type: 'zone', color: '#818cf8' },
  { id: 'us-session', name: 'US', type: 'zone', color: '#fb923c' },

  // Pattern tags
  { id: '3-sisters', name: '3 Sisters', type: 'pattern', color: '#4a9eff' },
  { id: 'bos', name: 'Break of Structure', type: 'pattern', color: '#4a9eff' },
  { id: 'evening-star', name: 'Evening Star', type: 'pattern', color: '#4a9eff' },
  { id: 'morning-star', name: 'Morning Star', type: 'pattern', color: '#4a9eff' },
  { id: 'engulfing', name: 'Engulfing', type: 'pattern', color: '#4a9eff' },
  { id: 'pin-bar', name: 'Pin Bar', type: 'pattern', color: '#4a9eff' },
  { id: 'doji', name: 'Doji', type: 'pattern', color: '#4a9eff' },
  { id: 'double-top', name: 'Double Top', type: 'pattern', color: '#4a9eff' },
  { id: 'double-bottom', name: 'Double Bottom', type: 'pattern', color: '#4a9eff' },
  { id: 'head-shoulders', name: 'Head & Shoulders', type: 'pattern', color: '#4a9eff' },
  { id: 'inv-head-shoulders', name: 'Inv Head & Shoulders', type: 'pattern', color: '#4a9eff' },

  // Interaction tags
  { id: '1st-touch', name: '1st Touch', type: 'interaction', color: '#f472b6' },
  { id: '2nd-touch', name: '2nd Touch', type: 'interaction', color: '#f472b6' },
  { id: '3rd-touch', name: '3rd Touch', type: 'interaction', color: '#f472b6' },
  { id: 'q1', name: 'Q1 (1st Quadrant)', type: 'interaction', color: '#e879f9' },
  { id: 'q2', name: 'Q2 (2nd Quadrant)', type: 'interaction', color: '#e879f9' },
  { id: 'q3', name: 'Q3 (3rd Quadrant)', type: 'interaction', color: '#e879f9' },
  { id: 'q4', name: 'Q4 (4th Quadrant)', type: 'interaction', color: '#e879f9' },
  { id: 'immediate-rejection', name: 'Immediate Rejection', type: 'interaction', color: '#f472b6' },
  { id: 'consolidation-at-zone', name: 'Consolidation at Zone', type: 'interaction', color: '#f472b6' },
  { id: 'sweep-reclaim', name: 'Sweep & Reclaim', type: 'interaction', color: '#f472b6' },
  { id: 'break-retest', name: 'Break & Retest', type: 'interaction', color: '#f472b6' },
];

export async function saveTagDefinition(tag: TagDefinition): Promise<string> {
  await db.tagDefinitions.put(tag);
  return tag.id;
}

export async function deleteTagDefinition(id: string): Promise<void> {
  await db.tagDefinitions.delete(id);
}

export async function updateTagDefinition(id: string, updates: Partial<TagDefinition>): Promise<void> {
  await db.tagDefinitions.update(id, updates);
}

export async function getAllTagDefinitions(): Promise<TagDefinition[]> {
  return db.tagDefinitions.toArray();
}

export async function getTagDefinitionsByType(type: TagDefinition['type']): Promise<TagDefinition[]> {
  return db.tagDefinitions.where({ type }).toArray();
}

/**
 * Load tag definitions from DB, seeding defaults on first use.
 */
export async function getOrSeedTagDefinitions(): Promise<TagDefinition[]> {
  const existing = await db.tagDefinitions.toArray();
  if (existing.length > 0) return existing;

  // First load — seed with defaults. bulkPut, not bulkAdd: React StrictMode mounts the app twice in
  // dev, so two first loads can seed at once, and the second bulkAdd would throw a BulkError on
  // keys the first had just written.
  await db.tagDefinitions.bulkPut(defaultTagDefinitions);
  return [...defaultTagDefinitions];
}

// ============================================================
// Drawing operations
// ============================================================

export async function dbSaveDrawings(symbol: string, drawings: ChartDrawings): Promise<void> {
  await db.drawings.put({ symbol, data: drawings });
}

export async function dbLoadDrawings(symbol: string): Promise<ChartDrawings | null> {
  const record = await db.drawings.get(symbol);
  return record?.data || null;
}

// ============================================================
// Settings (generic key-value persistence)
// ============================================================

/** Uids of playbooks this browser recorded as deleted, until they are moved to the server. */
export async function getDeletedPlaybookUids(): Promise<Set<string>> {
  const stored = await dbLoadSetting<string[]>(DELETED_PLAYBOOKS_SETTING);
  return new Set(stored ?? []);
}

export async function clearDeletedPlaybookUids(): Promise<void> {
  await db.settings.delete(DELETED_PLAYBOOKS_SETTING);
}

/** Uids of trades deleted in this or another browser. */
export async function getDeletedTradeUids(): Promise<Set<string>> {
  const stored = await dbLoadSetting<string[]>(DELETED_TRADES_SETTING);
  return new Set(stored ?? []);
}

export async function addDeletedTradeUids(uids: string[]): Promise<void> {
  if (uids.length === 0) return;
  const known = await getDeletedTradeUids();
  const merged = new Set([...known, ...uids]);
  // Every sync re-reports every tombstone on the server; only write when one is new.
  if (merged.size > known.size) await dbSaveSetting(DELETED_TRADES_SETTING, [...merged]);
}

/** Tags deleted in this browser, keyed by id — each a tombstone carrying its `deletedAt`. */
export async function getDeletedTagDefinitions(): Promise<Map<string, TagDefinition>> {
  const stored = await dbLoadSetting<Record<string, TagDefinition>>(DELETED_TAGS_SETTING);
  return new Map(Object.entries(stored ?? {}));
}

export async function addDeletedTagDefinition(tombstone: TagDefinition): Promise<void> {
  const stored = (await dbLoadSetting<Record<string, TagDefinition>>(DELETED_TAGS_SETTING)) ?? {};
  await dbSaveSetting(DELETED_TAGS_SETTING, { ...stored, [tombstone.id]: tombstone });
}

/** Drop the local delete record for tags that have since been re-created. */
export async function forgetDeletedTagDefinitions(ids: string[]): Promise<void> {
  const stored = await dbLoadSetting<Record<string, TagDefinition>>(DELETED_TAGS_SETTING);
  if (!stored || !ids.some(id => id in stored)) return;
  const rest = { ...stored };
  for (const id of ids) delete rest[id];
  await dbSaveSetting(DELETED_TAGS_SETTING, rest);
}

export async function dbSaveSetting(key: string, value: unknown): Promise<void> {
  await db.settings.put({ key, value });
}

export async function dbLoadSetting<T>(key: string): Promise<T | null> {
  const record = await db.settings.get(key);
  return (record?.value as T) ?? null;
}

// ============================================================
// Trade screenshots
// ============================================================

export async function saveTradeScreenshots(record: TradeScreenshotsRecord): Promise<void> {
  await db.tradeScreenshots.put(record);
}

export async function getTradeScreenshots(tradeId: number): Promise<TradeScreenshotsRecord | null> {
  return (await db.tradeScreenshots.get(tradeId)) ?? null;
}

export async function deleteTradeScreenshots(tradeId: number): Promise<void> {
  await db.tradeScreenshots.delete(tradeId);
}

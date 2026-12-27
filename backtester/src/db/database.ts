import Dexie, { type Table } from 'dexie';
import type { Trade, Playbook, EMAConfig } from '../types';

/** A tag as browsers stored it before the shared tag list. Only kept to be removed (utils/oldTags.ts). */
export interface OldTagDefinition {
  id: string;
  name: string;
  type: 'zone' | 'pattern' | 'interaction';
  color?: string;
  updatedAt?: Date;
  deletedAt?: Date;
}

/** The same, from the version before that. */
export interface OldTagCategory {
  id: string;
  name: string;
  options: string[];
  color?: string;
}

/** Where a browser recorded the tags deleted in it. */
export const DELETED_TAGS_SETTING = 'deletedTagDefinitions';

/** A trade as browsers stored it before the server held the only copy. */
export type BrowserTrade = Omit<Trade, 'uid'> & { id?: number; uid?: string };

/** A playbook as browsers stored it before the server held the only copy. */
export type BrowserPlaybook = Omit<Playbook, 'uid'> & { id?: number; uid?: string };

/** Playbooks deleted in this browser before the server held the only copy. */
export const DELETED_PLAYBOOKS_SETTING = 'deletedPlaybookUids';

/** An instrument's drawings, from before each backtest kept its own, with the instrument's EMAs. */
interface DrawingsRecord {
  symbol: string;
  data: { emas?: EMAConfig[] };
}

export interface SettingsRecord {
  key: string;
  value: unknown;
}

/** A closed trade's chart images (data URLs), as browsers stored them. */
export interface TradeScreenshotsRecord {
  tradeId: number;
  chart1m?: string;   // PNG data URL — 1m intraday: entry-4h … exit+4h
  chart3m?: string;   // image data URL — 3m setup view: ~8h of trading before entry … ~4h after exit
  chart15m?: string;  // PNG data URL — 15m context: entry-3d … exit+1d
  entryTime: number;
  exitTime?: number;
  /** The end of the last minute the charts draw. Missing on screenshots saved before it was recorded. */
  endTime?: number;
  createdAt: Date;
}

const NAME = 'BacktesterDB';

/** The database browsers kept before the server held the only copy. The app no longer creates it: it only
 *  moves what is still in one to the server, backs the rest up, and removes it (utils/removeBrowserDatabase.ts). */
export class BacktesterDB extends Dexie {
  /** Only what is still to be removed; see removeBrowserCopies() and removeLooseTrades(). */
  trades!: Table<BrowserTrade>;
  /** Only what is still to be moved to the server; see movePlaybooksToServer(). */
  playbooks!: Table<BrowserPlaybook>;
  /** Only what is still to be removed; see removeOldTags(). */
  tagCategories!: Table<OldTagCategory>;
  /** The same. */
  tagDefinitions!: Table<OldTagDefinition>;
  /** Only what is still to be removed; see removeLooseDrawings(). */
  drawings!: Table<DrawingsRecord>;
  settings!: Table<SettingsRecord>;
  /** The same. */
  tradeScreenshots!: Table<TradeScreenshotsRecord>;

  constructor() {
    super(NAME);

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

    // v5: Add tagDefinitions table. It once cleared older trades, tag categories and drawings; those are
    // left for the steps that back them up and remove them.
    this.version(5).stores({
      trades: '++id, datasetName, symbol, backtestDate, playbookId, status, createdAt',
      playbooks: '++id, name, createdAt',
      tagCategories: 'id, name',
      tagDefinitions: 'id, name, type',
      drawings: 'symbol',
      settings: 'key',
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

class NoDatabase extends Error {
  constructor() { super('this browser has no old database'); }
}

class HeldOpen extends Error {
  constructor() { super('another window still has it open'); }
}

/** How long an open may take before another window is taken to be in the way. */
const OPEN_WAIT_MS = 5000;
/** This page's delete is waiting for another window to let go. */
let deleteWaiting = false;
/** An open from this page is still waiting, behind such a delete or an upgrade. */
let openWaiting = false;

export async function hasOldDatabase(): Promise<boolean> {
  return (await indexedDB.databases()).some(d => d.name === NAME);
}

/**
 * This browser's old database, or null when it has none. Never creates one. Also null while this page's
 * delete of it waits for another window: nothing in it was left to read. Throws, rather than wait, when
 * another window holds it up.
 */
export async function openOldDatabase(): Promise<BacktesterDB | null> {
  if (deleteWaiting || !(await hasOldDatabase())) return null;
  if (openWaiting) throw new HeldOpen();
  const db = new BacktesterDB();
  // Another tab can remove it after that look. This runs only when the database is being created, and
  // failing it leaves no database behind.
  db.on('populate', () => { throw new NoDatabase(); });
  const opening = Promise.resolve(db.open());
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([opening, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new HeldOpen()), OPEN_WAIT_MS); })]);
    return db;
  } catch (e) {
    if (e instanceof HeldOpen) {
      // The request stays queued in the browser. Closing now would not take it back.
      openWaiting = true;
      const done = () => { openWaiting = false; db.close(); };
      void opening.then(done, done);
      throw e;
    }
    db.close();
    if (e instanceof NoDatabase || (e as Error)?.name === 'AbortError') return null;
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Delete it. Throws when another window keeps it open; the delete then stays queued in the browser, and
 * happens once that window lets go.
 */
export function deleteOldDatabase(db: BacktesterDB): Promise<void> {
  return new Promise((resolve, reject) => {
    db.on('blocked', () => {
      deleteWaiting = true;
      reject(new HeldOpen());
    });
    db.delete().then(
      () => { deleteWaiting = false; resolve(); },
      e => { deleteWaiting = false; reject(e); },
    );
  });
}

/** Throws while this page's delete of the database is still waiting. */
export function checkNotHeldOpen(): void {
  if (deleteWaiting) throw new HeldOpen();
}

/** Work with the old database, or with null when this browser has none. */
export async function withOldDatabase<T>(work: (db: BacktesterDB | null) => Promise<T>): Promise<T> {
  const db = await openOldDatabase();
  try {
    return await work(db);
  } finally {
    db?.close();
  }
}

/** The tags the app once started each browser with, whose names box labels may hold. */
export const OLD_DEFAULT_TAGS: OldTagDefinition[] = [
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

/** Uids of playbooks this browser recorded as deleted, until they are moved to the server. */
export async function getDeletedPlaybookUids(db: BacktesterDB): Promise<Set<string>> {
  return new Set((await db.settings.get(DELETED_PLAYBOOKS_SETTING))?.value as string[] | undefined ?? []);
}

export async function clearDeletedPlaybookUids(db: BacktesterDB): Promise<void> {
  await db.settings.delete(DELETED_PLAYBOOKS_SETTING);
}

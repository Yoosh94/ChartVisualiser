// Export of all backtests, playbooks and tags to one file, and the import of such a file. Importing always
// adds its backtests as new ones, and never changes one that is there.

import type { Backtest, BacktestDrawings, Playbook, TagCategory, TagDefinition, Trade } from '../types';
import { db, forgetDeletedTagDefinitions, type BrowserPlaybook, type BrowserTrade } from '../db/database';
import { convertTrade } from '../../server/tradeResults.mjs';
import { createBacktest, loadBacktests, readBacktest, saveDrawings, whenBacktestSaved } from './backtestStore';
import { hasUnsavedChange } from './serverStore';
import { countDrawings, drawingsIn } from './drawings';
import { importPlaybooks } from './playbookStore';
import { serverSaveTagDefinition } from './tagSync';
import {
  SHOTS, newTradeUid, serverReadScreenshots, serverSaveScreenshots, tradeFromJson, type ServerScreenshots,
} from './tradeSync';

const AT_ONCE = 6;

export interface ExportFile {
  backtests: Backtest[];
  /** The trades of those backtests. */
  trades: Trade[];
  /** The drawings of those backtests, one entry for each. */
  drawings: ({ backtestUid: string } & BacktestDrawings)[];
  playbooks: Playbook[];
  tagCategories: TagCategory[];
  tagDefinitions: TagDefinition[];
  /** The screenshots of those trades, by trade uid. */
  screenshots: Record<string, ServerScreenshots>;
}

/** Saves on trades of a backtest that they have screenshots. */
export type MarkScreenshotted = (backtestUid: string, tradeUids: string[]) => Promise<void>;

/** An export as read from disk. One made by an older version has no backtests, and per-browser ids. */
export interface ImportFile {
  backtests?: Backtest[];
  trades?: Trade[];
  drawings?: ExportFile['drawings'];
  playbooks?: BrowserPlaybook[];
  tagCategories?: TagCategory[];
  tagDefinitions?: TagDefinition[];
  screenshots?: ExportFile['screenshots'];
}

export interface ImportResult {
  backtests: number;
  /** Trades that belong to none of the file's backtests, which were not added. */
  tradesLeftOut: number;
}

/** Throws when something could not be read, rather than leave it out of the file. */
export async function exportAllData(playbooks: Playbook[]): Promise<ExportFile> {
  const listed = await loadBacktests();
  if (!listed) throw new Error('the server is not running.');
  const backtests: Backtest[] = [];
  const trades: Trade[] = [];
  const drawings: ExportFile['drawings'] = [];
  for (const { uid, name } of listed) {
    if (!(await whenBacktestSaved(uid))) throw new Error(`the last changes to "${name}" are not saved.`);
    // One at a time from the server, so that each has its trades as of the same minute.
    const saved = await readBacktest(uid);
    backtests.push(saved.backtest);
    trades.push(...saved.trades);
    drawings.push({ backtestUid: uid, ...saved.drawings });
  }
  const screenshots: ExportFile['screenshots'] = {};
  for (let i = 0; i < trades.length; i += AT_ONCE) {
    await Promise.all(trades.slice(i, i + AT_ONCE).map(async ({ uid }) => {
      if (hasUnsavedChange(SHOTS, uid)) throw new Error('some screenshots are not saved yet.');
      const shots = await serverReadScreenshots(uid);
      if (shots) screenshots[uid] = shots;
    }));
  }
  const [tagCategories, tagDefinitions] = await Promise.all([db.tagCategories.toArray(), db.tagDefinitions.toArray()]);
  return { backtests, trades, drawings, playbooks, tagCategories, tagDefinitions, screenshots };
}

/** Add a file's contents. Tags must be in step with the server first. */
export async function importAllData(file: ImportFile, markScreenshotted: MarkScreenshotted): Promise<ImportResult> {
  const playbookUids = await importPlaybooks(file.playbooks ?? []);

  const backtests = file.backtests ?? [];
  const tradesOf = new Map<string | undefined, Trade[]>(backtests.map(b => [b.uid, []]));
  let tradesLeftOut = 0;
  for (const trade of file.trades ?? []) {
    const trades = trade.backtestUid ? tradesOf.get(trade.backtestUid) : undefined;
    if (trades) trades.push(trade);
    else tradesLeftOut++;
  }
  let added = 0;
  for (const original of backtests) {
    const uid = newTradeUid();
    const shotsOf = new Map<string, ServerScreenshots>();
    const trades = tradesOf.get(original.uid)!.map(trade => {
      const playbookUid = playbookUids.get(trade.playbookUid ?? '') ?? trade.playbookUid;
      // It has no screenshots until the server has them.
      // One from before trades kept their actions gets its list here.
      const copy: BrowserTrade & { uid: string } = { ...convertTrade(tradeFromJson(trade)), uid: newTradeUid(), backtestUid: uid, playbookUid, hasScreenshots: false };
      delete copy.id;
      const shots = file.screenshots?.[trade.uid];
      if (shots) shotsOf.set(copy.uid, { ...shots, backtestUid: uid });
      return copy;
    });
    if (!(await createBacktest({ ...original, uid, createdAt: new Date(original.createdAt) }, trades))) {
      throw new Error(`the server did not save "${original.name}". ${added} of ${backtests.length} backtests were added.`);
    }
    added++;
    // Those saved now are marked together; one that has to be tried again is marked when it gets there.
    let savedNow: string[] | null = [];
    for (const [tradeUid, shots] of shotsOf) {
      await serverSaveScreenshots(tradeUid, shots, () => {
        if (savedNow) savedNow.push(tradeUid);
        else void markScreenshotted(uid, [tradeUid]);
      });
    }
    const marked: string[] = savedNow;
    savedNow = null;
    if (marked.length > 0) await markScreenshotted(uid, marked);
    // One that fails is tried again and shown, as any other save.
    const drawings = drawingsIn(file.drawings?.find(d => d.backtestUid === original.uid));
    if (countDrawings(drawings, 0).all > 0) await saveDrawings(uid, drawings);
  }

  const tagsHere = new Set(await db.tagDefinitions.toCollection().primaryKeys());
  const newTags = (file.tagDefinitions ?? []).filter(t => !tagsHere.has(t.id)).map(t => ({ ...t, updatedAt: new Date() }));
  await db.tagDefinitions.bulkPut(newTags);
  await forgetDeletedTagDefinitions(newTags.map(t => t.id));
  await Promise.all(newTags.map(serverSaveTagDefinition));

  const categoriesHere = new Set(await db.tagCategories.toCollection().primaryKeys());
  await db.tagCategories.bulkPut((file.tagCategories ?? []).filter(c => !categoriesHere.has(c.id)));
  return { backtests: added, tradesLeftOut };
}

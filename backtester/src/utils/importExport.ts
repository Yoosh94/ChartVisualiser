// Export of all backtests, playbooks and tags to one file, and the import of such a file. Importing always
// adds its backtests as new ones, and never changes one that is there.

import type { Backtest, BacktestDrawings, Playbook, Tag, Trade, TradeTags } from '../types';
import { OLD_DEFAULT_TAGS, type BrowserPlaybook, type BrowserTrade, type OldTagDefinition } from '../db/database';
import { tagNamed, tagNames, withoutDrawingTags, withoutTradeTags, TAG_SIDES } from '../../server/tagRules.mjs';
import { convertTrade } from '../../server/tradeResults.mjs';
import { createBacktest, loadBacktests, readBacktest, saveDrawings, whenBacktestSaved } from './backtestStore';
import { hasUnsavedChange, serverListVersioned, serverPutVersionedOnce } from './serverStore';
import { countDrawings, drawingsIn } from './drawings';
import { importPlaybooks } from './playbookStore';
import { TAGS, TRADE_TAGS, newTagUid } from './tagStore';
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
  /** The shared tag list. */
  tags: Tag[];
  /** The tags of those trades. */
  tradeTags: TradeTags[];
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
  tags?: Tag[];
  tradeTags?: TradeTags[];
  /** From before the shared tag list. Only their names are used, to tell a box's made label from a typed one. */
  tagDefinitions?: OldTagDefinition[];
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
  const { docs: tags } = await listOrThrow<Tag>(TAGS);
  const exported = new Set(trades.map(t => t.uid));
  const tradeTags = (await listOrThrow<TradeTags>(TRADE_TAGS)).docs.filter(r => exported.has(r.uid));
  return {
    backtests,
    trades: trades.map(withoutTradeTags),
    drawings: drawings.map(d => withoutDrawingTags(d, tagNames(OLD_DEFAULT_TAGS))),
    playbooks, tags: tags.filter(t => !t.deletedAt).map(plain), tradeTags: tradeTags.map(plain), screenshots,
  };
}

async function listOrThrow<T extends { uid: string }>(collection: string) {
  const listed = await serverListVersioned<T>(collection);
  if (!listed) throw new Error('the tags could not be loaded.');
  return listed;
}

/** A record without what only the server's copy has. */
function plain<T extends object>(record: T): T {
  const rest = { ...record } as T & { revision?: number; saveId?: string };
  delete rest.revision;
  delete rest.saveId;
  return rest;
}

/** Add the file's tags to the shared list. A tag that is there already, by uid or by name, is used as it
 *  is. Resolves to the uid to use here for each of the file's. */
async function importTags(tags: Tag[]): Promise<Map<string, string>> {
  const here = (await listOrThrow<Tag>(TAGS)).docs;
  const uids = new Map<string, string>();
  for (const tag of tags) {
    if (typeof tag?.uid !== 'string' || typeof tag.name !== 'string' || !TAG_SIDES.includes(tag.side) || tag.deletedAt) continue;
    const same = here.find(t => t.uid === tag.uid && !t.deletedAt && t.side === tag.side) ?? tagNamed(here, tag.side, tag.name);
    if (same) {
      uids.set(tag.uid, same.uid);
      continue;
    }
    // A deleted tag's uid is not used again.
    const uid = here.some(t => t.uid === tag.uid) ? newTagUid() : tag.uid;
    const added = { uid, side: tag.side, name: tag.name, createdAt: new Date(tag.createdAt) };
    if (await serverPutVersionedOnce(TAGS, uid, added) !== 'saved') throw new Error(`the server did not save the tag "${tag.name}".`);
    here.push(added);
    uids.set(tag.uid, uid);
  }
  return uids;
}

/** Add a file's contents. Tags must be in step with the server first. */
export async function importAllData(file: ImportFile, markScreenshotted: MarkScreenshotted): Promise<ImportResult> {
  const playbookUids = await importPlaybooks(file.playbooks ?? []);
  const tagUids = await importTags(file.tags ?? []);
  const tagsOf = new Map((file.tradeTags ?? []).map(r => [r.uid, r]));
  // A file from before the shared list carries the old tags, which stay removed.
  const oldNames = tagNames([...OLD_DEFAULT_TAGS, ...(file.tagDefinitions ?? [])]);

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
    const records: TradeTags[] = [];
    const trades = tradesOf.get(original.uid)!.map(trade => {
      const playbookUid = playbookUids.get(trade.playbookUid ?? '') ?? trade.playbookUid;
      // It has no screenshots until the server has them.
      // One from before trades kept their actions gets its list here.
      const copy: BrowserTrade & { uid: string } = { ...convertTrade(tradeFromJson(withoutTradeTags(trade))), uid: newTradeUid(), backtestUid: uid, playbookUid, hasScreenshots: false };
      delete copy.id;
      const shots = file.screenshots?.[trade.uid];
      if (shots) shotsOf.set(copy.uid, { ...shots, backtestUid: uid });
      const tagged = tagsOf.get(trade.uid);
      if (tagged) {
        records.push({
          uid: copy.uid,
          backtestUid: uid,
          tags: (tagged.tags ?? []).flatMap(t => (tagUids.has(t.tag) ? [{ ...t, tag: tagUids.get(t.tag)! }] : [])),
          removed: (tagged.removed ?? []).flatMap(t => tagUids.get(t) ?? []),
        });
      }
      return copy;
    });
    if (!(await createBacktest({ ...original, uid, createdAt: new Date(original.createdAt) }, trades))) {
      throw new Error(`the server did not save "${original.name}". ${added} of ${backtests.length} backtests were added.`);
    }
    added++;
    for (const record of records) {
      if (await serverPutVersionedOnce(TRADE_TAGS, record.uid, record) !== 'saved') {
        throw new Error(`the server did not save the tags of a trade in "${original.name}".`);
      }
    }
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
    const drawings = withoutDrawingTags(drawingsIn(file.drawings?.find(d => d.backtestUid === original.uid)), oldNames);
    if (countDrawings(drawings, 0).all > 0) await saveDrawings(uid, drawings);
  }
  return { backtests: added, tradesLeftOut };
}

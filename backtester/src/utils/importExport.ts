// Export of all trades, playbooks and tags to one file, and the import of such a file. Importing never
// makes a second copy of something the app already holds.

import type { Playbook, TagCategory, TagDefinition, Trade } from '../types';
import {
  db, forgetDeletedTagDefinitions, getAllTrades, getDeletedTradeUids, upsertTradeByUid, type BrowserPlaybook,
} from '../db/database';
import { importPlaybooks } from './playbookStore';
import { serverSaveTagDefinition } from './tagSync';
import { newTradeUid, serverSaveTrade } from './tradeSync';

export interface ExportFile {
  trades: Trade[];
  playbooks: Playbook[];
  tagCategories: TagCategory[];
  tagDefinitions: TagDefinition[];
}

/** An export as read from disk. One made by an older version has per-browser ids and may lack uids. */
export interface ImportFile {
  trades?: (Trade & { playbookId?: number })[];
  playbooks?: BrowserPlaybook[];
  tagCategories?: TagCategory[];
  tagDefinitions?: TagDefinition[];
}

export async function exportAllData(playbooks: Playbook[]): Promise<ExportFile> {
  const [trades, tagCategories, tagDefinitions] = await Promise.all([
    getAllTrades(), db.tagCategories.toArray(), db.tagDefinitions.toArray(),
  ]);
  return { trades, playbooks, tagCategories, tagDefinitions };
}

/** Recognises the same trade in a file from before trades had uids. */
const signature = (t: Trade) =>
  [t.symbol, t.direction, t.entryTime, t.entryPrice, new Date(t.createdAt).getTime()].join('|');

/** Add a file's contents. Trades and tags must be in step with the server first. */
export async function importAllData(file: ImportFile): Promise<void> {
  const playbookUids = await importPlaybooks(file.playbooks ?? []);

  const here = await getAllTrades();
  const uidsHere = new Set(here.map(t => t.uid));
  const signaturesHere = new Set(here.map(signature));
  const deleted = await getDeletedTradeUids();
  const added: Trade[] = [];
  for (const { playbookId, ...trade } of file.trades ?? []) {
    if (!trade.uid && signaturesHere.has(signature(trade))) continue;
    let uid = trade.uid ?? newTradeUid();
    // A deleted uid stays deleted in every browser, so a trade that comes back needs a new one. It is
    // derived from the old one, so importing the file twice still gives one trade.
    while (deleted.has(uid)) uid = `${uid}-restored`;
    if (uidsHere.has(uid)) continue;
    uidsHere.add(uid);
    signaturesHere.add(signature(trade));
    const link = trade.playbookUid ?? playbookId;
    const playbookUid = link === undefined ? undefined : playbookUids.get(link) ?? trade.playbookUid;
    added.push({
      ...trade,
      uid,
      ...(playbookUid && { playbookUid }),
      createdAt: new Date(trade.createdAt),
      updatedAt: new Date(trade.updatedAt ?? trade.createdAt),
    });
  }
  for (const trade of added) await upsertTradeByUid(trade);
  await Promise.all(added.map(serverSaveTrade));

  const tagsHere = new Set(await db.tagDefinitions.toCollection().primaryKeys());
  const newTags = (file.tagDefinitions ?? []).filter(t => !tagsHere.has(t.id)).map(t => ({ ...t, updatedAt: new Date() }));
  await db.tagDefinitions.bulkPut(newTags);
  await forgetDeletedTagDefinitions(newTags.map(t => t.id));
  await Promise.all(newTags.map(serverSaveTagDefinition));

  const categoriesHere = new Set(await db.tagCategories.toCollection().primaryKeys());
  await db.tagCategories.bulkPut((file.tagCategories ?? []).filter(c => !categoriesHere.has(c.id)));
}

// Removes this browser's copies of trades in backtests, and of their screenshots, which it kept before the
// server held the only copy. A screenshot that the server lacks is sent there first.
//
// Nothing is deleted until a new backup holds all of it and the server has every screenshot of a trade
// that still exists. If anything goes wrong, nothing is deleted, the user is told why, and the next page
// load tries again. Trades that belong to no backtest are left to looseTrades.ts.

import type { Trade } from '../types';
import { withOldDatabase, type TradeScreenshotsRecord } from '../db/database';
import { backUpBeforeRemoval, createRemoval } from './backups';
import { whenBacktestSaved } from './backtestStore';
import { serverPutOnce } from './serverStore';
import { checkServer } from './serverStatus';
import { SCREENSHOT_CHARTS, SHOTS, serverListTrades, serverReadScreenshots, tradeStamp, type ServerScreenshots } from './tradeSync';

/** By uid, for the backup. A second record with the same one keeps its own place. */
function addRecord(records: Record<string, unknown>, key: string, id: number, record: unknown) {
  records[key in records ? `${key}-${id}` : key] = record;
}

function toServer(record: TradeScreenshotsRecord, backtestUid: string): ServerScreenshots {
  const { chart1m, chart3m, chart15m, entryTime, exitTime, endTime } = record;
  return { chart1m, chart3m, chart15m, entryTime, exitTime, endTime, backtestUid };
}

/**
 * Remove them, if there are any. `markScreenshotted` saves on a trade that it has screenshots, and
 * throws when it cannot. Callers at the same time share one pass.
 */
export const removeBrowserCopies = createRemoval<[(trade: Trade) => Promise<void>]>('copiesError', (onStart, markScreenshotted) => withOldDatabase(async db => {
  if (!db) return;
  const rows = await db.trades.toArray();
  const loose = new Set(rows.filter(t => !t.backtestUid).map(t => t.id));
  const here = rows.filter(t => t.backtestUid);
  const shots = (await db.tradeScreenshots.toArray()).filter(s => !loose.has(s.tradeId));
  if (here.length === 0 && shots.length === 0) return;
  // An older server has no backup route. The user is told already, as when it is down.
  if (await checkServer() !== 'ok') return;
  const saved = await serverListTrades();
  if (!saved) throw new Error('the saved trades could not be loaded');
  const live = new Map(saved.filter(t => !t.deletedAt).map(t => [t.uid, t]));
  const uidOf = new Map(here.map(t => [t.id!, t.uid]));

  const trades: Record<string, unknown> = {};
  for (const t of here) addRecord(trades, t.uid ?? `local-${t.id}`, t.id!, t);
  const screenshots: Record<string, unknown> = {};
  const toCopy = new Map<string, ServerScreenshots>();
  const toMark = new Map<string, Trade>();
  for (const record of shots) {
    const uid = uidOf.get(record.tradeId);
    const onServer = uid ? await serverReadScreenshots(uid) : null;
    // One the server has the same of goes in the backup with the server's files.
    if (!onServer || SCREENSHOT_CHARTS.some(c => onServer[c] !== record[c])) {
      addRecord(screenshots, uid ?? `local-${record.tradeId}`, record.tradeId, record);
    }
    const trade = uid ? live.get(uid) : undefined;
    if (!trade || !SCREENSHOT_CHARTS.some(c => onServer?.[c] ?? record[c])) continue;
    if (!onServer) toCopy.set(trade.uid!, toServer(record, trade.backtestUid!));
    if (!trade.hasScreenshots) toMark.set(trade.uid!, trade);
  }

  await backUpBeforeRemoval('before-removing-browser-copies', { trades, 'trade-screenshots': screenshots });
  for (const [uid, doc] of toCopy) {
    if (await serverPutOnce(SHOTS, uid, doc) === 'failed') throw new Error('a screenshot could not be copied to the server');
  }
  for (const trade of toMark.values()) {
    await markScreenshotted(trade);
    if (!(await whenBacktestSaved(trade.backtestUid!))) throw new Error('the server did not save that a trade has screenshots');
  }

  onStart();
  // Only what the backup holds. An older tab can still be changing these.
  const stamps = new Map(here.map(t => [t.id, tradeStamp(t)]));
  const drawn = new Map(shots.map(s => [s.tradeId, String(s.createdAt)]));
  await db.transaction('rw', db.trades, db.tradeScreenshots, async () => {
    const ids = (await db.trades.toArray()).filter(t => stamps.get(t.id) === tradeStamp(t)).map(t => t.id!);
    await db.trades.bulkDelete(ids);
    const shotIds = (await db.tradeScreenshots.toArray()).filter(s => drawn.get(s.tradeId) === String(s.createdAt)).map(s => s.tradeId);
    await db.tradeScreenshots.bulkDelete(shotIds);
  });
}));

// Trades and their screenshots on the server. A trade in a backtest is saved with that backtest (see
// backtestStore.ts), not from here.

import type { Trade } from '../types';
import { serverSave, serverList, serverDelete, serverRead } from './serverStore';

const TRADES = 'trades';
export const SHOTS = 'trade-screenshots';

export interface ServerScreenshots {
  chart1m?: string;
  chart3m?: string;
  chart15m?: string;
  entryTime?: number;
  exitTime?: number;
  /** The end of the last minute the charts draw. */
  endTime?: number;
  /** The backtest its trade is in, so that the server can refuse them once that was deleted. */
  backtestUid?: string;
}

/** A stable, browser-independent trade id. */
export function newTradeUid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/**
 * Mark a trade that has no backtest as deleted, for every browser.
 *
 * Deleting the server document is not enough: any other browser still holding the trade locally
 * would push it straight back up on its next sync. The tombstone carries the whole last document,
 * not just the uid, so a browser still running code from before tombstones upserts a complete trade
 * rather than a stub; the bumped updatedAt also keeps such a browser from pushing an older copy
 * over it.
 */
export function serverTombstoneTrade(trade: Trade): Promise<boolean> {
  if (!trade.uid) return Promise.resolve(false);
  const now = new Date();
  return serverSave(TRADES, trade.uid, { ...trade, deletedAt: now, updatedAt: now });
}

/** A trade as read from JSON, with its dates as dates again. */
export function tradeFromJson(trade: Trade): Trade {
  const createdAt = new Date(trade.createdAt);
  return { ...trade, createdAt, updatedAt: trade.updatedAt ? new Date(trade.updatedAt) : createdAt };
}

/** Every trade on the server, or null when it cannot be reached. */
export function serverListTrades(): Promise<Trade[] | null> {
  return serverList<Trade>(TRADES);
}

/** Save a trade's screenshots, trying again until the server has them. `onSaved` runs then. */
export function serverSaveScreenshots(uid: string, shots: ServerScreenshots, onSaved?: () => void): Promise<boolean> {
  return serverSave(SHOTS, uid, shots, onSaved);
}

/** A trade's screenshots, or null when it has none. Throws when the server cannot say. */
export function serverReadScreenshots(uid: string): Promise<ServerScreenshots | null> {
  return serverRead<ServerScreenshots>(SHOTS, uid);
}

/** Whether the server has any chart for a trade, without loading the charts. False when it cannot say. */
export async function serverHasScreenshots(uid: string): Promise<boolean> {
  try {
    const resp = await fetch(`/api/screenshots/${encodeURIComponent(uid)}`);
    return resp.ok && ((await resp.json()) as { charts: string[] }).charts.length > 0;
  } catch {
    return false;
  }
}

/** A trade as saved, deleted or not, or null when the server has none. Throws when it cannot say. */
export function serverReadTrade(uid: string): Promise<Trade | null> {
  return serverRead<Trade>(TRADES, uid);
}

export function serverDeleteScreenshots(uid: string): Promise<boolean> {
  return serverDelete(SHOTS, uid);
}

/** The charts a screenshot document can hold, in the order the trade list shows them. */
export const SCREENSHOT_CHARTS = ['chart15m', 'chart3m', 'chart1m'] as const;
export type ScreenshotChart = typeof SCREENSHOT_CHARTS[number];

/**
 * One chart as a plain image URL (GET /api/screenshots/:uid/:chart). The server decodes it and
 * sends an ETag, so the browser downloads it once and revalidates it after — where a data URL out of
 * the whole ~180 KB screenshot document was re-fetched and re-decoded on every expand.
 */
export function serverScreenshotUrl(uid: string, chart: ScreenshotChart): string {
  return `/api/screenshots/${encodeURIComponent(uid)}/${chart}`;
}

/** Milliseconds since epoch for a trade's last change (updatedAt ?? createdAt ?? 0). */
export function tradeStamp(t: Pick<Trade, 'createdAt' | 'updatedAt'>): number {
  const d = t.updatedAt ?? t.createdAt;
  const ms = d ? new Date(d).getTime() : 0;
  return isFinite(ms) ? ms : 0;
}

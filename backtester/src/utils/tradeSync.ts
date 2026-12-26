// Trades and their screenshots on the server. A trade in a backtest is saved with that backtest (see
// backtestStore.ts), not from here.

import type { Trade } from '../types';
import { serverSave, serverLoad, serverList, serverDelete } from './serverStore';

const TRADES = 'trades';
const SHOTS = 'trade-screenshots';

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

export function serverSaveScreenshots(uid: string, shots: ServerScreenshots): Promise<boolean> {
  return serverSave(SHOTS, uid, shots);
}

export function serverLoadScreenshots(uid: string): Promise<ServerScreenshots | null> {
  return serverLoad<ServerScreenshots>(SHOTS, uid);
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

/**
 * Which charts the server holds for a trade, without their image data. Null when it cannot say —
 * unreachable, or a server started before /api/screenshots existed — and [] when it has none; the
 * caller then falls back to serverLoadScreenshots and the local cache.
 */
export async function serverScreenshotCharts(uid: string): Promise<ScreenshotChart[] | null> {
  try {
    const resp = await fetch(`/api/screenshots/${encodeURIComponent(uid)}`);
    if (!resp.ok) return null;
    const body = (await resp.json()) as { charts?: unknown } | null;
    if (!Array.isArray(body?.charts)) return null;
    const listed = body.charts;
    return SCREENSHOT_CHARTS.filter((c) => listed.includes(c));
  } catch {
    return null;
  }
}

/** Milliseconds since epoch for a trade's last change (updatedAt ?? createdAt ?? 0). */
export function tradeStamp(t: Trade): number {
  const d = t.updatedAt ?? t.createdAt;
  const ms = d ? new Date(d).getTime() : 0;
  return isFinite(ms) ? ms : 0;
}

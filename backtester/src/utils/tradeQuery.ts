// One page of the trade list: from the server's GET /api/trades when it can answer, otherwise from
// this browser's IndexedDB copy, run through the very same query function (server/tradeQuery.mjs is
// plain JS precisely so the browser can import it), so filters, tie order and the summary agree
// whichever side answered.
//
// Falling back is the normal case while the Node server is down, and also for a server started
// before /api/trades existed — the app has to keep working against it until it is restarted.

import type { Trade } from '../types';
import { queryTrades, tradeQueryToParams } from '../../server/tradeQuery.mjs';
import type { TradePage, TradeQuery } from '../../server/tradeQuery.mjs';
import { tradeStamp } from './tradeSync';

export { queryTrades, normalizePlaybookName, parseTradeQuery } from '../../server/tradeQuery.mjs';
export type { TagGroup, TradeListSummary, TradePage, TradeQuery, TradeSortKey } from '../../server/tradeQuery.mjs';

export type TradePageSource = 'server' | 'local';

export interface LoadedTradePage extends TradePage<Trade> {
  source: TradePageSource;
}

/** After the server fails to answer, skip it until then: a down server or an older build would
 *  otherwise cost a request per page turn. */
const SERVER_RETRY_MS = 30_000;
let serverRetryAt = 0;

/** Forget a server failure (tests; or a caller that knows the server has just come back). */
export function resetServerTradePageBackoff(): void {
  serverRetryAt = 0;
}

function isTradePage(body: unknown): body is TradePage<Trade> {
  const b = body as TradePage<Trade> | null;
  return !!b && typeof b === 'object' && typeof b.total === 'number' && typeof b.page === 'number'
    && typeof b.pageSize === 'number' && Array.isArray(b.items) && !!b.summary && typeof b.summary === 'object';
}

/**
 * One page from GET /api/trades, or null when the server is unreachable, predates the route (404),
 * or answers with something that is not a page. An aborted request rethrows, so a superseded query
 * is not mistaken for a server failure.
 */
export async function fetchServerTradePage(query: Partial<TradeQuery>, signal?: AbortSignal): Promise<TradePage<Trade> | null> {
  if (Date.now() < serverRetryAt) return null;
  try {
    const resp = await fetch(`/api/trades?${tradeQueryToParams(query)}`, { signal });
    const body: unknown = resp.ok ? await resp.json() : null;
    if (isTradePage(body)) return body;
  } catch (e) {
    if (signal?.aborted) throw e;
  }
  serverRetryAt = Date.now() + SERVER_RETRY_MS;
  return null;
}

/** The server's page if it can give one, else the same query over `localTrades`. */
export async function loadTradePage(query: Partial<TradeQuery>, localTrades: Trade[], signal?: AbortSignal): Promise<LoadedTradePage> {
  const server = await fetchServerTradePage(query, signal);
  if (server) return { ...server, source: 'server' };
  return { ...queryTrades(localTrades, query), source: 'local' };
}

/**
 * How a listed trade relates to this browser's copy:
 *  - ok       the local copy is shown, and edit/delete act on it;
 *  - missing  only the server has it (made in the other profile since this one last synced);
 *  - stale    the server's copy is newer than the local one (edited in the other profile).
 * Missing and stale rows show the server's copy and wait for a pull before they can be edited, or an
 * edit here would be made to the older copy and then overwrite the newer one everywhere.
 */
export type RowSync = 'ok' | 'missing' | 'stale';

export interface TradeListRow {
  /** Stable React key: the uid, or the local id for a trade that predates uids. */
  key: string;
  trade: Trade;
  sync: RowSync;
}

const rowKey = (t: Trade) => (t.uid ? `uid:${t.uid}` : `id:${t.id}`);

/** Rows for a page served from this browser's own trades. */
export function localRows(items: Trade[]): TradeListRow[] {
  return items.map((trade) => ({ key: rowKey(trade), trade, sync: 'ok' }));
}

/**
 * Rows for a page the server served, each paired with this browser's copy by uid.
 *
 * A server document carries the `id` and `playbookId` of whichever browser last saved it — both are
 * per-browser autoincrements — so they are replaced with this browser's values (or dropped), never
 * used: editing by the server's `id` would change an unrelated local trade.
 */
export function mergeServerRows(items: Trade[], localByUid: ReadonlyMap<string, Trade>): TradeListRow[] {
  return items.map((s) => {
    const local = s.uid ? localByUid.get(s.uid) : undefined;
    if (!local) return { key: rowKey(s), trade: { ...s, id: undefined, playbookId: undefined }, sync: 'missing' };
    if (tradeStamp(s) > tradeStamp(local)) {
      return { key: rowKey(s), trade: { ...s, id: local.id, playbookId: local.playbookId }, sync: 'stale' };
    }
    return { key: rowKey(s), trade: local, sync: 'ok' };
  });
}

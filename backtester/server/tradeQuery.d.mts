// Types for tradeQuery.mjs — plain JS so the Node server runs it as-is; the browser imports it too
// (src/utils/tradeQuery.ts). Keep the two in step.

export type TradeSortKey =
  | 'entryTime' | 'exitTime' | 'backtestDate' | 'symbol' | 'direction' | 'entryPrice' | 'exitPrice'
  | 'stopLoss' | 'takeProfit' | 'pnl' | 'maxRR' | 'potentialMaxRR' | 'rMultiple' | 'duration'
  | 'playbookName' | 'closeReason';

export type TagGroup = 'pattern' | 'entryZone' | 'exitZone' | 'interaction';

export interface TradeQuery {
  /** 'closed' (default) | 'active' | 'pending' | 'cancelled' | 'all' */
  status: string;
  /** 'all' (default) | 'none' (no playbook) | a playbook NAME, matched normalized — playbookId is
   *  per-browser, so it cannot identify a playbook across profiles. */
  playbook: string;
  /** 'all' | an instrument symbol */
  symbol: string;
  /** 'all' | 'long' | 'short' */
  direction: string;
  /** 'all' | 'win' (pnl > 0) | 'loss' (pnl < 0) */
  result: string;
  /** YYYY-MM-DD bounds on backtestDate, inclusive; '' = open-ended */
  from: string;
  to: string;
  /** Tag ids per group: any of them within a group, and every non-empty group must match. */
  tags: Record<TagGroup, string[]>;
  sort: TradeSortKey;
  dir: 'asc' | 'desc';
  /** 1-based */
  page: number;
  /** 1..MAX_PAGE_SIZE */
  pageSize: number;
}

export type TradeQueryInput =
  | (Partial<Omit<TradeQuery, 'tags'>> & { tags?: Partial<Record<TagGroup, string[]>> })
  | Record<string, string | string[] | number | undefined>;

export interface TradeListSummary {
  count: number;
  wins: number;
  /** 0..1 */
  winRate: number;
  totalPnl: number;
  totalR: number;
  avgPotentialMaxRR: number;
}

export interface TradePage<T> {
  /** Trades matching the filters, across all pages. */
  total: number;
  /** The page served (the requested one, clamped to the last page). */
  page: number;
  pageSize: number;
  items: T[];
  /** Over every matching trade, not just this page. */
  summary: TradeListSummary;
}

export declare const DEFAULT_PAGE_SIZE: number;
export declare const MAX_PAGE_SIZE: number;
export declare const SORT_KEYS: readonly TradeSortKey[];
export declare const TAG_GROUPS: {
  readonly pattern: 'patternTags';
  readonly entryZone: 'entryZoneTags';
  readonly exitZone: 'exitZoneTags';
  readonly interaction: 'interactionTags';
};

export declare function normalizePlaybookName(name: string | null | undefined): string;
export declare function isLiveTrade(t: unknown): boolean;
export declare function parseTradeQuery(params?: TradeQueryInput): TradeQuery;
export declare function tradeQueryToParams(query: TradeQueryInput): URLSearchParams;
export declare function compareTrades<T extends object>(key: TradeSortKey, dir: 'asc' | 'desc'): (a: T, b: T) => number;
export declare function summarizeTradeList(trades: readonly object[]): TradeListSummary;
export declare function queryTrades<T extends object>(docs: Iterable<T>, query?: TradeQueryInput): TradePage<T>;

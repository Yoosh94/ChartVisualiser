// Filtering, sorting and paging over the trades collection, for GET /api/trades.
//
// Pure (no I/O), so it can be unit-tested, and shared with the browser: the trade list runs this
// same function over its IndexedDB copy when the server is unreachable (or is an older build
// without /api/trades), so both paths agree on what a filter matches, how ties sort, and what the
// summary counts. Keep it free of Node imports for that reason. Types: tradeQuery.d.mts.

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 500;

/** Columns the trade list sorts by, plus entryTime (its default) and exitTime. */
export const SORT_KEYS = [
  'entryTime', 'exitTime', 'backtestDate', 'symbol', 'direction', 'entryPrice', 'exitPrice',
  'stopLoss', 'takeProfit', 'pnl', 'maxRR', 'potentialMaxRR', 'rMultiple', 'duration',
  'playbookName', 'closeReason',
];

/** Query-string name of each tag filter group -> the TradeMetadata list it matches against. */
export const TAG_GROUPS = {
  pattern: 'patternTags',
  entryZone: 'entryZoneTags',
  exitZone: 'exitZoneTags',
  interaction: 'interactionTags',
};

/** Must match playbookStore.ts normalizePlaybookName: trim + collapse whitespace + casefold. */
export function normalizePlaybookName(name) {
  return String(name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** The instrument a trade was taken on, as tradeBuckets.ts symbolsIn() names it. */
function symbolOf(t) {
  return String(t.symbol || t.datasetName || '').trim();
}

/** A numeric field, with anything missing or non-numeric counted as 0 (as the list always has). */
function num(v) {
  const n = typeof v === 'number' ? v : Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Not a tombstone. The server keeps deleted trades as `{ ...lastDoc, deletedAt }` so the delete
 *  reaches every browser (see src/utils/tradeSync.ts); they are never listed. */
export function isLiveTrade(t) {
  return t != null && typeof t === 'object' && !t.deletedAt;
}

/**
 * A query with every default filled in, from URL parameters (Express req.query) or from a partial
 * query object. Values may be strings or arrays of strings. Tag ids come either as top-level params
 * (`pattern=a&pattern=b`, or comma-separated — tag ids are slugs, [a-z0-9-], so a comma never occurs
 * inside one) or, from an object, under `tags`.
 */
export function parseTradeQuery(params = {}) {
  const last = (k) => {
    const v = params[k];
    return Array.isArray(v) ? v[v.length - 1] : v;
  };
  const str = (k, dflt) => {
    const v = last(k);
    return v == null || String(v).trim() === '' ? dflt : String(v).trim();
  };
  const lower = (k, dflt) => str(k, dflt).toLowerCase();
  const int = (k, dflt) => {
    const n = Number.parseInt(String(last(k) ?? ''), 10);
    return Number.isFinite(n) ? n : dflt;
  };
  const list = (k) => [...new Set([params[k] ?? params.tags?.[k]].flat()
    .filter((v) => v != null)
    .flatMap((v) => String(v).split(','))
    .map((s) => s.trim())
    .filter(Boolean))];
  // 'all' and 'none' are reserved; anything else is a playbook name.
  const playbook = str('playbook', 'all');
  const symbol = str('symbol', 'all');
  const sort = str('sort', 'entryTime');
  return {
    status: lower('status', 'closed'),
    playbook: ['all', 'none'].includes(playbook.toLowerCase()) ? playbook.toLowerCase() : playbook,
    symbol: symbol.toLowerCase() === 'all' ? 'all' : symbol,
    direction: lower('direction', 'all'),
    result: lower('result', 'all'),
    from: str('from', ''),
    to: str('to', ''),
    tags: Object.fromEntries(Object.keys(TAG_GROUPS).map((g) => [g, list(g)])),
    sort: SORT_KEYS.includes(sort) ? sort : 'entryTime',
    dir: lower('dir', 'desc') === 'asc' ? 'asc' : 'desc',
    page: Math.max(1, int('page', 1)),
    pageSize: Math.min(MAX_PAGE_SIZE, Math.max(1, int('pageSize', DEFAULT_PAGE_SIZE))),
  };
}

/** The URL parameters for a query — the inverse of parseTradeQuery. Defaults are left out. */
export function tradeQueryToParams(query) {
  const q = parseTradeQuery(query);
  const d = parseTradeQuery({});
  const p = new URLSearchParams();
  for (const k of ['status', 'playbook', 'symbol', 'direction', 'result', 'from', 'to', 'sort', 'dir', 'page', 'pageSize']) {
    if (q[k] !== d[k]) p.set(k, String(q[k]));
  }
  for (const g of Object.keys(TAG_GROUPS)) for (const id of q.tags[g]) p.append(g, id);
  return p;
}

/** Does a live trade pass every filter in the (parsed) query? */
function matches(t, q, playbookKey) {
  if (q.status !== 'all' && t.status !== q.status) return false;
  if (q.playbook !== 'all') {
    const name = normalizePlaybookName(t.playbookName);
    if (q.playbook === 'none' ? name !== '' : name !== playbookKey) return false;
  }
  if (q.symbol !== 'all' && symbolOf(t) !== q.symbol) return false;
  if (q.direction !== 'all' && t.direction !== q.direction) return false;
  if (q.result === 'win' && !(num(t.pnl) > 0)) return false;
  if (q.result === 'loss' && !(num(t.pnl) < 0)) return false;
  if (q.from && !(t.backtestDate >= q.from)) return false;
  if (q.to && !(t.backtestDate <= q.to)) return false;
  // Any of the selected ids within a group; every group that has a selection must match.
  for (const [group, field] of Object.entries(TAG_GROUPS)) {
    const wanted = q.tags[group];
    if (!wanted.length) continue;
    const have = t.metadata?.[field];
    if (!Array.isArray(have) || !wanted.some((id) => have.includes(id))) return false;
  }
  return true;
}

/** TradeList's getSortValue: missing -> '' (which compares as 0 against numbers), Date -> ms. */
function sortValue(t, key) {
  const v = t[key];
  if (v === undefined || v === null) return '';
  if (v instanceof Date) return v.getTime();
  return v;
}

/** Comparator for a sort column. Ties go newest entry first, then by uid, so the order is total and
 *  a page boundary falls in the same place on every request. */
export function compareTrades(key, dir) {
  const sign = dir === 'asc' ? 1 : -1;
  return (a, b) => {
    const va = sortValue(a, key);
    const vb = sortValue(b, key);
    if (va < vb) return -sign;
    if (va > vb) return sign;
    const ea = num(a.entryTime);
    const eb = num(b.entryTime);
    if (ea !== eb) return eb - ea;
    const ua = String(a.uid ?? '');
    const ub = String(b.uid ?? '');
    return ua < ub ? -1 : ua > ub ? 1 : 0;
  };
}

/** The trade list's summary row, over a whole filtered set (not one page). winRate is a fraction. */
export function summarizeTradeList(trades) {
  let wins = 0;
  let totalPnl = 0;
  let totalR = 0;
  let potentialSum = 0;
  for (const t of trades) {
    const pnl = num(t.pnl);
    if (pnl > 0) wins++;
    totalPnl += pnl;
    totalR += num(t.rMultiple);
    potentialSum += num(t.potentialMaxRR);
  }
  const count = trades.length;
  return {
    count,
    wins,
    winRate: count ? wins / count : 0,
    totalPnl,
    totalR,
    avgPotentialMaxRR: count ? potentialSum / count : 0,
  };
}

/**
 * One page of the live trades matching `query`, plus the summary of everything that matched.
 * `page` is clamped to the last page, so a delete that empties the final page lands on the new last
 * one rather than on nothing; the page actually served is returned.
 */
export function queryTrades(docs, query = {}) {
  const q = parseTradeQuery(query);
  const playbookKey = normalizePlaybookName(q.playbook);
  const matched = [];
  for (const t of docs) if (isLiveTrade(t) && matches(t, q, playbookKey)) matched.push(t);
  matched.sort(compareTrades(q.sort, q.dir));
  const total = matched.length;
  const page = Math.min(q.page, Math.max(1, Math.ceil(total / q.pageSize)));
  const start = (page - 1) * q.pageSize;
  return {
    total,
    page,
    pageSize: q.pageSize,
    items: matched.slice(start, start + q.pageSize),
    summary: summarizeTradeList(matched),
  };
}

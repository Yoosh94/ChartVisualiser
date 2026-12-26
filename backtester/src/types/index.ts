// ============================================================
// Core data types for the backtesting application
// ============================================================

/** Raw OHLC candle data */
export interface Candle {
  time: number; // Unix timestamp (seconds)
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/** A loaded dataset (one stock/instrument) */
export interface Dataset {
  id?: number;
  name: string;
  symbol: string;
  createdAt: Date;
  /** Candle data is held in memory, not persisted to DB */
  candles?: Candle[];
}

/** Tag definition types */
export type TagDefinitionType = 'zone' | 'pattern' | 'interaction';

/** A user-defined tag (zone, pattern, or interaction) */
export interface TagDefinition {
  id: string;                  // Unique ID (slugified name)
  name: string;                // Display name
  type: TagDefinitionType;     // What kind of tag
  color?: string;              // Optional color for display
  /** When the tag was last added or changed, so server sync can tell whose copy is newer. Missing on
   *  tags from before syncing (and on the seeded defaults) — they count as the oldest. */
  updatedAt?: Date;
  /** Set only on a tombstone: the tag was deleted. See utils/tagSync.ts. */
  deletedAt?: Date;
}

/** @deprecated Use TagDefinition instead */
export interface TagCategory {
  id: string;
  name: string;
  options: string[];
  color?: string;
}

/** Metadata tags attached to a trade */
export interface TradeMetadata {
  /** Pattern tags (user-applied): what patterns were observed, e.g. ["3-sisters", "bos"] */
  patternTags: string[];
  /** Entry zone tags (auto-captured): zone tags from boxes containing the entry point */
  entryZoneTags: string[];
  /** Exit zone tags (auto-captured): zone tags from boxes containing the exit point */
  exitZoneTags: string[];
  /** Interaction tags (user-applied): how trade interacted with zones, e.g. ["1st-touch", "q2"] */
  interactionTags: string[];
  /** Gap / swept-liquidity tags on older trades. Kept with the trade; no longer added. */
  referenceTags?: string[];
}

/** Trade direction */
export type TradeDirection = 'long' | 'short';

/** Trade status */
export type TradeStatus = 'pending' | 'active' | 'closed' | 'cancelled';

/** How the trade was closed */
export type TradeCloseReason = 'manual' | 'stop_loss' | 'take_profit' | 'timeout';

/** Type of trade leg action */
export type TradeLegType = 'entry' | 'partial_exit' | 'reentry' | 'final_exit';

/**
 * A single leg of a trade — represents a partial entry or exit.
 * A trade with no partial management has exactly 2 legs: one 'entry' and one 'final_exit'.
 * Example of partial management:
 *   1. Entry at 100 with size 1.0
 *   2. Partial exit 0.5 at 110 (lock in profit on half)
 *   3. Re-entry 0.5 at 105 (add back to full size)
 *   4. Final exit 1.0 at 120
 */
export interface TradeLeg {
  id?: number;
  type: TradeLegType;
  time: number;       // Unix timestamp
  price: number;
  size: number;       // Position fraction (e.g., 0.5 = half position)
  pnl?: number;       // P&L for this leg (calculated on exits)
  rMultiple?: number; // R-multiple for this leg (calculated on exits)
  comment?: string;
  /** Entries only: the entry's own stop when it filled, and the R it risks. */
  stop?: number;
  risk?: number;
}

export type TradeActionType =
  | 'placed' | 'filled' | 'added' | 'partlyClosed' | 'closed' | 'cancelled' | 'entryMoved' | 'stopMoved' | 'targetMoved';

/** One thing that happened to a trade. */
export interface TradeAction {
  type: TradeActionType;
  /** UTC seconds, in market time. */
  time: number;
  /** The order's or fill's price, the exit's, or the new level of a moved entry, stop or target. */
  price?: number;
  size?: number;
  /** `placed`: the stop and target of the order. `filled` and `added`: the entry's own stop. */
  stop?: number;
  target?: number;
  /** `filled` and `added`: the R the entry risks. `placed`, `entryMoved` and `stopMoved`: the R a waiting
   *  order's size risks. */
  risk?: number;
  /** `placed`: the R chosen, which a waiting order's size is kept to, and what 1R was worth in US dollars. */
  chosenRisk?: number;
  riskAmount?: number;
  /** `filled` and `added`: the furthest price in its favour while some of it was open, for Max RR. */
  best?: number;
  /** `partlyClosed` and `closed`: which entry it comes out of, counted from 0. Oldest first when missing.
   *  `stopMoved`: whose stop moved. Every entry's when missing. */
  entry?: number;
  /** `added`: the entry's stop is its own, not the trade's. */
  own?: boolean;
  comment?: string;
}

/** A single trade record */
export interface Trade {
  /** The same in every browser. Names the trade and its screenshots. */
  uid: string;
  /** The backtest the trade belongs to. Only trades from before backtests have none. */
  backtestUid?: string;
  datasetName: string;
  symbol: string;

  // Timing
  entryTime: number;   // Unix timestamp (first entry)
  exitTime?: number;    // Unix timestamp (final exit)
  duration?: number;    // seconds (entryTime to exitTime)

  // Prices
  entryPrice: number;          // Initial entry price
  exitPrice?: number;          // Final exit price (or weighted avg if partials)
  stopLoss: number;            // CURRENT stop — live-editable for risk management (see adjustActiveTradeLevels)
  /** Stop-loss distance frozen at trade creation, used for risk/R-multiple/MFE-MAE math instead of
   *  the live `stopLoss` — otherwise moving a stop to breakeven (risk -> 0) would make every R-multiple
   *  computed afterward blow up or freeze. Missing on trades saved before this existed; fall back to
   *  `stopLoss` (see effectiveRiskStop in tradeCalculations.ts). */
  initialStopLoss?: number;
  takeProfit?: number;
  weightedEntryPrice: number;  // Size-weighted average entry price across all entry legs
  weightedExitPrice?: number;  // Size-weighted average exit price across all exit legs

  // Position sizing
  initialSize: number;         // Starting position size (default 1.0)
  currentSize: number;         // Currently open position size
  direction: TradeDirection;

  /** Everything that happened to it, in order. All its results follow from this (server/tradeResults.mjs).
   *  Missing only in export files from before it. */
  actions?: TradeAction[];
  /** Its entries and exits, worked out from `actions`. */
  legs: TradeLeg[];

  // Results (auto-calculated, updated on each partial and final close)
  pnl?: number;            // Total points profit/loss (sum of all leg P&Ls)
  pnlPercent?: number;     // Percentage P&L relative to weighted entry
  riskReward?: number;     // Achieved R:R
  maxRR?: number;          // Maximum R:R achieved during trade
  maxFavorableExcursion?: number;   // Max profit during trade (points)
  maxAdverseExcursion?: number;     // Max drawdown during trade (points)
  rMultiple?: number;      // Total R-multiple (sum of all leg R-multiples)
  realizedPnl?: number;    // P&L from closed legs only
  unrealizedPnl?: number;  // P&L from remaining open position

  // Meta
  status: TradeStatus;
  closeReason?: TradeCloseReason;
  comment?: string;
  /** The playbook's uid. Trades from before this field carry only its name. */
  playbookUid?: string;
  /** The playbook's name when it was chosen. Show playbookNameOf(), which follows a rename. */
  playbookName?: string;
  tags?: string[];           // Kept for backwards compatibility
  metadata?: TradeMetadata;   // Rich metadata tags (pattern, entry/exit zone, interaction)
  /** Max RR the trade could have achieved if held (post-close calculation), capped at 20 */
  potentialMaxRR?: number;
  /** On older trades: the entry fell inside a gap or swept-liquidity zone. No longer set. */
  usedReferenceContext?: boolean;
  /** True once 1m/15m chart screenshots have been auto-captured & stored for this closed trade. */
  hasScreenshots?: boolean;

  // Backtest context
  backtestDate: string;    // YYYY-MM-DD of the day being backtested

  createdAt: Date;
  updatedAt?: Date;
  /**
   * Set only on a server tombstone: the trade was deleted. The server keeps the record rather than
   * dropping the file, so the delete reaches other browsers — without it, a browser that still
   * holds the trade locally simply pushes it back up on its next sync. See utils/tradeSync.ts.
   */
  deletedAt?: Date;
}

/** A saved backtest. Its trades are saved with it (utils/backtestStore.ts) and carry its uid. */
export interface Backtest {
  /** Stable id, the same in every browser. */
  uid: string;
  name: string;
  /** Instrument, e.g. GOLD_DUKA. Fixed once created, as are the start date and commission. */
  symbol: string;
  /** The date the user asked to start on, YYYY-MM-DD in the time zone chosen then. */
  startDate: string;
  /** US dollars per lot, round trip. */
  commission: number;
  /** What 1R is worth in US dollars. Backtests started before it was asked have none. It can change, and
   *  applies to entries placed afterwards. */
  riskAmount?: number;
  /** Where replay is, in UTC seconds: the end of the last one-minute candle shown, or the start of a day
   *  none of whose candles are shown yet. */
  replayTime: number;
  createdAt: Date;
}

/** Playbook entry (a trading setup/strategy) */
export interface Playbook {
  /** Stable id, the same in every browser. */
  uid: string;
  name: string;
  /** Names it had before, to recognise trades that are not linked by uid yet. */
  formerNames?: string[];
  description?: string;
  rules?: string;
  createdAt: Date;
  updatedAt?: Date;
  /** Set when it was deleted. The server keeps the record so that no browser copies it up again. */
  deletedAt?: Date;
}

/** Playbook statistics (computed, not stored) */
export interface PlaybookStats {
  /** The playbook's uid, or 'all' or 'none'. */
  playbookUid: string;
  playbookName: string;
  totalTrades: number;
  wins: number;
  losses: number;
  breakeven: number;
  /** 0 to 100 */
  winRate: number;
  avgWin: number;
  avgLoss: number;
  avgRR: number;
  maxRR: number;
  avgMaxRR: number;
  profitFactor: number;
  expectancy: number;      // Average R-multiple
  avgDuration: number;     // seconds
  largestWin: number;
  largestLoss: number;
  consecutiveWins: number;
  consecutiveLosses: number;
  totalPnl: number;
  tagBreakdown: Record<string, Record<string, { count: number; winRate: number; avgRR: number }>>;
  /** Max RR distribution (count per RR bucket) for histogram analysis */
  maxRRDistribution: { bucket: string; count: number }[];
  /** Average potential max RR across trades */
  avgPotentialMaxRR: number;
}

/** Backtest session state */
export interface BacktestState {
  isActive: boolean;
  currentDate: string;       // YYYY-MM-DD
  availableDates: string[];  // All trading dates in the dataset
  currentDateIndex: number;
  revealedCount: number;     // How many candles have been revealed
  totalCandlesForDay: number;
  speed: number;             // Candles per reveal (1, 5, 15)
  isAutoPlaying: boolean;
  autoPlayInterval: number;  // ms between auto-reveals
}

/** Trade placement mode */
export type PlacementStep = 'idle' | 'entry' | 'draft';

/** A trade being placed: waiting for the click that sets its entry, or a draft on the charts. */
export interface TradePlacement {
  step: PlacementStep;
  direction: TradeDirection;
  entryPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  /** The R chosen for the entry. 1 until another is chosen. */
  risk?: number;
  /** A typed size in lots. The R then follows it. */
  size?: number;
  /** The open trade this entry adds to; null for a new trade. Missing until the user has chosen, which
   *  is asked only while there is a trade to add to. */
  addTo?: string | null;
  /** The playbook chosen for the trade. It cannot be placed without one. */
  playbookUid?: string;
  /** What is still missing, said when the user tried to confirm. */
  problem?: string;
  patternTags?: string[];
  interactionTags?: string[];
  /** The chart that shows the draft's controls: the one last clicked or dragged on. */
  chartId?: string;
}

/** CSV column mapping for generic data import */
export interface ColumnMapping {
  date: string;
  open: string;
  high: string;
  low: string;
  close: string;
  volume?: string;
}

/** Supported chart timeframes */
export type Timeframe = '1m' | '2m' | '3m' | '5m' | '15m' | '30m' | '1h' | '4h' | '1d' | '1w';

/** A drawable box/rectangle on the chart */
export interface ChartBox {
  id: string;
  startTime: number;   // UTC seconds (shifted to the chart timezone only when drawn)
  endTime: number;      // UTC seconds
  startPrice: number;
  endPrice: number;
  fillColor: string;    // CSS color
  borderColor: string;  // CSS color
  opacity: number;      // 0-1
  label?: string;
  zoneTags: string[];   // Zone tag IDs applied to this box
  syncAcrossCharts: boolean; // Whether to show on both charts in split view
}

/** A line drawing on the chart (segment between two points) */
export interface ChartLine {
  id: string;
  startTime: number;
  startPrice: number;
  endTime: number;
  endPrice: number;
  color: string;
  lineWidth: number;     // 1-4
  lineStyle: 'solid' | 'dashed' | 'dotted';
  syncAcrossCharts: boolean;
}

/** A ray drawing on the chart (starts at a point and extends infinitely) */
export interface ChartRay {
  id: string;
  startTime: number;
  startPrice: number;
  endTime: number;       // Defines direction
  endPrice: number;      // Defines direction
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  syncAcrossCharts: boolean;
}

/** A Fibonacci retracement drawing: horizontal levels between two anchor prices.
 *  Level price = endPrice + (startPrice - endPrice) * ratio, so ratio 0 sits at the second
 *  click (0%) and ratio 1 at the first click (100%); 0.5 / 0.618 fall in between. */
export interface ChartFib {
  id: string;
  startTime: number;     // anchor 1 (100%) — first click (start of the move)
  startPrice: number;
  endTime: number;       // anchor 2 (0%) — second click (end of the move)
  endPrice: number;
  levels: number[];      // fib ratios to draw, e.g. [0, 0.382, 0.5, 0.618, 0.786, 1]
  color: string;
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  syncAcrossCharts: boolean;
}

/** Default fib retracement ratios (0.5 and 0.618 are the key retracement levels). */
export const DEFAULT_FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

/** Union type for all drawings */
export type DrawingType = 'box' | 'line' | 'ray' | 'fib';

/** Anything selectable in the drawing toolbar. `measure` is a transient ruler, not a saved
 *  drawing, so it is deliberately outside DrawingType (which types persisted shapes). */
export type ChartTool = DrawingType | 'measure';

/** An exponential moving average overlay */
export interface EMAConfig {
  id: string;
  period: number;
  color: string;
  lineWidth: number;
  visible: boolean;
  /** Whether this EMA's own calculation includes pre/post-market bars — independent of whatever
   *  the chart's Pre/Post display toggle currently shows, so one EMA can reflect extended-hours
   *  data while another (or the candles themselves) excludes it. Missing on records saved before
   *  this existed; treat as true (matches the historical always-included behavior). */
  includeExtendedHours?: boolean;
}

/** Everything drawn in one backtest. Times are UTC seconds. */
export interface BacktestDrawings {
  boxes: ChartBox[];
  lines: ChartLine[];
  rays: ChartRay[];
  fibs: ChartFib[];
}

/** Split view configuration */
export interface SplitViewConfig {
  enabled: boolean;
  leftTimeframe: Timeframe;
  rightTimeframe: Timeframe;
  /** 2 = left | right. 3 = one side divided into two stacked charts. */
  panes: 2 | 3;
  /** In 3-pane mode, the side divided top/bottom; the other side keeps one full-height chart. */
  stackedSide: 'left' | 'right';
  /** Timeframe of the extra chart under the stacked side's own chart. */
  stackedTimeframe: Timeframe;
  /** The sizes dragged in each layout. A layout without any has its charts at half. */
  sizes?: Partial<Record<'2' | '3-left' | '3-right', ChartShares>>;
}

/** How much of the room the left column has, and the top chart of the stacked side. */
export interface ChartShares {
  columns: number;
  rows: number;
}

/** App-wide settings */
export interface AppSettings {
  defaultRR: number;         // Default risk:reward ratio for TP calculation
  candleRevealSpeed: number; // Default candles per click
  autoPlaySpeed: number;     // Default ms between auto-plays
  theme: 'dark' | 'light';
}

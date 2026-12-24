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

/**
 * Secondary "reference" dataset shown alongside the primary (tradable) symbol.
 * The reference (e.g. the continuous JP225 CFD) never holds trades and never drives
 * trade processing — its visible window is a pure function of the primary's reveal
 * cursor (see src/utils/reveal.ts). Kept asymmetric on purpose: top-level store
 * fields always mean "the tradable symbol".
 */
export interface ReferenceDataset {
  symbol: string;
  name: string;
  loadedYears: Record<number, Candle[]>;
  candles: Candle[];             // merged, sorted, TRUE-UTC
  dayCandles: Candle[];          // reference candles for the current date window
  visibleCandles: Candle[];      // reference candles with time <= T (binary-sliced)
  previousDaysCandles: Candle[]; // multi-day reference context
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
  /** Reference-context tags (auto-captured): CFD gap / swept-liquidity zones the entry fell inside */
  referenceTags?: string[];
  /** Auto-captured: time of day of entry (HH:MM format) */
  entryTimeOfDay?: string;
  /** Auto-captured: day of week (Mon, Tue, etc.) */
  entryDayOfWeek?: string;
  /** Auto-captured: time of day of exit (HH:MM format) */
  exitTimeOfDay?: string;
  /** Auto-captured: day of week of exit (Mon, Tue, etc.) */
  exitDayOfWeek?: string;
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
  tradeId: number;
  type: TradeLegType;
  time: number;       // Unix timestamp
  price: number;
  size: number;       // Position fraction (e.g., 0.5 = half position)
  pnl?: number;       // P&L for this leg (calculated on exits)
  rMultiple?: number; // R-multiple for this leg (calculated on exits)
  comment?: string;
}

/** A single trade record */
export interface Trade {
  id?: number;
  /** Stable, browser-independent id used to sync this trade (and its screenshots) across browsers
   *  via the server. The IndexedDB `id` is auto-increment and differs per browser; `uid` does not. */
  uid?: string;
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

  // Legs (partial entries/exits)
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
  playbookId?: number;
  playbookName?: string;
  tags?: string[];           // Kept for backwards compatibility
  metadata?: TradeMetadata;   // Rich metadata tags (pattern, entry/exit zone, interaction)
  /** Max RR the trade could have achieved if held (post-close calculation), capped at 20 */
  potentialMaxRR?: number;
  /** True if the trade's entry/exit fell inside a CFD reference context zone (gap / swept liquidity) */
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

/** Playbook entry (a trading setup/strategy) */
export interface Playbook {
  id?: number;
  /**
   * Stable, browser-independent id used to sync this playbook to the server.
   * `id` is a per-browser `++id` autoincrement, so it collides across profiles — `uid` is what
   * identifies the same setup everywhere. See utils/playbookSync.ts.
   */
  uid?: string;
  name: string;
  description?: string;
  rules?: string;
  createdAt: Date;
  updatedAt?: Date;
  /**
   * Set when the playbook was deleted. The server keeps the record as a tombstone rather than
   * dropping the file, so the delete reaches other browsers — without it, a browser that still
   * holds the row locally simply pushes it back up on its next sync.
   */
  deletedAt?: Date;
}

/** Playbook statistics (computed, not stored) */
export interface PlaybookStats {
  playbookId: number;
  playbookName: string;
  totalTrades: number;
  wins: number;
  losses: number;
  breakeven: number;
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
export type PlacementStep = 'idle' | 'entry' | 'stopLoss' | 'takeProfit' | 'confirm';

export interface TradePlacement {
  step: PlacementStep;
  direction: TradeDirection;
  entryPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  entryTime?: number;
  /** True when the entry is taken at market (immediate fill at the current price) rather than a
   *  clicked limit/stop level. Set by startMarketPlacement; forces an immediate fill on confirm. */
  isMarket?: boolean;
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
  startTime: number;   // Unix timestamp
  endTime: number;      // Unix timestamp
  startPrice: number;
  endPrice: number;
  fillColor: string;    // CSS color
  borderColor: string;  // CSS color
  opacity: number;      // 0-1
  label?: string;
  zoneTags: string[];   // Zone tag IDs applied to this box
  syncAcrossCharts: boolean; // Whether to show on both charts in split view
  labelRight?: boolean; // Pin label to the chart's right edge (for horizontal level lines)
  lineLevel?: boolean; // Render as a single horizontal line at the mid price (not a filled box)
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

/** All drawings for persistence */
export interface ChartDrawings {
  boxes: ChartBox[];
  lines: ChartLine[];
  rays: ChartRay[];
  fibs?: ChartFib[];   // optional for backward-compat with pre-fib saved records
  emas?: EMAConfig[];  // optional for backward-compat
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
}

/** App-wide settings */
export interface AppSettings {
  defaultRR: number;         // Default risk:reward ratio for TP calculation
  candleRevealSpeed: number; // Default candles per click
  autoPlaySpeed: number;     // Default ms between auto-plays
  theme: 'dark' | 'light';
}

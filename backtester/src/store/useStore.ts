import { create } from 'zustand';
import type {
  Candle, Trade, Playbook, TradeDirection,
  BacktestState, TradePlacement, PlaybookStats,
  TagCategory, TagDefinition, TagDefinitionType, TradeMetadata,
  SplitViewConfig, ChartBox, ChartLine, ChartRay, ChartFib, ChartTool, ChartDrawings, Timeframe,
  EMAConfig,
} from '../types';
import {
  saveTrade, updateTrade, deleteTrade, getTradesOnDay,
  getAllTrades, savePlaybook, updatePlaybook, deletePlaybook, getAllPlaybooks,
  saveTagCategory as dbSaveTagCategory,
  deleteTagCategory as dbDeleteTagCategory,
  updateTagCategory as dbUpdateTagCategory,
  getOrSeedTagCategories,
  saveTagDefinition as dbSaveTagDefinition,
  deleteTagDefinition as dbDeleteTagDefinition,
  getOrSeedTagDefinitions,
  dbSaveDrawings, dbLoadDrawings,
  dbSaveSetting, dbLoadSetting,
  saveTradeScreenshots, getTradeScreenshots, deleteTradeScreenshots, upsertTradeByUid,
  reconcilePlaybooks, addDeletedPlaybookUids, getDeletedPlaybookUids,
  getAllTagDefinitions, getDeletedTagDefinitions, addDeletedTagDefinition, forgetDeletedTagDefinitions,
  getDeletedTradeUids, addDeletedTradeUids,
} from '../db/database';
import { serverLoadScreenshots } from '../utils/tradeSync';
import { extractTradingDates, getCandlesForDate } from '../utils/csvParser';
import { DEFAULT_TIMEZONE, isNyseRegularHours, convertSpan, fromZoneTime, nextDate, zoneDayStart } from '../utils/timezone';
import { dayStartHourFor } from '../utils/tradingDay';
import {
  calculateTakeProfit, closeTrade, calculatePlaybookStats,
  createPartialExit, createReentry,
  calculatePotentialMaxRR, detectZoneTags,
  detectTimeBasedZoneTags, TIME_BASED_TAG_IDS,
} from '../utils/tradeCalculations';
import { loadManifest as fetchManifest, loadYearData, loadDatesIndex } from '../utils/dataLoader';
import type { TickerInfo, Manifest } from '../utils/dataLoader';
import { lowerBoundByTime } from '../utils/reveal';
import { candleEnd, countEnded, firstEndingFrom, previousClose, skipTarget } from '../utils/replay';
import { passMinutes } from '../utils/tradeStep';
import { ALL_SESSIONS_ON, type SessionId, type SessionSwitches } from '../utils/sessions';
import { nextTradingWeekday, tradingDatesIn, zoneDateOf } from '../utils/tradingDates';
import { TIMEFRAME_SECONDS, candleSpan } from '../utils/aggregation';
import { serverLoad, serverSave } from '../utils/serverStore';
import { DEFAULT_CONTEXT_DAYS, clampContextDays, mergeContextDays, splitViewTimeframes } from '../utils/contextWindow';
import { captureTradeScreenshots as renderTradeScreenshots } from '../utils/tradeScreenshot';
import {
  newTradeUid, serverSaveTrade, serverTombstoneTrade, serverListTrades,
  serverSaveScreenshots, serverDeleteScreenshots, tradeStamp,
} from '../utils/tradeSync';
import {
  newPlaybookUid, serverSavePlaybook, serverTombstonePlaybook, serverListPlaybooks,
  playbookStamp, normalizePlaybookName,
} from '../utils/playbookSync';
import { serverSaveTagDefinition, serverListTagDefinitions, tagSyncDirection } from '../utils/tagSync';

/** In-flight playbook sync, so concurrent callers share one pass instead of racing inserts. */
let playbookSyncInFlight: Promise<void> | null = null;
/** In-flight tag-definition sync, for the same reason. */
let tagSyncInFlight: Promise<void> | null = null;

interface AppStore {
  // ---- Data ----
  candles: Candle[];
  symbol: string;
  dataLoaded: boolean;
  loadData: (candles: Candle[], symbol: string) => void;

  // ---- Data Loading ----
  manifest: Manifest | null;
  availableTickers: TickerInfo[];
  selectedTicker: TickerInfo | null;
  loadedYears: Record<number, Candle[]>;
  /** Every trading date across all years (from dates.json, as Tokyo days) so the full calendar is
   *  navigable while candle data loads lazily per year. Empty for manually-imported data.
   *  backtest.availableDates holds the same calendar in the chart's time zone. */
  allTradingDates: string[];
  isLoadingData: boolean;
  loadManifest: () => Promise<void>;
  selectTicker: (symbol: string) => Promise<void>;
  ensureYearLoaded: (year: number) => Promise<Candle[]>;
  loadAllYears: () => Promise<void>;

  // ---- Backtest State ----
  backtest: BacktestState;
  /** Where replay is: the UTC end of the last one-minute candle shown. Every chart shows exactly the
   *  candles that have ended by it. Held in memory only. */
  replayTime: number;
  /** Why replay did not move as asked. A new object each time, so the same text can show again. */
  replayNotice: { text: string } | null;
  dayCandles: Candle[];
  visibleCandles: Candle[];
  previousDaysCandles: Candle[];
  startBacktest: () => Promise<void>;
  stopBacktest: () => void;
  /** Go to the start of a day. Going forward checks an open trade against every minute passed, and
   *  stops where it closes. Going back is refused while a trade is open or an order is waiting. */
  goToDate: (date: string) => Promise<void>;
  /** Go to the start of the next Monday-to-Friday date with prices. */
  nextDay: () => Promise<void>;
  prevDay: () => Promise<void>;
  revealNext: () => Promise<void>;
  /** Go back to the previous candle close of the step size, into an earlier day if need be. Refused
   *  while a trade is open or an order is waiting. Closed trades stay. */
  goBack: () => Promise<void>;
  revealAll: () => Promise<void>;
  /** Skip forward to HH:MM on the current day, in the chart's time zone. */
  revealToTime: (hours: number, minutes: number) => Promise<void>;
  /** The last HH:MM skipped to — lets the UI repeat it on the next day. */
  lastRevealTime: { hours: number; minutes: number } | null;
  /** Skip forward to HH:MM on the next Monday-to-Friday date with prices. */
  goToNextDayAtTime: (hours: number, minutes: number) => Promise<void>;
  setSpeed: (speed: number) => void;
  setAutoPlay: (playing: boolean) => void;
  setAutoPlayInterval: (ms: number) => void;
  previousDayCount: number;
  setPreviousDayCount: (count: number) => void;
  /** How many trading days of history to load AND show, per timeframe. Configured in Settings,
   *  persisted per browser. A 15m chart shows more calendar days than a 1m chart (its own value). */
  contextDaysByTimeframe: Record<Timeframe, number>;
  setContextDaysForTimeframe: (tf: Timeframe, days: number) => void;
  resetContextDays: () => void;
  /** Re-derive the loaded context window from the per-timeframe day config + the largest timeframe
   *  currently on screen. Call after any change to timeframe(s), split-view config, or the config. */
  syncContextWindow: () => void;

  // ---- Trade Placement ----
  placement: TradePlacement;
  startPlacement: (direction: TradeDirection) => void;
  /** Begin a MARKET order: entry is taken at the current price immediately, skipping the
   *  click-to-set-entry step and jumping straight to setting the stop loss. */
  startMarketPlacement: (direction: TradeDirection) => void;
  setPlacementEntry: (price: number, time: number) => void;
  setPlacementStopLoss: (price: number) => void;
  setPlacementTakeProfit: (price: number) => void;
  confirmPlacement: (comment: string, playbookId?: number, size?: number, metadata?: TradeMetadata) => Promise<void>;
  cancelPlacement: () => void;
  defaultRR: number;
  setDefaultRR: (rr: number) => void;

  // ---- Active Trade ----
  activeTrade: Trade | null;
  /** Move the stop-loss and/or take-profit of the active/pending trade for risk management (e.g.
   *  trail a stop, move to breakeven). `initialStopLoss` is left untouched, so R-multiple/MFE-MAE
   *  math keeps using the risk actually taken at entry, not the adjusted stop. */
  adjustActiveTradeLevels: (updates: { stopLoss?: number; takeProfit?: number }) => Promise<void>;
  manualCloseTrade: (exitPrice: number, exitTime: number) => Promise<void>;
  partialExitTrade: (exitPrice: number, exitTime: number, size: number, comment?: string) => Promise<void>;
  reenterTrade: (entryPrice: number, entryTime: number, size: number, comment?: string) => Promise<void>;
  /** Auto-capture 1m + 15m context charts for a just-closed trade and store them (see settings). */
  captureScreenshotsForTrade: (trade: Trade) => Promise<void>;
  /** When true, closing a trade auto-captures its chart screenshots. Persisted. */
  autoScreenshotOnClose: boolean;
  setAutoScreenshotOnClose: (on: boolean) => void;

  // ---- Trades ----
  trades: Trade[];
  currentDayTrades: Trade[];
  loadTrades: () => Promise<void>;
  /** Load the trades placed or held on a day, in the chart's time zone. */
  loadTradesForDate: (date: string) => Promise<void>;
  removeTradeById: (id: number) => Promise<void>;
  editTradeById: (id: number, updates: Partial<Trade>) => Promise<void>;
  /** Two-way reconcile of local trades with the server (newest-by-updatedAt). Fail-soft. */
  syncTradesFromServer: () => Promise<void>;
  /** Load a trade's screenshots server-first (by uid), falling back to the local cache (by id). */
  loadTradeScreenshots: (trade: Trade) => Promise<{ chart1m?: string; chart3m?: string; chart15m?: string } | null>;

  // ---- Playbooks ----
  playbooks: Playbook[];
  playbookStats: PlaybookStats[];
  loadPlaybooks: () => Promise<void>;
  addPlaybook: (name: string, description?: string, rules?: string) => Promise<void>;
  editPlaybook: (id: number, updates: Partial<Playbook>) => Promise<void>;
  removePlaybook: (id: number) => Promise<void>;
  refreshPlaybookStats: () => Promise<void>;
  /** Two-way reconcile of local playbooks with the server (newest-by-updatedAt). Fail-soft. */
  syncPlaybooksFromServer: () => Promise<void>;

  // ---- Tag Categories (legacy) ----
  tagCategories: TagCategory[];
  loadTagCategories: () => Promise<void>;
  addTagCategory: (name: string, options: string[]) => Promise<void>;
  removeTagCategory: (id: string) => Promise<void>;
  updateTagCategory: (id: string, updates: Partial<TagCategory>) => Promise<void>;

  // ---- Tag Definitions (new system) ----
  tagDefinitions: TagDefinition[];
  zoneTags: TagDefinition[];
  patternTags: TagDefinition[];
  interactionTags: TagDefinition[];
  loadTagDefinitions: () => Promise<void>;
  addTagDefinition: (name: string, type: TagDefinitionType, color?: string) => Promise<void>;
  removeTagDefinition: (id: string) => Promise<void>;
  /** Two-way reconcile of local tag definitions with the server (newest change wins, deletes
   *  included). Fail-soft. Run by loadTagDefinitions. */
  syncTagDefinitionsFromServer: () => Promise<void>;

  // ---- Active Zone Tags (for drawing new boxes) ----
  activeZoneTags: string[];
  setActiveZoneTags: (tags: string[]) => void;
  toggleActiveZoneTag: (tagId: string) => void;

  // ---- Strategy Builder ----
  showStrategyBuilder: boolean;
  setShowStrategyBuilder: (show: boolean) => void;

  // ---- Settings modal ----
  showSettings: boolean;
  setShowSettings: (show: boolean) => void;

  // ---- Extended Hours (pre/post-market) filter ----
  // US equities (e.g. TSLA_IB) are downloaded with useRTH=False, so the data includes pre- and
  // post-market bars. Default ON (show everything, matching how the data already looks); turn
  // off to filter down to NYSE regular hours only (09:30-16:00 America/New_York, DST-aware).
  showExtendedHours: boolean;
  toggleExtendedHours: () => void;

  // ---- Trading sessions marked on the charts ----
  sessionSwitches: SessionSwitches;
  toggleSession: (id: SessionId) => void;

  // ---- Split View ----
  splitView: SplitViewConfig;
  setSplitViewEnabled: (enabled: boolean) => void;
  setLeftTimeframe: (tf: Timeframe) => void;
  setRightTimeframe: (tf: Timeframe) => void;
  /** 1 = a single chart; 2 = left | right; 3 = one side split into two stacked charts. */
  setSplitPanes: (panes: 1 | 2 | 3) => void;
  setStackedSide: (side: 'left' | 'right') => void;
  setStackedTimeframe: (tf: Timeframe) => void;

  // ---- Single (non-split) chart timeframe ----
  mainTimeframe: Timeframe;
  setMainTimeframe: (tf: Timeframe) => void;

  // ---- Reveal step size ----
  // Each "Next" reveals up to the close of the next candle of this many minutes (1m … 4h), so the
  // candles on every pane close cleanly; 'auto' = the next close of the single-chart timeframe.
  skipInterval: 'auto' | number;
  setSkipInterval: (s: 'auto' | number) => void;

  // ---- Drawing Boxes ----
  boxes: ChartBox[];
  addBox: (box: ChartBox) => void;
  updateBox: (id: string, updates: Partial<ChartBox>) => void;
  removeBox: (id: string) => void;
  clearBoxes: () => void;
  drawingMode: boolean;
  setDrawingMode: (active: boolean) => void;
  drawingSettings: { fillColor: string; borderColor: string; opacity: number; syncAcrossCharts: boolean };
  setDrawingSettings: (settings: Partial<{ fillColor: string; borderColor: string; opacity: number; syncAcrossCharts: boolean }>) => void;

  // ---- Drawing Lines & Rays ----
  lines: ChartLine[];
  rays: ChartRay[];
  addLine: (line: ChartLine) => void;
  updateLine: (id: string, updates: Partial<ChartLine>) => void;
  removeLine: (id: string) => void;
  addRay: (ray: ChartRay) => void;
  updateRay: (id: string, updates: Partial<ChartRay>) => void;
  removeRay: (id: string) => void;
  fibs: ChartFib[];
  addFib: (fib: ChartFib) => void;
  updateFib: (id: string, updates: Partial<ChartFib>) => void;
  removeFib: (id: string) => void;
  clearAllDrawings: () => void;
  activeDrawingTool: ChartTool | null;
  setActiveDrawingTool: (tool: ChartTool | null) => void;
  saveDrawings: () => Promise<void>;
  loadDrawings: (symbol: string) => Promise<void>;

  // ---- EMAs ----
  emas: EMAConfig[];
  addEMA: (period: number, color: string, lineWidth: number, includeExtendedHours?: boolean) => void;
  removeEMA: (id: string) => void;
  updateEMA: (id: string, updates: Partial<EMAConfig>) => void;

  // ---- Timezone ----
  displayTimezoneName: string;
  displayTimezoneZone: string;   // IANA zone id; each time converts with its own offset (utils/timezone.ts)
  setDisplayTimezone: (name: string, ianaZone: string) => void;

  // ---- Time Presets ----
  timePresets: { label: string; hours: number; minutes: number }[];
  addTimePreset: (label: string, hours: number, minutes: number) => Promise<void>;
  removeTimePreset: (label: string) => Promise<void>;
  loadTimePresets: () => Promise<void>;

  // ---- UI State ----
  showTradePanel: boolean;
  setShowTradePanel: (show: boolean) => void;
  showPlaybook: boolean;
  setShowPlaybook: (show: boolean) => void;
  showTradeList: boolean;
  setShowTradeList: (show: boolean) => void;
  showAiPanel: boolean;
  setShowAiPanel: (show: boolean) => void;
}

const initialBacktest: BacktestState = {
  isActive: false,
  currentDate: '',
  availableDates: [],
  currentDateIndex: -1,
  revealedCount: 0,
  totalCandlesForDay: 0,
  speed: 1,
  isAutoPlaying: false,
  autoPlayInterval: 500,
};

// The move of the replay time in progress, if any. Moves load prices and save trades, so they take
// turns: two at once could save a trade as open after the other closed it.
let moving: Promise<void> | null = null;

/** How many times a backtest was stopped, now and when the current move began. */
let stops = 0;
let stopsAtMove = 0;
const STOPPED = new Error('The backtest was stopped during a move');

async function takeTurn(move: () => Promise<void>): Promise<void> {
  while (moving) await moving.catch(() => {});   // its own caller handles the error
  stopsAtMove = stops;
  moving = move();
  try {
    await moving;
  } catch (e) {
    if (e !== STOPPED) throw e;
  } finally {
    moving = null;
  }
}

/** Load a year during a move. Ends the move if the user stopped the backtest meanwhile. */
async function loadYear(get: Get, year: number): Promise<void> {
  await get().ensureYearLoaded(year);
  if (stops !== stopsAtMove) throw STOPPED;
}

// A new trade gets its id from the database. Until then no move may pass minutes it should check.
let placing: Promise<void> | null = null;

// The context window = how many trading days of history to LOAD. It must satisfy the largest
// timeframe currently on screen (in split view, the largest of the panes) so every pane can
// show its configured span. Per-timeframe day counts are user-configurable (Settings) + persisted.
function contextDaysNeeded(state: {
  splitView: SplitViewConfig;
  mainTimeframe: Timeframe;
  contextDaysByTimeframe: Record<Timeframe, number>;
}): number {
  const d = (tf: Timeframe) => state.contextDaysByTimeframe[tf] ?? DEFAULT_CONTEXT_DAYS[tf];
  const days = state.splitView.enabled
    ? Math.max(...splitViewTimeframes(state.splitView).map(d))
    : d(state.mainTimeframe);
  return clampContextDays(days);
}

// Debounced mirror of drawings to the durable server store — batches rapid edits (e.g. dragging
// a box fires many updates) into a single server write ~400ms after the last change.
let drawingsSaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleServerDrawingsSave(symbol: string, drawings: ChartDrawings) {
  if (drawingsSaveTimer) clearTimeout(drawingsSaveTimer);
  drawingsSaveTimer = setTimeout(() => { void serverSave('drawings', symbol, drawings); }, 400);
}

const initialPlacement: TradePlacement = {
  step: 'idle',
  direction: 'long',
};

export const useStore = create<AppStore>((set, get) => ({
  // ---- Data ----
  candles: [],
  symbol: '',
  dataLoaded: false,

  loadData: (candles, symbol) => {
    const dates = extractTradingDates(candles, get().displayTimezoneZone);
    set({
      candles,
      symbol,
      dataLoaded: true,
      backtest: {
        ...initialBacktest,
        availableDates: dates,
      },
    });
  },

  // ---- Data Loading ----
  manifest: null,
  availableTickers: [],
  selectedTicker: null,
  loadedYears: {},
  allTradingDates: [],
  isLoadingData: false,

  loadManifest: async () => {
    const manifest = await fetchManifest();
    const [savedContextDays, autoShot, savedSessions] = await Promise.all([
      dbLoadSetting<Partial<Record<Timeframe, number>>>('contextDaysByTimeframe'),
      dbLoadSetting<boolean>('autoScreenshotOnClose'),
      dbLoadSetting<Partial<SessionSwitches>>('sessionSwitches'),
    ]);
    set({
      manifest,
      availableTickers: manifest.tickers,
      contextDaysByTimeframe: mergeContextDays(savedContextDays),
      autoScreenshotOnClose: autoShot ?? true,
      sessionSwitches: { ...ALL_SESSIONS_ON, ...savedSessions },
    });
    get().syncContextWindow();   // align previousDayCount with the hydrated per-timeframe config
    const first = manifest.tickers[0];
    if (first) await get().selectTicker(first.symbol);
    // Pull anything saved from other browsers (and push local-only rows up). Fail-soft.
    // Playbooks go first: a pulled trade names its setup, and reconcilePlaybooks() can only
    // re-point it once the matching playbook row exists locally.
    get().syncPlaybooksFromServer()
      .catch(() => {})
      .then(() => get().syncTradesFromServer())
      .catch(() => {});
  },

  selectTicker: async (symbol) => {
    const { availableTickers } = get();
    const ticker = availableTickers.find(t => t.symbol === symbol);
    if (!ticker) return;

    set({ selectedTicker: ticker, loadedYears: {}, isLoadingData: true });

    // Load the most recent year first so the chart paints quickly...
    const latestYear = ticker.years[ticker.years.length - 1];
    const candles = await loadYearData(ticker.dataPath, latestYear);

    set({ loadedYears: { [latestYear]: candles } });
    get().loadData(candles, ticker.symbol);   // availableDates = latest year (fast first paint)

    // Full trading-date index → the WHOLE calendar (2020+) is selectable immediately, while
    // candle data stays lazy (loaded per year on navigation). Falls back to candle-derived
    // dates for manually-imported symbols that have no dates.json.
    const idx = await loadDatesIndex(ticker.dataPath);
    if (idx && idx.dates.length) {
      const dates = tradingDatesIn(idx.dates, get().loadedYears, get().displayTimezoneZone);
      set({ allTradingDates: idx.dates, backtest: { ...get().backtest, availableDates: dates } });
    } else {
      set({ allTradingDates: [] });
    }
    set({ isLoadingData: false });

    // Load drawings for this symbol
    get().loadDrawings(ticker.symbol);
  },

  ensureYearLoaded: async (year) => {
    const { loadedYears, selectedTicker } = get();
    if (loadedYears[year]) return loadedYears[year];
    if (!selectedTicker || !selectedTicker.years.includes(year)) return [];

    set({ isLoadingData: true });
    const candles = await loadYearData(selectedTicker.dataPath, year);
    set({ isLoadingData: false });
    mergeLoadedYears(get, set, { [year]: candles });
    return candles;
  },

  loadAllYears: async () => {
    const { selectedTicker } = get();
    if (!selectedTicker) return;
    const missing = selectedTicker.years.filter((y) => !get().loadedYears[y]);
    if (missing.length === 0) return;

    set({ isLoadingData: true });
    const fetched = await Promise.all(
      missing.map(async (y) => [y, await loadYearData(selectedTicker.dataPath, y)] as const),
    );
    set({ isLoadingData: false });
    mergeLoadedYears(get, set, Object.fromEntries(fetched));
  },

  // ---- Backtest State ----
  backtest: { ...initialBacktest },
  replayTime: 0,
  replayNotice: null,
  dayCandles: [],
  visibleCandles: [],
  previousDaysCandles: [],
  // Days of history to load — derived from the per-timeframe config for the largest timeframe on
  // screen. Seeded for the default single 1m view; corrected by syncContextWindow on any change.
  previousDayCount: DEFAULT_CONTEXT_DAYS['1m'],
  contextDaysByTimeframe: { ...DEFAULT_CONTEXT_DAYS },

  setPreviousDayCount: async (count) => {
    set({ previousDayCount: count });
    const bt0 = get().backtest;
    if (!(bt0.isActive && bt0.currentDate)) return;

    const date = bt0.currentDate;
    const { availableDates, currentDateIndex } = bt0;

    // Ensure every calendar year the context window reaches into is loaded before slicing.
    // availableDates spans all years (2020+) but candle data is lazy — without this, raising
    // context or switching to a higher timeframe would silently truncate at a year boundary.
    const startIdx = Math.max(0, currentDateIndex - count);
    const startYear = parseInt(availableDates[startIdx].split('-')[0], 10);
    const curYear = parseInt(availableDates[currentDateIndex].split('-')[0], 10);
    for (let y = startYear; y <= curYear; y++) {
      if (!isNaN(y)) await get().ensureYearLoaded(y);   // idempotent — instant if already loaded
    }

    // A newer call (rapid timeframe/date change) may have superseded us mid-load — let it win.
    if (get().previousDayCount !== count || get().backtest.currentDate !== date) return;

    // Loading a year can change the date list, so read it again.
    const { candles, backtest, displayTimezoneZone } = get();
    set({ previousDaysCandles: getPreviousDaysCandles(candles, backtest.availableDates, backtest.currentDateIndex, count, displayTimezoneZone) });
  },

  // Set how many days of history a given timeframe loads & shows. Persisted; re-slices if active.
  setContextDaysForTimeframe: (tf, days) => {
    const next = { ...get().contextDaysByTimeframe, [tf]: clampContextDays(days) };
    set({ contextDaysByTimeframe: next });
    dbSaveSetting('contextDaysByTimeframe', next);
    get().syncContextWindow();
  },

  resetContextDays: () => {
    const next = { ...DEFAULT_CONTEXT_DAYS };
    set({ contextDaysByTimeframe: next });
    dbSaveSetting('contextDaysByTimeframe', next);
    get().syncContextWindow();
  },

  syncContextWindow: () => {
    get().setPreviousDayCount(contextDaysNeeded(get()));
  },

  startBacktest: () => takeTurn(async () => {
    const latest = () => get().backtest.availableDates.at(-1);
    let date = latest();
    if (!date) return;
    // Start on the most RECENT available date (the live edge), not the oldest — the latest
    // year is already loaded, so this flips isActive immediately (no double-click).
    await loadYear(get, Number(date.slice(0, 4)));
    date = latest()!;   // loading can change the date list
    await jumpToDay(get, set, date);
  }),

  stopBacktest: () => {
    stops++;
    set({
      backtest: { ...initialBacktest, availableDates: get().backtest.availableDates },
      dayCandles: [],
      visibleCandles: [],
      previousDaysCandles: [],
      activeTrade: null,
      placement: { ...initialPlacement },
    });
  },

  goToDate: (date) => takeTurn(() => goToDay(get, set, date)),

  nextDay: () => takeTurn(async () => {
    if (!get().backtest.isActive) return;
    const date = await findNextWeekday(get);
    if (date) await goToDay(get, set, date);
    else set({ replayNotice: { text: 'There is no later day with prices.' } });
  }),

  prevDay: async () => {
    const { backtest } = get();
    const prevIndex = backtest.currentDateIndex - 1;
    if (prevIndex < 0) return;
    await get().goToDate(backtest.availableDates[prevIndex]);
  },

  revealNext: async () => {
    if (moving) return;   // still on the last step — drop this tick
    await takeTurn(async () => {
      if (!get().backtest.isActive) return;
      // Step to the close of the candle that the next unseen minute belongs to, cut as the chart cuts
      // it ('auto' = the single-chart timeframe). With Pre/Post off, minutes the chart hides don't
      // count, so one press crosses a whole hidden stretch.
      const next = await findAhead(get, (s) => {
        for (let i = countEnded(s.candles, s.replayTime); i < s.candles.length; i++) {
          if (isOnChart(s, s.candles[i])) return s.candles[i];
        }
        return undefined;
      });
      if (!next) {
        await moveForward(get, set, Infinity);   // only hidden minutes are left, if any
        set({ backtest: { ...get().backtest, isAutoPlaying: false } });
        return;
      }
      const { end } = stepSpan(get(), next.time);
      await loadYear(get, utcYear(end - 1));
      await moveForward(get, set, end);
    });
  },

  goBack: async () => {
    const { isActive, isAutoPlaying } = get().backtest;
    if (!isActive) return;
    // Still on the last step — drop this press, as Next does. An auto-play step is not the user's, so
    // wait for that one instead.
    if (moving && !isAutoPlaying) return;
    set({ backtest: { ...get().backtest, isAutoPlaying: false } });
    await takeTurn(async () => {
      if (!get().backtest.isActive) return;
      const target = await findPreviousClose(get);
      if (target !== null) await loadDay(get, zoneDateOf(target - 1, get().displayTimezoneZone));
      await placing?.catch(() => {});
      if (refuseToGoBack(get, set)) return;
      if (target === null) {
        set({ replayNotice: { text: 'There are no earlier prices.' } });
        return;
      }
      const { currentDate } = get().backtest;
      const view = viewAt(get(), target);
      const newDay = view.backtest?.currentDate !== currentDate;
      // The charts re-fit when the history changes, so keep the same array within a day.
      if (!newDay) delete view.previousDaysCandles;
      // A trade being placed can hold a price that is now in the future.
      set({ ...view, placement: { ...initialPlacement } });
      if (newDay) await showDayTrades(get, set, null);
    });
  },

  revealAll: () => takeTurn(async () => {
    const { backtest, displayTimezoneZone } = get();
    if (!backtest.isActive) return;
    const dayEnd = zoneDayStart(nextDate(backtest.currentDate), displayTimezoneZone);
    await loadYear(get, utcYear(dayEnd - 1));
    set({ backtest: { ...get().backtest, isAutoPlaying: false } });
    await moveForward(get, set, dayEnd, backtest.currentDate);
  }),

  revealToTime: (hours, minutes) => takeTurn(async () => {
    const { backtest, replayTime, displayTimezoneZone } = get();
    if (!backtest.isActive) return;
    set({ lastRevealTime: { hours, minutes } });   // remember it for "next day @ this time"
    const time = timeOnDate(backtest.currentDate, hours, minutes, displayTimezoneZone);
    if (time <= replayTime) {
      set({ replayNotice: { text: `Replay is already at or past ${clock(hours, minutes)} on ${backtest.currentDate}.` } });
      return;
    }
    await skipTo(get, set, time, `${clock(hours, minutes)} on ${backtest.currentDate}`);
  }),

  lastRevealTime: null,

  goToNextDayAtTime: (hours, minutes) => takeTurn(async () => {
    if (!get().backtest.isActive) return;
    set({ lastRevealTime: { hours, minutes } });
    const date = await findNextWeekday(get);
    if (!date) {
      set({ replayNotice: { text: 'There is no later day with prices.' } });
      return;
    }
    await skipTo(get, set, timeOnDate(date, hours, minutes, get().displayTimezoneZone), `${clock(hours, minutes)} on ${date}`, date);
  }),

  setSpeed: (speed) => {
    set({ backtest: { ...get().backtest, speed } });
  },

  setAutoPlay: (playing) => {
    set({ backtest: { ...get().backtest, isAutoPlaying: playing } });
  },

  setAutoPlayInterval: (ms) => {
    set({ backtest: { ...get().backtest, autoPlayInterval: ms } });
  },

  // ---- Trade Placement ----
  placement: { ...initialPlacement },
  defaultRR: 2,

  setDefaultRR: (rr) => set({ defaultRR: rr }),

  startPlacement: (direction) => {
    set({
      placement: { step: 'entry', direction },
      showTradePanel: true,
    });
  },

  startMarketPlacement: (direction) => {
    // Enter at the current (last revealed) price immediately — skip the entry-click step and go
    // straight to the stop loss. Without any revealed price there's no market to trade at, so
    // fall back to the normal click-to-place flow.
    const { visibleCandles } = get();
    const lastCandle = visibleCandles.length > 0 ? visibleCandles[visibleCandles.length - 1] : null;
    if (!lastCandle) {
      get().startPlacement(direction);
      return;
    }
    set({
      placement: {
        step: 'stopLoss',
        direction,
        isMarket: true,
        entryPrice: lastCandle.close,
        entryTime: lastCandle.time,
      },
      showTradePanel: true,
    });
  },

  setPlacementEntry: (price, time) => {
    set({
      placement: { ...get().placement, entryPrice: price, entryTime: time, step: 'stopLoss' },
    });
  },

  setPlacementStopLoss: (price) => {
    const { placement, defaultRR } = get();
    if (!placement.entryPrice) return;

    const tp = calculateTakeProfit(placement.entryPrice, price, placement.direction, defaultRR);

    // Go straight to confirm — TP is a suggestion, user can adjust via chart clicks
    set({
      placement: {
        ...placement,
        stopLoss: price,
        takeProfit: tp,
        step: 'confirm',
      },
    });
  },

  setPlacementTakeProfit: (price) => {
    // Stay on confirm step — just update TP price, don't change step
    set({
      placement: { ...get().placement, takeProfit: price },
    });
  },

  confirmPlacement: async (comment, playbookId?, size = 1.0, metadata?) => {
    const { placement, symbol, backtest, playbooks, visibleCandles } = get();
    if (!placement.entryPrice || !placement.stopLoss) return;

    const playbook = playbookId ? playbooks.find(p => p.id === playbookId) : undefined;

    // Determine order type based on entry price vs current market price
    const lastCandle = visibleCandles.length > 0 ? visibleCandles[visibleCandles.length - 1] : null;
    const currentPrice = lastCandle ? lastCandle.close : placement.entryPrice;

    // Detect order type:
    // LONG: entry < current = limit buy (waiting for pullback), entry > current = stop buy (breakout)
    // SHORT: entry > current = limit sell (waiting for rally), entry < current = stop sell (breakdown)
    let orderType: 'market' | 'limit' | 'stop' = 'limit';
    const priceDiff = Math.abs(placement.entryPrice - currentPrice);
    // A market order always fills immediately; otherwise a near-current entry is effectively market.
    const isAtMarket = placement.isMarket === true || priceDiff < 0.01;

    if (isAtMarket) {
      orderType = 'market';
    } else if (placement.direction === 'long') {
      orderType = placement.entryPrice < currentPrice ? 'limit' : 'stop';
    } else {
      orderType = placement.entryPrice > currentPrice ? 'limit' : 'stop';
    }

    // Trade starts as PENDING — it will be filled when a future candle hits the entry price
    // Exception: market orders fill immediately
    const isPending = orderType !== 'market';

    // Everything stored is UTC: the trade and the user's boxes.
    const entryTs = placement.entryTime || (lastCandle ? lastCandle.time : Date.now() / 1000);

    // Auto-detect entry zone tags from boxes containing the entry point
    const entryZoneTags = detectZoneTags(placement.entryPrice, entryTs, get().boxes);

    // Merge auto-captured fields into metadata
    const enrichedMetadata: TradeMetadata = metadata
      ? { ...metadata, entryZoneTags: [...new Set([...metadata.entryZoneTags, ...entryZoneTags])] }
      : { patternTags: [], entryZoneTags, exitZoneTags: [], interactionTags: [] };

    const trade: Trade = {
      uid: newTradeUid(),
      datasetName: symbol,
      symbol,
      entryTime: entryTs,
      entryPrice: placement.entryPrice,
      stopLoss: placement.stopLoss,
      initialStopLoss: placement.stopLoss,
      takeProfit: placement.takeProfit,
      weightedEntryPrice: placement.entryPrice,
      initialSize: size,
      currentSize: size,
      direction: placement.direction,
      legs: [], // Entry leg created on fill
      status: isPending ? 'pending' : 'active',
      comment,
      playbookId,
      playbookName: playbook?.name,
      metadata: enrichedMetadata,
      backtestDate: backtest.currentDate,
      createdAt: new Date(),
      maxFavorableExcursion: 0,
      maxAdverseExcursion: 0,
      maxRR: 0,
      realizedPnl: 0,
      unrealizedPnl: 0,
    };

    // If market order, add entry leg immediately
    if (!isPending) {
      trade.legs.push({
        tradeId: 0,
        type: 'entry',
        time: trade.entryTime,
        price: trade.entryPrice,
        size,
      });
    }

    // The store must hold the trade before a move goes on, so moves wait for all of this.
    const place = async () => {
      const id = await saveTrade(trade);
      trade.id = id;
      if (trade.legs.length > 0) trade.legs[0].tradeId = id;
      set({
        activeTrade: trade,
        placement: { ...initialPlacement },
        currentDayTrades: [...get().currentDayTrades, trade],
      });
    };
    placing = place();
    try {
      await placing;
    } finally {
      placing = null;
    }

    serverSaveTrade(trade);   // mirror the new trade to the server (fire-and-forget)
  },

  cancelPlacement: () => {
    set({ placement: { ...initialPlacement } });
  },

  // ---- Active Trade ----
  activeTrade: null,

  // Each action below changes the store before it waits for the database. A move that starts meanwhile
  // then checks the changed trade, and its own write lands after this one.
  adjustActiveTradeLevels: async (updates) => {
    const { activeTrade } = get();
    if (!activeTrade || activeTrade.id == null) return;
    if (activeTrade.status !== 'active' && activeTrade.status !== 'pending') return;

    const merged: Trade = { ...activeTrade, ...updates, updatedAt: new Date() };

    set({
      activeTrade: merged,
      currentDayTrades: get().currentDayTrades.map(t => t.id === activeTrade.id ? merged : t),
    });

    await updateTrade(activeTrade.id, { ...updates, updatedAt: merged.updatedAt });
    serverSaveTrade(merged);   // mirror the adjustment to the server (fire-and-forget)
  },

  manualCloseTrade: async (exitPrice, exitTime) => {
    const { activeTrade, boxes, candles, displayTimezoneZone } = get();
    if (!activeTrade || !activeTrade.id) return;

    const closeUpdates = closeTrade(activeTrade, exitPrice, exitTime, 'manual');

    // Auto-detect exit zone tags
    const exitZoneTags = detectZoneTags(exitPrice, exitTime, boxes);

    // Calculate potential max RR (how far trade could have gone)
    const potentialMaxRR = calculatePotentialMaxRR(activeTrade, candlesWhileHeld(candles, activeTrade, exitTime, displayTimezoneZone));

    const existingMeta = activeTrade.metadata || { patternTags: [], entryZoneTags: [], exitZoneTags: [], interactionTags: [] };
    closeUpdates.metadata = {
      ...existingMeta,
      exitZoneTags: [...new Set([...(existingMeta.exitZoneTags || []), ...exitZoneTags])],
    };
    closeUpdates.potentialMaxRR = potentialMaxRR;

    const finalTrade = { ...activeTrade, ...closeUpdates };

    set({
      activeTrade: null,
      currentDayTrades: get().currentDayTrades.map(t =>
        t.id === activeTrade.id ? finalTrade : t
      ),
    });

    await updateTrade(activeTrade.id, closeUpdates);
    serverSaveTrade(finalTrade);   // mirror the closed trade to the server (fire-and-forget)
    get().captureScreenshotsForTrade(finalTrade);   // fire-and-forget (off-screen render + save)
  },

  captureScreenshotsForTrade: async (trade) => {
    if (!get().autoScreenshotOnClose) return;
    if (!trade.id || trade.status !== 'closed') return;
    const { candles, displayTimezoneZone, emas } = get();
    if (candles.length === 0) return;
    try {
      // Overlay the EMAs the chart is showing, so the capture matches what was traded off.
      const shown = emas.filter(e => e.visible).map(e => ({ period: e.period, color: e.color }));
      const { chart1m, chart3m, chart15m } = await renderTradeScreenshots(candles, trade, displayTimezoneZone, { emas: shown });
      if (!chart1m && !chart3m && !chart15m) return;
      await saveTradeScreenshots({
        tradeId: trade.id,
        chart1m: chart1m ?? undefined,
        chart3m: chart3m ?? undefined,
        chart15m: chart15m ?? undefined,
        entryTime: trade.entryTime,
        exitTime: trade.exitTime,
        createdAt: new Date(),
      });
      // Mirror to the server by stable uid so they're durable + available on other browsers.
      if (trade.uid) {
        serverSaveScreenshots(trade.uid, {
          chart1m: chart1m ?? undefined,
          chart3m: chart3m ?? undefined,
          chart15m: chart15m ?? undefined,
          entryTime: trade.entryTime,
          exitTime: trade.exitTime,
        });
      }
      await updateTrade(trade.id, { hasScreenshots: true });
      // Persist the flag to the server too (so other browsers know to fetch the images).
      const flagged = { ...trade, hasScreenshots: true };
      serverSaveTrade(flagged);
      // Reflect the flag in-memory so the trade list shows the indicator without a reload.
      set({
        currentDayTrades: get().currentDayTrades.map(t => t.id === trade.id ? { ...t, hasScreenshots: true } : t),
        trades: get().trades.map(t => t.id === trade.id ? { ...t, hasScreenshots: true } : t),
      });
    } catch (e) {
      console.error('[screenshots] capture failed', e);
    }
  },

  partialExitTrade: async (exitPrice, exitTime, size, comment?) => {
    const { activeTrade } = get();
    if (!activeTrade || !activeTrade.id || activeTrade.status !== 'active') return;

    const { tradeUpdates } = createPartialExit(activeTrade, exitPrice, exitTime, size, comment);
    const updatedTrade = { ...activeTrade, ...tradeUpdates };

    if (updatedTrade.status === 'closed') {
      set({
        activeTrade: null,
        currentDayTrades: get().currentDayTrades.map(t =>
          t.id === activeTrade.id ? updatedTrade : t
        ),
      });
      await updateTrade(activeTrade.id, tradeUpdates);
      serverSaveTrade(updatedTrade);   // mirror the closed trade to the server (fire-and-forget)
      get().captureScreenshotsForTrade(updatedTrade);   // fire-and-forget (off-screen render + save)
    } else {
      set({
        activeTrade: updatedTrade,
        currentDayTrades: get().currentDayTrades.map(t =>
          t.id === activeTrade.id ? updatedTrade : t
        ),
      });
      await updateTrade(activeTrade.id, tradeUpdates);
    }
  },

  reenterTrade: async (entryPrice, entryTime, size, comment?) => {
    const { activeTrade } = get();
    if (!activeTrade || !activeTrade.id) return;
    // Allow re-entry on active trades that have been partially closed
    if (activeTrade.status !== 'active') return;

    const { tradeUpdates } = createReentry(activeTrade, entryPrice, entryTime, size, comment);
    const updatedTrade = { ...activeTrade, ...tradeUpdates };

    set({
      activeTrade: updatedTrade,
      currentDayTrades: get().currentDayTrades.map(t =>
        t.id === activeTrade.id ? updatedTrade : t
      ),
    });
    await updateTrade(activeTrade.id, tradeUpdates);
  },

  // ---- Trades ----
  trades: [],
  currentDayTrades: [],

  loadTrades: async () => {
    const trades = await getAllTrades();
    set({ trades });
  },

  loadTradesForDate: async (date) => {
    const { symbol, displayTimezoneZone: zone } = get();
    if (!symbol) return;
    const trades = await getTradesOnDay(symbol, date, zoneDayStart(date, zone), zoneDayStart(nextDate(date), zone));
    set({ currentDayTrades: trades });
  },

  removeTradeById: async (id) => {
    const t = get().trades.find(x => x.id === id) || get().currentDayTrades.find(x => x.id === id);
    await deleteTrade(id);
    await deleteTradeScreenshots(id);
    set({
      trades: get().trades.filter(t => t.id !== id),
      currentDayTrades: get().currentDayTrades.filter(t => t.id !== id),
    });
    if (t?.uid) {
      // Remember it locally so this browser never pushes it back, and tombstone it on the server so
      // other browsers drop their copy too — deleting the document outright would be undone by the
      // next browser that still holds the trade.
      await addDeletedTradeUids([t.uid]);
      serverTombstoneTrade(t);          // fire-and-forget
      serverDeleteScreenshots(t.uid);   // fire-and-forget
    }
  },

  editTradeById: async (id, updates) => {
    updates.updatedAt = new Date();
    await updateTrade(id, updates);
    const applyUpdate = (t: Trade) => t.id === id ? { ...t, ...updates } : t;
    set({
      trades: get().trades.map(applyUpdate),
      currentDayTrades: get().currentDayTrades.map(applyUpdate),
    });
    const full = get().trades.find(t => t.id === id) || get().currentDayTrades.find(t => t.id === id);
    if (full) serverSaveTrade(full);   // mirror the edit to the server (fire-and-forget)
  },

  syncTradesFromServer: async () => {
    // Backfill uids on any legacy local trades, then reconcile with the server newest-by-updatedAt.
    const local = await getAllTrades();
    for (const t of local) {
      if (!t.uid && t.id != null) {
        t.uid = newTradeUid();
        await updateTrade(t.id, { uid: t.uid });
      }
    }
    const server = await serverListTrades();
    const serverByUid = new Map<string, Trade>();
    for (const s of server) if (s.uid) serverByUid.set(s.uid, s);
    const localByUid = new Map<string, Trade>();
    for (const l of local) if (l.uid) localByUid.set(l.uid, l);

    // Tombstones first: drop anything deleted elsewhere before the push step could resurrect it.
    // Only a tombstone for that exact uid removes a local trade — a trade merely missing from the
    // server (new here, or made while it was unreachable) is still pushed up below.
    const tombstones = server.filter(s => s.uid && s.deletedAt);
    await addDeletedTradeUids(tombstones.map(s => s.uid!));
    const deletedUids = await getDeletedTradeUids();
    for (const dead of tombstones) {
      const mine = localByUid.get(dead.uid!);
      // A delete wins outright rather than by timestamp, as with playbooks: a local edit made after
      // the delete must not bring the trade back.
      if (mine?.id != null) {
        await deleteTrade(mine.id);
        await deleteTradeScreenshots(mine.id);
      }
    }
    // A position still open here must not re-push itself on its next candle.
    const open = get().activeTrade;
    if (open?.uid && deletedUids.has(open.uid)) set({ activeTrade: null });
    // A delete made here while the server was unreachable never reached it: tombstone the server's
    // still-live copy now, so other browsers drop theirs too.
    await Promise.all(server
      .filter(s => s.uid && !s.deletedAt && deletedUids.has(s.uid))
      .map(s => serverTombstoneTrade(s)));

    // Pull: server trades that are new or newer than the local copy → into IndexedDB. Tombstones
    // and deleted uids never come in.
    for (const s of server) {
      if (!s.uid || s.deletedAt || deletedUids.has(s.uid)) continue;
      const l = localByUid.get(s.uid);
      if (!l || tradeStamp(s) > tradeStamp(l)) {
        await upsertTradeByUid({
          ...s,
          createdAt: s.createdAt ? new Date(s.createdAt) : new Date(),
          updatedAt: s.updatedAt ? new Date(s.updatedAt) : new Date(),
        });
      }
    }
    // Push: local trades that are new or newer than the server copy → up to the server.
    // Deleted uids are excluded, or this browser would undo another browser's delete.
    await Promise.all(local
      .filter(l => l.uid && !deletedUids.has(l.uid))
      .filter(l => !serverByUid.has(l.uid!) || tradeStamp(l) > tradeStamp(serverByUid.get(l.uid!)!))
      .map(l => serverSaveTrade(l)));

    // A pulled trade can name a playbook this browser has no row for, or carry a playbookId from
    // another browser's numbering — repair both before the UI reads them.
    await reconcilePlaybooks();

    // Trades carry only tag ids; the names, types and colours live in the tag definitions. Tag sync
    // otherwise runs once at page load, so trades that reached the server later (another profile,
    // or a script writing to the store) would arrive with tags the pickers and filters can't show.
    await get().syncTagDefinitionsFromServer().catch(() => {});

    // Refresh in-memory lists so the UI reflects any pulled trades.
    set({ trades: await getAllTrades(), playbooks: await getAllPlaybooks() });
    const cur = get().backtest.currentDate;
    if (cur) await get().loadTradesForDate(cur);
  },

  loadTradeScreenshots: async (trade) => {
    // Server-first (by stable uid, works across browsers), then the local IndexedDB cache (by id).
    if (trade.uid) {
      const s = await serverLoadScreenshots(trade.uid);
      if (s && (s.chart1m || s.chart3m || s.chart15m)) return { chart1m: s.chart1m, chart3m: s.chart3m, chart15m: s.chart15m };
    }
    if (trade.id != null) {
      const local = await getTradeScreenshots(trade.id);
      if (local && (local.chart1m || local.chart3m || local.chart15m)) return { chart1m: local.chart1m, chart3m: local.chart3m, chart15m: local.chart15m };
    }
    return null;
  },

  // ---- Playbooks ----
  playbooks: [],
  playbookStats: [],

  loadPlaybooks: async () => {
    // Repair first: recreate any playbook that survives only as a label on a trade, and re-point
    // trades whose playbookId came from another browser's numbering. See reconcilePlaybooks().
    await reconcilePlaybooks();
    const playbooks = await getAllPlaybooks();
    set({ playbooks });
  },

  addPlaybook: async (name, description?, rules?) => {
    const playbook: Playbook = { uid: newPlaybookUid(), name, description, rules, createdAt: new Date() };
    const id = await savePlaybook(playbook);
    playbook.id = id;
    set({ playbooks: [...get().playbooks, playbook] });
    serverSavePlaybook(playbook);   // mirror the new playbook to the server (fire-and-forget)
  },

  editPlaybook: async (id, updates) => {
    await updatePlaybook(id, updates);
    const playbooks = get().playbooks.map(p => p.id === id ? { ...p, ...updates, updatedAt: new Date() } : p);
    set({ playbooks });
    const edited = playbooks.find(p => p.id === id);
    if (edited) serverSavePlaybook(edited);   // mirror the edit to the server (fire-and-forget)
  },

  removePlaybook: async (id) => {
    const playbook = get().playbooks.find(p => p.id === id);
    await deletePlaybook(id);
    set({ playbooks: get().playbooks.filter(p => p.id !== id) });
    if (playbook?.uid) {
      // Remember it locally so reconcilePlaybooks doesn't rebuild it from a trade that still
      // names it, and tombstone it on the server so other browsers drop their copy too.
      await addDeletedPlaybookUids([playbook.uid]);
      serverTombstonePlaybook(playbook);   // fire-and-forget
    }
  },

  syncPlaybooksFromServer: async () => {
    // Coalesce concurrent callers onto one pass. React StrictMode mounts the app twice in dev, so
    // without this both mounts read an empty local table and each inserts the whole server list.
    if (playbookSyncInFlight) return playbookSyncInFlight;
    playbookSyncInFlight = (async () => {
    // Mirrors syncTradesFromServer: backfill uids on legacy rows, then reconcile with the server
    // newest-by-updatedAt, keyed on uid. Fail-soft — serverListPlaybooks() returns [] when down.
    await reconcilePlaybooks();

    const local = await getAllPlaybooks();
    const server = await serverListPlaybooks();

    // Tombstones first: drop anything deleted elsewhere before the push step could resurrect it.
    const tombstones = server.filter(s => s.uid && s.deletedAt);
    if (tombstones.length) {
      await addDeletedPlaybookUids(tombstones.map(s => s.uid!));
      for (const dead of tombstones) {
        const mine = local.find(l => l.uid === dead.uid);
        // A delete wins outright rather than by timestamp. Re-creating the setup here gives it a
        // fresh uid (addPlaybook), which is not tombstoned, so "deleted" never blocks a genuine
        // re-add — while a stale local copy can never resurrect itself.
        if (mine?.id != null) await deletePlaybook(mine.id);
      }
    }
    const deletedUids = await getDeletedPlaybookUids();
    const live = (await getAllPlaybooks()).filter(p => !deletedUids.has(p.uid ?? ''));

    const serverByUid = new Map<string, Playbook>();
    for (const s of server) if (s.uid) serverByUid.set(s.uid, s);
    const localByUid = new Map<string, Playbook>();
    for (const l of live) if (l.uid) localByUid.set(l.uid, l);
    // A legacy row created before uids existed may already hold this name locally; match on the
    // name too so the pull updates that row instead of adding a second one beside it.
    const localByName = new Map<string, Playbook>();
    for (const l of live) localByName.set(normalizePlaybookName(l.name), l);

    // Pull: server playbooks that are new or newer than the local copy → into IndexedDB.
    for (const s of server) {
      if (!s.uid || s.deletedAt || deletedUids.has(s.uid)) continue;
      const existing = localByUid.get(s.uid) ?? localByName.get(normalizePlaybookName(s.name));
      if (!existing) {
        await savePlaybook({
          uid: s.uid,
          name: s.name,
          description: s.description,
          rules: s.rules,
          createdAt: s.createdAt ? new Date(s.createdAt) : new Date(),
          updatedAt: s.updatedAt ? new Date(s.updatedAt) : new Date(),
        });
      } else if (existing.id != null && playbookStamp(s) > playbookStamp(existing)) {
        await updatePlaybook(existing.id, {
          uid: s.uid, name: s.name, description: s.description, rules: s.rules,
          updatedAt: s.updatedAt ? new Date(s.updatedAt) : new Date(),
        });
      }
    }

    // Push: local playbooks that are new or newer than the server copy → up to the server.
    // Deleted uids are excluded, or this browser would undo another browser's delete.
    await Promise.all(live
      .filter(l => l.uid && !deletedUids.has(l.uid))
      .filter(l => !serverByUid.has(l.uid!) || playbookStamp(l) > playbookStamp(serverByUid.get(l.uid!)!))
      .map(l => serverSavePlaybook(l)));

    // Anything pulled in may have arrived as a name a trade already references — re-point those,
    // and collapse a setup that arrived under a second uid.
    const repair = await reconcilePlaybooks();
    // Tombstone whatever was merged away, so the server stops handing that row back out.
    await Promise.all(repair.mergedUids.map(uid => {
      const merged = server.find(sp => sp.uid === uid);
      return merged ? serverTombstonePlaybook(merged) : Promise.resolve(false);
    }));
    set({ playbooks: await getAllPlaybooks() });
    })();
    try { await playbookSyncInFlight; } finally { playbookSyncInFlight = null; }
  },

  refreshPlaybookStats: async () => {
    const { playbooks } = get();
    const allTrades = await getAllTrades();

    const stats = playbooks.map(pb => {
      const pbTrades = allTrades.filter(t => t.playbookId === pb.id);
      return calculatePlaybookStats(pb.id!, pb.name, pbTrades);
    });

    const untagged = allTrades.filter(t => !t.playbookId);
    if (untagged.length > 0) {
      stats.push(calculatePlaybookStats(0, 'Untagged', untagged));
    }

    stats.unshift(calculatePlaybookStats(-1, 'All Trades', allTrades));

    set({ playbookStats: stats, trades: allTrades });
  },

  // ---- Tag Categories (legacy) ----
  tagCategories: [],

  loadTagCategories: async () => {
    const categories = await getOrSeedTagCategories();
    set({ tagCategories: categories });
  },

  addTagCategory: async (name, options) => {
    const id = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    const category: TagCategory = { id, name, options };
    await dbSaveTagCategory(category);
    set({ tagCategories: [...get().tagCategories, category] });
  },

  removeTagCategory: async (id) => {
    await dbDeleteTagCategory(id);
    set({ tagCategories: get().tagCategories.filter(c => c.id !== id) });
  },

  updateTagCategory: async (id, updates) => {
    await dbUpdateTagCategory(id, updates);
    set({
      tagCategories: get().tagCategories.map(c =>
        c.id === id ? { ...c, ...updates } : c
      ),
    });
  },

  // ---- Tag Definitions (new system) ----
  tagDefinitions: [],
  zoneTags: [],
  patternTags: [],
  interactionTags: [],

  loadTagDefinitions: async () => {
    // A failed seed must not skip the server pull below, or the tag lists stay short for the session.
    const defs = await getOrSeedTagDefinitions().catch(() => getAllTagDefinitions());
    set({
      tagDefinitions: defs,
      zoneTags: defs.filter(d => d.type === 'zone'),
      patternTags: defs.filter(d => d.type === 'pattern'),
      interactionTags: defs.filter(d => d.type === 'interaction'),
    });
    // Then pull tags defined in other browsers (and push local-only ones up). Only after seeding, so
    // a first pull into an empty table cannot stop the defaults from being seeded. Fail-soft.
    await get().syncTagDefinitionsFromServer().catch(() => {});
  },

  addTagDefinition: async (name, type, color?) => {
    const id = name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    const tag: TagDefinition = { id, name, type, color, updatedAt: new Date() };
    await dbSaveTagDefinition(tag);
    // Re-creating a deleted tag gives it the same id, so its local delete record has to go too.
    await forgetDeletedTagDefinitions([id]);
    const newDefs = [...get().tagDefinitions, tag];
    set({
      tagDefinitions: newDefs,
      zoneTags: newDefs.filter(d => d.type === 'zone'),
      patternTags: newDefs.filter(d => d.type === 'pattern'),
      interactionTags: newDefs.filter(d => d.type === 'interaction'),
    });
    serverSaveTagDefinition(tag);   // mirror the new tag to the server (fire-and-forget)
  },

  removeTagDefinition: async (id) => {
    const tag = get().tagDefinitions.find(d => d.id === id);
    await dbDeleteTagDefinition(id);
    const newDefs = get().tagDefinitions.filter(d => d.id !== id);
    set({
      tagDefinitions: newDefs,
      zoneTags: newDefs.filter(d => d.type === 'zone'),
      patternTags: newDefs.filter(d => d.type === 'pattern'),
      interactionTags: newDefs.filter(d => d.type === 'interaction'),
    });
    if (tag) {
      // Remember the delete locally, so a sync while the server is down cannot undo it, and
      // tombstone it on the server so other browsers drop their copy too.
      const tombstone: TagDefinition = { ...tag, deletedAt: new Date() };
      await addDeletedTagDefinition(tombstone);
      serverSaveTagDefinition(tombstone);   // fire-and-forget
    }
  },

  syncTagDefinitionsFromServer: async () => {
    // Coalesce concurrent callers onto one pass, as syncPlaybooksFromServer does (React StrictMode
    // mounts the app twice in dev).
    if (tagSyncInFlight) return tagSyncInFlight;
    tagSyncInFlight = (async () => {
    // Newest change wins per tag id, deletes included — see tagSyncDirection(). Fail-soft:
    // serverListTagDefinitions() returns [] when the server is down, so nothing is pulled.
    const [local, deleted, server] = await Promise.all([
      getAllTagDefinitions(), getDeletedTagDefinitions(), serverListTagDefinitions(),
    ]);
    const localById = new Map(local.map(t => [t.id, t]));
    const serverById = new Map<string, TagDefinition>();
    // A live document without a name or type is not a usable definition — skip it rather than store
    // a row the tag pickers cannot render.
    for (const s of server) if (s?.id && (s.deletedAt || (s.name && s.type))) serverById.set(s.id, s);

    const pushes: Promise<boolean>[] = [];
    for (const id of new Set([...localById.keys(), ...deleted.keys(), ...serverById.keys()])) {
      if (!id) continue;
      const mine = localById.get(id) ?? deleted.get(id);
      const theirs = serverById.get(id);
      const direction = tagSyncDirection(mine, theirs);
      if (direction === 'push' && mine) {
        pushes.push(serverSaveTagDefinition(mine));
      } else if (direction === 'pull' && theirs) {
        if (theirs.deletedAt) {
          // Deleted in another browser after this browser last changed it.
          if (localById.has(id)) await dbDeleteTagDefinition(id);
        } else {
          // Keep the server's timestamp: stamping "now" would make the row look newer than the
          // server copy, so the next sync would push it straight back up.
          await dbSaveTagDefinition({
            id, name: theirs.name, type: theirs.type, color: theirs.color,
            updatedAt: theirs.updatedAt ? new Date(theirs.updatedAt) : undefined,
          });
          // Re-created elsewhere after this browser deleted it.
          if (deleted.has(id)) await forgetDeletedTagDefinitions([id]);
        }
      }
    }
    await Promise.all(pushes);

    const defs = await getAllTagDefinitions();
    set({
      tagDefinitions: defs,
      zoneTags: defs.filter(d => d.type === 'zone'),
      patternTags: defs.filter(d => d.type === 'pattern'),
      interactionTags: defs.filter(d => d.type === 'interaction'),
    });
    })();
    try { await tagSyncInFlight; } finally { tagSyncInFlight = null; }
  },

  // ---- Active Zone Tags (for drawing new boxes) ----
  activeZoneTags: [],
  setActiveZoneTags: (tags) => set({ activeZoneTags: tags }),
  toggleActiveZoneTag: (tagId) => {
    const current = get().activeZoneTags;
    if (current.includes(tagId)) {
      set({ activeZoneTags: current.filter(t => t !== tagId) });
    } else {
      set({ activeZoneTags: [...current, tagId] });
    }
  },

  // ---- Strategy Builder ----
  showStrategyBuilder: false,
  setShowStrategyBuilder: (show) => set({ showStrategyBuilder: show }),

  showSettings: false,
  setShowSettings: (show) => set({ showSettings: show }),

  autoScreenshotOnClose: true,
  setAutoScreenshotOnClose: (on) => {
    set({ autoScreenshotOnClose: on });
    dbSaveSetting('autoScreenshotOnClose', on);
  },

  showExtendedHours: true,
  toggleExtendedHours: () => set({ showExtendedHours: !get().showExtendedHours }),

  sessionSwitches: ALL_SESSIONS_ON,
  toggleSession: (id) => {
    const sessionSwitches = { ...get().sessionSwitches, [id]: !get().sessionSwitches[id] };
    set({ sessionSwitches });
    dbSaveSetting('sessionSwitches', sessionSwitches);
  },

  // ---- Split View ----
  // The trade chart is always the one on rightTimeframe; the default 3-pane layout stacks the
  // LEFT (context) side so that chart keeps its full height.
  splitView: { enabled: false, leftTimeframe: '15m', rightTimeframe: '1m', panes: 2, stackedSide: 'left', stackedTimeframe: '1h' },

  // Toggling split or changing any pane's timeframe changes the LARGEST timeframe on screen,
  // so re-derive the context window each time (a 15m pane needs ~15× the raw days a 1m pane does).
  setSplitViewEnabled: (enabled) => { set({ splitView: { ...get().splitView, enabled } }); get().syncContextWindow(); },
  setLeftTimeframe: (tf) => { set({ splitView: { ...get().splitView, leftTimeframe: tf } }); get().syncContextWindow(); },
  setRightTimeframe: (tf) => { set({ splitView: { ...get().splitView, rightTimeframe: tf } }); get().syncContextWindow(); },
  setSplitPanes: (panes) => {
    const split = get().splitView;
    set({ splitView: panes === 1 ? { ...split, enabled: false } : { ...split, enabled: true, panes } });
    get().syncContextWindow();
  },
  setStackedSide: (side) => set({ splitView: { ...get().splitView, stackedSide: side } }),
  setStackedTimeframe: (tf) => { set({ splitView: { ...get().splitView, stackedTimeframe: tf } }); get().syncContextWindow(); },

  // ---- Single (non-split) chart timeframe ----
  mainTimeframe: '1m',
  setMainTimeframe: (tf) => {
    set({ mainTimeframe: tf });
    // Re-derive the context window so the on-screen candle count stays ~constant across timeframes.
    get().syncContextWindow();
  },

  // ---- Reveal step size ----
  // Minutes. Steps above the chart's own timeframe are fine — 4h on a 1m chart reveals four hours.
  skipInterval: 1,
  setSkipInterval: (s) => set({ skipInterval: s }),

  // ---- Drawing Boxes ----
  boxes: [],
  drawingMode: false,
  drawingSettings: { fillColor: '#4a9eff', borderColor: '#4a9eff', opacity: 0.15, syncAcrossCharts: true },

  addBox: (box) => {
    // Start with manually selected zone tags
    const manualTags = box.zoneTags?.length ? box.zoneTags : [...get().activeZoneTags];

    // Auto-detect time-based (session + AM/PM) tags from the start edge.
    const timeTags = detectTimeBasedZoneTags(Math.min(box.startTime, box.endTime), get().displayTimezoneZone);

    // Keep ALL tags (manual + session) for filtering, but build the label from NON-session tags
    // only — the session/AM-PM tags stay off the box so it isn't auto-labelled.
    const allTags = [...new Set([...manualTags, ...timeTags])];
    const tagDefs = get().tagDefinitions;
    const labelTagNames = allTags
      .filter(id => !TIME_BASED_TAG_IDS.includes(id))
      .map(id => tagDefs.find(d => d.id === id)?.name || id);
    const label = box.label || (labelTagNames.length > 0 ? labelTagNames.join(', ') : undefined);

    const enrichedBox = { ...box, zoneTags: allTags, label };
    set({ boxes: [...get().boxes, enrichedBox] });
    get().saveDrawings();
  },
  updateBox: (id, updates) => {
    // Auto-update label when zone tags change — from non-session tags only (session/AM-PM tags
    // are kept for filtering but never printed on the box).
    if (updates.zoneTags) {
      const tagDefs = get().tagDefinitions;
      const labelTagNames = updates.zoneTags
        .filter(tid => !TIME_BASED_TAG_IDS.includes(tid))
        .map(tid => tagDefs.find(d => d.id === tid)?.name || tid);
      updates.label = labelTagNames.length > 0 ? labelTagNames.join(', ') : undefined;
    }
    set({ boxes: get().boxes.map(b => b.id === id ? { ...b, ...updates } : b) });
    get().saveDrawings();
  },
  removeBox: (id) => { set({ boxes: get().boxes.filter(b => b.id !== id) }); get().saveDrawings(); },
  clearBoxes: () => set({ boxes: [] }),
  setDrawingMode: (active) => set({ drawingMode: active }),
  setDrawingSettings: (settings) => set({
    drawingSettings: { ...get().drawingSettings, ...settings },
  }),

  // ---- Drawing Lines & Rays ----
  lines: [],
  rays: [],
  addLine: (line) => { set({ lines: [...get().lines, line] }); get().saveDrawings(); },
  updateLine: (id, updates) => { set({ lines: get().lines.map(l => l.id === id ? { ...l, ...updates } : l) }); get().saveDrawings(); },
  removeLine: (id) => { set({ lines: get().lines.filter(l => l.id !== id) }); get().saveDrawings(); },
  addRay: (ray) => { set({ rays: [...get().rays, ray] }); get().saveDrawings(); },
  updateRay: (id, updates) => { set({ rays: get().rays.map(r => r.id === id ? { ...r, ...updates } : r) }); get().saveDrawings(); },
  removeRay: (id) => { set({ rays: get().rays.filter(r => r.id !== id) }); get().saveDrawings(); },
  fibs: [],
  addFib: (fib) => { set({ fibs: [...get().fibs, fib] }); get().saveDrawings(); },
  updateFib: (id, updates) => { set({ fibs: get().fibs.map(f => f.id === id ? { ...f, ...updates } : f) }); get().saveDrawings(); },
  removeFib: (id) => { set({ fibs: get().fibs.filter(f => f.id !== id) }); get().saveDrawings(); },
  clearAllDrawings: () => { set({ boxes: [], lines: [], rays: [], fibs: [], emas: [] }); get().saveDrawings(); },

  emas: [],
  addEMA: (period, color, lineWidth, includeExtendedHours = true) => {
    const id = `ema-${period}-${Date.now()}`;
    const ema: EMAConfig = { id, period, color, lineWidth, visible: true, includeExtendedHours };
    set({ emas: [...get().emas, ema] });
    get().saveDrawings();
  },
  removeEMA: (id) => {
    set({ emas: get().emas.filter(e => e.id !== id) });
    get().saveDrawings();
  },
  updateEMA: (id, updates) => {
    set({ emas: get().emas.map(e => e.id === id ? { ...e, ...updates } : e) });
    get().saveDrawings();
  },

  activeDrawingTool: null,
  setActiveDrawingTool: (tool) => {
    set({
      activeDrawingTool: tool,
      drawingMode: tool !== null,
    });
  },

  saveDrawings: async () => {
    const { symbol, boxes, lines, rays, fibs, emas } = get();
    if (!symbol) return;
    const drawings: ChartDrawings = { timeBase: 'utc', boxes, lines, rays, fibs, emas };
    await dbSaveDrawings(symbol, drawings);           // local cache (works offline)
    scheduleServerDrawingsSave(symbol, drawings);     // durable server store (debounced)
  },

  loadDrawings: async (symbol) => {
    // Server is the source of truth; fall back to the local IndexedDB cache if it's unreachable.
    const server = await serverLoad<ChartDrawings>('drawings', symbol);
    const drawings = server ?? await dbLoadDrawings(symbol);
    if (drawings) {
      // Migrate boxes: re-detect session/AM-PM tags correctly (old ones were tz-shifted) and
      // rebuild the label from NON-session tags only, so drawings aren't auto-labelled with a
      // session. Box labels are always auto-generated, so this is safe. Manual tags preserved.
      // Records from before drawings were stored in UTC hold chart-timezone times; convert them once.
      const legacy = drawings.timeBase !== 'utc';
      // Their zone was not saved with them, so use the one chosen in this browser, or the old default.
      const legacyZone = legacy
        ? (await dbLoadSetting<{ ianaZone?: string }>('displayTimezone'))?.ianaZone ?? 'Asia/Tokyo'
        : null;
      const toUtc = <T extends { startTime: number; endTime: number }>(items: T[] = []) =>
        legacyZone ? items.map(i => convertSpan(i, t => fromZoneTime(t, legacyZone))) : items;
      const tagDefs = get().tagDefinitions;
      // Only resave if migration actually changes something. This used to run unconditionally,
      // which meant EVERY load (including the one every ticker switch triggers via selectTicker)
      // scheduled a write through the same debounced save used by manual edits — a load that
      // resolves slowly enough could schedule its (stale) resave AFTER a delete made moments
      // later, silently resurrecting the deleted drawing. Once a box is migrated it's a no-op
      // on every subsequent load, so this closes that race down to (at most) the one real pass.
      const count = [drawings.boxes, drawings.lines, drawings.rays, drawings.fibs].reduce((n, a) => n + (a?.length ?? 0), 0);
      let changed = legacy && count > 0;
      const boxes = toUtc(drawings.boxes).map(b => {
        if (!legacy) return b;   // saved tags stay as they are, whichever zone is on screen now
        const manual = (b.zoneTags || []).filter(id => !TIME_BASED_TAG_IDS.includes(id));
        const timeTags = detectTimeBasedZoneTags(Math.min(b.startTime, b.endTime), get().displayTimezoneZone);
        const zoneTags = [...new Set([...manual, ...timeTags])];
        const labelNames = manual.map(id => tagDefs.find(d => d.id === id)?.name || id);
        const label = labelNames.length > 0 ? labelNames.join(', ') : undefined;
        const prevTags = b.zoneTags || [];
        const sameTags = zoneTags.length === prevTags.length && zoneTags.every(t => prevTags.includes(t));
        if (!sameTags || label !== b.label) changed = true;
        return { ...b, zoneTags, label };
      });
      const migrated: ChartDrawings = { timeBase: 'utc', boxes, lines: toUtc(drawings.lines), rays: toUtc(drawings.rays), fibs: toUtc(drawings.fibs), emas: drawings.emas || [] };
      set({
        boxes: migrated.boxes, lines: migrated.lines, rays: migrated.rays,
        fibs: migrated.fibs, emas: migrated.emas,
      });
      if (changed) {
        dbSaveDrawings(symbol, migrated);              // refresh local cache with cleaned data
        scheduleServerDrawingsSave(symbol, migrated);  // mirror cleaned data to the server
      }
    }
  },

  // ---- Timezone ----
  displayTimezoneName: DEFAULT_TIMEZONE.name,
  displayTimezoneZone: DEFAULT_TIMEZONE.ianaZone,

  setDisplayTimezone: (name, ianaZone) => {
    set({ displayTimezoneName: name, displayTimezoneZone: ianaZone });

    const { candles, allTradingDates, loadedYears } = get();
    if (allTradingDates.length > 0 || candles.length > 0) {
      const dates = allTradingDates.length > 0
        ? tradingDatesIn(allTradingDates, loadedYears, ianaZone)
        : extractTradingDates(candles, ianaZone);
      set({ backtest: { ...get().backtest, availableDates: dates } });
      // Days start at other times now. The replay time, the trades and the last candle shown stay.
      if (get().backtest.isActive) set(viewAt(get(), get().replayTime));
    }
    // Persist preference — the zone id, not an hour offset, which would depend on the date.
    dbSaveSetting('displayTimezone', { name, ianaZone });
  },

  // ---- Time Presets ----
  timePresets: [],

  addTimePreset: async (label, hours, minutes) => {
    const presets = [...get().timePresets, { label, hours, minutes }];
    // Sort by time
    presets.sort((a, b) => a.hours * 60 + a.minutes - (b.hours * 60 + b.minutes));
    set({ timePresets: presets });
    await dbSaveSetting('timePresets', presets);
  },

  removeTimePreset: async (label) => {
    const presets = get().timePresets.filter(p => p.label !== label);
    set({ timePresets: presets });
    await dbSaveSetting('timePresets', presets);
  },

  loadTimePresets: async () => {
    const presets = await dbLoadSetting<{ label: string; hours: number; minutes: number }[]>('timePresets');
    if (presets) set({ timePresets: presets });
  },

  // ---- UI State ----
  showTradePanel: false,
  setShowTradePanel: (show) => set({ showTradePanel: show }),
  showPlaybook: false,
  setShowPlaybook: (show) => set({ showPlaybook: show }),
  showTradeList: false,
  setShowTradeList: (show) => set({ showTradeList: show }),
  showAiPanel: false,
  setShowAiPanel: (show) => set({ showAiPanel: show }),
}));

/** Merge freshly loaded year candles into the store WITHOUT resetting an active backtest.
 *  Rebuilds the merged candle array + availableDates and re-resolves currentDateIndex so the
 *  full multi-year history becomes navigable while a replay in progress keeps its state. */
function mergeLoadedYears(
  get: () => AppStore,
  set: (partial: Partial<AppStore>) => void,
  newYears: Record<number, Candle[]>,
): void {
  const merged: Record<number, Candle[]> = { ...get().loadedYears, ...newYears };
  const all: Candle[] = [];
  // NB: build with a per-element loop, NOT all.push(...merged[y]) — spreading a 300k+ element
  // array as call arguments overflows the engine's argument limit (RangeError) and was silently
  // breaking every cross-year navigation. Years are added in ascending order (already sorted).
  for (const y of Object.keys(merged).map(Number).sort((a, b) => a - b)) {
    const arr = merged[y];
    for (let i = 0; i < arr.length; i++) all.push(arr[i]);
  }
  all.sort((a, b) => a.time - b.time);
  // Prefer the full date index (whole calendar stays navigable); fall back to candle-derived
  // dates only for manually-imported symbols with no dates.json.
  const full = get().allTradingDates;
  const zone = get().displayTimezoneZone;
  const dates = full.length ? tradingDatesIn(full, merged, zone) : extractTradingDates(all, zone);
  const bt = get().backtest;
  const idx = bt.currentDate ? dates.indexOf(bt.currentDate) : bt.currentDateIndex;
  set({
    loadedYears: merged,
    candles: all,
    dataLoaded: true,
    backtest: { ...bt, availableDates: dates, currentDateIndex: idx >= 0 ? idx : bt.currentDateIndex },
  });
}

type Get = () => AppStore;
type Set = (partial: Partial<AppStore>) => void;

const utcYear = (timeSec: number) => new Date(timeSec * 1000).getUTCFullYear();
const clock = (hours: number, minutes: number) => `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

/** The instant a zone's clock shows HH:MM on a date. */
function timeOnDate(date: string, hours: number, minutes: number, ianaZone: string): number {
  return fromZoneTime(Date.parse(`${date}T00:00:00Z`) / 1000 + hours * 3600 + minutes * 60, ianaZone);
}

/** The trade or waiting order that passing minutes must be checked against. */
function openTrade(state: AppStore): Trade | null {
  const { activeTrade } = state;
  return activeTrade && (activeTrade.status === 'active' || activeTrade.status === 'pending') ? activeTrade : null;
}

/** Whether the charts show this one-minute candle once it has ended. */
function isOnChart(state: AppStore, candle: Candle): boolean {
  return state.showExtendedHours || isNyseRegularHours(candle.time);
}

/** The candle of the selected step size that a time falls in, cut as the chart cuts it. */
function stepSpan(state: AppStore, time: number) {
  const { skipInterval, mainTimeframe, symbol } = state;
  const stepSec = skipInterval === 'auto' ? TIMEFRAME_SECONDS[mainTimeframe] : skipInterval * 60;
  return candleSpan(time, stepSec, dayStartHourFor(symbol));
}

/** Going back would leave an open trade that starts after the replay time, so say why it can't. */
function refuseToGoBack(get: Get, set: Set): boolean {
  const trade = openTrade(get());
  if (!trade) return false;
  const text = trade.status === 'pending'
    ? 'Cancel the waiting order before going back.'
    : 'Close the open trade before going back.';
  set({ replayNotice: { text }, backtest: { ...get().backtest, isAutoPlaying: false } });
  return true;
}

/** Where one step back goes, or null at the first price. Loads the years in order, as findAhead does. */
async function findPreviousClose(get: Get): Promise<number | null> {
  const firstYear = Math.min(...(get().selectedTicker?.years ?? []), Infinity);
  for (let year = utcYear(get().replayTime - 1); ; year--) {
    await loadYear(get, year);
    const state = get();
    const found = previousClose(state.candles, state.replayTime, t => stepSpan(state, t), c => isOnChart(state, c));
    if (year <= firstYear || (found !== null && utcYear(found - 1) >= year)) return found;
  }
}

/**
 * Find a candle after the replay time. Years load lazily and in any order, so the candles in memory
 * can have a hole; this loads the years in order, and never finds one beyond a hole.
 */
async function findAhead(get: Get, find: (state: AppStore) => Candle | undefined): Promise<Candle | undefined> {
  const lastYear = Math.max(...(get().selectedTicker?.years ?? []), -Infinity);
  for (let year = utcYear(get().replayTime); ; year++) {
    await loadYear(get, year);
    const found = find(get());
    if (year >= lastYear || (found && utcYear(found.time) <= year)) return found;
  }
}

/** Load a day in the chart's time zone, and the year before it for the history shown. */
async function loadDay(get: Get, date: string): Promise<void> {
  const dayEnd = zoneDayStart(nextDate(date), get().displayTimezoneZone);
  const year = Number(date.slice(0, 4));
  for (const y of new Set([year - 1, year, utcYear(dayEnd - 1)])) await loadYear(get, y);
}

/** The next Monday-to-Friday date with prices. Dates in a year not yet loaded are a best guess, so
 *  load the day and look again until the answer holds. */
async function findNextWeekday(get: Get): Promise<string | undefined> {
  const next = () => nextTradingWeekday(get().backtest.availableDates, get().backtest.currentDate);
  for (let date = next(); ; ) {
    if (!date) return undefined;
    await loadDay(get, date);
    const checked = next();
    if (checked === date) return date;
    date = checked;
  }
}

/**
 * What the charts and day controls show at a replay time. The day is the one the last shown candle
 * falls on, unless `date` names a day none of whose candles are shown yet.
 */
function viewAt(state: AppStore, replayTime: number, date?: string): Partial<AppStore> {
  const { candles, backtest, previousDayCount, displayTimezoneZone: zone } = state;
  if (candles.length === 0) return {};
  const lastShown = candles[countEnded(candles, replayTime) - 1] ?? candles[0];
  const currentDate = date ?? zoneDateOf(lastShown.time, zone);
  const currentDateIndex = backtest.availableDates.indexOf(currentDate);
  const dayCandles = getCandlesForDate(candles, currentDate, zone);
  const visibleCandles = dayCandles.slice(0, countEnded(dayCandles, replayTime));
  return {
    replayTime,
    backtest: {
      ...backtest, isActive: true, currentDate, currentDateIndex,
      revealedCount: visibleCandles.length, totalCandlesForDay: dayCandles.length,
    },
    dayCandles,
    visibleCandles,
    previousDaysCandles: getPreviousDaysCandles(candles, backtest.availableDates, currentDateIndex, previousDayCount, zone),
  };
}

/** Show the current day's trades, plus any in `keep` that began on another day. */
async function showDayTrades(get: Get, set: Set, keep: Trade | null): Promise<void> {
  await get().loadTradesForDate(get().backtest.currentDate);
  // One may have been placed while the others loaded.
  for (const trade of [keep, get().activeTrade]) {
    const shown = get().currentDayTrades;
    if (trade && !shown.some(t => t.id === trade.id)) set({ currentDayTrades: [...shown, trade] });
  }
}

/** Open a day at its start. No trade may be open. */
async function jumpToDay(get: Get, set: Set, date: string): Promise<void> {
  const { candles, displayTimezoneZone } = get();
  const dayStart = zoneDayStart(date, displayTimezoneZone);
  const before = candles[lowerBoundByTime(candles, dayStart) - 1];
  set({ backtest: { ...get().backtest, isAutoPlaying: false } });
  set({
    ...viewAt(get(), before ? candleEnd(before) : dayStart, date),
    activeTrade: null, currentDayTrades: [], placement: { ...initialPlacement },
  });
  await showDayTrades(get, set, null);
}

async function goToDay(get: Get, set: Set, date: string): Promise<void> {
  // The calendar can hand us a weekend or holiday — use the nearest date with prices. Look again once
  // the year is loaded, because its dates are only certain then.
  const nearest = (to: string): string | undefined => get().backtest.availableDates[nearestDateIndex(get().backtest.availableDates, to)];
  const wanted = nearest(date);
  if (!wanted) return;
  await loadDay(get, wanted);
  const target = nearest(wanted)!;
  await placing?.catch(() => {});
  const dayStart = zoneDayStart(target, get().displayTimezoneZone);

  if (get().backtest.isActive && dayStart < get().replayTime && refuseToGoBack(get, set)) return;
  if (!get().backtest.isActive || !openTrade(get())) {
    await jumpToDay(get, set, target);
    return;
  }
  for (let year = utcYear(get().replayTime); year <= utcYear(dayStart); year++) await loadYear(get, year);
  set({ placement: { ...initialPlacement }, backtest: { ...get().backtest, isAutoPlaying: false } });
  await moveForward(get, set, dayStart, target);
}

/** Skip forward to an instant, or say that no price is left there. `date` is the later day it is on. */
async function skipTo(get: Get, set: Set, time: number, label: string, date?: string): Promise<void> {
  await findAhead(get, (s) => firstEndingFrom(s.candles, time));
  const target = skipTarget(get().candles, get().replayTime, time);
  if (target === null) {
    set({ replayNotice: { text: `There are no prices at or after ${label}.` } });
    return;
  }
  set({ backtest: { ...get().backtest, isAutoPlaying: false } });
  // At midnight the last candle shown is still the day before's, so name the day.
  const atDayStart = date !== undefined && target <= zoneDayStart(date, get().displayTimezoneZone);
  await moveForward(get, set, target, atDayStart ? date : undefined);
}

/**
 * Move replay forward to `until`, checking the open trade at every minute on the way and stopping at
 * the minute that closes it. The years in between must be loaded. `date` is the day to open when
 * replay gets all the way; see viewAt.
 */
async function moveForward(get: Get, set: Set, until: number, date?: string): Promise<void> {
  await placing?.catch(() => {});
  // Nothing is awaited from here until the new state is set, so the trade cannot change under the check.
  const state = get();
  const { candles, displayTimezoneZone: zone } = state;
  const from = countEnded(candles, state.replayTime);
  const to = Math.max(from, countEnded(candles, until));

  const before = openTrade(state);
  const passed = before && passMinutes(before, candles, from, to);
  let trade = passed ? passed.trade : null;
  const end = passed ? passed.end : to;
  const closed = trade?.status === 'closed';
  if (trade && closed) trade = withExitDetails(trade, state.boxes, candlesWhileHeld(candles, trade, trade.exitTime!, zone));

  const view = viewAt(state, end > from ? candleEnd(candles[end - 1]) : state.replayTime, closed ? undefined : date);
  const newDay = view.backtest?.currentDate !== state.backtest.currentDate;
  // The charts re-fit when the history changes, so keep the same array within a day.
  if (!newDay) delete view.previousDaysCandles;
  if (closed && view.backtest) view.backtest.isAutoPlaying = false;
  set({
    ...view,
    ...(newDay && { placement: { ...initialPlacement } }),
    ...(trade && {
      activeTrade: closed ? null : trade,
      currentDayTrades: state.currentDayTrades.map(t => t.id === trade.id ? trade : t),
    }),
  });

  if (before && trade && trade !== before) {
    const changes = Object.entries(trade).filter(([key, value]) => value !== before[key as keyof Trade]);
    await updateTrade(trade.id!, Object.fromEntries(changes));
    if (closed) {
      serverSaveTrade(trade);   // mirror the closed trade to the server (fire-and-forget)
      get().captureScreenshotsForTrade(trade);   // fire-and-forget (off-screen render + save)
    }
  }
  if (newDay) await showDayTrades(get, set, trade);
}

/** The candles from a trade's entry to the end of the day it closes on. */
function candlesWhileHeld(candles: Candle[], trade: Trade, exitTime: number, ianaZone: string): Candle[] {
  const dayEnd = zoneDayStart(nextDate(zoneDateOf(exitTime, ianaZone)), ianaZone);
  return candles.slice(lowerBoundByTime(candles, trade.entryTime), lowerBoundByTime(candles, dayEnd));
}

/** Add what is only known once a trade has closed: the drawn zones its exit fell in, and the most it
 *  could have made by the end of that day. */
function withExitDetails(trade: Trade, boxes: ChartBox[], heldCandles: Candle[]): Trade {
  const metadata = trade.metadata || { patternTags: [], entryZoneTags: [], exitZoneTags: [], interactionTags: [] };
  const zoneTags = detectZoneTags(trade.exitPrice!, trade.exitTime!, boxes);
  return {
    ...trade,
    metadata: { ...metadata, exitZoneTags: [...new Set([...(metadata.exitZoneTags || []), ...zoneTags])] },
    potentialMaxRR: calculatePotentialMaxRR(trade, heldCandles),
  };
}

/** Index of the trading date nearest `target` in a sorted (ascending) date list. -1 if empty.
 *  YYYY-MM-DD sorts lexicographically == chronologically, so a binary search works. */
function nearestDateIndex(dates: string[], target: string): number {
  if (dates.length === 0) return -1;
  let lo = 0, hi = dates.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (dates[mid] < target) lo = mid + 1; else hi = mid; }
  if (lo === 0) return 0;
  if (lo >= dates.length) return dates.length - 1;
  const before = Date.parse(dates[lo - 1]);
  const after = Date.parse(dates[lo]);
  const t = Date.parse(target);
  return (after - t) < (t - before) ? lo : lo - 1;
}

/** Get candles for N previous trading days before the current date */
function getPreviousDaysCandles(
  allCandles: Candle[],
  availableDates: string[],
  currentDateIndex: number,
  numDays: number,
  ianaZone: string,
): Candle[] {
  if (currentDateIndex <= 0 || numDays <= 0) return [];

  // Context = exactly the last `numDays` trading days before the current date (binary-sliced).
  const startIdx = Math.max(0, currentDateIndex - numDays);
  const lo = lowerBoundByTime(allCandles, zoneDayStart(availableDates[startIdx], ianaZone));
  const hi = lowerBoundByTime(allCandles, zoneDayStart(availableDates[currentDateIndex], ianaZone));
  return allCandles.slice(lo, hi);
}

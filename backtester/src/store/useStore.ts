import { create } from 'zustand';
import type {
  Candle, Trade, TradeLeg, Playbook, TradeDirection,
  BacktestState, TradePlacement, PlaybookStats,
  TagCategory, TagDefinition, TagDefinitionType, TradeMetadata,
  SplitViewConfig, ChartBox, ChartLine, ChartRay, ChartFib, ChartTool, ChartDrawings, Timeframe,
  EMAConfig, ReferenceDataset,
} from '../types';
import {
  saveTrade, updateTrade, deleteTrade, getTradesByDate,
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
import {
  extractTradingDatesWithOffset, getCandlesForDate,
} from '../utils/csvParser';
import { getUtcOffsetHours, noonUtcSecondsForDateString, isTseSessionHours, isNyseRegularHours } from '../utils/timezone';
import {
  calculateTakeProfit, closeTrade, updateTradeExcursions,
  checkTradeHit, calculatePlaybookStats,
  createPartialExit, createReentry,
  calculatePotentialMaxRR, detectZoneTags,
  detectTimeBasedZoneTags, TIME_BASED_TAG_IDS,
} from '../utils/tradeCalculations';
import {
  loadManifest as fetchManifest, loadYearData, loadDatesIndex, findTicker,
} from '../utils/dataLoader';
import type { TickerInfo, Manifest } from '../utils/dataLoader';
import { sliceUpToTime, primaryRevealTime, lowerBoundByTime, nextRevealCount } from '../utils/reveal';
import { TIMEFRAME_SECONDS } from '../utils/aggregation';
import { detectReferenceTags } from '../utils/gapDetection';
import { computeDailyGaps, computeWeeklyLevels } from '../utils/autoDrawings';
import { serverLoad, serverSave } from '../utils/serverStore';
import { DEFAULT_CONTEXT_DAYS, clampContextDays, mergeContextDays, splitViewTimeframes } from '../utils/contextWindow';
import { isForexPair, pricePrecision } from '../utils/pips';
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
  /** Every trading date across all years (from dates.json) so the full calendar is navigable
   *  while candle data loads lazily per year. Empty for manually-imported data. */
  allTradingDates: string[];
  isLoadingData: boolean;
  loadManifest: () => Promise<void>;
  selectTicker: (symbol: string) => Promise<void>;
  ensureYearLoaded: (year: number) => Promise<Candle[]>;
  loadAllYears: () => Promise<void>;

  // ---- Reference dataset (dual-symbol: continuous CFD shown beside the tradable future) ----
  reference: ReferenceDataset | null;
  referenceEnabled: boolean;
  availableReferenceSymbols: string[];
  activeReferenceSymbol: string | null;
  /** Auto-detected CFD gap / swept-liquidity zones for the current day (rendered on the reference chart, not persisted). */
  autoZones: ChartBox[];
  setReferenceEnabled: (on: boolean) => void;
  setActiveReference: (symbol: string) => Promise<void>;
  loadReferenceFor: (primarySymbol: string) => Promise<void>;
  ensureReferenceYearLoaded: (year: number) => Promise<void>;
  syncReferenceWindows: (date: string) => void;
  syncReferenceVisible: () => void;
  syncAutoDrawings: (date: string) => void;

  // ---- Backtest State ----
  backtest: BacktestState;
  dayCandles: Candle[];
  visibleCandles: Candle[];
  previousDaysCandles: Candle[];
  startBacktest: () => Promise<void>;
  stopBacktest: () => void;
  /** Jump to a trading day. `keepActiveTrade` carries an open position across the boundary (used
   *  when advancing forward — day rollover / next-day — so a multi-hour trade doesn't vanish). */
  goToDate: (date: string, keepActiveTrade?: boolean) => Promise<void>;
  nextDay: () => Promise<void>;
  prevDay: () => Promise<void>;
  revealNext: () => Promise<void>;
  revealAll: () => Promise<void>;
  revealToTime: (hours: number, minutes: number) => Promise<void>;
  /** The last HH:MM used with revealToTime — lets the UI repeat "jump to this time" on the next day. */
  lastRevealTime: { hours: number; minutes: number } | null;
  /** Advance to the next trading day and reveal up to HH:MM there (for stepping day-by-day at a set time). */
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
  processNewCandle: (candle: Candle) => Promise<void>;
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

  // ---- Session Hours Filter ----
  sessionFilterEnabled: boolean;
  toggleSessionFilter: () => void;

  // ---- Opening Gap auto-drawing ----
  // computeDailyGaps (utils/autoDrawings.ts) hard-codes the Nikkei 225 futures daily
  // maintenance-break window and Osaka session close — meaningful for JP225, meaningless (or
  // just wrong) for a near-continuously-traded instrument like gold. Default ON to preserve
  // existing behavior; toggle off per-instrument as needed.
  showOpeningGap: boolean;
  toggleOpeningGap: () => void;

  // ---- Weekly OHLC levels auto-drawing ----
  // The last 4 completed weeks' open/high/low/close as labelled lines. Default ON (existing behavior).
  showWeeklyLevels: boolean;
  toggleWeeklyLevels: () => void;

  // ---- Extended Hours (pre/post-market) filter ----
  // US equities (e.g. TSLA_IB) are downloaded with useRTH=False, so the data includes pre- and
  // post-market bars. Default ON (show everything, matching how the data already looks); turn
  // off to filter down to NYSE regular hours only (09:30-16:00 America/New_York, DST-aware).
  showExtendedHours: boolean;
  toggleExtendedHours: () => void;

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
  displayTimezoneOffset: number; // Resolved hours offset from UTC for the date being viewed (DST-aware)
  displayTimezoneName: string;
  displayTimezoneZone: string;   // IANA zone id (source of truth — offset is derived from this + a reference date)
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

// Re-entrancy guard so the autoplay interval can't kick off overlapping end-of-day rollovers.
let advancingDay = false;

// Re-entrancy guard for the reveal pipeline. revealNext/revealToTime are async (they await
// IndexedDB writes inside processNewCandle), but autoplay fires on a fixed interval and does NOT
// await the previous call. Without this, two reveals overlap and a stale "no SL/TP hit" write from
// the slower call can resurrect a trade the faster call just closed at its target — i.e. a hit
// take-profit gets silently reverted and the trade exits later/worse. This serialises them.
let revealing = false;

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

// Drawings are anchored in display-shifted time (placed from chart click coordinates, not raw
// UTC) — when the resolved display offset changes (timezone switch, or paging across a DST
// transition), shift them by the delta so they stay glued to the same candles.
function shiftDrawingTimes<T extends { startTime: number; endTime: number }>(items: T[], deltaSec: number): T[] {
  return deltaSec === 0 ? items : items.map(item => ({ ...item, startTime: item.startTime + deltaSec, endTime: item.endTime + deltaSec }));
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
    const dates = extractTradingDatesWithOffset(candles, get().displayTimezoneOffset);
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
    // Restore dual-symbol prefs BEFORE selecting so selectTicker can load the reference
    const [refEnabled, activeRef, savedContextDays, autoShot] = await Promise.all([
      dbLoadSetting<boolean>('referenceEnabled'),
      dbLoadSetting<string>('activeReferenceSymbol'),
      dbLoadSetting<Partial<Record<Timeframe, number>>>('contextDaysByTimeframe'),
      dbLoadSetting<boolean>('autoScreenshotOnClose'),
    ]);
    set({
      manifest,
      availableTickers: manifest.tickers,
      referenceEnabled: refEnabled ?? false,
      activeReferenceSymbol: activeRef ?? null,
      contextDaysByTimeframe: mergeContextDays(savedContextDays),
      autoScreenshotOnClose: autoShot ?? true,
    });
    get().syncContextWindow();   // align previousDayCount with the hydrated per-timeframe config
    // Prefer a tradable (non-reference) ticker as the primary
    const primaryTickers = manifest.tickers.filter(t => t.type !== 'reference');
    const first = primaryTickers[0] ?? manifest.tickers[0];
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
      set({ allTradingDates: idx.dates, backtest: { ...get().backtest, availableDates: idx.dates } });
    } else {
      set({ allTradingDates: [] });
    }
    set({ isLoadingData: false });

    // Load drawings for this symbol
    get().loadDrawings(ticker.symbol);

    // Dual-symbol: expose this ticker's reference (CFD) options; load the active one if enabled
    set({ availableReferenceSymbols: ticker.referenceSymbols ?? [] });
    if (get().referenceEnabled && (ticker.referenceSymbols?.length ?? 0) > 0) {
      await get().loadReferenceFor(ticker.symbol);
    } else {
      set({ reference: null });
    }
  },

  ensureYearLoaded: async (year) => {
    const { loadedYears, selectedTicker } = get();
    if (loadedYears[year]) return loadedYears[year];
    if (!selectedTicker || !selectedTicker.years.includes(year)) return [];

    set({ isLoadingData: true });
    const candles = await loadYearData(selectedTicker.dataPath, year);
    set({ isLoadingData: false });
    mergeLoadedYears(get, set, { [year]: candles });

    // Keep the reference (CFD) in lock-step on year loads
    if (get().reference) await get().ensureReferenceYearLoaded(year);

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

    // Keep the reference (CFD) in lock-step for the newly loaded years.
    if (get().reference) {
      for (const [y] of fetched) await get().ensureReferenceYearLoaded(y);
    }
  },

  // ---- Reference dataset (dual-symbol) ----
  reference: null,
  referenceEnabled: false,
  availableReferenceSymbols: [],
  activeReferenceSymbol: null,
  autoZones: [],

  setReferenceEnabled: (on) => {
    set({ referenceEnabled: on });
    dbSaveSetting('referenceEnabled', on);
    if (on && !get().reference && get().symbol) {
      get().loadReferenceFor(get().symbol).then(() => {
        const { backtest } = get();
        if (backtest.isActive && backtest.currentDate) get().goToDate(backtest.currentDate);
      });
    }
  },

  setActiveReference: async (symbol) => {
    set({ activeReferenceSymbol: symbol });
    dbSaveSetting('activeReferenceSymbol', symbol);
    await get().loadReferenceFor(get().symbol);
    const { backtest } = get();
    if (backtest.isActive && backtest.currentDate) await get().goToDate(backtest.currentDate);
  },

  loadReferenceFor: async (primarySymbol) => {
    const { manifest, activeReferenceSymbol } = get();
    const primary = findTicker(manifest, primarySymbol);
    const refSymbols = primary?.referenceSymbols ?? [];
    set({ availableReferenceSymbols: refSymbols });
    if (refSymbols.length === 0) {
      set({ reference: null, activeReferenceSymbol: null });
      return;
    }
    const refSym = activeReferenceSymbol && refSymbols.includes(activeReferenceSymbol)
      ? activeReferenceSymbol : refSymbols[0];
    const refTicker = findTicker(manifest, refSym);
    if (!refTicker) { set({ reference: null }); return; }

    const latestYear = refTicker.years[refTicker.years.length - 1];
    const candles = latestYear != null ? await loadYearData(refTicker.dataPath, latestYear) : [];
    set({
      activeReferenceSymbol: refSym,
      reference: {
        symbol: refSym,
        name: refTicker.name,
        loadedYears: latestYear != null ? { [latestYear]: candles } : {},
        candles,
        dayCandles: [],
        visibleCandles: [],
        previousDaysCandles: [],
      },
    });
  },

  ensureReferenceYearLoaded: async (year) => {
    const { reference, manifest } = get();
    if (!reference || reference.loadedYears[year]) return;
    const refTicker = findTicker(manifest, reference.symbol);
    if (!refTicker || !refTicker.years.includes(year)) return;

    const yearCandles = await loadYearData(refTicker.dataPath, year);
    const current = get().reference;
    if (!current || current.symbol !== reference.symbol) return; // reference changed during await
    const loadedYears = { ...current.loadedYears, [year]: yearCandles };
    const merged: Candle[] = [];
    // Per-element loop, not push(...arr) — spreading a large array overflows the arg limit.
    for (const y of Object.keys(loadedYears).map(Number).sort((a, b) => a - b)) {
      const arr = loadedYears[y];
      for (let i = 0; i < arr.length; i++) merged.push(arr[i]);
    }
    merged.sort((a, b) => a.time - b.time);
    set({ reference: { ...current, loadedYears, candles: merged } });
  },

  /** Recompute the reference day window + previous-days context + visible slice for a date. */
  syncReferenceWindows: (date) => {
    const { reference, backtest, previousDayCount, displayTimezoneOffset, dayCandles } = get();
    if (!reference) return;
    const dateIndex = backtest.availableDates.indexOf(date);
    const refDay = getCandlesForDate(reference.candles, date, displayTimezoneOffset);
    const refPrev = getPreviousDaysCandles(reference.candles, backtest.availableDates, dateIndex, previousDayCount, displayTimezoneOffset);
    const T = primaryRevealTime(dayCandles, backtest.revealedCount);
    set({ reference: { ...reference, dayCandles: refDay, previousDaysCandles: refPrev, visibleCandles: sliceUpToTime(refDay, T) } });
  },

  /** Recompute auto-drawings for the current day from the PRIMARY (main) data: the daily
   *  opening gap for every day in the visible window + the last 4 weeks' OHLC levels — each
   *  only while its toolbar toggle is on. */
  syncAutoDrawings: (date) => {
    const { dayCandles, previousDaysCandles, candles, displayTimezoneOffset, showOpeningGap, showWeeklyLevels, symbol } = get();
    // Gaps for every visible day (previous-days context + current day), so the opening gap
    // is marked on the days you can actually see — not only the not-yet-revealed current day.
    // Skipped entirely when disabled — computeDailyGaps assumes JP225's daily maintenance-break
    // schedule, so its output is meaningless (and its "gap-context" auto-tagging misleading) for
    // an instrument without that session structure.
    const gaps = showOpeningGap ? computeDailyGaps([...previousDaysCandles, ...dayCandles]) : [];
    // Labels print whole points for indices/gold; forex needs its full quote (1.08345, not 1).
    const weekly = showWeeklyLevels
      ? computeWeeklyLevels(candles, date, displayTimezoneOffset, 4, isForexPair(symbol) ? pricePrecision(symbol) : 0)
      : [];
    set({ autoZones: [...gaps, ...weekly] });
  },

  /** Update only the reference visible slice from the current primary reveal cursor. */
  syncReferenceVisible: () => {
    const { reference, backtest, dayCandles } = get();
    if (!reference) return;
    const T = primaryRevealTime(dayCandles, backtest.revealedCount);
    set({ reference: { ...reference, visibleCandles: sliceUpToTime(reference.dayCandles, T) } });
  },

  // ---- Backtest State ----
  backtest: { ...initialBacktest },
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

    const prevCandles = getPreviousDaysCandles(get().candles, availableDates, currentDateIndex, count, get().displayTimezoneOffset);
    set({ previousDaysCandles: prevCandles });
    if (get().reference) get().syncReferenceWindows(date);
    get().syncAutoDrawings(date);   // re-mark opening gaps for the new day range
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

  startBacktest: async () => {
    const bt0 = get().backtest;
    if (bt0.availableDates.length === 0) return;

    // Start on the most RECENT available date (the live edge), not the oldest — the latest
    // year is already loaded, so this flips isActive immediately (no double-click).
    let date = bt0.availableDates[bt0.availableDates.length - 1];

    const year = parseInt(date.split('-')[0], 10);
    if (!isNaN(year)) await get().ensureYearLoaded(year);   // instant if already loaded

    // Re-resolve against the (possibly grown) availableDates so date/index stay consistent.
    const bt = get().backtest;
    let dateIndex = bt.availableDates.indexOf(date);
    if (dateIndex < 0) { dateIndex = bt.availableDates.length - 1; date = bt.availableDates[dateIndex]; }

    const { candles, previousDayCount } = get();
    const dayCandles = getCandlesForDate(candles, date, get().displayTimezoneOffset);
    const prevCandles = getPreviousDaysCandles(candles, bt.availableDates, dateIndex, previousDayCount, get().displayTimezoneOffset);

    set({
      backtest: {
        ...get().backtest,
        isActive: true,
        currentDate: date,
        currentDateIndex: dateIndex,
        revealedCount: 0,
        totalCandlesForDay: dayCandles.length,
      },
      dayCandles,
      visibleCandles: [],
      previousDaysCandles: prevCandles,
      currentDayTrades: [],
    });

    if (get().reference) get().syncReferenceWindows(date);
    get().syncAutoDrawings(date);
    get().loadTradesForDate(date);
  },

  stopBacktest: () => {
    const ref = get().reference;
    set({
      backtest: { ...initialBacktest, availableDates: get().backtest.availableDates },
      dayCandles: [],
      visibleCandles: [],
      previousDaysCandles: [],
      activeTrade: null,
      placement: { ...initialPlacement },
      reference: ref ? { ...ref, dayCandles: [], visibleCandles: [], previousDaysCandles: [] } : null,
      autoZones: [],
    });
  },

  goToDate: async (date, keepActiveTrade = false) => {
    // The calendar can hand us a weekend/holiday — snap to the nearest real trading date.
    const dates0 = get().backtest.availableDates;
    if (dates0.length === 0) return;
    if (!dates0.includes(date)) {
      const ni = nearestDateIndex(dates0, date);
      if (ni < 0) return;
      date = dates0[ni];
    }

    // Re-resolve the display offset for THIS date — a DST zone's offset can differ from
    // whatever date was previously active (e.g. paging from January into July in New York).
    const resolvedOffsetHours = getUtcOffsetHours(noonUtcSecondsForDateString(date), get().displayTimezoneZone);
    if (resolvedOffsetHours !== get().displayTimezoneOffset) {
      const deltaSec = (resolvedOffsetHours - get().displayTimezoneOffset) * 3600;
      set({
        displayTimezoneOffset: resolvedOffsetHours,
        boxes: shiftDrawingTimes(get().boxes, deltaSec),
        lines: shiftDrawingTimes(get().lines, deltaSec),
        rays: shiftDrawingTimes(get().rays, deltaSec),
        fibs: shiftDrawingTimes(get().fibs, deltaSec),
      });
      void get().saveDrawings();
    }

    // An open position carried across the boundary (its backtestDate stays the entry day).
    const carried = keepActiveTrade ? get().activeTrade : null;
    const openCarried = carried && (carried.status === 'active' || carried.status === 'pending') ? carried : null;

    // Lazy-load the target year's candle data (+ previous year for context) before slicing.
    const year = parseInt(date.split('-')[0], 10);
    if (!isNaN(year)) {
      await get().ensureYearLoaded(year);
      const { selectedTicker } = get();
      if (selectedTicker && selectedTicker.years.includes(year - 1)) {
        await get().ensureYearLoaded(year - 1);
      }
    }

    const { backtest, candles, previousDayCount } = get();
    const dateIndex = backtest.availableDates.indexOf(date);
    if (dateIndex === -1) return;

    const dayCandles = getCandlesForDate(candles, date, get().displayTimezoneOffset);
    const prevCandles = getPreviousDaysCandles(candles, backtest.availableDates, dateIndex, previousDayCount, get().displayTimezoneOffset);

    set({
      backtest: {
        ...backtest,
        isActive: true,
        currentDate: date,
        currentDateIndex: dateIndex,
        revealedCount: 0,
        totalCandlesForDay: dayCandles.length,
        isAutoPlaying: false,
      },
      dayCandles,
      visibleCandles: [],
      previousDaysCandles: prevCandles,
      activeTrade: openCarried,
      placement: { ...initialPlacement },
    });

    if (get().reference) get().syncReferenceWindows(date);
    get().syncAutoDrawings(date);
    // Await so the new day's trades are set before we merge the carried position back in (its
    // backtestDate is the entry day, so loadTradesForDate won't include it on its own).
    await get().loadTradesForDate(date);
    if (openCarried && !get().currentDayTrades.some(t => t.id === openCarried.id)) {
      set({ currentDayTrades: [...get().currentDayTrades, openCarried] });
    }
  },

  nextDay: async () => {
    const { backtest } = get();
    const nextIndex = backtest.currentDateIndex + 1;
    if (nextIndex >= backtest.availableDates.length) return;
    await get().goToDate(backtest.availableDates[nextIndex], true);   // carry an open trade forward
  },

  prevDay: async () => {
    const { backtest } = get();
    const prevIndex = backtest.currentDateIndex - 1;
    if (prevIndex < 0) return;
    await get().goToDate(backtest.availableDates[prevIndex]);
  },

  revealNext: async () => {
    if (advancingDay) return;                 // a day rollover is mid-flight — ignore extra ticks
    if (revealing) return;                    // a previous reveal is still processing — drop this tick
    if (!get().backtest.isActive) return;

    revealing = true;
    try {
      // Loop rather than a single step: with Session or Pre/Post filtering on, a revealed candle
      // can be one the chart doesn't even show (e.g. post-market with Pre/Post off). Keep
      // advancing — including rolling to the next day — until landing on something visible, so
      // one "Next" press crosses a whole hidden gap instead of requiring a click per invisible
      // minute. Trades still get processed for every candle stepped through, hidden or not.
      for (;;) {
        // End of day → roll over to the next trading day, then fall through to reveal its first
        // step, so pressing Next / autoplay flows straight across the boundary (no dead press).
        if (get().backtest.revealedCount >= get().dayCandles.length) {
          const bt = get().backtest;
          const nextIndex = bt.currentDateIndex + 1;
          if (nextIndex >= bt.availableDates.length) {
            if (bt.isAutoPlaying) set({ backtest: { ...bt, isAutoPlaying: false } });
            return;                               // no more days
          }
          const wasAutoPlaying = bt.isAutoPlaying;
          advancingDay = true;
          try {
            await get().goToDate(bt.availableDates[nextIndex], true);   // carry an open trade across midnight
          } finally {
            advancingDay = false;
          }
          if (wasAutoPlaying) set({ backtest: { ...get().backtest, isAutoPlaying: true } });
          if (!get().backtest.isActive || get().dayCandles.length === 0) return;
          continue;                               // re-check from the top of the new day
        }

        // Step size: reveal up to the close of the next candle of the chosen step (1m … 4h; 'auto' =
        // the single-chart timeframe). Boundaries match the aggregation, so candles close cleanly.
        const { backtest, dayCandles, visibleCandles, skipInterval, mainTimeframe, sessionFilterEnabled, showExtendedHours } = get();
        const stepSec = skipInterval === 'auto' ? TIMEFRAME_SECONDS[mainTimeframe] : skipInterval * 60;
        const newCount = nextRevealCount(dayCandles, backtest.revealedCount, 'auto', stepSec);

        const newVisible = dayCandles.slice(0, newCount);

        set({
          backtest: { ...backtest, revealedCount: newCount },
          visibleCandles: newVisible,
        });

        if (get().reference) get().syncReferenceVisible();

        // Process new candles sequentially for pending/active trade
        for (let i = visibleCandles.length; i < newVisible.length; i++) {
          const { activeTrade } = get();
          if (!activeTrade) break;
          if (activeTrade.status !== 'active' && activeTrade.status !== 'pending') break;
          await get().processNewCandle(newVisible[i]);
        }

        const justRevealed = dayCandles[newCount - 1];
        const hidden = (sessionFilterEnabled && !isTseSessionHours(justRevealed.time))
          || (!showExtendedHours && !isNyseRegularHours(justRevealed.time));
        if (!hidden) return;   // landed on something visible — stop here
        // else loop again to keep advancing past the hidden candle
      }
    } finally {
      revealing = false;
    }
  },

  revealAll: async () => {
    if (revealing) return;
    const { backtest, dayCandles, visibleCandles } = get();
    if (!backtest.isActive) return;

    revealing = true;
    try {
      set({
        backtest: { ...backtest, revealedCount: dayCandles.length, isAutoPlaying: false },
        visibleCandles: [...dayCandles],
      });

      if (get().reference) get().syncReferenceVisible();

      // Process all newly revealed candles for pending/active trade
      for (let i = visibleCandles.length; i < dayCandles.length; i++) {
        const { activeTrade } = get();
        if (!activeTrade) break;
        if (activeTrade.status !== 'active' && activeTrade.status !== 'pending') break;
        await get().processNewCandle(dayCandles[i]);
      }
    } finally {
      revealing = false;
    }
  },

  revealToTime: async (hours, minutes) => {
    if (revealing) return;
    const { backtest, dayCandles, visibleCandles } = get();
    if (!backtest.isActive || dayCandles.length === 0) return;
    set({ lastRevealTime: { hours, minutes } });   // remember it for "next day @ this time"

    // Find the target candle index: first candle at or after HH:MM in display timezone
    const offsetSec = get().displayTimezoneOffset * 3600;
    const targetIdx = dayCandles.findIndex(c => {
      const d = new Date((c.time + offsetSec) * 1000);
      const h = d.getUTCHours();
      const m = d.getUTCMinutes();
      return h > hours || (h === hours && m >= minutes);
    });

    if (targetIdx === -1) return; // Time not found in today's data
    const newCount = Math.max(targetIdx + 1, backtest.revealedCount); // Don't go backwards
    if (newCount <= backtest.revealedCount) return; // Already past that time

    revealing = true;
    try {
      const newVisible = dayCandles.slice(0, newCount);

      set({
        backtest: { ...backtest, revealedCount: newCount, isAutoPlaying: false },
        visibleCandles: newVisible,
      });

      if (get().reference) get().syncReferenceVisible();

      // Process new candles for pending/active trade
      for (let i = visibleCandles.length; i < newVisible.length; i++) {
        const { activeTrade } = get();
        if (!activeTrade) break;
        if (activeTrade.status !== 'active' && activeTrade.status !== 'pending') break;
        await get().processNewCandle(newVisible[i]);
      }
    } finally {
      revealing = false;
    }
  },

  lastRevealTime: null,

  goToNextDayAtTime: async (hours, minutes) => {
    const { backtest } = get();
    if (!backtest.isActive) return;
    const nextIndex = backtest.currentDateIndex + 1;
    if (nextIndex >= backtest.availableDates.length) return;   // already on the last day
    set({ lastRevealTime: { hours, minutes } });
    await get().goToDate(backtest.availableDates[nextIndex], true);   // carry an open trade forward
    await get().revealToTime(hours, minutes);
  },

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

    // entryTs is raw UTC. The time-of-day label and user boxes are in display-tz time, so add
    // offsetSec for those; autoZones are raw UTC, so detectReferenceTags gets raw entryTs.
    const offsetSec = get().displayTimezoneOffset * 3600;
    const entryTs = placement.entryTime || (lastCandle ? lastCandle.time : Date.now() / 1000);
    const entryDate = new Date((entryTs + offsetSec) * 1000);
    const entryTimeOfDay = `${String(entryDate.getUTCHours()).padStart(2, '0')}:${String(entryDate.getUTCMinutes()).padStart(2, '0')}`;
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const entryDayOfWeek = dayNames[entryDate.getUTCDay()];

    // Auto-detect entry zone tags from boxes containing the entry point (boxes are display-tz time)
    const entryZoneTags = detectZoneTags(placement.entryPrice, entryTs + offsetSec, get().boxes);
    // Auto-detect CFD reference-context tags (gap / swept-liquidity) at the entry point (autoZones raw UTC)
    const entryReferenceTags = detectReferenceTags(placement.entryPrice, entryTs, get().autoZones);

    // Merge auto-captured fields into metadata
    const enrichedMetadata: TradeMetadata = metadata
      ? { ...metadata, entryZoneTags: [...new Set([...metadata.entryZoneTags, ...entryZoneTags])], referenceTags: [...new Set([...(metadata.referenceTags ?? []), ...entryReferenceTags])], entryTimeOfDay, entryDayOfWeek }
      : { patternTags: [], entryZoneTags, exitZoneTags: [], interactionTags: [], referenceTags: entryReferenceTags, entryTimeOfDay, entryDayOfWeek };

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
      usedReferenceContext: entryReferenceTags.length > 0,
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

    const id = await saveTrade(trade);
    trade.id = id;
    if (trade.legs.length > 0) {
      trade.legs[0].tradeId = id;
    }

    set({
      activeTrade: trade,
      placement: { ...initialPlacement },
      currentDayTrades: [...get().currentDayTrades, trade],
    });

    serverSaveTrade(trade);   // mirror the new trade to the server (fire-and-forget)
  },

  cancelPlacement: () => {
    set({ placement: { ...initialPlacement } });
  },

  // ---- Active Trade ----
  activeTrade: null,

  processNewCandle: async (candle) => {
    const { activeTrade } = get();
    if (!activeTrade || !activeTrade.id) return;

    // ---- Handle PENDING orders: check if this candle fills the order ----
    if (activeTrade.status === 'pending') {
      // The entry price must be WITHIN the candle's high-low range
      // i.e., the candle actually traded through the entry price
      const filled = candle.low <= activeTrade.entryPrice && candle.high >= activeTrade.entryPrice;

      if (filled) {
        const entryLeg: TradeLeg = {
          tradeId: activeTrade.id,
          type: 'entry',
          time: candle.time,
          price: activeTrade.entryPrice,
          size: activeTrade.initialSize,
        };

        const fillUpdates: Partial<Trade> = {
          status: 'active',
          entryTime: candle.time,
          legs: [entryLeg],
          updatedAt: new Date(),
        };

        await updateTrade(activeTrade.id, fillUpdates);
        const filledTrade = { ...activeTrade, ...fillUpdates };

        set({
          activeTrade: filledTrade,
          currentDayTrades: get().currentDayTrades.map(t =>
            t.id === activeTrade.id ? filledTrade : t
          ),
        });

        // Now check if this same candle also hits SL/TP
        // (re-read the now-active trade)
        await get().processNewCandle(candle);
      }
      return;
    }

    // ---- Handle ACTIVE trades ----
    if (activeTrade.status !== 'active') return;
    if (activeTrade.currentSize <= 0) return;

    // Update excursions
    const excursionUpdates = updateTradeExcursions(activeTrade, candle);
    const updatedTrade = { ...activeTrade, ...excursionUpdates };

    // Check for SL/TP hit
    const hit = checkTradeHit(updatedTrade, candle);
    if (hit) {
      const exitPrice = hit === 'stop_loss' ? updatedTrade.stopLoss : updatedTrade.takeProfit!;
      const closeUpdates = closeTrade(updatedTrade, exitPrice, candle.time, hit);

      // Auto-detect exit zone tags and capture exit time. candle.time is raw UTC; boxes and
      // the time-of-day label are display-tz, so shift by offsetSec.
      const offsetSec = get().displayTimezoneOffset * 3600;
      const exitZoneTags = detectZoneTags(exitPrice, candle.time + offsetSec, get().boxes);
      const exitDate = new Date((candle.time + offsetSec) * 1000);
      const exitTimeOfDay = `${String(exitDate.getUTCHours()).padStart(2, '0')}:${String(exitDate.getUTCMinutes()).padStart(2, '0')}`;
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const exitDayOfWeek = dayNames[exitDate.getUTCDay()];

      // Calculate potential max RR
      const potentialMaxRR = calculatePotentialMaxRR(updatedTrade, get().dayCandles);

      const existingMeta = updatedTrade.metadata || { patternTags: [], entryZoneTags: [], exitZoneTags: [], interactionTags: [] };
      closeUpdates.metadata = {
        ...existingMeta,
        exitZoneTags: [...new Set([...(existingMeta.exitZoneTags || []), ...exitZoneTags])],
        exitTimeOfDay,
        exitDayOfWeek,
      };
      closeUpdates.potentialMaxRR = potentialMaxRR;

      const finalTrade = { ...updatedTrade, ...closeUpdates };

      await updateTrade(activeTrade.id, { ...excursionUpdates, ...closeUpdates });

      set({
        activeTrade: null,
        currentDayTrades: get().currentDayTrades.map(t =>
          t.id === activeTrade.id ? finalTrade : t
        ),
      });

      serverSaveTrade(finalTrade);   // mirror the closed trade to the server (fire-and-forget)
      get().captureScreenshotsForTrade(finalTrade);   // fire-and-forget (off-screen render + save)
    } else {
      await updateTrade(activeTrade.id, excursionUpdates);
      set({
        activeTrade: updatedTrade,
        currentDayTrades: get().currentDayTrades.map(t =>
          t.id === activeTrade.id ? updatedTrade : t
        ),
      });
    }
  },

  adjustActiveTradeLevels: async (updates) => {
    const { activeTrade } = get();
    if (!activeTrade || activeTrade.id == null) return;
    if (activeTrade.status !== 'active' && activeTrade.status !== 'pending') return;

    const merged: Trade = { ...activeTrade, ...updates, updatedAt: new Date() };
    await updateTrade(activeTrade.id, { ...updates, updatedAt: merged.updatedAt });

    set({
      activeTrade: merged,
      currentDayTrades: get().currentDayTrades.map(t => t.id === activeTrade.id ? merged : t),
    });

    serverSaveTrade(merged);   // mirror the adjustment to the server (fire-and-forget)
  },

  manualCloseTrade: async (exitPrice, exitTime) => {
    const { activeTrade, boxes, dayCandles } = get();
    if (!activeTrade || !activeTrade.id) return;

    const closeUpdates = closeTrade(activeTrade, exitPrice, exitTime, 'manual');

    // Auto-detect exit zone tags
    const exitZoneTags = detectZoneTags(exitPrice, exitTime, boxes);
    const exitDate = new Date(exitTime * 1000);
    const exitTimeOfDay = `${String(exitDate.getUTCHours()).padStart(2, '0')}:${String(exitDate.getUTCMinutes()).padStart(2, '0')}`;
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const exitDayOfWeek = dayNames[exitDate.getUTCDay()];

    // Calculate potential max RR (how far trade could have gone)
    const potentialMaxRR = calculatePotentialMaxRR(activeTrade, dayCandles);

    const existingMeta = activeTrade.metadata || { patternTags: [], entryZoneTags: [], exitZoneTags: [], interactionTags: [] };
    closeUpdates.metadata = {
      ...existingMeta,
      exitZoneTags: [...new Set([...(existingMeta.exitZoneTags || []), ...exitZoneTags])],
      exitTimeOfDay,
      exitDayOfWeek,
    };
    closeUpdates.potentialMaxRR = potentialMaxRR;

    const finalTrade = { ...activeTrade, ...closeUpdates };

    await updateTrade(activeTrade.id, closeUpdates);

    set({
      activeTrade: null,
      currentDayTrades: get().currentDayTrades.map(t =>
        t.id === activeTrade.id ? finalTrade : t
      ),
    });

    serverSaveTrade(finalTrade);   // mirror the closed trade to the server (fire-and-forget)
    get().captureScreenshotsForTrade(finalTrade);   // fire-and-forget (off-screen render + save)
  },

  captureScreenshotsForTrade: async (trade) => {
    if (!get().autoScreenshotOnClose) return;
    if (!trade.id || trade.status !== 'closed') return;
    const { candles, displayTimezoneOffset, emas } = get();
    if (candles.length === 0) return;
    try {
      // Overlay the EMAs the chart is showing, so the capture matches what was traded off.
      const shown = emas.filter(e => e.visible).map(e => ({ period: e.period, color: e.color }));
      const { chart1m, chart3m, chart15m } = await renderTradeScreenshots(candles, trade, displayTimezoneOffset * 3600, { emas: shown });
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

    await updateTrade(activeTrade.id, tradeUpdates);

    if (updatedTrade.status === 'closed') {
      set({
        activeTrade: null,
        currentDayTrades: get().currentDayTrades.map(t =>
          t.id === activeTrade.id ? updatedTrade : t
        ),
      });
      serverSaveTrade(updatedTrade);   // mirror the closed trade to the server (fire-and-forget)
      get().captureScreenshotsForTrade(updatedTrade);   // fire-and-forget (off-screen render + save)
    } else {
      set({
        activeTrade: updatedTrade,
        currentDayTrades: get().currentDayTrades.map(t =>
          t.id === activeTrade.id ? updatedTrade : t
        ),
      });
    }
  },

  reenterTrade: async (entryPrice, entryTime, size, comment?) => {
    const { activeTrade } = get();
    if (!activeTrade || !activeTrade.id) return;
    // Allow re-entry on active trades that have been partially closed
    if (activeTrade.status !== 'active') return;

    const { tradeUpdates } = createReentry(activeTrade, entryPrice, entryTime, size, comment);
    const updatedTrade = { ...activeTrade, ...tradeUpdates };

    await updateTrade(activeTrade.id, tradeUpdates);

    set({
      activeTrade: updatedTrade,
      currentDayTrades: get().currentDayTrades.map(t =>
        t.id === activeTrade.id ? updatedTrade : t
      ),
    });
  },

  // ---- Trades ----
  trades: [],
  currentDayTrades: [],

  loadTrades: async () => {
    const trades = await getAllTrades();
    set({ trades });
  },

  loadTradesForDate: async (date) => {
    const { symbol } = get();
    if (!symbol) return;
    const trades = await getTradesByDate(symbol, date);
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

  sessionFilterEnabled: false,
  toggleSessionFilter: () => set({ sessionFilterEnabled: !get().sessionFilterEnabled }),

  showOpeningGap: true,
  toggleOpeningGap: () => {
    set({ showOpeningGap: !get().showOpeningGap });
    const { backtest } = get();
    if (backtest.isActive && backtest.currentDate) get().syncAutoDrawings(backtest.currentDate);
  },

  showWeeklyLevels: true,
  toggleWeeklyLevels: () => {
    set({ showWeeklyLevels: !get().showWeeklyLevels });
    const { backtest } = get();
    if (backtest.isActive && backtest.currentDate) get().syncAutoDrawings(backtest.currentDate);
  },

  showExtendedHours: true,
  toggleExtendedHours: () => set({ showExtendedHours: !get().showExtendedHours }),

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

    // Auto-detect time-based (session + AM/PM) tags. Box times are stored in display-tz; convert
    // the start edge to raw UTC so the session windows (defined in UTC) match correctly.
    const offsetSec = get().displayTimezoneOffset * 3600;
    const startRawUTC = Math.min(box.startTime, box.endTime) - offsetSec;
    const timeTags = detectTimeBasedZoneTags(startRawUTC, get().displayTimezoneOffset);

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
    const drawings: ChartDrawings = { boxes, lines, rays, fibs, emas };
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
      const offsetSec = get().displayTimezoneOffset * 3600;
      const tagDefs = get().tagDefinitions;
      // Only resave if migration actually changes something. This used to run unconditionally,
      // which meant EVERY load (including the one every ticker switch triggers via selectTicker)
      // scheduled a write through the same debounced save used by manual edits — a load that
      // resolves slowly enough could schedule its (stale) resave AFTER a delete made moments
      // later, silently resurrecting the deleted drawing. Once a box is migrated it's a no-op
      // on every subsequent load, so this closes that race down to (at most) the one real pass.
      let changed = false;
      const boxes = (drawings.boxes || []).map(b => {
        const manual = (b.zoneTags || []).filter(id => !TIME_BASED_TAG_IDS.includes(id));
        const timeTags = detectTimeBasedZoneTags(Math.min(b.startTime, b.endTime) - offsetSec, get().displayTimezoneOffset);
        const zoneTags = [...new Set([...manual, ...timeTags])];
        const labelNames = manual.map(id => tagDefs.find(d => d.id === id)?.name || id);
        const label = labelNames.length > 0 ? labelNames.join(', ') : undefined;
        const prevTags = b.zoneTags || [];
        const sameTags = zoneTags.length === prevTags.length && zoneTags.every(t => prevTags.includes(t));
        if (!sameTags || label !== b.label) changed = true;
        return { ...b, zoneTags, label };
      });
      const migrated: ChartDrawings = { boxes, lines: drawings.lines || [], rays: drawings.rays || [], fibs: drawings.fibs || [], emas: drawings.emas || [] };
      set({ ...migrated, emas: drawings.emas || [] });
      if (changed) {
        dbSaveDrawings(symbol, migrated);              // refresh local cache with cleaned data
        scheduleServerDrawingsSave(symbol, migrated);  // mirror cleaned data to the server
      }
    }
  },

  // ---- Timezone ----
  displayTimezoneOffset: 9, // Default to JST (Asia/Tokyo observes no DST, so +9 is always correct)
  displayTimezoneName: 'JST',
  displayTimezoneZone: 'Asia/Tokyo',

  setDisplayTimezone: (name, ianaZone) => {
    // Resolve the REAL UTC offset for this zone at the date currently being viewed (falls back
    // to "now" when no backtest day is active) — DST-aware via Intl, not a hardcoded hour number.
    const { backtest: btForRef } = get();
    const referenceEpochSec = btForRef.isActive && btForRef.currentDate
      ? noonUtcSecondsForDateString(btForRef.currentDate)
      : Math.floor(Date.now() / 1000);
    const offsetHours = getUtcOffsetHours(referenceEpochSec, ianaZone);
    const deltaSec = (offsetHours - get().displayTimezoneOffset) * 3600;

    set({
      displayTimezoneName: name,
      displayTimezoneZone: ianaZone,
      displayTimezoneOffset: offsetHours,
      boxes: shiftDrawingTimes(get().boxes, deltaSec),
      lines: shiftDrawingTimes(get().lines, deltaSec),
      rays: shiftDrawingTimes(get().rays, deltaSec),
      fibs: shiftDrawingTimes(get().fibs, deltaSec),
    });
    if (deltaSec !== 0) void get().saveDrawings();

    // Keep the full date index when present (don't shrink to loaded years); otherwise
    // rebuild trading dates from whatever candles are loaded.
    const { candles, allTradingDates } = get();
    if (allTradingDates.length > 0 || candles.length > 0) {
      // NOTE: this rebuilds the whole multi-year date index with ONE resolved offset, so for a
      // DST zone a handful of candles right at day-boundary near the two annual transition dates
      // can bucket into the adjacent calendar day in the picker. The candles actually rendered
      // for whichever day IS active are always correct (goToDate re-resolves per-date below).
      const dates = allTradingDates.length > 0
        ? allTradingDates
        : extractTradingDatesWithOffset(candles, offsetHours);
      set({ backtest: { ...get().backtest, availableDates: dates } });
      // Day boundaries shifted — re-sync the active day's windows (primary + reference)
      const { backtest } = get();
      if (backtest.isActive && dates.includes(backtest.currentDate)) {
        get().goToDate(backtest.currentDate);
      }
    }
    // Persist preference — the zone id, not a raw hour offset, since DST means the effective
    // offset depends on the date being viewed.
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
  const dates = full.length ? full : extractTradingDatesWithOffset(all, get().displayTimezoneOffset);
  const bt = get().backtest;
  const idx = bt.currentDate ? dates.indexOf(bt.currentDate) : bt.currentDateIndex;
  set({
    loadedYears: merged,
    candles: all,
    dataLoaded: true,
    backtest: { ...bt, availableDates: dates, currentDateIndex: idx >= 0 ? idx : bt.currentDateIndex },
  });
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
  offsetHours: number = 0
): Candle[] {
  if (currentDateIndex <= 0 || numDays <= 0) return [];

  // Context = exactly the last `numDays` trading days before the current date (binary-sliced).
  const offsetSec = offsetHours * 3600;
  const startIdx = Math.max(0, currentDateIndex - numDays);
  const [sy, sm, sd] = availableDates[startIdx].split('-').map(Number);
  const [y, m, d] = availableDates[currentDateIndex].split('-').map(Number);
  const ctxStartUTC = Date.UTC(sy, sm - 1, sd) / 1000 - offsetSec;
  const dayStartUTC = Date.UTC(y, m - 1, d) / 1000 - offsetSec;
  const lo = lowerBoundByTime(allCandles, ctxStartUTC);
  const hi = lowerBoundByTime(allCandles, dayStartUTC);
  return allCandles.slice(lo, hi);
}

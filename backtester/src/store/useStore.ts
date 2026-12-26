import { create } from 'zustand';
import type {
  Backtest, Candle, Trade, Playbook, TradeDirection,
  BacktestState, TradePlacement, PlaybookStats,
  TagCategory, TagDefinition, TagDefinitionType,
  SplitViewConfig, ChartBox, ChartLine, ChartRay, ChartFib, ChartTool, BacktestDrawings, Timeframe,
  EMAConfig,
} from '../types';
import {
  saveTagCategory as dbSaveTagCategory,
  deleteTagCategory as dbDeleteTagCategory,
  updateTagCategory as dbUpdateTagCategory,
  getOrSeedTagCategories,
  saveTagDefinition as dbSaveTagDefinition,
  deleteTagDefinition as dbDeleteTagDefinition,
  getOrSeedTagDefinitions,
  dbSaveSetting, dbLoadSetting,
  getAllTagDefinitions, getDeletedTagDefinitions, addDeletedTagDefinition, forgetDeletedTagDefinitions,
} from '../db/database';
import { serverHasScreenshots, serverReadScreenshots, serverReadTrade } from '../utils/tradeSync';
import { asFilled, potentialMaxRRAt, raisedPotentialMaxRR } from '../utils/tradeAsOf';
import { extractTradingDates, getCandlesForDate } from '../utils/csvParser';
import { DEFAULT_TIMEZONE, isNyseRegularHours, fromZoneTime, nextDate, zoneDayStart } from '../utils/timezone';
import { dayStartHourFor } from '../utils/tradingDay';
import {
  calculateTakeProfit, closeTrade, calculatePlaybookStats, cancelOrder, moveEntryStop, moveLevels, placeTrade,
  createPartialExit, createReentry,
  detectZoneTags,
} from '../utils/tradeCalculations';
import { loadManifest as fetchManifest, loadYearData, loadDatesIndex } from '../utils/dataLoader';
import type { TickerInfo, Manifest } from '../utils/dataLoader';
import { lowerBoundByTime } from '../utils/reveal';
import { changedLevels, levelMoveProblem, type TradeLevels } from '../utils/tradeLevels';
import { candleEnd, countEnded, firstEndingFrom, lastEnded, previousClose, skipTarget } from '../utils/replay';
import { gaveUp, passMinutes } from '../utils/tradeStep';
import { noteParts, notesDue, withNote, type NotePrompt } from '../utils/tradeNotes';
import { addCandidates, additionLevels, additionProblem, openEntries, partialProblem } from '../utils/tradeEntries';
import { chosenTrade, isOpen, openTrades } from '../utils/openTrades';
import { ALL_SESSIONS_ON, type SessionId, type SessionSwitches } from '../utils/sessions';
import { nextTradingWeekday, tradingDatesIn, zoneDateOf } from '../utils/tradingDates';
import { TIMEFRAME_SECONDS, candleSpan } from '../utils/aggregation';
import { layoutKey, sharesFor } from '../utils/chartSizes';
import { loadChartLayout, saveChartLayout, type ChartLayout } from '../utils/chartLayout';
import { DEFAULT_CONTEXT_DAYS, clampContextDays, mergeContextDays, splitViewTimeframes } from '../utils/contextWindow';
import { captureTradeScreenshots as renderTradeScreenshots } from '../utils/tradeScreenshot';
import { newTradeUid, serverSaveScreenshots } from '../utils/tradeSync';
import {
  createBacktest, flagSavedScreenshots, isDeletedBacktest, loadBacktests, loadSavedTrades, openBacktest, saveBacktest,
  saveDrawings, unsavedTradeList, type LoadedBacktest,
} from '../utils/backtestStore';
import { removeBrowserCopies } from '../utils/browserCopies';
import { checkServer } from '../utils/serverStatus';
import { deleteWithContents } from '../utils/deleteBacktest';
import { NO_DRAWINGS, boxLabel, drawingsIn, newBox } from '../utils/drawings';
import { loadEmas, saveEmas } from '../utils/emaStore';
import { removeLooseDrawings } from '../utils/looseDrawings';
import { formProblem, noPricesFrom, riskAmountProblem, type BacktestForm } from '../utils/backtestForm';
import { contractOf, ratePairFor, sizeEntry, sizeProblem, usdPerQuoteAt } from '../utils/lots';
import { atLastPrice, checkDraft, newLevels, noRate, type Money, roundPrice } from '../utils/tradeDraft';
import { removeLooseTrades } from '../utils/looseTrades';
import {
  deletePlaybook, editedPlaybook, inPlaybook, loadPlaybooks, movePlaybooksToServer, newPlaybookUid, playbookInUse, playbookOf, playbookProblem,
  savePlaybook,
} from '../utils/playbookStore';
import { exportAllData, importAllData, type ExportFile, type ImportFile, type ImportResult } from '../utils/importExport';
import { serverSaveTagDefinition, serverListTagDefinitions, tagSyncDirection } from '../utils/tagSync';

/** In-flight playbook sync, so concurrent callers share one pass instead of racing inserts. */
let playbookSyncInFlight: Promise<void> | null = null;
/** In-flight trade sync, for the same reason. */
let tradeSyncInFlight: Promise<boolean> | null = null;
/** In-flight tag-definition sync, for the same reason. */
let tagSyncInFlight: Promise<void> | null = null;

/** A trade's screenshots, with how far the prices in them go (see screenshotsEnd). */
export type TradeShots = { chart1m?: string; chart3m?: string; chart15m?: string; exitTime?: number; endTime?: number };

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
  /** Whether the saved chart layout has been read; until then, changes are not saved. */
  layoutLoaded: boolean;
  /** Load an instrument's prices for one year (its latest if not given) and its trading dates. */
  selectTicker: (symbol: string, year?: number) => Promise<void>;
  ensureYearLoaded: (year: number) => Promise<Candle[]>;
  loadAllYears: () => Promise<void>;

  // ---- Saved backtests ----
  /** Every saved backtest, newest first. Null until the server has listed them. */
  backtests: Backtest[] | null;
  /** The one being worked on. Its replay time is `replayTime` below, which is newer than the one in here. */
  openBacktest: Backtest | null;
  /** False when the server cannot be reached; the list then stays as it is. */
  loadBacktests: () => Promise<boolean>;
  /** Create a backtest and open it. Resolves to what the user should correct, or null. */
  createBacktest: (form: BacktestForm) => Promise<string | null>;
  /** Open a backtest where it was left, closing the open one. Resolves to why it could not, or null. */
  openSavedBacktest: (uid: string) => Promise<string | null>;
  /** Give a backtest another name. Nothing else about it can change once it is started. Resolves to why it
   *  could not, or null. */
  renameBacktest: (uid: string, name: string) => Promise<string | null>;
  /** Delete a backtest with its trades, their screenshots and its drawings, if `ask` answers yes to the
   *  question. Closes it if it is open. Resolves to why it could not, or null. */
  deleteBacktest: (uid: string, ask: (question: string) => boolean) => Promise<string | null>;

  // ---- Backtest State ----
  backtest: BacktestState;
  /** Where replay is: the UTC end of the last one-minute candle shown, or the start of a day none of whose
   *  candles are shown yet. Every chart shows exactly the candles that have ended by it. */
  replayTime: number;
  /** Why replay did not move as asked. A new object each time, so the same text can show again. */
  replayNotice: { text: string } | null;
  dayCandles: Candle[];
  visibleCandles: Candle[];
  previousDaysCandles: Candle[];
  /** Close the open backtest and go back to the list. Its replay time and trades are saved already. */
  stopBacktest: () => void;
  /** Go to the start of a day. Going forward checks every open trade against every minute passed, and
   *  stops at the first one that closes any. Going back is refused while a trade is open or an order is
   *  waiting. */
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
  /** Wait for a click on a chart to draw a draft. */
  startPlacement: (direction: TradeDirection) => void;
  /** Draw a draft at the last price shown, with no click. */
  startMarketPlacement: (direction: TradeDirection) => void;
  /** The click: draw the draft with its entry at `price` and its stop `stopDistance` away. */
  placeDraft: (price: number, stopDistance: number, chartId?: string) => void;
  /** Change the draft. Giving `risk` drops a typed size. */
  updateDraft: (changes: Partial<TradePlacement>) => void;
  /** Place the draft. `atMarket` enters at the last price shown instead of the draft's entry. */
  confirmPlacement: (options?: { atMarket?: boolean }) => Promise<void>;

  // ---- Notes ----
  /** The notes to ask for, the one asked for now first. */
  notePrompts: NotePrompt[];
  /** Trades that closed in the minute they filled, as they really are. `trades` has them as they were at
   *  the fill until their entry note has been asked for. They are already saved as they are here. */
  heldResults: Trade[];
  /** Add what was written for a prompt to that note. False when the server did not take it. */
  saveNote: (promptId: number, text: string) => Promise<boolean>;
  dismissNote: (promptId: number) => void;
  /** Edit a trade and write its notes, each `at` as in NotePart. False when the server did not take it. */
  saveTradeNotes: (uid: string, updates: Partial<Trade>, notes: { at: number | null; text: string }[]) => Promise<boolean>;
  /** Set what 1R is worth in US dollars in the open backtest. It applies to entries placed afterwards. */
  setRiskAmount: (amount: number) => void;
  /** Candles of the pairs that convert to US dollars, by symbol. */
  rateCandles: Record<string, Candle[]>;
  /** Load the prices that convert the open instrument's currency to US dollars at the replay time. */
  ensureRate: () => Promise<void>;
  cancelPlacement: () => void;
  /** Say whether the entry being placed is a new trade (null) or adds to an open one. */
  chooseAddTo: (uid: string | null) => void;
  /** Draw a draft that adds to this open trade, at the last price shown. */
  startAddition: (uid: string, chartId?: string) => void;
  defaultRR: number;
  setDefaultRR: (rr: number) => void;

  // ---- Open trades ----
  // Several can be open at once (openTrades(trades)). Each action below changes the one named by `uid`,
  // or without it the chosen one, and no other.
  /** The open trade or waiting order the side panel shows: null only when none is open. */
  activeTrade: Trade | null;
  chooseTrade: (uid: string) => void;
  /** Move levels of an open trade or waiting order, e.g. to trail a stop. A move that is refused says why
   *  and keeps them. `initialStopLoss` is left untouched, so R-multiple/MFE-MAE math keeps using the risk
   *  taken at entry. */
  /** `entry` moves only that entry's stop. */
  adjustActiveTradeLevels: (updates: TradeLevels, uid?: string, entry?: number) => Promise<void>;
  /** Where an open trade's stop or target, or a waiting order's entry, is being dragged to. Only shown:
   *  replay checks and saves the level the trade has until the drag is released. */
  levelPreview: (TradeLevels & { uid: string; entry?: number }) | null;
  previewTradeLevels: (levels: TradeLevels, uid?: string, entry?: number) => void;
  cancelOrder: (uid: string) => Promise<void>;
  manualCloseTrade: (exitPrice: number, exitTime: number, uid?: string) => Promise<void>;
  /** `entries` are the ones to take it from, oldest first; all when left out. */
  partialExitTrade: (exitPrice: number, exitTime: number, size: number, comment?: string, uid?: string, entries?: number[]) => Promise<void>;
  /** Auto-capture 1m + 15m context charts for a just-closed trade and store them (see settings). */
  captureScreenshotsForTrade: (trade: Trade) => Promise<void>;
  /** When true, closing a trade auto-captures its chart screenshots. Persisted. */
  autoScreenshotOnClose: boolean;
  setAutoScreenshotOnClose: (on: boolean) => void;

  // ---- Trades ----
  /** Every trade of the open backtest. Empty while none is open. */
  trades: Trade[];
  removeTrade: (uid: string) => Promise<void>;
  /** Edit a trade. Its backtest, instrument and playbook stay as they are. */
  editTrade: (uid: string, updates: Partial<Trade>) => Promise<void>;
  /** Remove trades from before backtests, and this browser's copies of the others, and bring the tags
   *  up to date. False when the server cannot be reached. */
  syncTradesFromServer: () => Promise<boolean>;
  /** A trade's screenshots from the server, or null when it has none to give. */
  loadTradeScreenshots: (trade: Trade) => Promise<TradeShots | null>;

  // ---- Playbooks ----
  playbooks: Playbook[];
  playbookStats: PlaybookStats[];
  /** The statistics could not be worked out, because the server cannot be reached. */
  statsUnavailable: boolean;
  /** Load the playbooks from the server. False when it cannot be reached; the list then stays as it is. */
  loadPlaybooks: () => Promise<boolean>;
  addPlaybook: (name: string, description?: string, rules?: string) => Promise<void>;
  editPlaybook: (uid: string, updates: Partial<Playbook>) => Promise<void>;
  /** Delete a playbook that no backtest uses. Resolves to why it was kept, or null. */
  removePlaybook: (uid: string) => Promise<string | null>;
  refreshPlaybookStats: () => Promise<void>;
  /** Two-way reconcile of local playbooks with the server (newest-by-updatedAt). Fail-soft. */
  syncPlaybooksFromServer: () => Promise<void>;
  /** Bring playbooks and trades in step with the server. False when it cannot be reached. */
  syncFromServer: () => Promise<boolean>;
  /** Everything an export file holds. Throws when the playbooks are not loaded. */
  exportData: () => Promise<ExportFile>;
  /** Add an export file's contents, its backtests as new ones. Throws when the server cannot be reached. */
  importData: (file: ImportFile) => Promise<ImportResult>;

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
  /** Keeps a dragged size for the layout on screen. */
  setChartShare: (between: 'columns' | 'rows', share: number) => void;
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
  // Boxes, lines, rays and fibs are all those of the open backtest, the ones replay has not reached
  // included. Whatever shows or uses them must pass them through `reached` (utils/drawings.ts).
  boxes: ChartBox[];
  addBox: (box: ChartBox) => void;
  updateBox: (id: string, updates: Partial<ChartBox>) => void;
  removeBox: (id: string) => void;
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
  /** Delete every drawing in the open backtest, also those replay has not reached. */
  clearAllDrawings: () => void;
  activeDrawingTool: ChartTool | null;
  setActiveDrawingTool: (tool: ChartTool | null) => void;

  // ---- EMAs ----
  /** Those of the open backtest's instrument, shared by every backtest on it. */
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

/** Run a move of replay in turn. It does nothing if a note is being asked for by the time its turn comes. */
function takeMove(move: () => Promise<void>): Promise<void> {
  return takeTurn(async () => {
    if (!useStore.getState().notePrompts.length) await move();
  });
}

/** Load a year during a move. Ends the move if the user stopped the backtest meanwhile. */
async function loadYear(get: Get, year: number): Promise<void> {
  await get().ensureYearLoaded(year);
  if (stops !== stopsAtMove) throw STOPPED;
}

const MARK_RETRY_MS = 5_000;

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

/** Change how many charts there are, their timeframes or sizes, and remember it for the next reload. */
function keepLayout(set: Set, get: Get, changes: Partial<ChartLayout>): void {
  set(changes);
  // Saving before the saved layout has been read would replace it with the default.
  if (get().layoutLoaded) saveChartLayout(get());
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

  layoutLoaded: false,

  loadManifest: async () => {
    const fetching = fetchManifest();
    fetching.catch(() => {});   // thrown by the await below
    // Applied before the manifest is awaited, so that the charts are as they were left even if it fails.
    set({ ...await loadChartLayout(), layoutLoaded: true });
    get().syncContextWindow();
    const manifest = await fetching;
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
    // Take over anything saved from other browsers. Fail-soft.
    get().syncFromServer().catch(() => {});
  },

  selectTicker: async (symbol, wantedYear) => {
    const { availableTickers } = get();
    const ticker = availableTickers.find(t => t.symbol === symbol);
    if (!ticker) return;

    set({ selectedTicker: ticker, loadedYears: {}, isLoadingData: true });

    const year = wantedYear !== undefined && ticker.years.includes(wantedYear) ? wantedYear : ticker.years[ticker.years.length - 1];
    let candles: Candle[];
    try {
      candles = await loadYearData(ticker.dataPath, year);
    } catch (e) {
      set({ selectedTicker: null, isLoadingData: false });
      throw e;
    }

    set({ loadedYears: { [year]: candles } });
    get().loadData(candles, ticker.symbol);   // availableDates = that year only, until the index is read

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

  backtests: null,
  openBacktest: null,

  loadBacktests: async () => {
    const backtests = await loadBacktests();
    if (!backtests) return false;
    set({ backtests });
    return true;
  },

  createBacktest: async (form) => {
    const problem = formProblem(form);
    if (problem) return problem;
    if (get().openBacktest) get().stopBacktest();
    return tryToOpen(async () => {
      const zone = get().displayTimezoneZone;
      const replayTime = await findFirstDay(get, form.symbol, zoneDayStart(form.startDate, zone));
      if (replayTime === null) return noPricesFrom(form.startDate);
      const created: Backtest = {
        uid: crypto.randomUUID(), name: form.name.trim(), symbol: form.symbol,
        startDate: form.startDate, commission: Number(form.commission), riskAmount: Number(form.riskAmount),
        replayTime, createdAt: new Date(),
      };
      if (!(await createBacktest(created))) return 'The backtest was not created, because the server did not save it.';
      set({ backtests: [created, ...(get().backtests ?? [])] });
      await showBacktest(get, set, { backtest: created, trades: [], drawings: NO_DRAWINGS });
      return null;
    });
  },

  openSavedBacktest: async (uid) => {
    if (get().openBacktest) get().stopBacktest();
    return tryToOpen(async () => {
      const saved = await openBacktest(uid);
      await showBacktest(get, set, saved);
      void markMissedScreenshots(get, uid, saved.trades);
      return null;
    });
  },

  renameBacktest: async (uid, name) => {
    if (!name.trim()) return 'Enter a name.';
    if (get().openBacktest?.uid === uid) get().stopBacktest();
    return tryToOpen(async () => {
      await openBacktest(uid);
      await saveBacktest(uid, { name: name.trim() });   // one that fails shows an error, as any other save
      await get().loadBacktests();
      return null;
    });
  },

  deleteBacktest: async (uid, ask) => {
    if (get().openBacktest?.uid === uid) get().stopBacktest();
    const problem = await tryToOpen(async () => {
      await deleteWithContents(uid, ask);
      return null;
    });
    await get().loadBacktests();
    return problem;
  },

  stopBacktest: () => {
    stops++;
    const { openBacktest: open, backtests, replayTime } = get();
    set({
      openBacktest: null,
      backtests: open && backtests ? backtests.map(b => b.uid === open.uid ? { ...open, replayTime } : b) : backtests,
      trades: [],
      ...NO_DRAWINGS,
      emas: [],
      backtest: { ...initialBacktest, availableDates: get().backtest.availableDates },
      dayCandles: [],
      visibleCandles: [],
      previousDaysCandles: [],
      activeTrade: null,
      placement: { ...initialPlacement },
      notePrompts: [],
      heldResults: [],
    });
  },

  goToDate: (date) => {
    const stopsWhenAsked = stops;
    return takeMove(async () => {
      if (stops === stopsWhenAsked) await goToDay(get, set, date);
    });
  },

  nextDay: () => takeMove(async () => {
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
    await takeMove(async () => {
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
    await takeMove(async () => {
      if (!get().backtest.isActive) return;
      const target = await findPreviousClose(get);
      if (target !== null) await loadDay(get, zoneDateOf(target - 1, get().displayTimezoneZone));
      checkStillOpen();
      releaseResults(get, set);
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
      saveOpenBacktest(get);
    });
  },

  revealAll: () => takeMove(async () => {
    const { backtest, displayTimezoneZone } = get();
    if (!backtest.isActive) return;
    const dayEnd = zoneDayStart(nextDate(backtest.currentDate), displayTimezoneZone);
    await loadYear(get, utcYear(dayEnd - 1));
    set({ backtest: { ...get().backtest, isAutoPlaying: false } });
    await moveForward(get, set, dayEnd, backtest.currentDate);
  }),

  revealToTime: (hours, minutes) => takeMove(async () => {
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

  goToNextDayAtTime: (hours, minutes) => takeMove(async () => {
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
    if (playing && !get().backtest.isActive) return;   // or the next backtest opened would start to play
    set({ backtest: { ...get().backtest, isAutoPlaying: playing } });
  },

  setAutoPlayInterval: (ms) => {
    set({ backtest: { ...get().backtest, autoPlayInterval: ms } });
  },

  // ---- Trade Placement ----
  placement: { ...initialPlacement },
  defaultRR: 2,
  rateCandles: {},

  setDefaultRR: (rr) => set({ defaultRR: rr }),

  startPlacement: (direction) => {
    if (!get().openBacktest) return;   // a trade must belong to one
    set({
      placement: { step: 'entry', direction },
      showTradePanel: true,
    });
    void get().ensureRate();
  },

  startMarketPlacement: (direction) => {
    // A draft at the last price shown, with no click needed. Without any price there is nothing to draw it at.
    const { candles, replayTime } = get();
    get().startPlacement(direction);
    const last = lastEnded(candles, replayTime);
    // Some way off the price, until the user drags it.
    if (last && get().placement.step === 'entry') get().placeDraft(last.close, last.close * 0.001);
  },

  placeDraft: (price, stopDistance, chartId) => {
    const { placement, defaultRR, openBacktest: open } = get();
    if (!open || placement.step !== 'entry') return;
    set({
      placement: {
        ...placement, step: 'draft', risk: 1, chartId,
        ...newLevels(price, stopDistance, placement.direction, defaultRR, open.symbol),
      },
    });
    // Chosen before the click: an addition is at the last price shown, not at the price clicked.
    const { addTo } = get().placement;
    if (addTo) get().chooseAddTo(addTo);
  },

  chooseAddTo: (uid) => {
    const { placement, trades, candles, replayTime, defaultRR, openBacktest: open } = get();
    if (!open || placement.step === 'idle') return;
    const trade = uid === null ? undefined : addCandidates(trades, placement.direction).find(t => t.uid === uid);
    if (uid !== null && !trade) return;
    let levels = {};
    const last = lastEnded(candles, replayTime);
    const { entryPrice, stopLoss } = placement;
    if (placement.step === 'draft' && trade && last) {
      const target = calculateTakeProfit(last.close, trade.stopLoss, trade.direction, defaultRR);
      levels = additionLevels(placement, trade, last.close, open.symbol, target);
    } else if (!trade && placement.addTo && entryPrice !== undefined && stopLoss !== undefined) {
      // A new trade has a target of its own again.
      levels = newLevels(entryPrice, entryPrice - stopLoss, placement.direction, defaultRR, open.symbol);
    }
    set({ placement: { ...placement, ...levels, addTo: uid, problem: undefined } });
  },

  startAddition: (uid, chartId) => {
    const trade = openTradeBy(get(), uid);
    if (trade?.status !== 'active') return;
    set({
      activeTrade: trade,
      placement: { step: 'draft', direction: trade.direction, risk: 1, chartId },
    });
    get().chooseAddTo(uid);
    // Without a price there is nothing to draw it at.
    if (get().placement.entryPrice === undefined) set({ placement: { ...initialPlacement } });
    else void get().ensureRate();
  },

  updateDraft: (changes) => {
    const { placement } = get();
    if (placement.step !== 'draft') return;
    set({
      placement: {
        ...placement,
        ...('risk' in changes && { size: undefined }),   // the size follows the R again
        ...changes,
        problem: undefined,
      },
    });
  },

  setRiskAmount: (amount) => {
    const { openBacktest: open, backtests, replayTime, placement } = get();
    if (!open || riskAmountProblem(amount)) return;
    set({
      openBacktest: { ...open, riskAmount: amount },
      backtests: backtests && backtests.map(b => (b.uid === open.uid ? { ...b, riskAmount: amount } : b)),
      placement: { ...placement, problem: undefined },
    });
    void saveBacktest(open.uid, { replayTime, riskAmount: amount });
  },

  ensureRate: async () => {
    const { openBacktest: open, availableTickers, replayTime, candles } = get();
    if (!open) return;
    const pair = ratePairFor(contractOf(open.symbol).quote, open.symbol, availableTickers.map(t => t.symbol));
    // A pair that is the instrument itself is priced by its own candles.
    const ticker = pair && pair.symbol !== open.symbol && availableTickers.find(t => t.symbol === pair.symbol);
    if (!ticker) return;
    const known = () => usdPerQuoteAt(open.symbol, replayTime, candles, ratePairOf(get())) !== null;
    const year = new Date(replayTime * 1000).getUTCFullYear();
    // The replay year first: last year's close still looks fresh for a week. It holds the price until the
    // new year's first one.
    for (const y of [year, year - 1]) {
      if (y !== year && known()) return;
      if (ticker.years.includes(y) && !await loadRateYear(ticker, y)) return;
    }
  },

  confirmPlacement: async ({ atMarket = false } = {}) => {
    if (get().placement.step !== 'draft') return;
    await get().ensureRate();
    // Read again after the wait, so that a second press finds the draft gone.
    const state = get();
    const { placement, openBacktest: open, backtest, playbooks, candles, replayTime } = state;
    const { entryPrice, stopLoss, takeProfit } = placement;
    if (!open || placement.step !== 'draft' || entryPrice === undefined || stopLoss === undefined || takeProfit === undefined) return;
    const refuse = (problem: string) => set({ placement: { ...get().placement, problem } });
    const { symbol } = open;
    if (placement.addTo) {
      // It is the trade's playbook that counts, and it happens now, at the draft's entry.
      const target = openTradeBy(state, placement.addTo);
      if (target?.status !== 'active') {
        set({ placement: { ...placement, addTo: undefined, problem: 'That trade has closed. Choose again.' } });
        return;
      }
      const levels = { entryPrice, stopLoss, takeProfit };
      const wrong = additionProblem(target, levels, lastEnded(candles, replayTime)?.close, symbol);
      if (wrong) return refuse(wrong);
      const sized = checkDraft(placement, levels, moneyOf(state));
      if ('problem' in sized) return refuse(`Nothing was added. ${sized.problem}`);
      const { tradeUpdates } = createReentry(
        target, entryPrice, marketTime(state), sized.size, undefined,
        { stop: stopLoss, risk: sized.risk, target: takeProfit });
      const added = { ...target, ...tradeUpdates, updatedAt: new Date() };
      set({ ...withTrade(get(), added), placement: { ...initialPlacement } });
      saveOpenBacktest(get, added);
      askForNotes(get, set, [{ uid: added.uid, at: added.actions!.length - 1, kind: 'addition' }]);
      return;
    }
    if (placement.addTo === undefined && addCandidates(state.trades, placement.direction).length) {
      return refuse('Choose first: a new trade, or adding to an open one.');
    }
    const playbook = playbookProblem(placement.playbookUid, playbooks);
    if (playbook) return refuse(playbook);

    // The day may have no candle shown yet, so this can be the previous day's last one.
    const lastCandle = lastEnded(candles, replayTime);
    if (atMarket && !lastCandle) return refuse('No price is shown yet to trade at.');
    const price = atMarket ? lastCandle!.close : entryPrice;
    // An order at the last price shown fills at once. Any other waits until a later minute reaches it.
    const filled = lastCandle !== undefined && atLastPrice(price, lastCandle.close, symbol);
    const checked = checkDraft(placement, { entryPrice: price, stopLoss, takeProfit }, moneyOf(state));
    if ('problem' in checked) return refuse(checked.problem);
    const { size } = checked;

    // Placed now in market time, whichever candle was clicked.
    const placedAt = marketTime(state);
    const trade: Trade = {
      uid: newTradeUid(),
      backtestUid: open.uid,
      datasetName: symbol,
      symbol,
      entryTime: placedAt,
      entryPrice: price,
      stopLoss,
      initialStopLoss: stopLoss,
      takeProfit,
      weightedEntryPrice: price,
      initialSize: size,
      currentSize: size,
      direction: placement.direction,
      legs: [], // Entry leg created on fill
      status: filled ? 'active' : 'pending',
      ...inPlaybook(playbooks.find(p => p.uid === placement.playbookUid)!),
      metadata: {
        patternTags: placement.patternTags ?? [],
        entryZoneTags: detectZoneTags(price, placedAt, state.boxes),
        exitZoneTags: [],
        interactionTags: placement.interactionTags ?? [],
      },
      backtestDate: backtest.currentDate,
      createdAt: new Date(),
      updatedAt: new Date(),
      maxFavorableExcursion: 0,
      maxAdverseExcursion: 0,
      maxRR: 0,
      realizedPnl: 0,
      unrealizedPnl: 0,
    };

    const placed = placeTrade(trade, placedAt, filled, checked);

    set({
      activeTrade: placed,
      placement: { ...initialPlacement },
      trades: [...get().trades, placed],
    });
    saveOpenBacktest(get, placed);
    if (filled) askForNotes(get, set, [{ uid: placed.uid, at: null, kind: 'entry' }]);
  },

  // ---- Notes ----
  notePrompts: [],
  heldResults: [],

  saveNote: (promptId, text) => {
    const prompt = get().notePrompts.find(p => p.id === promptId);
    if (!prompt) return Promise.resolve(false);
    return changeTrade(get, set, prompt.uid, (trade) => {
      // Saving again after a failure replaces what the last try wrote, and must not write it twice.
      const before = prompt.before ?? noteParts(trade).find(p => p.at === prompt.at)?.text ?? '';
      set({ notePrompts: get().notePrompts.map(p => (p.id === promptId ? { ...p, before } : p)) });
      return withNote(trade, prompt.at, [before, text.trim()].filter(Boolean).join('\n'));
    });
  },

  dismissNote: (promptId) => {
    const prompt = get().notePrompts.find(p => p.id === promptId);
    if (!prompt) return;
    set({ notePrompts: get().notePrompts.filter(p => p !== prompt) });
    if (prompt.kind === 'entry') releaseResults(get, set, prompt.uid);
  },

  cancelPlacement: () => {
    set({ placement: { ...initialPlacement } });
  },

  // ---- Active Trade ----
  activeTrade: null,

  chooseTrade: (uid) => {
    const trade = openTradeBy(get(), uid);
    if (trade) set({ activeTrade: trade });
  },

  // Each action below changes the store and sends the change to the server at once.
  levelPreview: null,
  previewTradeLevels: (levels, uid = get().activeTrade?.uid, entry) => set({
    levelPreview: uid ? { ...levels, uid, ...(entry !== undefined && { entry }) } : null,
  }),

  adjustActiveTradeLevels: async (updates, uid = get().activeTrade?.uid, entry) => {
    set({ levelPreview: null });
    const several = openTradeBy(get(), uid);
    const held = several && entry !== undefined ? openEntries(several).find(e => e.index === entry) : undefined;
    // It can have closed while its stop was dragged. No other stop is moved in its place.
    if (entry !== undefined && !held) return;
    if (several && held && openEntries(several).length > 1) {
      const { candles, replayTime, openBacktest: open } = get();
      const stop = updates.stopLoss;
      if (!open || stop === undefined || stop === held.stop) return;
      const wrong = levelMoveProblem(
        { ...several, stopLoss: held.stop }, { stopLoss: stop }, lastEnded(candles, replayTime)?.close, open.symbol);
      if (wrong) {
        set({ replayNotice: { text: wrong } });
        return;
      }
      const moved = { ...moveEntryStop(several, held.index, stop, marketTime(get())), updatedAt: new Date() };
      set(withTrade(get(), moved));
      saveOpenBacktest(get, moved);
      return;
    }
    // A waiting order keeps its R, so a new stop or entry gives it a new size. That can need prices not yet
    // loaded.
    const sized = (trade: Trade | null) => (
      trade?.status === 'pending' && (updates.stopLoss !== undefined || updates.entryPrice !== undefined)
        ? trade.actions?.find(a => a.type === 'placed' && a.chosenRisk !== undefined) : undefined);
    if (sized(openTradeBy(get(), uid))) await get().ensureRate();
    // Read after the wait: the order can have filled, or the trade closed.
    const { candles, replayTime, boxes, openBacktest: open } = get();
    const activeTrade = openTradeBy(get(), uid);
    if (!activeTrade || !open) return;

    const changes = changedLevels(activeTrade, updates);
    if (Object.keys(changes).length === 0) return;
    const refuse = (text: string) => set({ replayNotice: { text } });
    const wrong = levelMoveProblem(activeTrade, changes, lastEnded(candles, replayTime)?.close, open.symbol);
    if (wrong) return refuse(wrong);

    let resize: { size: number; risk: number } | undefined;
    const order = sized(activeTrade);
    if (order && (changes.stopLoss !== undefined || changes.entryPrice !== undefined)) {
      const { contract, usdPerQuote } = moneyOf(get());
      const { entryPrice: entry, stopLoss: stop } = { ...activeTrade, ...changes };
      const sizing = usdPerQuote === null ? null : sizeEntry({
        entry, stop, contract, usdPerQuote, riskAmount: order.riskAmount!, chosenRisk: order.chosenRisk!,
      });
      const problem = sizing ? sizeProblem(sizing.size) : noRate(contract.quote);
      if (problem) return refuse(`The ${changes.entryPrice !== undefined ? 'entry' : 'stop'} was not moved. ${problem}`);
      resize = sizing!;
    }

    let merged: Trade = { ...moveLevels(activeTrade, changes, marketTime(get()), resize), updatedAt: new Date() };
    // The zones the order's price is in, at the time it was placed.
    if (changes.entryPrice !== undefined && merged.metadata) {
      const placedAt = merged.actions!.find(a => a.type === 'placed')!.time;
      merged = { ...merged, metadata: { ...merged.metadata, entryZoneTags: detectZoneTags(changes.entryPrice, placedAt, boxes) } };
    }

    set(withTrade(get(), merged));
    // An addition being drawn keeps to the trade's target until another is set for it.
    const { placement } = get();
    if (placement.addTo === merged.uid && placement.takeProfit === activeTrade.takeProfit) {
      set({ placement: { ...placement, takeProfit: merged.takeProfit } });
    }
    saveOpenBacktest(get, merged);
  },

  cancelOrder: async (uid) => {
    const trade = get().trades.find(t => t.uid === uid);
    if (trade?.status !== 'pending') return;
    const cancelled: Trade = { ...cancelOrder(trade, marketTime(get())), updatedAt: new Date() };
    set(withTrade(get(), cancelled));
    saveOpenBacktest(get, cancelled);   // it is kept, and counts in no result
  },

  manualCloseTrade: async (exitPrice, exitTime, uid = get().activeTrade?.uid) => {
    const { boxes, candles, displayTimezoneZone } = get();
    const activeTrade = openTradeBy(get(), uid);
    if (activeTrade?.status !== 'active') return;   // an order that has not filled is cancelled, not closed

    const closeUpdates = closeTrade(activeTrade, exitPrice, exitTime, 'manual');

    // Auto-detect exit zone tags
    const exitZoneTags = detectZoneTags(exitPrice, exitTime, boxes);

    // Calculate potential max RR (how far trade could have gone)
    const potentialMaxRR = potentialMaxRRAt({ ...activeTrade, exitTime }, candles, get().replayTime, displayTimezoneZone);

    const existingMeta = activeTrade.metadata || { patternTags: [], entryZoneTags: [], exitZoneTags: [], interactionTags: [] };
    closeUpdates.metadata = {
      ...existingMeta,
      exitZoneTags: [...new Set([...(existingMeta.exitZoneTags || []), ...exitZoneTags])],
    };
    closeUpdates.potentialMaxRR = potentialMaxRR;

    const finalTrade = { ...activeTrade, ...closeUpdates, updatedAt: new Date() };

    set(withTrade(get(), finalTrade));
    saveOpenBacktest(get, finalTrade);
    askForNotes(get, set, notesDue([activeTrade], [finalTrade]));
    get().captureScreenshotsForTrade(finalTrade);   // fire-and-forget (off-screen render + save)
  },

  captureScreenshotsForTrade: async (trade) => {
    if (!get().autoScreenshotOnClose) return;
    if (trade.status !== 'closed') return;
    const { candles, displayTimezoneZone, emas } = get();
    if (candles.length === 0) return;
    try {
      // Overlay the EMAs the chart is showing, so the capture matches what was traded off.
      const shown = emas.filter(e => e.visible).map(e => ({ period: e.period, color: e.color }));
      const { chart1m, chart3m, chart15m, endTime } = await renderTradeScreenshots(candles, trade, displayTimezoneZone, { emas: shown });
      if (!chart1m && !chart3m && !chart15m) return;
      // The trade can have been deleted, or its backtest closed or deleted, while the charts were drawn. The
      // server refuses the screenshots of one that was deleted while its backtest was closed.
      if (isDeletedBacktest(trade.backtestUid)) return;
      if (get().openBacktest?.uid === trade.backtestUid && !get().trades.some(t => t.uid === trade.uid)) return;
      // The server keeps them. One it cannot take now is tried again, and the trade is marked only once
      // they are there, so that the trade list here and in other browsers shows them then.
      let marking: Promise<void> | undefined;
      await serverSaveScreenshots(trade.uid, {
        chart1m: chart1m ?? undefined,
        chart3m: chart3m ?? undefined,
        chart15m: chart15m ?? undefined,
        entryTime: trade.entryTime,
        exitTime: trade.exitTime,
        endTime,
        backtestUid: trade.backtestUid,
      }, () => { marking = markWhenPossible(get, trade.backtestUid!, [trade.uid]); });
      await marking;
    } catch (e) {
      console.error('[screenshots] capture failed', e);
    }
  },

  partialExitTrade: async (exitPrice, exitTime, size, comment?, uid = get().activeTrade?.uid, entries?) => {
    const activeTrade = openTradeBy(get(), uid);
    if (!activeTrade || activeTrade.status !== 'active') return;

    const { candles, replayTime, displayTimezoneZone } = get();
    const problem = partialProblem(activeTrade, size, entries);
    if (problem) {
      set({ replayNotice: { text: problem } });
      return;
    }

    const { tradeUpdates } = createPartialExit(activeTrade, exitPrice, exitTime, size, comment, entries);
    if (tradeUpdates.status === 'closed') {
      tradeUpdates.potentialMaxRR = potentialMaxRRAt({ ...activeTrade, exitTime }, candles, replayTime, displayTimezoneZone);
    }
    const updatedTrade = { ...activeTrade, ...tradeUpdates, updatedAt: new Date() };

    const closed = updatedTrade.status === 'closed';
    set(withTrade(get(), updatedTrade));
    saveOpenBacktest(get, updatedTrade);
    if (closed) askForNotes(get, set, notesDue([activeTrade], [updatedTrade]));
    if (closed) get().captureScreenshotsForTrade(updatedTrade);   // fire-and-forget (off-screen render + save)
  },

  // ---- Trades ----
  trades: [],

  removeTrade: async (uid) => {
    releaseResults(get, set, uid);
    set({ notePrompts: get().notePrompts.filter(p => p.uid !== uid) });
    const trade = get().trades.find(t => t.uid === uid);
    if (!trade) return;
    const trades = get().trades.filter(t => t.uid !== uid);
    set({
      activeTrade: chosenTrade(trades, get().activeTrade?.uid),
      trades,
    });
    const now = new Date();
    saveOpenBacktest(get, { ...trade, deletedAt: now, updatedAt: now });   // removes its screenshots there too
  },

  editTrade: async (uid, updates) => {
    void changeTrade(get, set, uid, trade => edited(trade, updates, get().playbooks));
  },

  saveTradeNotes: (uid, updates, notes) => changeTrade(get, set, uid,
    trade => notes.reduce((t, { at, text }) => withNote(t, at, text), edited(trade, updates, get().playbooks))),

  syncTradesFromServer: async () => {
    // One pass at a time: React StrictMode mounts the app twice in dev.
    tradeSyncInFlight ??= (async () => {
      await removeLooseTrades();
      await removeBrowserCopies(trade => markScreenshotted(get, trade.backtestUid!, [trade.uid]));
      if (await checkServer() === 'down') return false;
      // Trades carry only tag ids; the names, types and colours live in the tag definitions. Tag sync
      // otherwise runs once at page load, so trades that reached the server later would arrive with tags
      // the pickers and filters can't show.
      await get().syncTagDefinitionsFromServer().catch(() => {});
      return true;
    })().finally(() => { tradeSyncInFlight = null; });
    return tradeSyncInFlight;
  },

  loadTradeScreenshots: async (trade) => {
    const s = await serverReadScreenshots(trade.uid);
    return s && (s.chart1m || s.chart3m || s.chart15m)
      ? { chart1m: s.chart1m, chart3m: s.chart3m, chart15m: s.chart15m, exitTime: s.exitTime, endTime: s.endTime }
      : null;
  },

  // ---- Playbooks ----
  playbooks: [],
  playbookStats: [],
  statsUnavailable: false,

  loadPlaybooks: async () => {
    const playbooks = await loadPlaybooks(() => get().playbooks);
    if (!playbooks) return false;
    set({ playbooks });
    return true;
  },

  addPlaybook: async (name, description?, rules?) => {
    const now = new Date();
    const playbook: Playbook = { uid: newPlaybookUid(), name, description, rules, createdAt: now, updatedAt: now };
    set({ playbooks: [...get().playbooks, playbook] });
    void savePlaybook(playbook);
  },

  editPlaybook: async (uid, updates) => {
    const playbook = get().playbooks.find(p => p.uid === uid);
    if (!playbook) return;
    const edited = editedPlaybook(playbook, updates);
    set({ playbooks: get().playbooks.map(p => p.uid === uid ? edited : p) });
    void savePlaybook(edited);
  },

  removePlaybook: async (uid) => {
    const playbook = get().playbooks.find(p => p.uid === uid);
    if (!playbook) return null;
    const saved = await loadSavedTrades();
    const trades = saved && [...saved, ...unsavedTradeList()];
    const kept = playbookInUse(playbook, trades, trades && await loadBacktests());
    if (kept) return kept;
    set({ playbooks: get().playbooks.filter(p => p.uid !== uid) });
    void deletePlaybook(playbook);
    return null;
  },

  syncPlaybooksFromServer: async () => {
    // One pass at a time: React StrictMode mounts the app twice in dev.
    playbookSyncInFlight ??= (async () => {
      await movePlaybooksToServer();
      await get().loadPlaybooks();
    })().finally(() => { playbookSyncInFlight = null; });
    return playbookSyncInFlight;
  },

  syncFromServer: async () => {
    await Promise.all([get().syncPlaybooksFromServer(), get().loadBacktests()]).catch(() => {});
    await removeLooseDrawings();
    return get().syncTradesFromServer();
  },

  exportData: async () => {
    if (!(await get().loadPlaybooks()) && get().playbooks.length === 0) throw new Error('the server is not running.');
    return exportAllData(get().playbooks);
  },

  importData: async (file) => {
    if (!(await get().syncFromServer())) throw new Error('the server is not running.');
    try {
      return await importAllData(file, (backtestUid, tradeUids) => markWhenPossible(get, backtestUid, tradeUids));
    } finally {
      await get().syncFromServer();   // also after a failure: part of it may have been added
    }
  },

  refreshPlaybookStats: async () => {
    const { playbooks } = get();
    const allTrades = await loadSavedTrades();
    if (!allTrades) {
      set({ playbookStats: [], statsUnavailable: true });
      return;
    }

    const stats = playbooks.map(pb =>
      calculatePlaybookStats(pb.uid, pb.name, allTrades.filter(t => playbookOf(t, playbooks) === pb)));

    const untagged = allTrades.filter(t => !t.playbookUid && !t.playbookName);
    if (untagged.length > 0) {
      stats.push(calculatePlaybookStats('none', 'Untagged', untagged));
    }

    stats.unshift(calculatePlaybookStats('all', 'All Trades', allTrades));

    set({ playbookStats: stats, statsUnavailable: false });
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
    // Newest change wins per tag id, deletes included — see tagSyncDirection().
    const [local, deleted, server] = await Promise.all([
      getAllTagDefinitions(), getDeletedTagDefinitions(), serverListTagDefinitions(),
    ]);
    if (!server) return;   // unreachable: there is no telling which side is newer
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
  setSplitViewEnabled: (enabled) => { keepLayout(set, get, { splitView: { ...get().splitView, enabled } }); get().syncContextWindow(); },
  setLeftTimeframe: (tf) => { keepLayout(set, get, { splitView: { ...get().splitView, leftTimeframe: tf } }); get().syncContextWindow(); },
  setRightTimeframe: (tf) => { keepLayout(set, get, { splitView: { ...get().splitView, rightTimeframe: tf } }); get().syncContextWindow(); },
  setSplitPanes: (panes) => {
    const split = get().splitView;
    keepLayout(set, get, { splitView: panes === 1 ? { ...split, enabled: false } : { ...split, enabled: true, panes } });
    get().syncContextWindow();
  },
  setChartShare: (between, share) => {
    const split = get().splitView;
    const sizes = { ...split.sizes, [layoutKey(split)]: { ...sharesFor(split), [between]: share } };
    keepLayout(set, get, { splitView: { ...split, sizes } });
  },
  setStackedSide: (side) => keepLayout(set, get, { splitView: { ...get().splitView, stackedSide: side } }),
  setStackedTimeframe: (tf) => { keepLayout(set, get, { splitView: { ...get().splitView, stackedTimeframe: tf } }); get().syncContextWindow(); },

  // ---- Single (non-split) chart timeframe ----
  mainTimeframe: '1m',
  setMainTimeframe: (tf) => {
    keepLayout(set, get, { mainTimeframe: tf });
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
    const { boxes, activeZoneTags, tagDefinitions, displayTimezoneZone } = get();
    changeDrawings(get, set, { boxes: [...boxes, newBox(box, activeZoneTags, tagDefinitions, displayTimezoneZone)] });
  },
  updateBox: (id, updates) => {
    const label = updates.zoneTags && { label: boxLabel(updates.zoneTags, get().tagDefinitions) };
    changeDrawings(get, set, { boxes: withUpdate(get().boxes, id, { ...updates, ...label }) });
  },
  removeBox: (id) => changeDrawings(get, set, { boxes: without(get().boxes, id) }),
  setDrawingMode: (active) => set({ drawingMode: active }),
  setDrawingSettings: (settings) => set({
    drawingSettings: { ...get().drawingSettings, ...settings },
  }),

  // ---- Drawing Lines & Rays ----
  lines: [],
  rays: [],
  addLine: (line) => changeDrawings(get, set, { lines: [...get().lines, line] }),
  updateLine: (id, updates) => changeDrawings(get, set, { lines: withUpdate(get().lines, id, updates) }),
  removeLine: (id) => changeDrawings(get, set, { lines: without(get().lines, id) }),
  addRay: (ray) => changeDrawings(get, set, { rays: [...get().rays, ray] }),
  updateRay: (id, updates) => changeDrawings(get, set, { rays: withUpdate(get().rays, id, updates) }),
  removeRay: (id) => changeDrawings(get, set, { rays: without(get().rays, id) }),
  fibs: [],
  addFib: (fib) => changeDrawings(get, set, { fibs: [...get().fibs, fib] }),
  updateFib: (id, updates) => changeDrawings(get, set, { fibs: withUpdate(get().fibs, id, updates) }),
  removeFib: (id) => changeDrawings(get, set, { fibs: without(get().fibs, id) }),
  clearAllDrawings: () => changeDrawings(get, set, NO_DRAWINGS),

  emas: [],
  addEMA: (period, color, lineWidth, includeExtendedHours = true) => {
    const id = `ema-${period}-${Date.now()}`;
    changeEmas(get, set, [...get().emas, { id, period, color, lineWidth, visible: true, includeExtendedHours }]);
  },
  removeEMA: (id) => changeEmas(get, set, without(get().emas, id)),
  updateEMA: (id, updates) => changeEmas(get, set, withUpdate(get().emas, id, updates)),

  activeDrawingTool: null,
  setActiveDrawingTool: (tool) => {
    set({
      activeDrawingTool: tool,
      drawingMode: tool !== null,
    });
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
      if (get().backtest.isActive) {
        set(viewAt(get(), get().replayTime, dayStartingAt(get(), get().replayTime)));
      }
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

/** Save where replay is and the trades that changed with it, as one. Not awaited, so that replay does not
 *  wait for the server; a save that fails is tried again and shown (see serverStore.ts). */
function saveOpenBacktest(get: Get, ...trades: Trade[]): Promise<boolean> {
  const { openBacktest: open, replayTime } = get();
  return open ? saveBacktest(open.uid, { replayTime, trades }) : Promise.resolve(false);
}

let lastPromptId = 0;

/** Ask for notes, after any already being asked for. Replay does not play on meanwhile. */
function askForNotes(get: Get, set: Set, due: Omit<NotePrompt, 'id'>[]): void {
  if (!due.length) return;
  set({
    notePrompts: [...get().notePrompts, ...due.map(prompt => ({ ...prompt, id: ++lastPromptId }))],
    backtest: { ...get().backtest, isAutoPlaying: false },
  });
}

/** Show trades whose results were held back, as they are: one, or all of them. */
function releaseResults(get: Get, set: Set, uid?: string): void {
  const held = get().heldResults;
  const out = held.filter(t => uid === undefined || t.uid === uid);
  if (!out.length) return;
  set({ ...withTrade(get(), ...out), heldResults: held.filter(t => !out.includes(t)) });
}

/**
 * Change a saved trade with `change`, which is given it as it really is, and save it. Also while its
 * result is held back, which stays so.
 */
function changeTrade(get: Get, set: Set, uid: string, change: (trade: Trade) => Trade): Promise<boolean> {
  const held = get().heldResults.find(t => t.uid === uid);
  const shown = get().trades.find(t => t.uid === uid);
  if (!shown) return Promise.resolve(false);
  const changed = { ...change(held ?? shown), updatedAt: new Date() };
  if (held) {
    set({
      heldResults: get().heldResults.map(t => (t.uid === uid ? changed : t)),
      ...withTrade(get(), { ...asFilled(changed), updatedAt: changed.updatedAt }),
    });
  } else {
    set(withTrade(get(), changed));
  }
  return saveOpenBacktest(get, changed);
}

/** Change the open backtest's drawings and save them at once, so that they are on their way to the server
 *  under this backtest before the user can switch to another or close the page. */
function changeDrawings(get: Get, set: Set, change: Partial<BacktestDrawings>): void {
  const open = get().openBacktest;
  if (!open) return;   // a drawing must belong to one
  set(change);
  void saveDrawings(open.uid, drawingsIn(get()));
}

/** The same for the EMAs of its instrument. */
function changeEmas(get: Get, set: Set, emas: EMAConfig[]): void {
  const open = get().openBacktest;
  if (!open) return;
  set({ emas });
  saveEmas(open.symbol, emas);
}

const without = <T extends { id: string }>(items: T[], id: string) => items.filter(item => item.id !== id);
const withUpdate = <T extends { id: string }>(items: T[], id: string, updates: Partial<T>) =>
  items.map(item => item.id === id ? { ...item, ...updates } : item);

/** The trade lists with each changed trade in place of its older version, and the chosen trade with them:
 *  when it has closed, another open one takes its place. */
function withTrade(state: AppStore, ...changed: Trade[]): Pick<AppStore, 'trades' | 'activeTrade'> {
  const swap = (t: Trade) => changed.find(c => c.uid === t.uid) ?? t;
  const trades = state.trades.map(swap);
  return { trades, activeTrade: chosenTrade(trades, state.activeTrade?.uid) };
}

/** A trade with an edit made to it. It stays in its backtest, and can move to another playbook but never
 *  to none. */
function edited(trade: Trade, updates: Partial<Trade>, playbooks: Playbook[]): Trade {
  const { uid, backtestUid, datasetName, symbol, playbookUid, playbookName } = trade;
  const playbook = playbooks.find(p => p.uid === updates.playbookUid);
  return {
    ...trade, ...updates, uid, backtestUid, datasetName, symbol,
    ...(playbook ? inPlaybook(playbook) : { playbookUid, playbookName }),
  };
}

/** The open trade or waiting order with this uid. One whose result is held back has closed. */
function openTradeBy(state: AppStore, uid: string | undefined): Trade | null {
  if (state.heldResults.some(t => t.uid === uid)) return null;
  return openTrades(state.trades).find(t => t.uid === uid) ?? null;
}

/** Run one attempt to open a backtest, in turn with moves. Resolves to what went wrong, or null. */
async function tryToOpen(open: () => Promise<string | null>): Promise<string | null> {
  let problem: string | null = null;
  try {
    await takeTurn(async () => { problem = await open(); });
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e);
  }
  return problem;
}

/** Have an instrument's prices ready from this year on. Does nothing if it is the one in memory. */
async function loadInstrument(get: Get, symbol: string, year: number): Promise<void> {
  if (!get().availableTickers.some(t => t.symbol === symbol)) throw new Error(`There are no prices for ${symbol}.`);
  if (get().symbol !== symbol || get().selectedTicker?.symbol !== symbol) await get().selectTicker(symbol, year);
  if (stops !== stopsAtMove) throw STOPPED;
}

/** The start of the first day with prices from `start` on, in the chart's time zone. Null when there is none. */
async function findFirstDay(get: Get, symbol: string, start: number): Promise<number | null> {
  await loadInstrument(get, symbol, utcYear(start));
  const zone = get().displayTimezoneZone;
  for (const year of get().selectedTicker!.years.filter(y => y >= utcYear(start))) {
    await loadYear(get, year);
    const { candles } = get();
    const first = candles[lowerBoundByTime(candles, start)];
    if (first && utcYear(first.time) <= year) return zoneDayStart(zoneDateOf(first.time, zone), zone);
  }
  return null;
}

/** Show a backtest at its replay time, with its trades and drawings, and its instrument's EMAs. */
async function showBacktest(get: Get, set: Set, { backtest, trades, drawings }: LoadedBacktest): Promise<void> {
  const emas = await loadEmas(backtest.symbol);
  await loadInstrument(get, backtest.symbol, utcYear(backtest.replayTime));
  await loadDay(get, zoneDateOf(backtest.replayTime, get().displayTimezoneZone));
  const view = viewAt(get(), backtest.replayTime, dayStartingAt(get(), backtest.replayTime));
  if (!view.backtest) throw new Error(`There are no prices for ${backtest.symbol}.`);
  view.backtest.isAutoPlaying = false;   // it can have been started in the backtest shown before
  set({
    ...view,
    openBacktest: backtest,
    trades,
    ...drawings,
    emas,
    activeTrade: chosenTrade(trades, undefined),
    placement: { ...initialPlacement },
    replayNotice: null,
    notePrompts: [],
    heldResults: [],
  });
}

/** End a move here if the backtest was closed while it waited. */
function checkStillOpen(): void {
  if (stops !== stopsAtMove) throw STOPPED;
}

/**
 * Save on trades that they have screenshots, which the server now has. Throws when their backtest cannot be
 * read. In turn, because a backtest that is just being opened may have been read without it.
 */
async function markScreenshotted(get: Get, backtestUid: string, tradeUids: string[]): Promise<void> {
  await takeTurn(async () => {
    if (get().openBacktest?.uid !== backtestUid) {
      await flagSavedScreenshots(backtestUid, tradeUids);
      return;
    }
    for (const uid of tradeUids) {
      if (!get().trades.some(t => t.uid === uid)) {
        const saved = await serverReadTrade(uid);
        if (!saved || saved.deletedAt) continue;   // it is gone
        // The other browser can have added it since this page read the backtest.
        throw new Error('the open backtest does not have the trade');
      }
      await get().editTrade(uid, { hasScreenshots: true });
    }
  });
}

/**
 * The same, trying again until it is done or the backtest is gone. Resolves then, or after a first failure
 * that the server's being away does not explain, so that an import does not wait on it; the tries go on.
 */
function markWhenPossible(get: Get, backtestUid: string, tradeUids: string[]): Promise<void> {
  return new Promise(resolve => {
    void (async () => {
      let logged = false;
      for (;;) {
        try {
          await markScreenshotted(get, backtestUid, tradeUids);
          break;
        } catch (e) {
          if (isDeletedBacktest(backtestUid)) break;
          if (await checkServer() === 'ok') {
            if (!logged) console.error('[screenshots] not marked on the trade yet', e);
            logged = true;
            resolve();
          }
          await new Promise(next => setTimeout(next, MARK_RETRY_MS));
        }
      }
      resolve();
    })();
  });
}

/** Mark closed trades whose screenshots reached the server, when the page went before it could. */
async function markMissedScreenshots(get: Get, backtestUid: string, trades: Trade[]): Promise<void> {
  const unmarked = trades.filter(t => t.status === 'closed' && !t.hasScreenshots).map(t => t.uid);
  const has = await Promise.all(unmarked.map(serverHasScreenshots));
  const missed = unmarked.filter((_, i) => has[i]);
  if (missed.length > 0) await markWhenPossible(get, backtestUid, missed);
}

/** When something the user does happens, in market time: the start of the last minute shown. */
function marketTime({ candles, replayTime }: AppStore): number {
  return lastEnded(candles, replayTime)?.time ?? replayTime - 60;
}

/** Rate files being loaded, so that the drafts asking at once share one load. */
const rateLoads = new Map<string, Promise<boolean>>();

/** Add one year of a pair's prices to `rateCandles`, unless it is there. False if it could not be loaded. */
function loadRateYear({ symbol, dataPath }: { symbol: string; dataPath: string }, year: number): Promise<boolean> {
  const loaded = () => useStore.getState().rateCandles[symbol] ?? [];
  const has = () => loaded().some(c => new Date(c.time * 1000).getUTCFullYear() === year);
  if (has()) return Promise.resolve(true);
  const key = `${symbol}/${year}`;
  let load = rateLoads.get(key);
  if (!load) {
    load = loadYearData(dataPath, year).then(more => {
      if (!has()) {
        const { rateCandles } = useStore.getState();
        useStore.setState({ rateCandles: { ...rateCandles, [symbol]: [...loaded(), ...more].sort((a, b) => a.time - b.time) } });
      }
      return true;
    }, e => {
      console.error('[rates] could not load prices', e);
      return false;
    }).finally(() => rateLoads.delete(key));
    rateLoads.set(key, load);
  }
  return load;
}

/** The pair that prices the open backtest's currency in US dollars, with what is loaded of its prices. */
function ratePairOf(state: AppStore): { invert: boolean; candles: Candle[] } | null {
  const symbol = state.openBacktest?.symbol;
  if (!symbol) return null;
  const pair = ratePairFor(contractOf(symbol).quote, symbol, state.availableTickers.map(t => t.symbol));
  return pair && { invert: pair.invert, candles: state.rateCandles[pair.symbol] ?? [] };
}

/** What sizes are worked out with in the open backtest, at the replay time. */
export function moneyOf(state: AppStore): Money {
  const symbol = state.openBacktest?.symbol ?? '';
  return {
    contract: contractOf(symbol),
    usdPerQuote: usdPerQuoteAt(symbol, state.replayTime, state.candles, ratePairOf(state)),
    riskAmount: state.openBacktest?.riskAmount,
  };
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
  const open = openTrades(get().trades);
  if (!open.length) return false;
  const text = open.length > 1
    ? `Close or cancel all ${open.length} open trades and waiting orders before going back.`
    : open[0].status === 'pending'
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
    // At the start of a day, replay is past the last candle shown. Step back from that candle.
    const lastShown = state.candles[countEnded(state.candles, state.replayTime) - 1];
    const from = lastShown ? candleEnd(lastShown) : state.replayTime;
    const found = previousClose(state.candles, from, t => stepSpan(state, t), c => isOnChart(state, c));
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

/** The day with prices that starts exactly at a time, if one does. Without it, viewAt would show the day
 *  before when prices run through midnight, as it should only while stepping. */
function dayStartingAt({ backtest, displayTimezoneZone: zone }: AppStore, time: number): string | undefined {
  const date = zoneDateOf(time, zone);
  return time === zoneDayStart(date, zone) && backtest.availableDates.includes(date) ? date : undefined;
}

/**
 * What the charts and day controls show at a replay time. `date` names a day to open that may have no
 * candle shown yet; the replay time is then at least the start of it, so that a saved backtest opens on
 * that day again. Otherwise the day is the one the last shown candle falls on.
 */
function viewAt(state: AppStore, time: number, date?: string): Partial<AppStore> {
  const { candles, backtest, previousDayCount, displayTimezoneZone: zone } = state;
  if (candles.length === 0) return {};
  const replayTime = date ? Math.max(time, zoneDayStart(date, zone)) : time;
  const lastShown = lastEnded(candles, replayTime);
  const ownDate = zoneDateOf(replayTime, zone);
  const isPastLastShown = !lastShown || replayTime > candleEnd(lastShown);
  const currentDate = date
    ?? (isPastLastShown && backtest.availableDates.includes(ownDate) ? ownDate : zoneDateOf((lastShown ?? candles[0]).time, zone));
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

/** Open a day at its start. No trade may be open. */
async function jumpToDay(get: Get, set: Set, date: string): Promise<void> {
  const { candles, displayTimezoneZone } = get();
  const dayStart = zoneDayStart(date, displayTimezoneZone);
  const before = candles[lowerBoundByTime(candles, dayStart) - 1];
  set({ backtest: { ...get().backtest, isAutoPlaying: false } });
  const from = get().replayTime;
  const view = viewAt(get(), before ? candleEnd(before) : dayStart, date);
  const raised = raisedPotentialMaxRR(get().trades, candles, from, view.replayTime ?? from, displayTimezoneZone);
  set({
    ...view,
    ...withTrade(get(), ...raised),
    activeTrade: null, placement: { ...initialPlacement },
  });
  saveOpenBacktest(get, ...raised);
}

async function goToDay(get: Get, set: Set, date: string): Promise<void> {
  // The calendar can hand us a weekend or holiday — use the nearest date with prices. Look again once
  // the year is loaded, because its dates are only certain then.
  const nearest = (to: string): string | undefined => get().backtest.availableDates[nearestDateIndex(get().backtest.availableDates, to)];
  const wanted = nearest(date);
  if (!wanted) return;
  await loadDay(get, wanted);
  const target = nearest(wanted)!;
  checkStillOpen();
  releaseResults(get, set);
  const dayStart = zoneDayStart(target, get().displayTimezoneZone);

  if (get().backtest.isActive && dayStart < get().replayTime && refuseToGoBack(get, set)) return;
  if (!get().backtest.isActive || !openTrades(get().trades).length) {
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
 * Move replay forward to `until`, checking the open trades at every minute on the way and stopping at
 * the first minute that closes any of them. The years in between must be loaded. `date` is the day to open when
 * replay gets all the way; see viewAt.
 */
async function moveForward(get: Get, set: Set, until: number, date?: string): Promise<void> {
  checkStillOpen();
  releaseResults(get, set);
  // Nothing is awaited from here until the new state is set, so no trade can change under the check.
  const state = get();
  const { candles, displayTimezoneZone: zone } = state;
  const from = countEnded(candles, state.replayTime);
  const to = Math.max(from, countEnded(candles, until));

  const before = openTrades(state.trades);
  const passed = before.length ? passMinutes(before, candles, from, to) : { trades: [], end: to };
  const { end } = passed;
  const changed = passed.trades
    .filter((trade, i) => trade !== before[i])
    .map(trade => (trade.status === 'closed'
      ? withExitDetails(trade, state.boxes, potentialMaxRRAt(trade, candles, candleEnd(candles[end - 1]), zone))
      : trade));
  const closed = changed.filter(t => t.status === 'closed');
  // A stop can close one entry and leave the trade open. Replay stops for that too.
  const stoppedOut = changed.filter(t => t.status === 'active' && gaveUp(before.find(b => b.uid === t.uid)!, t));
  const due = notesDue(before, changed);
  // Replay stops for a fill too, so each trade with a note due stopped it.
  const stopped = due.length > 0;
  // One that filled and closed in this minute shows as open until its entry note has been asked for.
  const held = closed.filter(t => before.find(b => b.uid === t.uid)!.status === 'pending');
  const shown = changed.map(t => (held.includes(t) ? asFilled(t) : t));

  const view = viewAt(state, end > from ? candleEnd(candles[end - 1]) : state.replayTime, stopped ? undefined : date);
  const newDay = view.backtest?.currentDate !== state.backtest.currentDate;
  // The charts re-fit when the history changes, so keep the same array within a day.
  if (!newDay) delete view.previousDaysCandles;
  if (stopped && view.backtest) view.backtest.isAutoPlaying = false;
  const raised = raisedPotentialMaxRR(
    state.trades.filter(t => !isOpen(t)), candles, state.replayTime, view.replayTime ?? state.replayTime, zone);
  set({
    ...view,
    ...(newDay && { placement: { ...initialPlacement } }),
    ...withTrade(state, ...shown, ...raised),
    heldResults: held,
  });
  saveOpenBacktest(get, ...changed, ...raised);
  askForNotes(get, set, due);
  followLastPrice(get, set, lastEnded(candles, state.replayTime)?.close);
  if (stoppedOut.length) {
    const text = stoppedOut.map(t => `A stop closed part of the ${t.direction} trade. ${t.currentSize.toFixed(2)} lots stays open.`);
    set({ replayNotice: { text: text.join(' ') } });
  }

  for (const trade of closed) get().captureScreenshotsForTrade(trade);   // fire-and-forget (off-screen render + save)
}

/** An addition happens at once, so its price follows the last one shown until another is typed or dragged. */
function followLastPrice(get: Get, set: Set, before: number | undefined): void {
  const { placement, candles, replayTime, openBacktest: open } = get();
  const last = lastEnded(candles, replayTime)?.close;
  if (!open || !placement.addTo || placement.entryPrice === undefined || before === undefined || last === undefined) return;
  if (atLastPrice(placement.entryPrice, before, open.symbol)) {
    set({ placement: { ...placement, entryPrice: roundPrice(last, open.symbol) } });
  }
}

/** Add what is only known once a trade has closed: the drawn zones its exit fell in, and the most it
 *  could have made by then. */
function withExitDetails(trade: Trade, boxes: ChartBox[], potentialMaxRR: number): Trade {
  const metadata = trade.metadata || { patternTags: [], entryZoneTags: [], exitZoneTags: [], interactionTags: [] };
  const zoneTags = detectZoneTags(trade.exitPrice!, trade.exitTime!, boxes);
  return {
    ...trade,
    metadata: { ...metadata, exitZoneTags: [...new Set([...(metadata.exitZoneTags || []), ...zoneTags])] },
    potentialMaxRR,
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

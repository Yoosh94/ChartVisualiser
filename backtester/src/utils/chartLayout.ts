// The charts as the user left them, remembered in this browser so that a reload shows them again.

import type { ChartShares, SplitViewConfig, Timeframe } from '../types';
import { dbLoadSetting, dbSaveSetting } from '../db/database';
import { TIMEFRAMES } from './aggregation';
import type { LayoutKey } from './chartSizes';

export interface ChartLayout {
  splitView: SplitViewConfig;
  /** The timeframe of the chart when there is only one. */
  mainTimeframe: Timeframe;
}

const SETTING = 'chartLayout';
const LAYOUT_KEYS: LayoutKey[] = ['2', '3-left', '3-right'];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isTimeframe = (value: unknown): value is Timeframe => (TIMEFRAMES as readonly unknown[]).includes(value);
const isShare = (value: unknown): value is number => typeof value === 'number' && value > 0 && value < 1;

function readSizes(saved: unknown): SplitViewConfig['sizes'] | null {
  if (!isRecord(saved)) return null;
  const sizes: Partial<Record<LayoutKey, ChartShares>> = {};
  for (const key of LAYOUT_KEYS) {
    const shares = saved[key];
    if (shares === undefined) continue;
    if (!isRecord(shares) || !isShare(shares.columns) || !isShare(shares.rows)) return null;
    sizes[key] = { columns: shares.columns, rows: shares.rows };
  }
  return sizes;
}

/** A saved layout, or null when any part of it cannot be read. */
export function readChartLayout(saved: unknown): ChartLayout | null {
  if (!isRecord(saved) || !isRecord(saved.splitView) || !isTimeframe(saved.mainTimeframe)) return null;
  const { enabled, leftTimeframe, rightTimeframe, panes, stackedSide, stackedTimeframe, sizes: savedSizes } = saved.splitView;
  if (typeof enabled !== 'boolean' || (panes !== 2 && panes !== 3)) return null;
  if (stackedSide !== 'left' && stackedSide !== 'right') return null;
  if (!isTimeframe(leftTimeframe) || !isTimeframe(rightTimeframe) || !isTimeframe(stackedTimeframe)) return null;
  const sizes = savedSizes === undefined ? undefined : readSizes(savedSizes);
  if (sizes === null) return null;
  return {
    mainTimeframe: saved.mainTimeframe,
    splitView: { enabled, leftTimeframe, rightTimeframe, panes, stackedSide, stackedTimeframe, ...(sizes && { sizes }) },
  };
}

/** The layout last saved in this browser, or null when there is none that can be read. */
export const loadChartLayout = (): Promise<ChartLayout | null> =>
  dbLoadSetting<unknown>(SETTING).then(readChartLayout).catch(() => null);

/** Remember the layout. The charts stay as they are if the browser cannot store it. */
export function saveChartLayout({ splitView, mainTimeframe }: ChartLayout): void {
  dbSaveSetting(SETTING, { splitView, mainTimeframe }).catch(() => {});
}

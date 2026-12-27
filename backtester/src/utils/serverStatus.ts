// What the app knows about the server and about changes that have not reached it. ServerNotice shows it.

import { create } from 'zustand';

/** Lowest server version this app can save backtests, drawings, EMAs and playbooks to. Keep in step with STORE_VERSION in server/index.mjs. */
const STORE_VERSION = 11;

export type Connection =
  | 'unknown'
  | 'ok'
  | 'down'
  /** Running, but started from an older version of the code than the app. */
  | 'outdated';

interface ServerStatus {
  connection: Connection;
  /** Why today's backup is missing, or null. */
  backupError: string | null;
  /** Why the server could not convert the saved trades, or null. */
  conversionError: string | null;
  /** Whether the failed conversion is known to have changed no trade. */
  conversionChangedNothing: boolean;
  /** Changes that failed to save and are still being tried. */
  unsaved: number;
  /** Changes the server refused because they were made from an older copy. */
  refused: number;
  /** Changes the server refused because their backtest was deleted in another window. */
  deleted: number;
  /** Why trades without a backtest could not be removed, or null. */
  removalError: string | null;
  /** The same for drawings. */
  drawingRemovalError: string | null;
  /** Why this browser's copies of trades and screenshots could not be removed, or null. */
  copiesError: string | null;
  /** Why the old tags could not be removed, or null. */
  oldTagsError: string | null;
  /** Why this browser's playbooks could not be moved to the server, or null. */
  playbookMoveError: string | null;
  /** Why this browser's old database could not be removed, or null. */
  databaseError: string | null;
}

export const useServerStatus = create<ServerStatus>(() => ({
  connection: 'unknown', backupError: null, conversionError: null, conversionChangedNothing: false, unsaved: 0, refused: 0, deleted: 0, removalError: null, drawingRemovalError: null,
  copiesError: null, oldTagsError: null,
  playbookMoveError: null, databaseError: null,
}));

let checking: Promise<Connection> | null = null;

/** Ask the server how it is. Callers at the same time share one request. */
export function checkServer(): Promise<Connection> {
  checking ??= (async () => {
    let connection: Connection = 'down';
    let backupError: string | null = null;
    let conversionError: string | null = null;
    let conversionChangedNothing = false;
    try {
      const resp = await fetch('/api/health', { signal: AbortSignal.timeout(5000) });
      if (resp.ok) {
        const health = (await resp.json()) as { storeVersion?: number; backupError?: string | null; conversionError?: string | null; conversionChangedNothing?: boolean };
        connection = (health.storeVersion ?? 0) >= STORE_VERSION ? 'ok' : 'outdated';
        backupError = health.backupError ?? null;
        conversionError = health.conversionError ?? null;
        conversionChangedNothing = health.conversionChangedNothing ?? false;
      }
    } catch {
      // No answer: it is down.
    }
    useServerStatus.setState({ connection, backupError, conversionError, conversionChangedNothing });
    return connection;
  })().finally(() => { checking = null; });
  return checking;
}

// This browser's display choices, kept in localStorage. Each Chrome profile has its own. Nothing else is
// saved in the browser: the records are on the server only.
//
// They used to be in the browser's database. Each is copied from there the first time it is asked for, and
// all of them before that database is removed.

import { withOldDatabase, type BacktesterDB } from '../db/database';

const PREFIX = 'backtester:';
/** What is carried over from the old database: the display choices, and that loose trades are gone. */
export const PREFERENCES = [
  'displayTimezone', 'chartLayout', 'contextDaysByTimeframe', 'autoScreenshotOnClose', 'sessionSwitches', 'timePresets',
  'looseTradesRemoved',
];

/** Copy what localStorage lacks. A choice made since then is never replaced. Throws when one cannot be kept. */
export async function keepPreferences(db: BacktesterDB): Promise<void> {
  for (const key of PREFERENCES) {
    const record = await db.settings.get(key);
    if (record?.value === undefined || localStorage.getItem(PREFIX + key) !== null) continue;
    localStorage.setItem(PREFIX + key, JSON.stringify(record.value));
  }
}

function read<T>(key: string): T | null | undefined {
  const text = localStorage.getItem(PREFIX + key);
  return text === null ? undefined : JSON.parse(text) as T;
}

let copying: Promise<void> | null = null;

/** Callers at the same time share one look at the old database. */
function copyFromOldDatabase(): Promise<void> {
  copying ??= withOldDatabase(async db => { if (db) await keepPreferences(db); }).finally(() => { copying = null; });
  return copying;
}

/** A saved choice, or null when there is none that can be read. */
export async function loadPreference<T>(key: string): Promise<T | null> {
  try {
    const saved = read<T>(key);
    if (saved !== undefined) return saved;
    await copyFromOldDatabase();
    return read<T>(key) ?? null;
  } catch {
    return null;
  }
}

/** Remember a choice. The app carries on if the browser cannot store it. */
export function savePreference(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // It stays for this page only.
  }
}

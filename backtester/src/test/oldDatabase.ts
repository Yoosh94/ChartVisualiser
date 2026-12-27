// A browser's database as the older app left it, for tests to fill and read. Using it creates it.

import { BacktesterDB, type SettingsRecord } from '../db/database';

export const db = new BacktesterDB();

export const dbSaveSetting = async (key: string, value: unknown) => { await db.settings.put({ key, value } satisfies SettingsRecord); };
export const dbLoadSetting = async <T>(key: string): Promise<T | null> => ((await db.settings.get(key))?.value as T) ?? null;

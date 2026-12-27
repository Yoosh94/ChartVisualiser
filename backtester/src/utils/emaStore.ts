// The EMAs on each instrument's charts, whichever backtest is open. Their only saved copy is on the
// server, as emas/<symbol>.
//
// They used to be saved inside the instrument's drawings, on the server and in each browser. Those records
// are removed (looseDrawings.ts), so the EMAs in them must be on the server in their new place first.

import type { EMAConfig } from '../types';
import { withOldDatabase } from '../db/database';
import { serverListByKey, serverLoadVersioned, serverPutVersionedOnce, serverSaveVersioned, whenSaved } from './serverStore';

const EMAS = 'emas';
/** Where instruments' drawings were saved before they belonged to backtests. */
export const OLD_DRAWINGS = 'drawings';

interface SavedEmas { emas: EMAConfig[] }

/** Each instrument's EMAs as last loaded or changed on this page. */
const latest = new Map<string, EMAConfig[]>();
let carrying: Promise<void> | null = null;

/** An instrument's record from before backtests kept their own drawings. */
export type OldDrawings = Partial<SavedEmas>;

/** Bring the EMAs in these old records, the server's and this browser's, to their new place. Never replaces
 *  any that are there already. Throws unless the server confirms all of it. */
export async function carryOverEmasIn(onServer: Record<string, OldDrawings>, here: { symbol: string; data: OldDrawings }[]): Promise<void> {
  // The server's copy is the one every browser showed, so it goes first, also when it says there are none.
  // A browser's copy counts only for an instrument the server knows nothing about, and only if it has
  // EMAs: another browser may still bring some.
  const found: [string, EMAConfig[]][] = [
    ...Object.entries(onServer).flatMap(([symbol, old]): [string, EMAConfig[]][] => old?.emas ? [[symbol, old.emas]] : []),
    ...here.flatMap(({ symbol, data }): [string, EMAConfig[]][] =>
      data?.emas?.length && !onServer[symbol]?.emas ? [[symbol, data.emas]] : []),
  ];
  const moved = found.length > 0 ? await serverListByKey<SavedEmas>(EMAS) : {};
  if (!moved) throw new Error('The saved EMA settings could not be loaded.');
  for (const [symbol, emas] of found) {
    // The server refuses it if the other profile has brought some meanwhile, which is as good.
    if (!moved[symbol] && await serverPutVersionedOnce(EMAS, symbol, { emas }) === 'failed') throw new Error('The EMA settings could not be saved.');
  }
}

/** The same for all old records there are. Done once per page. */
function carryOverEmas(): Promise<void> {
  carrying ??= (async () => {
    const onServer = await serverListByKey<OldDrawings>(OLD_DRAWINGS);
    if (!onServer) throw new Error('The saved EMA settings could not be loaded.');
    await carryOverEmasIn(onServer, await withOldDatabase(async db => db ? db.drawings.toArray() : []));
  })().catch(e => {
    carrying = null;
    throw e;
  });
  return carrying;
}

/** An instrument's EMAs, with any change of this page that is not saved. Throws when the server cannot say. */
export async function loadEmas(symbol: string): Promise<EMAConfig[]> {
  await carryOverEmas();   // first, or a change made here would take the place of the old ones
  if (!(await whenSaved(EMAS, symbol))) return latest.get(symbol) ?? [];
  const saved = await serverLoadVersioned<SavedEmas>(EMAS, symbol);
  latest.set(symbol, saved?.emas ?? []);
  return latest.get(symbol)!;
}

export function saveEmas(symbol: string, emas: EMAConfig[]): void {
  latest.set(symbol, emas);
  void serverSaveVersioned(EMAS, symbol, { emas });
}

/** Forget everything, as a page reload does (tests). */
export function resetEmaStore(): void {
  latest.clear();
  carrying = null;
}

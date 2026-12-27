import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from './useStore';
import { dbLoadSetting, dbSaveSetting } from '../db/database';
import { makeBacktest } from '../test/backtests';

const initial = useStore.getState();
const s = () => useStore.getState();

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no server in tests')));
  useStore.setState({ ...initial, symbol: 'GOLD_DUKA', openBacktest: makeBacktest(), displayTimezoneName: 'GMT', displayTimezoneZone: 'Europe/London' }, true);
  await dbSaveSetting('sessionSwitches', null);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('session switches', () => {
  it('change one session and are kept for the next visit', async () => {
    expect(s().sessionSwitches).toEqual({ asia: true, london: true, newYork: true });
    s().toggleSession('london');
    expect(s().sessionSwitches).toEqual({ asia: true, london: false, newYork: true });
    await vi.waitFor(async () => expect(await dbLoadSetting('sessionSwitches')).toEqual({ asia: true, london: false, newYork: true }));

    useStore.setState({ sessionSwitches: initial.sessionSwitches });
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('manifest')) return new Response(JSON.stringify({ tickers: [] }));
      throw new TypeError('no server in tests');
    }));
    await s().loadManifest();
    expect(s().sessionSwitches.london).toBe(false);
    s().toggleSession('london');
    expect(s().sessionSwitches).toEqual({ asia: true, london: true, newYork: true });
  });
});

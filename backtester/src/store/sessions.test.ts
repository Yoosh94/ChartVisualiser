import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from './useStore';
import { dbLoadSetting, dbSaveSetting } from '../db/database';
import { makeBacktest } from '../test/backtests';
import type { ChartBox } from '../types';

const initial = useStore.getState();
const s = () => useStore.getState();

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('no server in tests')));
  useStore.setState({ ...initial, symbol: 'GOLD_DUKA', openBacktest: makeBacktest(), displayTimezoneName: 'GMT', displayTimezoneZone: 'Europe/London' }, true);
  await dbSaveSetting('sessionSwitches', null);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('session tags on a drawing', () => {
  const tagsAt = (iso: string) => {
    const startTime = Date.parse(iso) / 1000;
    const box: ChartBox = {
      id: iso, startTime, endTime: startTime + 3600, startPrice: 1, endPrice: 2,
      fillColor: '#fff', borderColor: '#fff', opacity: 0.1, syncAcrossCharts: true,
    };
    s().addBox(box);
    return s().boxes.find(b => b.id === iso)!.zoneTags;
  };

  it('uses the marked session hours, and leaves AM and PM as they were', () => {
    // London is on UTC in January.
    expect(tagsAt('2024-01-10T07:30:00Z')).toEqual(['am-session']);
    expect(tagsAt('2024-01-10T14:00:00Z')).toEqual(['london-session', 'pm-session']);
    expect(tagsAt('2024-01-10T16:15:00Z')).toEqual(['london-session', 'us-session', 'pm-session']);
  });
});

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

import { beforeEach, describe, expect, it } from 'vitest';
import { useStore } from '../../store/useStore';
import type { ChartBox, Trade } from '../../types';
import { gatherContext } from './analyzeContext';

const at = (iso: string) => Date.parse(iso) / 1000;
const bar = (iso: string) => ({ time: at(iso), open: 1, high: 1, low: 1, close: 1 });

const initial = useStore.getState();
beforeEach(() => useStore.setState(initial, true));

describe('times sent to the AI', () => {
  it('use the offset in force at each one, across the Sydney clock change of 6 October 2024', () => {
    useStore.setState({
      previousDaysCandles: [bar('2024-10-04T01:00:00Z')],
      replayTime: at('2024-10-07T01:01:00Z'),
      visibleCandles: [bar('2024-10-07T01:00:00Z')],
      boxes: [{ id: 'b', startTime: at('2024-10-04T01:00:00Z'), endTime: at('2024-10-04T02:00:00Z'), startPrice: 1, endPrice: 2 } as ChartBox],
      activeTrade: { direction: 'long', entryPrice: 1, stopLoss: 0, status: 'active', entryTime: at('2024-10-04T01:00:00Z') } as Trade,
    });

    const context = gatherContext();

    expect(context.window.map((c) => c.t)).toEqual(['2024-10-04 11:00 (Fri)', '2024-10-07 12:00 (Mon)']);
    expect(context.now).toBe('2024-10-07 12:00 (Mon)');
    expect(context.zones[0]).toContain('2024-10-04 11:00 (Fri)');
    expect(context.activeTrade).toContain('2024-10-04 11:00 (Fri)');
  });
});

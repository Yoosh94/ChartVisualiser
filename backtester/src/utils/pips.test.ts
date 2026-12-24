// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { baseSymbol, pipSpec, pricePrecision, priceFormatFor, measureMove, formatPips, formatPoints, formatSpan } from './pips';

describe('baseSymbol', () => {
  it('drops the data-source suffix', () => {
    expect(baseSymbol('GOLD_DUKA')).toBe('GOLD');
    expect(baseSymbol('EURUSD_YAHOO')).toBe('EURUSD');
    expect(baseSymbol('TSLA_IB')).toBe('TSLA');
  });

  it('survives junk input', () => {
    expect(baseSymbol('')).toBe('');
    expect(baseSymbol('  gold_duka ')).toBe('GOLD');
  });
});

describe('pipSpec', () => {
  it('uses the metal convention for gold — the case this tool is for', () => {
    expect(pipSpec('GOLD_DUKA')).toMatchObject({ size: 0.01, basis: 'metal' });
    expect(pipSpec('XAUUSD')).toMatchObject({ size: 0.01, basis: 'metal' });
  });

  it('treats an index pip as one point', () => {
    expect(pipSpec('JP225_DUKA')).toMatchObject({ size: 1, basis: 'index' });
    expect(pipSpec('NAS100_DUKA')).toMatchObject({ size: 1, basis: 'index' });
    expect(pipSpec('DOW30_DUKA')).toMatchObject({ size: 1, basis: 'index' });
  });

  it('separates JPY crosses from other FX pairs', () => {
    expect(pipSpec('USDJPY_YAHOO')).toMatchObject({ size: 0.01, basis: 'jpy-pair' });
    expect(pipSpec('EURUSD_YAHOO')).toMatchObject({ size: 0.0001, basis: 'fx-pair' });
    expect(pipSpec('GBPUSD_YAHOO')).toMatchObject({ size: 0.0001, basis: 'fx-pair' });
  });

  it('falls back to cents for an equity or an unknown symbol', () => {
    expect(pipSpec('TSLA_IB')).toMatchObject({ size: 0.01, basis: 'equity' });
    expect(pipSpec('SOMETHING_ODD')).toMatchObject({ size: 0.01, basis: 'equity' });
  });
});

describe('pricePrecision', () => {
  it('shows forex to a tenth of a pip', () => {
    expect(pricePrecision('EURUSD_DUKA')).toBe(5);
    expect(pricePrecision('GBPUSD_YAHOO')).toBe(5);
    expect((1.08345).toFixed(pricePrecision('EURUSD_DUKA'))).toBe('1.08345');
  });

  it('shows JPY crosses to 3 dp, as they are quoted', () => {
    expect(pricePrecision('USDJPY_DUKA')).toBe(3);
    expect(pricePrecision('GBPJPY_DUKA')).toBe(3);
    expect((157.565).toFixed(pricePrecision('USDJPY_DUKA'))).toBe('157.565');
  });

  it('keeps the 2 dp default for everything that is not forex', () => {
    expect(pricePrecision('GOLD_DUKA')).toBe(2);
    expect(pricePrecision('JP225_DUKA')).toBe(2);
    expect(pricePrecision('TSLA_IB')).toBe(2);
    expect(pricePrecision('')).toBe(2);
  });
});

describe('priceFormatFor', () => {
  it('pairs the precision with a matching minimum move', () => {
    expect(priceFormatFor('EURUSD_DUKA')).toEqual({ type: 'price', precision: 5, minMove: 0.00001 });
    expect(priceFormatFor('USDJPY_DUKA')).toEqual({ type: 'price', precision: 3, minMove: 0.001 });
  });

  it('matches the chart library default for non-forex, so switching back restores it', () => {
    expect(priceFormatFor('JP225_DUKA')).toEqual({ type: 'price', precision: 2, minMove: 0.01 });
  });
});

describe('measureMove', () => {
  it('counts a $12.50 gold move as 1250 pips', () => {
    // The headline case: gold quoted to 2dp, 1 pip = $0.01.
    const m = measureMove({ time: 0, price: 2650.00 }, { time: 3600, price: 2662.50 }, 'GOLD_DUKA');

    expect(m.points).toBeCloseTo(12.5, 6);
    expect(m.pips).toBeCloseTo(1250, 6);
    expect(m.up).toBe(true);
    expect(m.seconds).toBe(3600);
  });

  it('signs a move down', () => {
    const m = measureMove({ time: 0, price: 2662.50 }, { time: 600, price: 2650.00 }, 'GOLD_DUKA');

    expect(m.pips).toBeCloseTo(-1250, 6);
    expect(m.up).toBe(false);
  });

  it('counts an index move in points', () => {
    const m = measureMove({ time: 0, price: 65000 }, { time: 60, price: 65120 }, 'JP225_DUKA');

    expect(m.pips).toBeCloseTo(120, 6);
    expect(m.points).toBeCloseTo(120, 6);
  });

  it('counts an FX move in 0.0001 pips', () => {
    const m = measureMove({ time: 0, price: 1.0850 }, { time: 60, price: 1.0875 }, 'EURUSD_YAHOO');

    expect(m.pips).toBeCloseTo(25, 4);
  });

  it('computes percent against the start price', () => {
    const m = measureMove({ time: 0, price: 100 }, { time: 60, price: 110 }, 'TSLA_IB');

    expect(m.percent).toBeCloseTo(10, 6);
  });

  it('returns 0% rather than Infinity for a zero start price', () => {
    const m = measureMove({ time: 0, price: 0 }, { time: 60, price: 5 }, 'TSLA_IB');

    expect(m.percent).toBe(0);
  });

  it('reports the span regardless of which anchor came first', () => {
    const forward = measureMove({ time: 100, price: 1 }, { time: 400, price: 2 }, 'GOLD_DUKA');
    const backward = measureMove({ time: 400, price: 1 }, { time: 100, price: 2 }, 'GOLD_DUKA');

    expect(forward.seconds).toBe(300);
    expect(backward.seconds).toBe(300);
  });
});

describe('formatPips', () => {
  it('drops decimals as the count grows', () => {
    expect(formatPips(1250)).toBe('+1250');
    expect(formatPips(42.35)).toBe('+42.4');
    expect(formatPips(3.125)).toBe('+3.13');
  });

  it('marks a negative move with a real minus sign', () => {
    expect(formatPips(-1250)).toBe('−1250');
  });
});

describe('formatPoints', () => {
  it('matches precision to the instrument tick', () => {
    expect(formatPoints(12.5, pipSpec('GOLD_DUKA'))).toBe('+12.50');
    expect(formatPoints(120, pipSpec('JP225_DUKA'))).toBe('+120.00');
    expect(formatPoints(0.0025, pipSpec('EURUSD_YAHOO'))).toBe('+0.0025');
  });
});

describe('formatSpan', () => {
  it('scales the unit to the duration', () => {
    expect(formatSpan(30)).toBe('30s');
    expect(formatSpan(45 * 60)).toBe('45m');
    expect(formatSpan(2 * 3600 + 15 * 60)).toBe('2h 15m');
    expect(formatSpan(3 * 3600)).toBe('3h');
    expect(formatSpan(26 * 3600)).toBe('1d 2h');
  });
});

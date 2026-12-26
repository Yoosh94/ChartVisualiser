import { describe, expect, it } from 'vitest';
import { contractOf, ratePairFor, roundDownLots, sizeEntry, sizeProblem, usdPerQuoteAt } from './lots';

const gold = contractOf('GOLD_DUKA');
const size = (over: Partial<Parameters<typeof sizeEntry>[0]>) =>
  sizeEntry({ entry: 2000, stop: 1990, contract: gold, usdPerQuote: 1, riskAmount: 100, chosenRisk: 0.7, ...over })!;

describe('one lot', () => {
  it.each([
    ['EURUSD_DUKA', 100_000, 'USD'], ['USDJPY_YAHOO', 100_000, 'JPY'], ['EURGBP_DUKA', 100_000, 'GBP'],
    ['GOLD_DUKA', 100, 'USD'], ['XAUUSD_X', 100, 'USD'], ['SILVER_DUKA', 5000, 'USD'], ['WTI_DUKA', 1000, 'USD'],
    ['SPX500_DUKA', 1, 'USD'], ['DOW30_DUKA', 1, 'USD'], ['JP225_DUKA', 1, 'JPY'], ['TSLA_IB', 1, 'USD'],
  ])('of %s is %d units, priced in %s', (symbol, units, quote) => {
    expect(contractOf(symbol)).toEqual({ size: units, quote });
  });
});

describe('size from the R', () => {
  it('loses 0.7R at the stop, and doubles when the distance halves', () => {
    expect(size({})).toEqual({ size: 0.07, risk: 0.7 });
    expect(size({ stop: 1995 })).toEqual({ size: 0.14, risk: 0.7 });
  });

  it('is rounded down, and records the R the rounded size risks', () => {
    // 0.7R of $100 with a stop 2.95 away is 0.2372... lots.
    expect(size({ stop: 1997.05 })).toEqual({ size: 0.23, risk: 0.6785 });
  });

  it('does not lose a step to float dust', () => {
    // 1.08500 - 1.08300 is a shade over 0.002.
    expect(sizeEntry({ entry: 1.085, stop: 1.083, contract: contractOf('EURUSD_DUKA'), usdPerQuote: 1, riskAmount: 200, chosenRisk: 1 })!.size).toBe(1);
  });

  it('follows a typed size the other way', () => {
    expect(size({ size: 0.35 })).toEqual({ size: 0.35, risk: 3.5 });
  });

  it('counts in US dollars through the rate', () => {
    // Nikkei: 1 yen per point per lot, 100 points of stop, 150 yen to the dollar: $0.6667 a lot.
    expect(sizeEntry({ entry: 38000, stop: 37900, contract: contractOf('JP225_DUKA'), usdPerQuote: 1 / 150, riskAmount: 100, chosenRisk: 1 })!.size).toBe(150);
  });

  it('gives nothing without a distance', () => {
    expect(sizeEntry({ entry: 5, stop: 5, contract: gold, usdPerQuote: 1, riskAmount: 100, chosenRisk: 1 })).toBeNull();
  });

  it('refuses less than 0.01 lots, never rounding up', () => {
    // 0.4R with a stop 100 away is 0.004 lots.
    const small = size({ stop: 1900, chosenRisk: 0.4 });
    expect(small.size).toBe(0);
    expect(sizeProblem(small.size)).toBe('0.01 lots is the smallest size.');
    expect(sizeProblem(0.005)).toBe('0.01 lots is the smallest size.');
    expect(sizeProblem(0.015)).toBe('Sizes go up in steps of 0.01 lots.');
    expect([sizeProblem(0.01), sizeProblem(0.29), roundDownLots(0.29)]).toEqual([null, null, 0.29]);
  });
});

describe('the rate to US dollars', () => {
  const bar = (time: number, close: number) => ({ time, open: close, high: close, low: close, close });
  const yen = [bar(0, 150), bar(60, 160), bar(120, 999)];

  it('is the last price that had ended by the replay time, never a later one', () => {
    expect(usdPerQuoteAt('USDJPY_DUKA', 120, yen, null)).toBe(1 / 160);
    expect(usdPerQuoteAt('JP225_DUKA', 119, [], { invert: true, candles: yen })).toBe(1 / 150);
    expect(usdPerQuoteAt('EURGBP_DUKA', 60, [], { invert: false, candles: [bar(0, 1.25)] })).toBe(1.25);
    expect(usdPerQuoteAt('EURUSD_DUKA', 0, [], null)).toBe(1);
  });

  it('is none when no price reaches the replay time', () => {
    expect(usdPerQuoteAt('JP225_DUKA', 30, [], { invert: true, candles: yen })).toBeNull();
    expect(usdPerQuoteAt('JP225_DUKA', 90 * 86400, [], { invert: true, candles: yen })).toBeNull();
    expect(usdPerQuoteAt('JP225_DUKA', 120, [], null)).toBeNull();
  });

  it('comes from the pair of the same source if there is one', () => {
    const symbols = ['USDJPY_YAHOO', 'GBPUSD_DUKA', 'USDJPY_DUKA'];
    expect(ratePairFor('JPY', 'EURJPY_DUKA', symbols)).toEqual({ symbol: 'USDJPY_DUKA', invert: true });
    expect(ratePairFor('GBP', 'UK100_X', symbols)).toEqual({ symbol: 'GBPUSD_DUKA', invert: false });
    expect(ratePairFor('SEK', 'EURSEK_DUKA', symbols)).toBeNull();
  });
});

// Pip sizing for the measure tool.
//
// "How many pips was that move?" has no single answer — a pip is an instrument convention, not a
// unit. On XAU/USD it is $0.01, on EUR/USD 0.0001, on a JPY cross 0.01, and on an index a "pip"
// is just one index point. Measuring gold with the index convention would be off by 100x, so the
// size is resolved per instrument and always shown alongside the number.

export interface PipSpec {
  /** Price movement of one pip. */
  size: number;
  /** Short label for what a pip is here, e.g. "0.01". */
  label: string;
  /** Where the size came from — shown so a wrong convention is obvious rather than silent. */
  basis: 'metal' | 'jpy-pair' | 'fx-pair' | 'index' | 'equity';
}

const INDEX_SYMBOLS = ['JP225', 'N225', 'SPX500', 'SPX', 'NAS100', 'NDX', 'DOW30', 'DJI', 'US30', 'GER40', 'UK100'];
const METAL_SYMBOLS = ['GOLD', 'XAU', 'SILVER', 'XAG'];

/** Drop the data-source suffix: GOLD_DUKA -> GOLD, EURUSD_YAHOO -> EURUSD. */
export function baseSymbol(symbol: string): string {
  return (symbol || '').trim().toUpperCase().split('_')[0];
}

/**
 * The pip convention for an instrument.
 *
 * Falls back to equity cents for anything unrecognised — a visibly wrong 0.01 on a strange symbol
 * is easier to spot and report than a silently plausible one.
 */
export function pipSpec(symbol: string): PipSpec {
  const base = baseSymbol(symbol);

  if (METAL_SYMBOLS.some(m => base.startsWith(m))) {
    return { size: 0.01, label: '0.01', basis: 'metal' };
  }
  if (INDEX_SYMBOLS.some(i => base.startsWith(i))) {
    return { size: 1, label: '1 pt', basis: 'index' };
  }
  // A six-letter code of two currencies — JPY crosses are quoted to 2dp, the rest to 4dp.
  if (/^[A-Z]{6}$/.test(base)) {
    return base.includes('JPY')
      ? { size: 0.01, label: '0.01', basis: 'jpy-pair' }
      : { size: 0.0001, label: '0.0001', basis: 'fx-pair' };
  }
  return { size: 0.01, label: '0.01', basis: 'equity' };
}

/** True for a currency pair (EUR/USD, USD/JPY, ...), whatever its data-source suffix. */
export function isForexPair(symbol: string): boolean {
  const { basis } = pipSpec(symbol);
  return basis === 'fx-pair' || basis === 'jpy-pair';
}

/**
 * Decimals a price is shown to. Forex is quoted to a tenth of a pip — 5 dp, or 3 dp on a JPY cross
 * (EUR/USD 1.08345, USD/JPY 157.565) — where the chart library's default of 2 would turn EUR/USD
 * into 1.08. Everything else keeps that default.
 */
export function pricePrecision(symbol: string): number {
  const { basis } = pipSpec(symbol);
  if (basis === 'fx-pair') return 5;
  if (basis === 'jpy-pair') return 3;
  return 2;
}

/** lightweight-charts `priceFormat` for a series showing this instrument. */
export function priceFormatFor(symbol: string): { type: 'price'; precision: number; minMove: number } {
  const precision = pricePrecision(symbol);
  return { type: 'price', precision, minMove: 1 / 10 ** precision };
}

export interface Measurement {
  /** Raw price difference, signed — negative when the move went down. */
  points: number;
  /** points / pip size, signed. */
  pips: number;
  /** Percent change from the start price, signed. */
  percent: number;
  /** Seconds between the two anchors. */
  seconds: number;
  up: boolean;
  pip: PipSpec;
}

/** Measure a move between two chart anchors. */
export function measureMove(
  from: { time: number; price: number },
  to: { time: number; price: number },
  symbol: string,
): Measurement {
  const pip = pipSpec(symbol);
  const points = to.price - from.price;
  return {
    points,
    pips: points / pip.size,
    // Guard a zero/negative start price — a percent against it is meaningless, not infinite.
    percent: from.price > 0 ? (points / from.price) * 100 : 0,
    seconds: Math.abs(to.time - from.time),
    up: points >= 0,
    pip,
  };
}

/** Pips with a sign and sensible precision — big pip counts don't need decimals. */
export function formatPips(pips: number): string {
  const abs = Math.abs(pips);
  const decimals = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return `${pips >= 0 ? '+' : '−'}${abs.toFixed(decimals)}`;
}

/** Price delta with enough precision for the instrument's tick. */
export function formatPoints(points: number, pip: PipSpec): string {
  const decimals = pip.size >= 1 ? 2 : pip.size >= 0.01 ? 2 : 4;
  return `${points >= 0 ? '+' : '−'}${Math.abs(points).toFixed(decimals)}`;
}

/** "2h 15m" / "45m" / "30s" for the span between the anchors. */
export function formatSpan(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest ? `${hours}h ${rest}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

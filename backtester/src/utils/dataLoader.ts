import Papa from 'papaparse';
import type { Candle } from '../types';

export interface TickerInfo {
  symbol: string;
  name: string;
  years: number[];
  dataPath: string;
  /** 'future' = tradable primary, 'reference' = continuous context CFD. Absent = legacy single-symbol. */
  type?: 'future' | 'reference' | 'index';
  /** For a tradable: the reference (CFD) symbols that can be overlaid alongside it. User-switchable. */
  referenceSymbols?: string[];
}

export interface Manifest {
  tickers: TickerInfo[];
}

/** Look up a ticker by symbol in a manifest. */
export function findTicker(manifest: Manifest | null, symbol: string): TickerInfo | undefined {
  return manifest?.tickers.find(t => t.symbol === symbol);
}

/** Fetch and parse the data manifest */
export async function loadManifest(): Promise<Manifest> {
  const resp = await fetch('/data/manifest.json');
  return resp.json();
}

export interface DatesIndex {
  offsetHours: number;   // display-tz the dates were computed in (JST = 9)
  dates: string[];       // every trading date, sorted ascending (YYYY-MM-DD)
}

/** Fetch the full trading-date index (dates.json) for a symbol, so the whole calendar range
 *  is navigable while candle data is loaded lazily per year. null if the symbol has none. */
export async function loadDatesIndex(dataPath: string): Promise<DatesIndex | null> {
  try {
    const resp = await fetch(`${dataPath}/dates.json`);
    if (!resp.ok) return null;
    const data = await resp.json();
    return Array.isArray(data?.dates) ? data as DatesIndex : null;
  } catch {
    return null;
  }
}

/** Fetch and parse a single year's CSV data, storing TRUE UTC timestamps */
export async function loadYearData(dataPath: string, year: number): Promise<Candle[]> {
  const url = `${dataPath}/${year}.csv`;
  const resp = await fetch(url);
  const text = await resp.text();

  const result = Papa.parse(text, { header: true, skipEmptyLines: true });
  const candles: Candle[] = [];

  for (const row of result.data as Record<string, string>[]) {
    const dateStr = row['Date'] || row['date'] || row['DateTime'] || row['datetime'] || row['Timestamp'];
    const open = parseFloat(row['Open'] || row['open'] || row['O']);
    const high = parseFloat(row['High'] || row['high'] || row['H']);
    const low = parseFloat(row['Low'] || row['low'] || row['L']);
    const close = parseFloat(row['Close'] || row['close'] || row['C']);
    const volume = parseFloat(row['Volume'] || row['volume'] || row['V'] || '');

    if (!dateStr || isNaN(open) || isNaN(high) || isNaN(low) || isNaN(close)) continue;

    const time = parseDateToUTC(dateStr);
    if (time === null) continue;

    // Volume is the Dukascopy tick count; -1 is IB's "no volume" sentinel → treat as absent.
    candles.push({ time, open, high, low, close, volume: isNaN(volume) || volume < 0 ? undefined : volume });
  }

  candles.sort((a, b) => a.time - b.time);
  return candles;
}

/**
 * Parse a date string to a UTC unix timestamp (seconds).
 * Properly handles timezone offsets like +11:00, +10:00.
 * If no offset is present, treats as UTC.
 */
function parseDateToUTC(dateStr: string): number | null {
  // Match: 2025-01-06 10:00:00+11:00 or 2025-01-06T10:00:00-05:00
  const fullMatch = dateStr.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?([+-]\d{2}:\d{2})?$/
  );

  if (!fullMatch) return null;

  const [, y, mo, d, h, mi, sec, tzOffset] = fullMatch;

  // Start with the wall-clock time as UTC
  let ts = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(sec || 0));

  // If timezone offset present, adjust to get true UTC
  if (tzOffset) {
    const sign = tzOffset[0] === '+' ? 1 : -1;
    const [tzH, tzM] = tzOffset.slice(1).split(':').map(Number);
    const offsetMs = sign * (tzH * 3600 + tzM * 60) * 1000;
    ts -= offsetMs; // Subtract offset to convert to UTC
  }

  return Math.floor(ts / 1000);
}

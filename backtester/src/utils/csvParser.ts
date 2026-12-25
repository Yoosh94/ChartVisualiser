import Papa from 'papaparse';
import type { Candle, ColumnMapping } from '../types';
import { lowerBoundByTime } from './reveal';
import { nextDate, toZoneTime, zoneDayStart } from './timezone';

/**
 * Parse a CSV file into candle data.
 * Supports various date formats and column names.
 */
export function parseCSV(
  file: File,
  onComplete: (candles: Candle[], symbol: string) => void,
  onError: (error: string) => void,
  columnMapping?: ColumnMapping
): void {
  Papa.parse(file, {
    header: true,
    skipEmptyLines: true,
    complete: (results) => {
      try {
        const headers = results.meta.fields || [];
        const mapping = columnMapping || detectColumnMapping(headers);

        if (!mapping) {
          onError('Could not detect column mapping. Expected columns: Date/Time, Open, High, Low, Close');
          return;
        }

        const candles: Candle[] = [];
        for (const row of results.data as Record<string, string>[]) {
          const candle = rowToCandle(row, mapping);
          if (candle) candles.push(candle);
        }

        // Sort by time ascending
        candles.sort((a, b) => a.time - b.time);

        // Derive symbol from filename
        const symbol = file.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ');

        onComplete(candles, symbol);
      } catch (e) {
        onError(`Parse error: ${(e as Error).message}`);
      }
    },
    error: (error) => {
      onError(`CSV error: ${error.message}`);
    },
  });
}

/** Try to detect column mapping from headers */
function detectColumnMapping(headers: string[]): ColumnMapping | null {
  const lower = headers.map(h => h.toLowerCase().trim());

  const dateCol = headers[lower.findIndex(h =>
    h.includes('date') || h.includes('time') || h.includes('datetime') || h === 'timestamp'
  )];

  const openCol = headers[lower.findIndex(h => h === 'open' || h === 'o')];
  const highCol = headers[lower.findIndex(h => h === 'high' || h === 'h')];
  const lowCol = headers[lower.findIndex(h => h === 'low' || h === 'l')];
  const closeCol = headers[lower.findIndex(h => h === 'close' || h === 'c' || h === 'adj close')];
  const volumeCol = headers[lower.findIndex(h => h === 'volume' || h === 'vol' || h === 'v')];

  if (!dateCol || !openCol || !highCol || !lowCol || !closeCol) return null;

  return {
    date: dateCol,
    open: openCol,
    high: highCol,
    low: lowCol,
    close: closeCol,
    volume: volumeCol || undefined,
  };
}

/** Convert a CSV row to a Candle */
function rowToCandle(row: Record<string, string>, mapping: ColumnMapping): Candle | null {
  const dateStr = row[mapping.date];
  const open = parseFloat(row[mapping.open]);
  const high = parseFloat(row[mapping.high]);
  const low = parseFloat(row[mapping.low]);
  const close = parseFloat(row[mapping.close]);

  if (!dateStr || isNaN(open) || isNaN(high) || isNaN(low) || isNaN(close)) return null;

  const time = parseDateTime(dateStr);
  if (!time) return null;

  const candle: Candle = { time, open, high, low, close };
  if (mapping.volume) {
    const vol = parseFloat(row[mapping.volume]);
    if (!isNaN(vol)) candle.volume = vol;
  }

  return candle;
}

/** Parse various date/time formats to Unix timestamp (seconds).
 *  Properly handles timezone offsets (e.g., +11:00) to produce true UTC timestamps. */
function parseDateTime(dateStr: string): number | null {
  // Try full format with optional timezone: "2025-01-06 10:00:00+11:00"
  const fullMatch = dateStr.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?([+-]\d{2}:\d{2})?/
  );
  if (fullMatch) {
    const [, y, m, d, h, min, sec, tzOffset] = fullMatch;
    let ts = Date.UTC(+y, +m - 1, +d, +h, +min, +(sec || 0));
    if (tzOffset) {
      const sign = tzOffset[0] === '+' ? 1 : -1;
      const [tzH, tzM] = tzOffset.slice(1).split(':').map(Number);
      ts -= sign * (tzH * 3600 + tzM * 60) * 1000;
    }
    return Math.floor(ts / 1000);
  }

  // Try date-only format: "2025-01-06"
  const dateOnly = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const date = new Date(Date.UTC(+y, +m - 1, +d));
    return Math.floor(date.getTime() / 1000);
  }

  // Try MM/DD/YYYY format
  const usFormat = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*(\d{2})?:?(\d{2})?/);
  if (usFormat) {
    const [, m, d, y, h, min] = usFormat;
    const date = new Date(Date.UTC(+y, +m - 1, +d, +(h || 0), +(min || 0)));
    return Math.floor(date.getTime() / 1000);
  }

  // Fallback: try native parsing
  const ts = Date.parse(dateStr);
  if (!isNaN(ts)) return Math.floor(ts / 1000);

  return null;
}

/** Get the unique dates candles fall on in a zone (UTC by default), as sorted YYYY-MM-DD. */
export function extractTradingDates(candles: Candle[], ianaZone = 'UTC'): string[] {
  const days = new Set<number>();
  for (const candle of candles) days.add(Math.floor(toZoneTime(candle.time, ianaZone) / 86400));
  return Array.from(days).sort((a, b) => a - b).map(day => new Date(day * 86400000).toISOString().slice(0, 10));
}

/** Get candles for a specific date (in display timezone). Assumes `candles` sorted ascending
 *  by time — uses binary search (O(log n) + O(k)) rather than a full O(n) filter. */
export function getCandlesForDate(candles: Candle[], date: string, ianaZone = 'UTC'): Candle[] {
  // The next day's own start, not +24h: a day the clocks change on is 23 or 25 hours long.
  const lo = lowerBoundByTime(candles, zoneDayStart(date, ianaZone));
  const hi = lowerBoundByTime(candles, zoneDayStart(nextDate(date), ianaZone));
  return candles.slice(lo, hi);
}

import React, { useState, useCallback, useRef } from 'react';
import type { CSSProperties } from 'react';
import { useStore } from '../../store/useStore';
import { parseCSV, extractTradingDates } from '../../utils/csvParser';
import type { Candle } from '../../types';

// ============================================================
// Theme constants
// ============================================================

const colors = {
  bg: '#1a1a1a',
  text: '#e0e0e0',
  muted: '#a0a0a0',
  border: '#2a2a2a',
  inputBg: '#0f0f0f',
  green: '#4ade80',
  red: '#f87171',
  blue: '#4a9eff',
} as const;

// ============================================================
// Shared inline styles
// ============================================================

const baseButton: CSSProperties = {
  padding: '8px 16px',
  border: 'none',
  borderRadius: 4,
  cursor: 'pointer',
  fontWeight: 600,
  fontSize: 14,
  transition: 'opacity 0.15s',
};

// ============================================================
// Helpers
// ============================================================

function formatDate(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

// ============================================================
// Main component
// ============================================================

function DataImport() {
  const { loadData, dataLoaded, symbol, candles } = useStore();

  const [isDragOver, setIsDragOver] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ---- Derived summary data ----
  const summary = React.useMemo(() => {
    if (!dataLoaded || candles.length === 0) return null;

    const dates = extractTradingDates(candles);
    const firstDate = formatDate(candles[0].time);
    const lastDate = formatDate(candles[candles.length - 1].time);

    return {
      symbol,
      totalCandles: candles.length,
      dateRange: `${firstDate} to ${lastDate}`,
      tradingDays: dates.length,
    };
  }, [dataLoaded, candles, symbol]);

  // ---- File handling ----
  const handleFile = useCallback(
    (file: File) => {
      if (!file.name.toLowerCase().endsWith('.csv')) {
        setError('Please select a CSV file.');
        return;
      }

      setError(null);
      setIsParsing(true);

      parseCSV(
        file,
        (parsedCandles: Candle[], parsedSymbol: string) => {
          setIsParsing(false);
          if (parsedCandles.length === 0) {
            setError('No valid candle data found in CSV.');
            return;
          }
          loadData(parsedCandles, parsedSymbol);
        },
        (err: string) => {
          setIsParsing(false);
          setError(err);
        }
      );
    },
    [loadData]
  );

  // ---- Drag & drop handlers ----
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(false);

      const files = e.dataTransfer.files;
      if (files.length > 0) {
        handleFile(files[0]);
      }
    },
    [handleFile]
  );

  // ---- File picker handler ----
  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (files && files.length > 0) {
        handleFile(files[0]);
      }
      // Reset input so the same file can be re-selected
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    },
    [handleFile]
  );

  // ---- Clear data ----
  const handleClear = useCallback(() => {
    // Reload to reset all state (simple approach matching store design)
    window.location.reload();
  }, []);

  // ============================================================
  // Render: Summary card (after successful import)
  // ============================================================
  if (dataLoaded && summary) {
    return (
      <div
        style={{
          background: colors.bg,
          border: `1px solid ${colors.border}`,
          borderRadius: 6,
          padding: 16,
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
          }}
        >
          <span
            style={{
              fontSize: 15,
              fontWeight: 700,
              color: colors.text,
            }}
          >
            Data Loaded
          </span>
          <span
            style={{
              fontSize: 11,
              color: colors.green,
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: 0.5,
            }}
          >
            Ready
          </span>
        </div>

        {/* Stats grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '8px 16px',
            marginBottom: 14,
          }}
        >
          <StatItem label="Symbol" value={summary.symbol} color={colors.blue} />
          <StatItem
            label="Total Candles"
            value={summary.totalCandles.toLocaleString()}
          />
          <StatItem
            label="Date Range"
            value={summary.dateRange}
            span={2}
          />
          <StatItem
            label="Trading Days"
            value={String(summary.tradingDays)}
          />
        </div>

        {/* Clear button */}
        <button
          onClick={handleClear}
          style={{
            ...baseButton,
            width: '100%',
            background: colors.border,
            color: colors.text,
            fontSize: 13,
          }}
        >
          Clear Data
        </button>
      </div>
    );
  }

  // ============================================================
  // Render: Import zone (before data is loaded)
  // ============================================================
  return (
    <div
      style={{
        background: colors.bg,
        border: `1px solid ${colors.border}`,
        borderRadius: 6,
        padding: 16,
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      <div
        style={{
          fontSize: 15,
          fontWeight: 700,
          color: colors.text,
          marginBottom: 12,
        }}
      >
        Import Data
      </div>

      {/* Drag & drop zone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        style={{
          border: `2px dashed ${isDragOver ? colors.blue : colors.border}`,
          borderRadius: 6,
          padding: '24px 16px',
          textAlign: 'center',
          background: isDragOver ? 'rgba(74, 158, 255, 0.05)' : colors.inputBg,
          transition: 'border-color 0.15s, background 0.15s',
          cursor: 'pointer',
          marginBottom: 12,
        }}
        onClick={() => fileInputRef.current?.click()}
      >
        {isParsing ? (
          <div>
            <div
              style={{
                fontSize: 14,
                color: colors.blue,
                fontWeight: 600,
                marginBottom: 4,
              }}
            >
              Parsing CSV...
            </div>
            <div style={{ fontSize: 12, color: colors.muted }}>
              Please wait
            </div>
          </div>
        ) : (
          <div>
            <div
              style={{
                fontSize: 24,
                marginBottom: 8,
                color: isDragOver ? colors.blue : colors.muted,
              }}
            >
              {isDragOver ? '+' : '\u2191'}
            </div>
            <div
              style={{
                fontSize: 14,
                color: colors.text,
                fontWeight: 500,
                marginBottom: 4,
              }}
            >
              Drag & drop a CSV file here
            </div>
            <div style={{ fontSize: 12, color: colors.muted }}>
              or click to browse
            </div>
          </div>
        )}
      </div>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv"
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />

      {/* File picker button */}
      <button
        onClick={() => fileInputRef.current?.click()}
        disabled={isParsing}
        style={{
          ...baseButton,
          width: '100%',
          background: colors.blue,
          color: '#fff',
          opacity: isParsing ? 0.5 : 1,
          cursor: isParsing ? 'not-allowed' : 'pointer',
        }}
      >
        Choose CSV File
      </button>

      {/* Error display */}
      {error && (
        <div
          style={{
            marginTop: 10,
            padding: '8px 10px',
            background: 'rgba(248, 113, 113, 0.1)',
            border: `1px solid ${colors.red}`,
            borderRadius: 4,
            fontSize: 13,
            color: colors.red,
          }}
        >
          {error}
        </div>
      )}
    </div>
  );
}

// ============================================================
// Sub-components
// ============================================================

function StatItem({
  label,
  value,
  color,
  span,
}: {
  label: string;
  value: string;
  color?: string;
  span?: number;
}) {
  return (
    <div style={{ gridColumn: span ? `span ${span}` : undefined }}>
      <div style={{ fontSize: 11, color: colors.muted, marginBottom: 2 }}>
        {label}
      </div>
      <div
        style={{
          fontSize: 14,
          fontWeight: 600,
          color: color ?? colors.text,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {value}
      </div>
    </div>
  );
}

export default DataImport;

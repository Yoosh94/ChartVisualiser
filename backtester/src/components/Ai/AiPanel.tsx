import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { useStore } from '../../store/useStore';

// ============================================================
// AI Analyze panel — gathers the current setup context and asks the local
// Node proxy (which holds the AI key) to suggest strategy criteria.
// The model picker is populated from /api/models (the models your key can
// actually use) so you can switch models without editing .env.
// ============================================================

interface AnalyzeContext {
  symbol: string;
  date: string;
  tz: string;
  now: string | null;
  lastPrice: number | null;
  window: { t: string; o: number; h: number; l: number; c: number; v?: number }[];
  dailyGap?: string;
  weekly: string[];
  zones: string[];
  activeTrade: string | null;
  stats: string | null;
}

const MODEL_STORAGE_KEY = 'backtester.ai.model';

/** Snapshot the current chart/trade context from the store at click time. */
function gatherContext(): AnalyzeContext {
  const s = useStore.getState();
  const offsetSec = s.displayTimezoneOffset * 3600;
  const hm = (t: number) => {
    const d = new Date((t + offsetSec) * 1000);
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  };

  const window = [...s.previousDaysCandles, ...s.visibleCandles]
    .slice(-120)
    .map((c) => ({ t: hm(c.time), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume }));
  const last = s.visibleCandles[s.visibleCandles.length - 1];

  const dailyGap = s.autoZones.filter((z) => z.id.startsWith('daily-gap')).at(-1)?.label;
  const weekly = s.autoZones
    .filter((z) => z.id.startsWith('wk-'))
    .map((z) => z.label)
    .filter((l): l is string => Boolean(l));
  const zones = s.boxes.map((b) => {
    const lo = Math.min(b.startPrice, b.endPrice).toFixed(0);
    const hi = Math.max(b.startPrice, b.endPrice).toFixed(0);
    const tags = b.zoneTags?.length ? ` [${b.zoneTags.join(', ')}]` : '';
    return `${b.label || 'zone'} ${lo}-${hi}${tags}`;
  });

  const at = s.activeTrade;
  const activeTrade = at
    ? `${at.direction} entry ${at.entryPrice}, SL ${at.stopLoss}, TP ${at.takeProfit ?? '?'} (${at.status})`
    : null;
  const st = s.playbookStats?.[0];
  const stats = st
    ? `${st.totalTrades} trades, win rate ${(st.winRate * 100).toFixed(0)}%, expectancy ${st.expectancy?.toFixed(2)}R`
    : null;

  return {
    symbol: s.symbol,
    date: s.backtest.currentDate,
    tz: s.displayTimezoneName,
    now: last ? hm(last.time) : null,
    lastPrice: last?.close ?? null,
    window,
    dailyGap,
    weekly,
    zones,
    activeTrade,
    stats,
  };
}

export default function AiPanel() {
  const showAiPanel = useStore((s) => s.showAiPanel);
  const setShowAiPanel = useStore((s) => s.setShowAiPanel);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [resultMeta, setResultMeta] = useState<{ provider?: string; model?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Model picker state, populated from /api/models when the panel opens.
  const [provider, setProvider] = useState<string | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState<string>(() => localStorage.getItem(MODEL_STORAGE_KEY) || '');
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);

  useEffect(() => {
    if (!showAiPanel) return;
    let cancelled = false;
    setModelsLoading(true);
    setModelsError(null);
    (async () => {
      try {
        const resp = await fetch('/api/models');
        const data = await resp.json();
        if (cancelled) return;
        setProvider(data.provider ?? null);
        const list: string[] = Array.isArray(data.models) ? data.models : [];
        setModels(list);
        setModelsError(data.error ?? null);
        // Keep the saved choice if still valid, else the server's current model, else first.
        setModel((prev) => {
          if (prev && list.includes(prev)) return prev;
          if (data.current && list.includes(data.current)) return data.current;
          return list[0] ?? data.current ?? '';
        });
      } catch (e) {
        if (!cancelled) setModelsError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setModelsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [showAiPanel]);

  useEffect(() => {
    if (model) localStorage.setItem(MODEL_STORAGE_KEY, model);
  }, [model]);

  if (!showAiPanel) return null;

  const run = async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    setResultMeta(null);
    try {
      const ctx = gatherContext();
      const resp = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...ctx, ...(model ? { model } : {}) }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      setResult(data.analysis);
      setResultMeta({ provider: data.provider, model: data.model });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={styles.overlay} onClick={() => setShowAiPanel(false)}>
      <div style={styles.panel} onClick={(e) => e.stopPropagation()}>
        <div style={styles.header}>
          <span style={{ fontWeight: 700, color: '#a78bfa' }}>AI Analyze — current setup</span>
          <button style={styles.close} onClick={() => setShowAiPanel(false)}>✕</button>
        </div>

        <div style={styles.body}>
          <div style={styles.pickerRow}>
            <label style={styles.pickerLabel} htmlFor="ai-model">Model</label>
            <select
              id="ai-model"
              style={styles.select}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              disabled={loading || modelsLoading || models.length === 0}
            >
              {models.length === 0 && (
                <option value="">{modelsLoading ? 'loading…' : modelsError ? 'unavailable' : 'no models'}</option>
              )}
              {models.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
            {provider && <span style={styles.providerTag}>{provider}</span>}
          </div>
          {modelsError && (
            <div style={styles.modelsHint}>
              Couldn’t list models ({modelsError}). Using the proxy default; check the key/provider in{' '}
              <code>backtester/.env</code>.
            </div>
          )}

          <button style={styles.runBtn} onClick={run} disabled={loading}>
            {loading ? 'Analyzing…' : 'Analyze current setup'}
          </button>
          <div style={styles.hint}>
            Sends the revealed candle window, the 6–7am gap, weekly OHLC levels, your zones, the
            active trade and your stats to your local proxy (Claude or OpenAI — whichever key you
            set). The key stays server-side.
          </div>

          {error && (
            <div style={styles.error}>
              {error}
              {error.toLowerCase().includes('key') && (
                <div style={{ marginTop: 6, color: '#999' }}>
                  Set <code>ANTHROPIC_API_KEY</code> or <code>OPENAI_API_KEY</code> in{' '}
                  <code>backtester/.env</code>, then run <code>npm run server</code>.
                </div>
              )}
            </div>
          )}

          {result && (
            <>
              {resultMeta?.model && (
                <div style={styles.resultMeta}>
                  {resultMeta.provider ? `${resultMeta.provider} · ` : ''}{resultMeta.model}
                </div>
              )}
              <pre style={styles.result}>{result}</pre>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 200,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  panel: {
    width: 560, maxWidth: '92vw', maxHeight: '85vh', display: 'flex', flexDirection: 'column',
    background: '#111', border: '1px solid #333', borderRadius: 8, overflow: 'hidden',
    boxShadow: '0 10px 40px rgba(0,0,0,0.6)',
  },
  header: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    padding: '10px 14px', borderBottom: '1px solid #222', fontSize: 13,
  },
  close: { background: 'transparent', border: 'none', color: '#888', cursor: 'pointer', fontSize: 14 },
  body: { padding: 14, overflow: 'auto' },
  pickerRow: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 },
  pickerLabel: { color: '#888', fontSize: 11, minWidth: 38 },
  select: {
    flex: 1, background: '#0d0d0d', color: '#ddd', border: '1px solid #333', borderRadius: 5,
    padding: '6px 8px', fontSize: 12.5,
  },
  providerTag: {
    color: '#a78bfa', fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.5,
    border: '1px solid #2a2440', borderRadius: 4, padding: '3px 6px',
  },
  modelsHint: { color: '#888', fontSize: 11, marginBottom: 10, lineHeight: 1.5 },
  runBtn: {
    background: '#a78bfa', color: '#000', fontWeight: 700, border: 'none', borderRadius: 5,
    padding: '8px 14px', cursor: 'pointer', fontSize: 13,
  },
  hint: { color: '#888', fontSize: 11, marginTop: 8, lineHeight: 1.5 },
  error: {
    marginTop: 12, padding: 10, borderRadius: 5, background: 'rgba(248,113,113,0.12)',
    border: '1px solid #f87171', color: '#fca5a5', fontSize: 12, whiteSpace: 'pre-wrap',
  },
  resultMeta: { marginTop: 12, color: '#666', fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.5 },
  result: {
    marginTop: 6, padding: 12, borderRadius: 5, background: '#0d0d0d', border: '1px solid #222',
    color: '#ddd', fontSize: 12.5, lineHeight: 1.6, whiteSpace: 'pre-wrap', fontFamily: 'inherit',
  },
};

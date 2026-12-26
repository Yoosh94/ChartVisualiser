import { useState } from 'react';
import type { CSSProperties } from 'react';
import { useStore } from '../../store/useStore';
import type { BacktestDrawings, Timeframe, ChartTool } from '../../types';
import { TIMEFRAMES } from '../../utils/aggregation';
import { clearAllQuestion, countDrawings, reached } from '../../utils/drawings';
import { formatInZone } from '../../utils/timezone';
import { SESSIONS } from '../../utils/sessions';
import { RETIRED_TAG_IDS } from '../../utils/tradeCalculations';

// ============================================================
// Theme constants
// ============================================================

const colors = {
  bg: '#111',
  border: '#222',
  text: '#ddd',
  muted: '#888',
  blue: '#4a9eff',
  green: '#4ade80',
  red: '#f87171',
} as const;

const SPLIT_CHOICES: { panes: 1 | 2 | 3; label: string; title: string }[] = [
  { panes: 1, label: 'Off', title: 'One chart' },
  { panes: 2, label: '2', title: 'Two charts side by side' },
  { panes: 3, label: '3', title: 'Three charts: one side split into two stacked charts' },
];

// ============================================================
// Shared inline styles
// ============================================================

const barStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  height: 36,
  background: colors.bg,
  borderBottom: `1px solid ${colors.border}`,
  padding: '0 10px',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  fontSize: 11,
  color: colors.text,
  userSelect: 'none',
  position: 'relative',
};

const smallBtn: CSSProperties = {
  padding: '3px 8px',
  border: `1px solid ${colors.border}`,
  borderRadius: 3,
  background: 'transparent',
  color: colors.text,
  fontSize: 11,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
};

const selectStyle: CSSProperties = {
  padding: '2px 4px',
  border: `1px solid ${colors.border}`,
  borderRadius: 3,
  background: '#0a0a0a',
  color: colors.text,
  fontSize: 11,
  cursor: 'pointer',
  outline: 'none',
};

const separatorStyle: CSSProperties = {
  width: 1,
  height: 18,
  background: colors.border,
  flexShrink: 0,
};

const colorInputStyle: CSSProperties = {
  width: 20,
  height: 20,
  padding: 0,
  border: `1px solid ${colors.border}`,
  borderRadius: 3,
  background: 'transparent',
  cursor: 'pointer',
};

// Segmented button group styles
const segmentedGroup: CSSProperties = {
  display: 'flex',
  borderRadius: 3,
  overflow: 'hidden',
  border: `1px solid ${colors.border}`,
};

const segmentBtn = (active: boolean): CSSProperties => ({
  padding: '3px 8px',
  border: 'none',
  borderRight: `1px solid ${colors.border}`,
  background: active ? colors.blue : 'transparent',
  color: active ? '#fff' : colors.text,
  fontSize: 11,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  fontWeight: active ? 600 : 400,
});

// ============================================================
// Drawing tool definitions
// ============================================================

const DRAWING_TOOLS: { type: ChartTool; label: string; icon: string; title?: string }[] = [
  { type: 'box', label: 'Box', icon: '\uD83D\uDCE6' },
  { type: 'line', label: 'Line', icon: '\uD83D\uDCCF' },
  { type: 'ray', label: 'Ray', icon: '\u2197' },
  { type: 'fib', label: 'Fib', icon: '\u03C6' },
  // Not a saved drawing — click two points and it reports the move, then clears.
  { type: 'measure', label: 'Pips', icon: '↔', title: 'Measure a move: click the start, then the end' },
];

const LINE_WIDTHS = [1, 2, 3] as const;
const LINE_STYLES: { value: 'solid' | 'dashed' | 'dotted'; label: string }[] = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
];

// ============================================================
// Component
// ============================================================

function DrawingToolbar() {
  const backtest = useStore((s) => s.backtest);
  const openBacktest = useStore((s) => s.openBacktest);
  const splitView = useStore((s) => s.splitView);
  const setSplitPanes = useStore((s) => s.setSplitPanes);
  const setStackedSide = useStore((s) => s.setStackedSide);
  const setStackedTimeframe = useStore((s) => s.setStackedTimeframe);
  const setLeftTimeframe = useStore((s) => s.setLeftTimeframe);
  const setRightTimeframe = useStore((s) => s.setRightTimeframe);
  const mainTimeframe = useStore((s) => s.mainTimeframe);
  const setMainTimeframe = useStore((s) => s.setMainTimeframe);
  const activeDrawingTool = useStore((s) => s.activeDrawingTool);
  const setActiveDrawingTool = useStore((s) => s.setActiveDrawingTool);
  const drawingSettings = useStore((s) => s.drawingSettings);
  const setDrawingSettings = useStore((s) => s.setDrawingSettings);
  const replayTime = useStore((s) => s.replayTime);
  const allDrawings: BacktestDrawings = {
    boxes: useStore((s) => s.boxes), lines: useStore((s) => s.lines), rays: useStore((s) => s.rays), fibs: useStore((s) => s.fibs),
  };
  const boxes = reached(allDrawings.boxes, replayTime);
  const lines = reached(allDrawings.lines, replayTime);
  const rays = reached(allDrawings.rays, replayTime);
  const fibs = reached(allDrawings.fibs, replayTime);
  const clearAllDrawings = useStore((s) => s.clearAllDrawings);
  const zoneTags = useStore((s) => s.zoneTags);
  const offeredZoneTags = zoneTags.filter((t) => !RETIRED_TAG_IDS.includes(t.id));
  const activeZoneTags = useStore((s) => s.activeZoneTags);
  const toggleActiveZoneTag = useStore((s) => s.toggleActiveZoneTag);
  const addTagDefinition = useStore((s) => s.addTagDefinition);
  const updateBox = useStore((s) => s.updateBox);
  const removeBox = useStore((s) => s.removeBox);
  const removeLine = useStore((s) => s.removeLine);
  const removeRay = useStore((s) => s.removeRay);
  const removeFib = useStore((s) => s.removeFib);
  const displayTimezoneZone = useStore((s) => s.displayTimezoneZone);
  const emas = useStore((s) => s.emas);
  const addEMA = useStore((s) => s.addEMA);
  const removeEMA = useStore((s) => s.removeEMA);
  const updateEMA = useStore((s) => s.updateEMA);
  const showExtendedHours = useStore((s) => s.showExtendedHours);
  const toggleExtendedHours = useStore((s) => s.toggleExtendedHours);
  const sessionSwitches = useStore((s) => s.sessionSwitches);
  const toggleSession = useStore((s) => s.toggleSession);

  // Local state for line/ray-specific settings (not in store's drawingSettings)
  const [lineWidth, setLineWidth] = useState<number>(2);
  const [lineStyle, setLineStyle] = useState<'solid' | 'dashed' | 'dotted'>('solid');
  const [showZoneTagPicker, setShowZoneTagPicker] = useState(false);
  const [showEMAPanel, setShowEMAPanel] = useState(false);
  const [newEMAPeriod, setNewEMAPeriod] = useState(9);
  const [newEMAColor, setNewEMAColor] = useState('#f0db4f');
  const [newEMALineWidth, setNewEMALineWidth] = useState<number>(1);
  const [newEMAIncludeExtended, setNewEMAIncludeExtended] = useState(() => showExtendedHours);
  const [newZoneTagName, setNewZoneTagName] = useState('');
  const [showBoxManager, setShowBoxManager] = useState(false);
  const [editingBoxId, setEditingBoxId] = useState<string | null>(null);

  if (!backtest.isActive) return null;

  const { fillColor, borderColor, opacity, syncAcrossCharts } = drawingSettings;

  // Clear All also deletes the drawings that are hidden, so it counts them and stays available for them.
  const drawingCount = countDrawings(allDrawings, replayTime);
  const hasDrawings = drawingCount.all > 0;
  const askToClearAll = () => { if (window.confirm(clearAllQuestion(drawingCount))) clearAllDrawings(); };

  const handleToolClick = (tool: ChartTool) => {
    // Clicking the active tool deselects it (turns off drawing mode)
    if (activeDrawingTool === tool) {
      setActiveDrawingTool(null);
    } else {
      setActiveDrawingTool(tool);
    }
  };

  // Build drawing count string
  const countParts: string[] = [];
  if (boxes.length > 0) countParts.push(`${boxes.length} ${boxes.length === 1 ? 'box' : 'boxes'}`);
  if (lines.length > 0) countParts.push(`${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`);
  if (rays.length > 0) countParts.push(`${rays.length} ${rays.length === 1 ? 'ray' : 'rays'}`);
  if (fibs.length > 0) countParts.push(`${fibs.length} ${fibs.length === 1 ? 'fib' : 'fibs'}`);
  const countText = countParts.length > 0 ? countParts.join(', ') : '0 drawings';

  const activePanes = splitView.enabled ? splitView.panes : 1;
  const stackLeft = activePanes === 3 && splitView.stackedSide === 'left';
  const stackRight = activePanes === 3 && splitView.stackedSide === 'right';
  const tfSelect = (label: string, value: Timeframe, onChange: (tf: Timeframe) => void) => (
    <>
      <span style={{ color: colors.muted }}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as Timeframe)} style={selectStyle}>
        {TIMEFRAMES.map((tf) => (
          <option key={tf} value={tf}>{tf}</option>
        ))}
      </select>
    </>
  );

  return (
    <div style={barStyle}>
      {openBacktest && (
        <span
          style={{ fontWeight: 600, maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          title={`${openBacktest.name} (${openBacktest.symbol})`}
        >
          {openBacktest.name}
        </span>
      )}

      {/* ---- Split View: one chart, two side by side, or three (one side split top/bottom) ---- */}
      <span style={{ color: colors.muted }}>Split:</span>
      <div style={segmentedGroup}>
        {SPLIT_CHOICES.map((c, idx) => (
          <button
            key={c.panes}
            onClick={() => setSplitPanes(c.panes)}
            title={c.title}
            style={{
              ...segmentBtn(activePanes === c.panes),
              ...(idx === SPLIT_CHOICES.length - 1 ? { borderRight: 'none' } : {}),
            }}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* ---- Timeframe Selectors (labelled by pane position) ---- */}
      {splitView.enabled ? (
        <>
          <span style={separatorStyle} />
          {tfSelect(stackLeft ? 'L-top:' : 'Left:', splitView.leftTimeframe, setLeftTimeframe)}
          {stackLeft && tfSelect('L-bottom:', splitView.stackedTimeframe, setStackedTimeframe)}
          {tfSelect(stackRight ? 'R-top:' : 'Right:', splitView.rightTimeframe, setRightTimeframe)}
          {stackRight && tfSelect('R-bottom:', splitView.stackedTimeframe, setStackedTimeframe)}
          {activePanes === 3 && (
            <button
              onClick={() => setStackedSide(stackLeft ? 'right' : 'left')}
              style={smallBtn}
              title={`Stack the ${stackLeft ? 'right' : 'left'} side instead`}
            >
              ⇄
            </button>
          )}
        </>
      ) : (
        <>
          <span style={separatorStyle} />
          <span style={{ color: colors.muted }}>TF:</span>
          <select
            value={mainTimeframe}
            onChange={(e) => setMainTimeframe(e.target.value as Timeframe)}
            style={selectStyle}
          >
            {TIMEFRAMES.map((tf) => (
              <option key={tf} value={tf}>{tf}</option>
            ))}
          </select>
        </>
      )}

      {/* ---- Separator ---- */}
      <span style={separatorStyle} />

      {/* ---- Drawing Tool Selector ---- */}
      <div style={segmentedGroup}>
        {DRAWING_TOOLS.map((tool, idx) => (
          <button
            key={tool.type}
            onClick={() => handleToolClick(tool.type)}
            title={tool.title}
            style={{
              ...segmentBtn(activeDrawingTool === tool.type),
              // Remove border-right on last item
              ...(idx === DRAWING_TOOLS.length - 1 ? { borderRight: 'none' } : {}),
            }}
          >
            {tool.icon} {tool.label}
          </button>
        ))}
      </div>

      {/* ---- Box Settings (visible when box tool is active) ---- */}
      {activeDrawingTool === 'box' && (
        <>
          <span style={separatorStyle} />

          {/* Fill color */}
          <span style={{ color: colors.muted }}>Fill:</span>
          <input
            type="color"
            value={fillColor}
            onChange={(e) => setDrawingSettings({ fillColor: e.target.value })}
            style={colorInputStyle}
            title="Fill color"
          />

          {/* Border color */}
          <span style={{ color: colors.muted }}>Border:</span>
          <input
            type="color"
            value={borderColor}
            onChange={(e) => setDrawingSettings({ borderColor: e.target.value })}
            style={colorInputStyle}
            title="Border color"
          />

          {/* Opacity slider */}
          <span style={{ color: colors.muted }}>Opacity:</span>
          <input
            type="range"
            min={0.05}
            max={0.5}
            step={0.01}
            value={opacity}
            onChange={(e) => setDrawingSettings({ opacity: Number(e.target.value) })}
            style={{ width: 60, cursor: 'pointer', accentColor: colors.blue }}
            title={`Opacity: ${opacity.toFixed(2)}`}
          />

          <span style={separatorStyle} />

          {/* Zone Tags Selector */}
          <span style={{ color: colors.muted }}>Zone:</span>
          <div style={{ display: 'flex', gap: 2, flexWrap: 'nowrap', overflow: 'hidden', maxWidth: 300 }}>
            {offeredZoneTags.slice(0, 8).map((tag) => {
              const isActive = activeZoneTags.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  onClick={() => toggleActiveZoneTag(tag.id)}
                  style={{
                    padding: '2px 5px',
                    fontSize: 9,
                    fontWeight: isActive ? 700 : 400,
                    border: `1px solid ${isActive ? (tag.color || colors.blue) : colors.border}`,
                    borderRadius: 3,
                    background: isActive ? (tag.color || colors.blue) : 'transparent',
                    color: isActive ? '#000' : colors.muted,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    lineHeight: '14px',
                  }}
                  title={tag.name}
                >
                  {tag.name}
                </button>
              );
            })}
          </div>
          <button
            onClick={() => setShowZoneTagPicker(!showZoneTagPicker)}
            style={{
              ...smallBtn,
              padding: '2px 5px',
              fontSize: 11,
              fontWeight: 700,
            }}
            title="More zone tags"
          >
            {showZoneTagPicker ? '-' : '+'}
          </button>

          <span style={separatorStyle} />

          {/* Sync toggle */}
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              cursor: 'pointer',
              color: colors.muted,
              fontSize: 11,
              whiteSpace: 'nowrap',
            }}
          >
            <input
              type="checkbox"
              checked={syncAcrossCharts}
              onChange={(e) => setDrawingSettings({ syncAcrossCharts: e.target.checked })}
              style={{ accentColor: colors.blue, cursor: 'pointer' }}
            />
            Sync
          </label>
        </>
      )}

      {/* ---- Line/Ray Settings (visible when line or ray tool is active) ---- */}
      {(activeDrawingTool === 'line' || activeDrawingTool === 'ray') && (
        <>
          <span style={separatorStyle} />

          {/* Line color (uses borderColor from drawingSettings) */}
          <span style={{ color: colors.muted }}>Color:</span>
          <input
            type="color"
            value={borderColor}
            onChange={(e) => setDrawingSettings({ borderColor: e.target.value })}
            style={colorInputStyle}
            title="Line color"
          />

          {/* Line width selector */}
          <span style={{ color: colors.muted }}>Width:</span>
          <div style={segmentedGroup}>
            {LINE_WIDTHS.map((w, idx) => (
              <button
                key={w}
                onClick={() => setLineWidth(w)}
                style={{
                  ...segmentBtn(lineWidth === w),
                  padding: '3px 6px',
                  ...(idx === LINE_WIDTHS.length - 1 ? { borderRight: 'none' } : {}),
                }}
              >
                {w}
              </button>
            ))}
          </div>

          {/* Line style selector */}
          <span style={{ color: colors.muted }}>Style:</span>
          <div style={segmentedGroup}>
            {LINE_STYLES.map((s, idx) => (
              <button
                key={s.value}
                onClick={() => setLineStyle(s.value)}
                style={{
                  ...segmentBtn(lineStyle === s.value),
                  ...(idx === LINE_STYLES.length - 1 ? { borderRight: 'none' } : {}),
                }}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Sync toggle */}
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              cursor: 'pointer',
              color: colors.muted,
              fontSize: 11,
              whiteSpace: 'nowrap',
            }}
          >
            <input
              type="checkbox"
              checked={syncAcrossCharts}
              onChange={(e) => setDrawingSettings({ syncAcrossCharts: e.target.checked })}
              style={{ accentColor: colors.blue, cursor: 'pointer' }}
            />
            Sync
          </label>
        </>
      )}

      {/* ---- Separator ---- */}
      <span style={separatorStyle} />

      {/* ---- Clear All ---- */}
      <button
        onClick={askToClearAll}
        disabled={!hasDrawings}
        style={{
          ...smallBtn,
          color: hasDrawings ? colors.red : colors.muted,
          borderColor: hasDrawings ? colors.red : colors.border,
          cursor: hasDrawings ? 'pointer' : 'not-allowed',
          opacity: hasDrawings ? 1 : 0.5,
        }}
      >
        Clear All
      </button>

      {/* ---- Drawing Counts / Box Manager Toggle ---- */}
      <button
        onClick={() => setShowBoxManager(!showBoxManager)}
        style={{
          ...smallBtn,
          color: showBoxManager ? colors.blue : colors.muted,
          fontVariantNumeric: 'tabular-nums',
          whiteSpace: 'nowrap',
        }}
        title="Click to manage / delete drawings (boxes, lines, rays, fibs)"
      >
        {countText}
      </button>

      {/* ---- Separator ---- */}
      <span style={separatorStyle} />

      {/* ---- Indicators / EMAs ---- */}
      <button
        onClick={() => setShowEMAPanel(!showEMAPanel)}
        style={{
          ...smallBtn,
          color: showEMAPanel ? colors.blue : colors.muted,
          borderColor: showEMAPanel ? colors.blue : colors.border,
        }}
      >
        {emas.length > 0 ? `EMA (${emas.length})` : 'Indicators'}
      </button>

      {showEMAPanel && (
        <div style={{
          position: 'absolute',
          top: 36,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 200,
          background: '#111',
          border: `1px solid ${colors.border}`,
          borderRadius: 6,
          padding: 12,
          width: 420,
          maxHeight: 340,
          overflowY: 'auto',
          boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
        }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: colors.text, marginBottom: 10 }}>
            Moving Averages
          </div>

          {/* Active EMAs list */}
          {emas.length > 0 && (
            <div style={{ marginBottom: 10 }}>
              {emas.map(ema => (
                <div key={ema.id} style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '4px 6px', marginBottom: 3,
                  background: '#1a1a1a', borderRadius: 4,
                }}>
                  <button
                    onClick={() => updateEMA(ema.id, { visible: !ema.visible })}
                    style={{
                      background: 'none', border: `1px solid ${ema.visible ? ema.color : colors.border}`,
                      borderRadius: 3, cursor: 'pointer', fontSize: 9, padding: '1px 5px',
                      color: ema.visible ? ema.color : colors.muted, fontWeight: 600,
                    }}
                    title={ema.visible ? 'Hide' : 'Show'}
                  >
                    {ema.visible ? 'ON' : 'OFF'}
                  </button>
                  <span style={{ fontSize: 11, color: colors.text, flex: 1 }}>
                    EMA({ema.period})
                  </span>
                  <button
                    onClick={() => updateEMA(ema.id, { includeExtendedHours: !(ema.includeExtendedHours ?? true) })}
                    style={{
                      background: 'none', border: `1px solid ${colors.border}`,
                      borderRadius: 3, cursor: 'pointer', fontSize: 9, padding: '1px 5px',
                      color: colors.muted, fontWeight: 600,
                    }}
                    title={(ema.includeExtendedHours ?? true)
                      ? 'Includes pre/post-market bars — click to switch to regular-hours only'
                      : 'Regular-hours only — click to include pre/post-market bars'}
                  >
                    {(ema.includeExtendedHours ?? true) ? 'Ext' : 'RTH'}
                  </button>
                  <span style={{
                    width: 14, height: 14, borderRadius: 2,
                    background: ema.color, display: 'inline-block',
                    border: `1px solid ${colors.border}`,
                  }} />
                  <span style={{ fontSize: 10, color: colors.muted, minWidth: 14 }}>{ema.lineWidth}</span>
                  <button onClick={() => removeEMA(ema.id)}
                    style={{ background: 'none', border: 'none', color: colors.red, cursor: 'pointer', fontSize: 13, padding: '0 2px', lineHeight: 1 }}>
                    &times;
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Add new EMA form */}
          <div style={{
            padding: 8, background: '#1a1a1a', borderRadius: 4,
            border: `1px solid ${colors.border}`,
          }}>
            <div style={{ fontSize: 10, color: colors.muted, marginBottom: 6 }}>Add EMA</div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10, color: colors.muted }}>Period:</span>
              <input type="number" min={1} max={200} value={newEMAPeriod}
                onChange={(e) => setNewEMAPeriod(Math.max(1, parseInt(e.target.value) || 1))}
                style={{ width: 48, ...selectStyle }} />
              <span style={{ fontSize: 10, color: colors.muted }}>Color:</span>
              <input type="color" value={newEMAColor}
                onChange={(e) => setNewEMAColor(e.target.value)}
                style={colorInputStyle} />
              <span style={{ fontSize: 10, color: colors.muted }}>Width:</span>
              <div style={segmentedGroup}>
                {[1, 2, 3].map(w => (
                  <button key={w} onClick={() => setNewEMALineWidth(w)}
                    style={{
                      ...segmentBtn(newEMALineWidth === w),
                      padding: '2px 7px', fontSize: 10,
                    }}>
                    {w}
                  </button>
                ))}
              </div>
              <button onClick={() => {
                addEMA(newEMAPeriod, newEMAColor, newEMALineWidth, newEMAIncludeExtended);
              }}
                style={{
                  padding: '4px 12px', fontSize: 10, fontWeight: 600,
                  background: colors.blue, color: '#fff', border: 'none', borderRadius: 3,
                  cursor: 'pointer',
                }}>
                Add
              </button>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, cursor: 'pointer' }}>
              <input type="checkbox" checked={newEMAIncludeExtended}
                onChange={(e) => setNewEMAIncludeExtended(e.target.checked)}
                style={{ accentColor: colors.blue, width: 12, height: 12, cursor: 'pointer' }} />
              <span style={{ fontSize: 10, color: colors.muted }}>
                Include pre/post-market bars (uncheck for regular-hours only, independent of the Pre/Post display toggle)
              </span>
            </label>
          </div>
        </div>
      )}

      {/* ---- Separator ---- */}
      <span style={separatorStyle} />

      {/* ---- Extended Hours (pre/post-market) filter, for US equities ---- */}
      <button
        onClick={toggleExtendedHours}
        style={{
          ...smallBtn,
          color: showExtendedHours ? '#fbbf24' : colors.muted,
          borderColor: showExtendedHours ? '#fbbf24' : colors.border,
          fontWeight: showExtendedHours ? 600 : 400,
        }}
        title="Show pre-market and after-hours bars for US equities (OFF = NYSE regular hours only, 09:30-16:00 America/New_York)"
      >
        {showExtendedHours ? 'Pre/Post: ON' : 'Pre/Post: OFF'}
      </button>

      {/* ---- Trading sessions marked on the charts ---- */}
      <span style={{ display: 'flex', gap: 3 }}>
        {SESSIONS.map(({ id, name, color }) => {
          const on = sessionSwitches[id];
          return (
            <button
              key={id}
              onClick={() => toggleSession(id)}
              aria-pressed={on}
              style={{
                ...smallBtn,
                color: on ? color : colors.muted,
                borderColor: on ? color : colors.border,
                fontWeight: on ? 600 : 400,
              }}
              title={`${on ? 'Hide' : 'Mark'} the ${name} session's open and close (charts up to 1 hour)`}
            >
              {name}
            </button>
          );
        })}
      </span>

      {/* ===== Zone Tag Picker Dropdown ===== */}
      {showZoneTagPicker && activeDrawingTool === 'box' && (
        <div style={{
          position: 'absolute',
          top: 36,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 200,
          background: '#111',
          border: `1px solid ${colors.border}`,
          borderRadius: 6,
          padding: 10,
          width: 400,
          maxHeight: 300,
          overflowY: 'auto',
          boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
        }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: colors.text, marginBottom: 6 }}>
            Zone Tags (applied to new boxes)
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginBottom: 8 }}>
            {offeredZoneTags.map((tag) => {
              const isActive = activeZoneTags.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  onClick={() => toggleActiveZoneTag(tag.id)}
                  style={{
                    padding: '3px 8px',
                    fontSize: 10,
                    fontWeight: isActive ? 700 : 400,
                    border: `1px solid ${isActive ? (tag.color || colors.blue) : colors.border}`,
                    borderRadius: 3,
                    background: isActive ? (tag.color || colors.blue) : 'transparent',
                    color: isActive ? '#000' : colors.muted,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {tag.name}
                </button>
              );
            })}
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            <input
              type="text"
              value={newZoneTagName}
              onChange={(e) => setNewZoneTagName(e.target.value)}
              placeholder="New zone tag name..."
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newZoneTagName.trim()) {
                  addTagDefinition(newZoneTagName.trim(), 'zone');
                  setNewZoneTagName('');
                }
              }}
              style={{
                flex: 1,
                background: '#0a0a0a',
                border: `1px solid ${colors.border}`,
                borderRadius: 3,
                color: colors.text,
                padding: '3px 6px',
                fontSize: 10,
                outline: 'none',
              }}
            />
            <button
              onClick={() => {
                if (newZoneTagName.trim()) {
                  addTagDefinition(newZoneTagName.trim(), 'zone');
                  setNewZoneTagName('');
                }
              }}
              style={{ ...smallBtn, background: colors.blue, color: '#fff', borderColor: colors.blue, fontSize: 10 }}
            >
              Add
            </button>
          </div>
        </div>
      )}

      {/* ===== Drawings Manager Panel ===== */}
      {showBoxManager && hasDrawings && (() => {
        const fmtTime = (t: number) => formatInZone(t, displayTimezoneZone, true);
        const delBtn = { ...smallBtn, padding: '1px 6px', fontSize: 11, background: 'transparent',
          border: `1px solid ${colors.red}`, color: colors.red, cursor: 'pointer' } as const;
        const sectionHdr = { fontSize: 10, fontWeight: 700, color: colors.muted, textTransform: 'uppercase' as const,
          letterSpacing: 0.5, margin: '8px 0 4px' };
        const row = { display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          padding: '3px 0', borderBottom: `1px solid ${colors.border}`, fontSize: 10, gap: 6 };
        return (
        <div style={{
          position: 'absolute',
          top: 36,
          right: 10,
          zIndex: 200,
          background: '#111',
          border: `1px solid ${colors.border}`,
          borderRadius: 6,
          padding: 10,
          width: 360,
          maxHeight: 360,
          overflowY: 'auto',
          boxShadow: '0 4px 20px rgba(0,0,0,0.6)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 600, color: colors.text }}>Drawings ({drawingCount.all - drawingCount.hidden})</span>
            <button
              onClick={askToClearAll}
              style={{ ...smallBtn, padding: '1px 6px', fontSize: 9, background: colors.red, color: '#fff', borderColor: colors.red }}
            >
              Clear all
            </button>
          </div>

          {/* ---- Fibonacci ---- */}
          {fibs.length > 0 && <div style={sectionHdr}>Fibonacci ({fibs.length})</div>}
          {fibs.map((f, i) => (
            <div key={f.id} style={row}>
              <span style={{ color: colors.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Fib {i + 1} · {fmtTime(f.startTime)} · {Math.min(f.startPrice, f.endPrice).toFixed(0)}–{Math.max(f.startPrice, f.endPrice).toFixed(0)}
              </span>
              <button onClick={() => removeFib(f.id)} style={delBtn} title="Delete this fib">✕</button>
            </div>
          ))}

          {/* ---- Lines ---- */}
          {lines.length > 0 && <div style={sectionHdr}>Lines ({lines.length})</div>}
          {lines.map((l, i) => (
            <div key={l.id} style={row}>
              <span style={{ color: colors.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Line {i + 1} · {fmtTime(l.startTime)} · {l.startPrice.toFixed(0)}→{l.endPrice.toFixed(0)}
              </span>
              <button onClick={() => removeLine(l.id)} style={delBtn} title="Delete this line">✕</button>
            </div>
          ))}

          {/* ---- Rays ---- */}
          {rays.length > 0 && <div style={sectionHdr}>Rays ({rays.length})</div>}
          {rays.map((r, i) => (
            <div key={r.id} style={row}>
              <span style={{ color: colors.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                Ray {i + 1} · {fmtTime(r.startTime)} · {r.startPrice.toFixed(0)}
              </span>
              <button onClick={() => removeRay(r.id)} style={delBtn} title="Delete this ray">✕</button>
            </div>
          ))}

          {/* ---- Boxes / Zones ---- */}
          {boxes.length > 0 && <div style={sectionHdr}>Zones ({boxes.length})</div>}
          {boxes.map((box) => (
            <div key={box.id} style={{
              padding: '4px 0',
              borderBottom: `1px solid ${colors.border}`,
              fontSize: 10,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3, gap: 6 }}>
                <span style={{ color: colors.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {box.label || `Zone ${box.id.slice(-4)}`} · {fmtTime(box.startTime)}
                </span>
                <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                  <button
                    onClick={() => setEditingBoxId(editingBoxId === box.id ? null : box.id)}
                    style={{ ...smallBtn, padding: '1px 5px', fontSize: 9 }}
                  >
                    {editingBoxId === box.id ? 'Done' : 'Tags'}
                  </button>
                  <button onClick={() => removeBox(box.id)} style={delBtn} title="Delete this zone">✕</button>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
                {(box.zoneTags || []).map((tagId) => {
                  const tag = zoneTags.find(t => t.id === tagId);
                  return (
                    <span key={tagId} style={{
                      padding: '1px 5px',
                      fontSize: 9,
                      background: tag?.color || colors.blue,
                      color: '#000',
                      borderRadius: 2,
                      fontWeight: 600,
                    }}>
                      {tag?.name || tagId}
                    </span>
                  );
                })}
                {(!box.zoneTags || box.zoneTags.length === 0) && (
                  <span style={{ color: colors.muted, fontSize: 9, fontStyle: 'italic' }}>No tags</span>
                )}
              </div>
              {editingBoxId === box.id && (
                <div style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 2 }}>
                  {offeredZoneTags.map((tag) => {
                    const isOn = (box.zoneTags || []).includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        onClick={() => {
                          const current = box.zoneTags || [];
                          const updated = isOn
                            ? current.filter(t => t !== tag.id)
                            : [...current, tag.id];
                          updateBox(box.id, { zoneTags: updated });
                        }}
                        style={{
                          padding: '2px 5px',
                          fontSize: 9,
                          fontWeight: isOn ? 700 : 400,
                          border: `1px solid ${isOn ? (tag.color || colors.blue) : colors.border}`,
                          borderRadius: 2,
                          background: isOn ? (tag.color || colors.blue) : 'transparent',
                          color: isOn ? '#000' : colors.muted,
                          cursor: 'pointer',
                        }}
                      >
                        {tag.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
        );
      })()}
    </div>
  );
}

export default DrawingToolbar;

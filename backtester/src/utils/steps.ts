// Reveal step for Next / auto-play: each press reveals up to the close of the next candle of this
// many minutes, so the candles on every pane close cleanly. It is chosen apart from the chart's timeframe.

export const STEP_OPTIONS: { minutes: number; label: string }[] = [
  { minutes: 1, label: '1m' },
  { minutes: 5, label: '5m' },
  { minutes: 15, label: '15m' },
  { minutes: 30, label: '30m' },
  { minutes: 60, label: '1h' },
  { minutes: 240, label: '4h' },
];

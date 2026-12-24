# N225 Chart - Usage Examples

## URL Query Parameters

You can now load specific date ranges directly via URL parameters!

### Basic Usage

```
n225_chart.html?start=2024-01-04&end=2024-01-05
```

### Parameters

| Parameter | Format | Required | Description |
|-----------|--------|----------|-------------|
| `start` | YYYY-MM-DD | Yes | Start date for the chart |
| `end` | YYYY-MM-DD | No | End date (defaults to start date if omitted) |
| `timeframe` or `tf` | 1m/5m/15m/30m/1h/4h/1d | No | Timeframe (defaults to 1m) |

## Example URLs

### Single Day Analysis
```
n225_chart.html?start=2024-01-04
```
Shows all 1-minute data for January 4, 2024 (09:00-15:00 JST)

### Date Range
```
n225_chart.html?start=2024-01-04&end=2024-01-08
```
Shows a full week of trading data

### With Timeframe
```
n225_chart.html?start=2024-01-04&end=2024-01-05&timeframe=1h
```
Shows hourly candles for January 4-5, 2024

```
n225_chart.html?start=2024-01-01&end=2024-01-31&tf=1d
```
Shows daily candles for all of January 2024

### Monthly Analysis
```
n225_chart.html?start=2024-01-01&end=2024-01-31&tf=4h
```
January 2024 in 4-hour candles

### Quick Links for Testing

- **Recent Trading Day**: `n225_chart.html?start=2026-02-13`
- **Week View (Hourly)**: `n225_chart.html?start=2024-01-04&end=2024-01-08&tf=1h`
- **Month View (Daily)**: `n225_chart.html?start=2024-01-01&end=2024-01-31&tf=1d`
- **Quarter View (Daily)**: `n225_chart.html?start=2024-01-01&end=2024-03-31&tf=1d`
- **Year View (Daily)**: `n225_chart.html?start=2024-01-01&end=2024-12-31&tf=1d`

## How It Works

1. **Auto-population**: Date inputs are automatically filled from URL parameters
2. **Auto-loading**: Chart loads automatically when URL parameters are present
3. **Timeframe**: Specified timeframe button is pre-selected
4. **Fallback**: If `end` is omitted, it defaults to the same as `start` (single day view)

## Tips

- Use `tf` as a shorter alias for `timeframe`
- For single-day analysis, omit the `end` parameter
- Use daily (`1d`) timeframe for long date ranges (>1 month)
- Use 1-minute (`1m`) for intraday analysis of single days
- Combine with browser bookmarks for quick access to favorite views

## Browser Bookmarks

Create bookmarks with pre-configured URLs for instant access:

- "N225 Today" → Link to today's date
- "N225 This Week" → Link to current week
- "N225 Monthly" → Link to current month with daily view

## Percentage Change Analysis

The chart now includes powerful percentage change analysis tools!

### Visual Percentage Histogram

A histogram is displayed at the bottom of the chart showing the percentage change between each candle:
- **Green bars**: Positive percentage change (price went up)
- **Red bars**: Negative percentage change (price went down)
- **Bar height**: Magnitude of the percentage change

### Enhanced Statistics Panel

New percentage metrics are displayed:

| Metric | Description |
|--------|-------------|
| **Avg % Change** | Average absolute percentage change per candle |
| **Max % Up** | Largest single-candle percentage gain |
| **Max % Down** | Largest single-candle percentage drop |
| **Win Rate** | Percentage of candles that closed higher than previous |

### Toggle Percentage Display

Use the **"% Change: ON/OFF"** button to show or hide the percentage histogram while keeping the main candlestick chart visible.

### Use Cases

**Day Trading Analysis**:
```
n225_chart.html?start=2024-01-04&timeframe=1m
```
See minute-by-minute percentage changes to identify volatile periods.

**Volatility Analysis**:
```
n225_chart.html?start=2024-01-01&end=2024-01-31&timeframe=1d
```
View daily percentage changes to spot volatile trading days.

**Intraday Patterns**:
```
n225_chart.html?start=2024-01-04&end=2024-01-05&timeframe=5m
```
Identify time periods with consistently large percentage moves.

### Tips

- Use the **1m timeframe** for detailed intraday percentage analysis
- Use the **1d timeframe** for long-term volatility comparison
- The percentage histogram helps identify:
  - Periods of high volatility (tall bars)
  - Trending periods (consistent color bars)
  - Reversal points (color changes)

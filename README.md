# N225 Chart Visualizer

Interactive chart visualization for Nikkei 225 (N225) 1-minute data covering 2020-2026.

## Files

- **N225_1min_2020-2026_complete.csv** - Original N225 1-minute data (548,402 records)
- **convert_n225_data.py** - Python script to convert CSV to JavaScript format
- **n225_data.js** - Converted data in JavaScript format (47 MB)
- **n225_chart.html** - Interactive chart visualization

## Usage

### 1. Convert Data (if needed)

```bash
python convert_n225_data.py
```

This will process `N225_1min_2020-2026_complete.csv` and generate `n225_data.js`.

### 2. Open Chart

**Option A: Direct Open (Simple)**
Simply open `n225_chart.html` in your web browser.

**Option B: With Query Parameters (Need HTTP Server)**
For URL parameters to work, run a local server:
```bash
python -m http.server 8000
```
Then access: `http://localhost:8000/n225_chart.html?start=2024-01-04&end=2024-01-05`

**Option C: Use Chart Launcher (Best for file://)**
Open `test_url.html` - a friendly UI for launching the chart with date ranges.

#### URL Query Parameters

**Note:** Query parameters work best with HTTP server or the Chart Launcher.

```
http://localhost:8000/n225_chart.html?start=2024-01-04&end=2024-01-05
```

**Parameters:**
- `start` - Start date in YYYY-MM-DD format
- `end` - End date in YYYY-MM-DD format (optional, defaults to start date)
- `timeframe` or `tf` - Timeframe: 1m, 5m, 15m, 30m, 1h, 4h, 1d (optional, defaults to 1m)

**Not working?** See `TROUBLESHOOTING.md` or use `test_url.html` (Chart Launcher).

### 3. Features

- **Date Range Selection**: Filter data by start and end dates
- **Multiple Timeframes**: View 1m, 5m, 15m, 30m, 1h, 4h, or daily candles
- **Statistics Panel**: Shows open, high, low, close, and price change
- **Percentage Analysis**:
  - Visual histogram showing % change between candles
  - Average % change per candle
  - Maximum % up/down moves
  - Win rate (% of positive candles)
- **Interactive Chart**: Zoom, pan, and crosshair for detailed analysis
- **Professional Design**: Modern dark theme optimized for trading
- **Toggle % Change**: Turn percentage histogram on/off

## Chart Controls

1. Select start and end dates
2. Click "Load Chart" to display data
3. Switch between timeframes using the buttons
4. Use mouse to zoom (scroll) and pan (drag)
5. Hover over candles to see exact values

## Data Info

- **Total Records**: 548,402 1-minute candles
- **Date Range**: 2020-01-06 09:00 to 2026-02-13 15:30 (JST)
- **Format**: OHLC (Open, High, Low, Close)
- **Timezone Display**: Tokyo Standard Time (JST wall-clock)
- **Source Timezone**: Converted from UTC/Australian Eastern Time (+0/+10/+11)
- **Note**: Times are displayed as JST market hours (e.g., 09:00-15:30) regardless of your browser's timezone

## Technology Stack

- **Chart Library**: Lightweight Charts by TradingView
- **Data Processing**: Python 3
- **Visualization**: Pure JavaScript (no framework required)

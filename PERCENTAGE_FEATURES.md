# Percentage Change Features - Quick Reference

## Visual Features Added

### 1. Percentage Histogram (Bottom of Chart)
- **Green bars**: Positive % change (price increased)
- **Red bars**: Negative % change (price decreased)
- **Bar height**: Magnitude of the % change
- **Location**: Below the main candlestick chart
- **Scale**: Left side (percentage scale)

### 2. Enhanced Statistics Panel

Four new metrics added to the statistics panel:

| Metric | Description | Use Case |
|--------|-------------|----------|
| **Avg % Change** | Average absolute % change per candle | Measure overall volatility |
| **Max % Up** | Largest single-candle % gain | Find biggest upward moves |
| **Max % Down** | Largest single-candle % drop | Find biggest downward moves |
| **Win Rate** | % of candles that closed higher | Trend strength indicator |

### 3. Toggle Button

New **"% Change: ON/OFF"** button in the Actions section:
- Click to show/hide the percentage histogram
- Candlestick chart remains visible
- Statistics continue to update

## Example Use Cases

### Identify Volatile Periods
```
n225_chart.html?start=2024-01-04&timeframe=1m
```
Look for tall bars in the histogram = high volatility minutes

### Find Best Trading Hours
```
n225_chart.html?start=2024-01-04&end=2024-01-08&timeframe=1h
```
Check which hours have the highest average % change

### Spot Trend Days
```
n225_chart.html?start=2024-01-01&end=2024-01-31&timeframe=1d
```
Consecutive green/red bars = strong trending days

### Analyze Reversals
Look for sudden color changes in the histogram:
- Many green bars → sudden red bar = potential reversal
- Many red bars → sudden green bar = potential bottom

## Reading the Statistics

### Avg % Change
- **< 0.1%**: Low volatility period
- **0.1-0.3%**: Normal volatility
- **> 0.3%**: High volatility

### Win Rate
- **> 60%**: Strong uptrend
- **40-60%**: Ranging market
- **< 40%**: Strong downtrend

### Max % Moves
- Helps identify significant price movements
- Compare across different timeframes
- Useful for risk management

## Tips

1. **Use 1m timeframe** for intraday volatility patterns
2. **Use 1h timeframe** for daily volatility cycles
3. **Use 1d timeframe** for long-term volatility trends
4. **Toggle OFF** the histogram when you want to focus only on price action
5. **Look for patterns**: Volatility clusters often precede major moves

## Technical Details

- Percentage change calculated as: `((current_close - previous_close) / previous_close) × 100`
- All statistics update automatically when changing timeframe or date range
- Histogram uses same time scale as candlestick chart for easy correlation

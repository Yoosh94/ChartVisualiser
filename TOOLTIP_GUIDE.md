# Chart Tooltip Guide

## How to See Percentage Values

The chart now has an **interactive tooltip** that shows exact values when you hover over candles or histogram bars!

## How to Use

### Step 1: Load Chart Data
```
1. Open n225_chart.html
2. Select date range (e.g., 2020-01-08 to 2020-01-08)
3. Click "Load Chart"
```

### Step 2: Hover Over Chart
**Simply move your mouse over any candle or histogram bar**

A tooltip will appear showing:

```
┌─────────────────────────────┐
│ Jan 8, 2020, 09:05          │
├─────────────────────────────┤
│ Open:          23,214.27    │
│ High:          23,250.65    │
│ Low:           23,202.70    │
│ Close:         23,240.66    │
├─────────────────────────────┤
│ % Change:      +0.114%      │ ← Exact percentage!
└─────────────────────────────┘
```

## Tooltip Features

### 📊 Price Information
- **Open**: Opening price for the period
- **High**: Highest price (shown in green)
- **Low**: Lowest price (shown in red)
- **Close**: Closing price

### 📈 Percentage Change
- **Exact Value**: Shows to 3 decimal places (e.g., +0.114%)
- **Color Coded**:
  - 🟢 **Green** = Positive change (price went up)
  - 🔴 **Red** = Negative change (price went down)
- **Sign**: Shows + or - prefix

### ⏰ Time Display
- Shows exact date and time in JST
- Format: Month Day, Year, HH:MM

## Examples

### Positive Change
```
% Change: +0.253%  (Green)
```
Means: Price increased by 0.253% from previous candle

### Negative Change
```
% Change: -0.142%  (Red)
```
Means: Price decreased by 0.142% from previous candle

### Large Move
```
% Change: +1.567%  (Green)
```
Means: Significant upward move of 1.567%

## Tips

### Finding Large Moves
1. Look for **tall bars** in the histogram
2. Hover over them to see exact percentage
3. Green bars = biggest gains
4. Red bars = biggest losses

### Analyzing Volatility
1. Use 5m or 15m timeframe for clarity
2. Hover over each bar to compare values
3. Stats panel shows max/min % changes

### Intraday Analysis
```
URL: n225_chart.html#start=2020-01-08&timeframe=5m

Then:
1. Hover over morning bars (09:00-10:00)
2. Compare with afternoon bars (14:00-15:00)
3. Find which hour had biggest % moves
```

## Tooltip Positioning

The tooltip automatically positions itself:
- **Default**: Right and below your cursor
- **Near right edge**: Left of cursor (stays in view)
- **Near bottom**: Above cursor (stays in view)

## Keyboard Shortcuts

While hovering over chart:
- **Left/Right Arrow Keys**: Move between candles
- **+/-**: Zoom in/out
- **Mouse Wheel**: Zoom
- **Click + Drag**: Pan chart

## Troubleshooting

### Tooltip Not Appearing

**Check 1: Is data loaded?**
- Chart should show candlesticks
- Status bar should show "Displaying X candles"

**Check 2: Are you hovering over chart area?**
- Hover directly over a candle or histogram bar
- Not on empty space

**Check 3: Is % Change turned on?**
- Click "% Change: ON" button if it says "OFF"

### Tooltip Shows Wrong Data

**Check:** Date range is correct
- Verify start/end dates in inputs
- Click "Load Chart" after changing dates

### Tooltip Position Issues

**Fix:** Resize browser window
- Tooltip positioning adjusts automatically
- Try full screen (F11)

## Advanced Usage

### Compare Multiple Days

```
Day 1: 2020-01-08
1. Load chart
2. Hover over bars, note largest % change
3. Take screenshot

Day 2: 2020-01-09
1. Change date, reload
2. Compare largest % changes
3. Which day was more volatile?
```

### Find Trading Opportunities

```
1. Load 1-minute chart for a day
2. Hover over bars to find:
   - Consecutive positive % (uptrend)
   - Consecutive negative % (downtrend)
   - Large sudden % changes (reversal?)
```

### Export Data

While hovering:
1. Press Print Screen to capture tooltip
2. Or manually record values from tooltip
3. Build spreadsheet of key moments

## What Each Metric Tells You

### % Change = Close vs Previous Close
```
If Previous Close = 23,200
And Current Close = 23,250
Then % Change = +0.216%

Calculation: (23,250 - 23,200) / 23,200 × 100
```

### Why 3 Decimal Places?
- Intraday moves are often small (< 1%)
- 3 decimals show precise micro-movements
- Useful for day trading analysis

### Cumulative Effect
```
Candle 1: +0.100%
Candle 2: +0.150%
Candle 3: +0.200%
Total: ~0.450% move over 3 periods
```

## Quick Reference

| Action | Result |
|--------|--------|
| Hover over candle | See OHLC prices |
| Hover over histogram bar | See % change |
| Move mouse | Tooltip follows |
| Move off chart | Tooltip disappears |
| Arrow keys | Navigate candles |
| Zoom in | See more detail per candle |

## Best Practices

1. **Start with daily view** for overview
2. **Drill down to 5m/1m** for specific days
3. **Use tooltip** to find exact values
4. **Stats panel** shows overall max/min
5. **Tooltip** shows individual candle data

---

**🎯 Quick Test:**
Open: `n225_chart.html#start=2020-01-08&timeframe=5m`
Hover over any green or red bar - you'll see the exact % change!

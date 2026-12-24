# Troubleshooting Guide

## Query Parameters Not Working with file:// URLs

### Problem
URLs like `file:///C:/personalDev/ChartVisualiser/n225_chart.html?start=2024-01-04&end=2024-01-05` don't work properly.

### Why This Happens
Browsers handle `file://` URLs differently than `http://` URLs, and query parameters may not be properly parsed or may be blocked for security reasons.

## Solutions

### Solution 1: Use the Chart Launcher (Easiest)
Open `test_url.html` in your browser:
1. Select start/end dates and timeframe
2. Click "Open Chart" button
3. Works with file:// URLs!

### Solution 2: Run a Local HTTP Server (Recommended)

**Python 3:**
```bash
cd C:\personalDev\ChartVisualiser
python -m http.server 8000
```

**Python 2:**
```bash
python -m SimpleHTTPServer 8000
```

**Node.js (if installed):**
```bash
npx http-server -p 8000
```

Then access:
```
http://localhost:8000/n225_chart.html?start=2024-01-04&end=2024-01-05
```

### Solution 3: Manual Date Selection
1. Open `n225_chart.html` directly (double-click)
2. Manually select start/end dates in the UI
3. Click "Load Chart"

## Testing Query Parameters

### Check Console for Debug Info
1. Open `n225_chart.html`
2. Press `F12` to open Developer Tools
3. Click "Console" tab
4. Refresh the page
5. Look for messages like:
   - "Query params: {start: '2024-01-04', end: '2024-01-05'}"
   - "Auto-loading chart from URL parameters..."

### If You See Errors
- **"Query params: {start: null, end: null}"** → Parameters not parsed
- **"Not auto-loading"** → Parameters not detected
- Try Solution 1 or 2 above

## Common Issues

### Issue: Chart Doesn't Auto-Load
**Check:**
1. Date format is YYYY-MM-DD
2. Both start and end dates are provided (or end defaults to start)
3. Console shows "Auto-loading chart from URL parameters..."

### Issue: Invalid Date Range
**Check:**
1. Start date is before end date
2. Dates are within data range (2020-01-06 to 2026-02-13)
3. Dates are valid calendar dates

### Issue: Timeframe Not Applied
**Valid timeframes:** `1m`, `5m`, `15m`, `30m`, `1h`, `4h`, `1d`

**Example:**
```
# Correct
?start=2024-01-04&timeframe=1h

# Wrong (will be ignored)
?start=2024-01-04&timeframe=1hour
```

## Browser-Specific Issues

### Chrome/Edge
- May block file:// query parameters for security
- **Solution:** Use local HTTP server

### Firefox
- Usually handles file:// URLs better
- May still have issues with some parameters

### Safari
- Strictest with file:// URLs
- **Solution:** Always use HTTP server

## Quick Test

1. Start local server:
   ```bash
   python -m http.server 8000
   ```

2. Test this URL in your browser:
   ```
   http://localhost:8000/n225_chart.html?start=2024-01-04&end=2024-01-05&timeframe=1h
   ```

3. Chart should auto-load with Jan 4-5, 2024 data in 1-hour view

## Still Not Working?

1. Check browser console (F12) for JavaScript errors
2. Verify `n225_data.js` is loaded (should see "Total data points: 548402")
3. Try the chart launcher: `test_url.html`
4. Ensure dates are within the data range

# Troubleshooting: URL Not Working

## Problem
This URL doesn't load the chart:
```
file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=2020-01-08&end=2020-01-08&timeframe=5m
```

## Quick Solutions

### Solution 1: Use Diagnostic Tool (Recommended!)
1. Open **`diagnose.html`** in your browser
2. It will automatically test your URL and show exactly what's wrong
3. Follow the suggested fixes

### Solution 2: Use Test Pages
1. Open **`direct_test.html`**
2. Click any test link
3. If those work, compare with your URL format

### Solution 3: Manual Load
1. Open `n225_chart.html` directly (double-click)
2. Set Start Date: `2020-01-08`
3. Set End Date: `2020-01-08`
4. Set Timeframe: `5m`
5. Click "Load Chart"

## Common Issues & Fixes

### Issue 1: Chart Opens But Stays Blank

**Symptom:** Window opens but shows "Select date range and click Load Chart"

**Cause:** Hash parameters not being parsed

**Fix:** Check browser console (F12):
1. Press F12 in the chart window
2. Click "Console" tab
3. Look for messages like:
   - ✓ "Hash params found: {start: '2020-01-08'...}"
   - ✗ "Query params: {start: null...}"

If you see "start: null", the hash isn't being parsed.

**Try:**
- Use `direct_test.html` links instead
- Use relative path: `n225_chart.html#start=2020-01-08&timeframe=5m`

### Issue 2: "No data found for selected date range"

**Symptom:** Alert shows "No data found"

**Cause:** Date format or date out of range

**Check:**
1. Open `diagnose.html`
2. Enter date: `2020-01-08`
3. Click "Check Date"
4. Should show "Found 360 records"

**If no records found:**
- Verify data file: `n225_data.js` should be 47 MB
- Check available dates: 2020-01-06 to 2026-02-13
- Use a different date for testing (e.g., 2024-01-04)

### Issue 3: Nothing Happens When Clicking Link

**Symptom:** Click link, nothing opens

**Causes:**
- Path is incorrect
- Browser blocks file:// URLs
- Popup blocker

**Fixes:**
1. Right-click link → "Open in new tab"
2. Copy URL → Paste in browser address bar → Enter
3. Use relative path instead of absolute:
   ```
   n225_chart.html#start=2020-01-08&timeframe=5m
   ```

### Issue 4: Works in Browser, Not from Excel

**Symptom:** Clicking link in browser works, but not from Excel hyperlink

**Fix:** Make sure Excel formula uses correct format:
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=2020-01-08&timeframe=5m", "View Chart")
```

**Common mistakes:**
- ❌ Using `\` instead of `/` in path
- ❌ Using `?` instead of `#`
- ❌ Missing `file:///` prefix
- ❌ Not using TEXT() for date formatting

**Correct Excel formula with cell reference:**
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A1,"yyyy-mm-dd")&"&timeframe=5m", "Chart")
```

## Debugging Checklist

Run through this checklist:

- [ ] Data file exists: `n225_data.js` (47 MB)
- [ ] Date is in correct format: `YYYY-MM-DD`
- [ ] Date is within range: `2020-01-06` to `2026-02-13`
- [ ] Using hash `#` not question mark `?`
- [ ] Path uses forward slashes `/` not backslashes `\`
- [ ] Timeframe is valid: `1m`, `5m`, `15m`, `30m`, `1h`, `4h`, `1d`
- [ ] Browser console shows no JavaScript errors (F12)

## Step-by-Step Debug Process

### Step 1: Test Data Loading
```
Open: n225_chart.html (direct, no parameters)
Expected: Chart interface loads, shows "Ready to load data"
```

### Step 2: Test Manual Load
```
In chart:
1. Start Date: 2020-01-08
2. End Date: 2020-01-08
3. Timeframe: 5m
4. Click "Load Chart"
Expected: Candlesticks appear
```

### Step 3: Test URL Parsing
```
Open: diagnose.html
Expected: Shows parsed parameters from your URL
```

### Step 4: Test Specific URL
```
Open: direct_test.html
Click: "Open Chart: 2020-01-08 (5m)"
Expected: Chart opens with 2020-01-08 data
```

### Step 5: Check Console
```
In chart window (F12 → Console):
Expected messages:
- "=== URL Parameter Parsing ==="
- "✓ Setting start date: 2020-01-08"
- "✓ Auto-loading chart..."
- "Displaying X candles"
```

## Still Not Working?

### Last Resort Options

1. **Use Chart Launcher**
   - Open `test_url.html`
   - Use the UI to select dates
   - Click "Open Chart"

2. **Local HTTP Server**
   ```bash
   python -m http.server 8000
   ```
   Then use: `http://localhost:8000/n225_chart.html#start=2020-01-08&timeframe=5m`

3. **Report Issue**
   - Open `diagnose.html`
   - Copy all test results
   - Include:
     - Your URL
     - Browser name and version
     - Console errors (F12)
     - Screenshot

## Expected Behavior

When the URL works correctly:

1. **Window opens** - Chart window appears
2. **Data loads** - Dates auto-populate in inputs
3. **Chart displays** - Candlesticks appear automatically
4. **Stats show** - Statistics panel shows data for 2020-01-08
5. **Console confirms** - F12 console shows "✓ Auto-loading chart..."

## Working Example

This URL SHOULD work:
```
file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=2020-01-08&timeframe=5m
```

Verify:
- Data: 360 records for 2020-01-08 ✓
- Format: Hash-based parameters ✓
- Path: Forward slashes ✓
- Dates: Within range ✓

If this exact URL doesn't work, the issue is likely:
- Browser security settings
- Missing/corrupted data file
- JavaScript error

Run `diagnose.html` to identify the exact issue!

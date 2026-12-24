# Linking N225 Chart from Excel

Complete guide for creating hyperlinks to the N225 chart from Excel spreadsheets.

## Method 1: Hash-Based URLs (Recommended for Excel)

Hash-based URLs work perfectly with Excel hyperlinks and `file://` URLs.

### Format
```
file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=2024-01-04&end=2024-01-05&timeframe=1h
```

**Note the `#` instead of `?`** - This is crucial for file:// URLs to work!

### Excel Formula Examples

**Basic date range:**
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=2024-01-04&end=2024-01-05", "View Chart")
```

**Dynamic date from cell:**
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A2,"yyyy-mm-dd")&"&end="&TEXT(B2,"yyyy-mm-dd")&"&timeframe=1h", "View Chart")
```

**Single day with timeframe:**
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=2024-01-04&timeframe=1m", "Intraday")
```

**Week view:**
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=2024-01-01&end=2024-01-05&timeframe=1h", "Week 1")
```

## Method 2: Excel VBA Button (Advanced)

Create a button in Excel that opens the chart with dates from cells.

### Step 1: Add a Button
1. Go to `Developer` tab (if not visible: File → Options → Customize Ribbon → Check "Developer")
2. Click `Insert` → Choose "Button" (Form Control)
3. Draw the button on your sheet
4. Name it "Open N225 Chart"

### Step 2: Add VBA Code
When prompted, paste this code:

```vba
Sub OpenN225Chart()
    Dim startDate As String
    Dim endDate As String
    Dim timeframe As String
    Dim chartPath As String
    Dim url As String

    ' Get values from cells (adjust cell references as needed)
    startDate = Format(Range("A2").Value, "yyyy-mm-dd")
    endDate = Format(Range("B2").Value, "yyyy-mm-dd")
    timeframe = Range("C2").Value  ' e.g., "1h", "1d", etc.

    ' Build the file path
    chartPath = "C:\personalDev\ChartVisualiser\n225_chart.html"

    ' Build URL with hash parameters
    url = "file:///" & Replace(chartPath, "\", "/") & "#start=" & startDate & "&end=" & endDate & "&timeframe=" & timeframe

    ' Open in default browser
    ThisWorkbook.FollowHyperlink url
End Sub
```

### Step 3: Customize Cell References
- `A2` = Start date cell
- `B2` = End date cell
- `C2` = Timeframe cell (enter "1h", "1d", etc.)

## Method 3: Excel Table with Multiple Links

Create a table of predefined chart views.

### Example Table Structure

| Description | Start Date | End Date | Timeframe | Chart Link |
|------------|------------|----------|-----------|------------|
| Today 1min | 2024-01-04 | 2024-01-04 | 1m | [View Chart] |
| This Week Hourly | 2024-01-01 | 2024-01-05 | 1h | [View Chart] |
| January Daily | 2024-01-01 | 2024-01-31 | 1d | [View Chart] |

### Formula for "Chart Link" Column (E2)
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(B2,"yyyy-mm-dd")&"&end="&TEXT(C2,"yyyy-mm-dd")&"&timeframe="&D2, "View Chart")
```

Then drag the formula down for all rows!

## Parameter Reference

### Available Parameters

| Parameter | Format | Example | Description |
|-----------|--------|---------|-------------|
| `start` | YYYY-MM-DD | 2024-01-04 | Start date (required) |
| `end` | YYYY-MM-DD | 2024-01-05 | End date (optional, defaults to start) |
| `timeframe` or `tf` | 1m/5m/15m/30m/1h/4h/1d | 1h | Candle timeframe (optional, defaults to 1m) |

### Timeframe Options
- `1m` = 1 minute
- `5m` = 5 minutes
- `15m` = 15 minutes
- `30m` = 30 minutes
- `1h` = 1 hour
- `4h` = 4 hours
- `1d` = Daily

## Excel Date Formatting Tips

### Convert Excel Date to URL Format
```excel
TEXT(A1, "yyyy-mm-dd")
```

### Calculate Date Ranges
**Tomorrow:**
```excel
=TEXT(TODAY()+1, "yyyy-mm-dd")
```

**Next 7 days:**
```excel
Start: =TEXT(TODAY(), "yyyy-mm-dd")
End: =TEXT(TODAY()+7, "yyyy-mm-dd")
```

**This Month:**
```excel
Start: =TEXT(DATE(YEAR(TODAY()),MONTH(TODAY()),1), "yyyy-mm-dd")
End: =TEXT(EOMONTH(TODAY(),0), "yyyy-mm-dd")
```

## Example Excel Setup

### Trading Journal Template

```
┌──────────────┬────────────┬──────────┬──────────┬─────────────┐
│ Trade Date   │ Start Time │ End Time │ Timeframe│ View Chart  │
├──────────────┼────────────┼──────────┼──────────┼─────────────┤
│ 2024-01-04   │ 09:00      │ 15:00    │ 1m       │ [View 1m]   │
│ 2024-01-04   │ 09:00      │ 15:00    │ 5m       │ [View 5m]   │
│ 2024-01-05   │ 09:00      │ 15:00    │ 1h       │ [View 1h]   │
└──────────────┴────────────┴──────────┴──────────┴─────────────┘
```

**Formula for "View Chart" (E2):**
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A2,"yyyy-mm-dd")&"&timeframe="&D2, "View " & D2)
```

## Troubleshooting

### Issue: Link opens but doesn't load data
**Solution:** Verify you're using `#` not `?` in the URL.

**Wrong:** `...chart.html?start=2024-01-04`
**Right:** `...chart.html#start=2024-01-04`

### Issue: Date format errors
**Solution:** Always use `TEXT(cell, "yyyy-mm-dd")` to format dates properly.

### Issue: Link doesn't open
**Solutions:**
1. Check the file path is correct (use absolute path)
2. Replace backslashes `\` with forward slashes `/`
3. Add `file:///` prefix

### Issue: Special characters in path
If your path has spaces, they work fine with `file:///`, but you can encode them:
- Space = `%20`
- Example: `file:///C:/My%20Documents/chart.html`

## Quick Copy-Paste Examples

### For Cell A1 = Date:
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A1,"yyyy-mm-dd"), "Chart")
```

### For Date Range A1 to B1:
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A1,"yyyy-mm-dd")&"&end="&TEXT(B1,"yyyy-mm-dd"), "Chart")
```

### With Timeframe in C1:
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A1,"yyyy-mm-dd")&"&end="&TEXT(B1,"yyyy-mm-dd")&"&timeframe="&C1, "Chart")
```

## Advanced: Dynamic Chart Dashboard

Create a dashboard with buttons for different views:

1. **Cell A1:** Current Date
2. **Buttons:**
   - "Today 1m" → `#start={TODAY}&timeframe=1m`
   - "Today 5m" → `#start={TODAY}&timeframe=5m`
   - "Week 1h" → `#start={WEEK_START}&end={WEEK_END}&timeframe=1h`
   - "Month Daily" → `#start={MONTH_START}&end={MONTH_END}&timeframe=1d`

Use named ranges and formulas to make it dynamic!

## Need Help?

See `TROUBLESHOOTING.md` for more solutions.

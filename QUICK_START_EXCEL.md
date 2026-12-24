# Quick Start: Excel Linking

## The Solution: Use Hash (#) Instead of Question Mark (?)

**✅ This works in Excel:**
```
file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=2024-01-04&end=2024-01-05
```

**❌ This doesn't work:**
```
file:///C:/personalDev/ChartVisualiser/n225_chart.html?start=2024-01-04&end=2024-01-05
```

## 3 Quick Ways to Link from Excel

### Method 1: Simple HYPERLINK Formula (Easiest!)

In any Excel cell, enter:
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=2024-01-04&end=2024-01-05", "View Chart")
```

Click the link → Chart opens with Jan 4-5, 2024!

### Method 2: Dynamic Dates from Cells

**Setup:**
- Cell A1: Start date (e.g., 1/4/2024)
- Cell B1: End date (e.g., 1/5/2024)
- Cell C1: Formula below

**Formula:**
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A1,"yyyy-mm-dd")&"&end="&TEXT(B1,"yyyy-mm-dd")&"&timeframe=1h", "📊 View Chart")
```

Change dates in A1/B1 → Link updates automatically!

### Method 3: Copy from CSV Example

1. Open `excel_example.csv` in Excel
2. Copy the URLs from the "Chart URL" column
3. Paste into your Excel file
4. Click to open!

## URL Format

### Required
```
file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=YYYY-MM-DD
```

### With End Date
```
file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=YYYY-MM-DD&end=YYYY-MM-DD
```

### With Timeframe
```
file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=YYYY-MM-DD&end=YYYY-MM-DD&timeframe=1h
```

## Timeframe Options

| Code | Meaning |
|------|---------|
| `1m` | 1 Minute |
| `5m` | 5 Minutes |
| `15m` | 15 Minutes |
| `30m` | 30 Minutes |
| `1h` | 1 Hour |
| `4h` | 4 Hours |
| `1d` | Daily |

## Real-World Examples

### Trading Journal
Create a table with trade data and chart links:

| Trade Date | Entry | Exit | Result | View Chart |
|------------|-------|------|--------|------------|
| 2024-01-04 | 33000 | 33200 | +200 | =HYPERLINK(...) |

**Formula for "View Chart" (E2):**
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A2,"yyyy-mm-dd")&"&timeframe=1m", "📊 1m")
```

### Weekly Review
```excel
' Cell A1: Week Start (e.g., 1/1/2024)
' Cell B1: Week End (e.g., 1/5/2024)

=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A1,"yyyy-mm-dd")&"&end="&TEXT(B1,"yyyy-mm-dd")&"&timeframe=1h", "Week View")
```

### Monthly Overview
```excel
' Cell A1: Month Start (1/1/2024)
' Cell B1: Month End (1/31/2024)

=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A1,"yyyy-mm-dd")&"&end="&TEXT(B1,"yyyy-mm-dd")&"&timeframe=1d", "January")
```

## Test First!

Before using in Excel:
1. Open `test_hash_urls.html` in your browser
2. Click the test links
3. Verify charts open correctly
4. Then use the same format in Excel!

## Troubleshooting

### Link doesn't open
- Check path: Must be `file:///C:/` (three slashes)
- Use forward slashes `/` not backslashes `\`
- Verify file exists at that path

### Chart opens but no data loads
- Make sure you're using `#` not `?`
- Check date format: Must be `yyyy-mm-dd`
- Open browser console (F12) to see error messages

### Dates show as numbers in Excel
Use `TEXT()` function:
```excel
TEXT(A1, "yyyy-mm-dd")
```

## Need More Help?

- **Complete Guide:** `EXCEL_LINKING.md` (6.8 KB)
- **Test URLs:** `test_hash_urls.html`
- **CSV Example:** `excel_example.csv`
- **General Help:** `TROUBLESHOOTING.md`

## Copy-Paste Templates

### Basic Link
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=2024-01-04", "Chart")
```

### With Date Range
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start=2024-01-04&end=2024-01-05", "Chart")
```

### Dynamic from Cells A1 & B1
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A1,"yyyy-mm-dd")&"&end="&TEXT(B1,"yyyy-mm-dd"), "Chart")
```

### With Timeframe from Cell C1
```excel
=HYPERLINK("file:///C:/personalDev/ChartVisualiser/n225_chart.html#start="&TEXT(A1,"yyyy-mm-dd")&"&end="&TEXT(B1,"yyyy-mm-dd")&"&timeframe="&C1, "Chart")
```

---

**✅ Ready to use! Just copy any formula above into Excel and adjust the cell references.**

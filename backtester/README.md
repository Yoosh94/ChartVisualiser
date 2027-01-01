# Backtester - Trade Playbook

A browser-based backtesting application for 1-minute OHLC data. Import any stock's CSV data, step through candles one at a time, place trades visually on the chart, and build a playbook of your setups with full statistics.

## Prerequisites

- **Node.js 22+** (if you have an older version, install [fnm](https://github.com/Schniz/fnm) and run `fnm install 22 && fnm use 22`)
- npm (comes with Node.js)

## Getting Started

```bash
cd backtester
npm install
npm start
```

Open **http://localhost:5173** in your browser. The app has no password, so it can be opened only on the computer it runs on.

To run on a specific port:

```bash
npm start -- --port 3000
```

## CSV Data Format

Import any CSV file with OHLC columns. The parser auto-detects common column names:

| Column | Accepted names |
|--------|---------------|
| Date/Time | `Date`, `Time`, `DateTime`, `Timestamp` |
| Open | `Open`, `O` |
| High | `High`, `H` |
| Low | `Low`, `L` |
| Close | `Close`, `C`, `Adj Close` |
| Volume | `Volume`, `Vol`, `V` (optional) |

Supported date formats:
- `2025-01-06 10:00:00` (ISO)
- `2025-01-06 10:00:00+11:00` (with timezone offset — offset is stripped, treated as wall-clock time)
- `2025-01-06T10:00:00`
- `01/06/2025 10:00`

## Workflow

### 1. Import Data

- Drag and drop a CSV file onto the import area, or click to browse
- The app shows a summary: symbol, total candles, date range, trading days

### 2. Start Backtesting

- The app opens on the list of backtests. Click **New backtest** and give a name, instrument, playbook, start date and commission (US dollars per lot, round trip)
- Click **Start**. Replay opens at the start of the first day with prices on or after the start date
- Your place and trades are saved as you go. Click **Close** to go back to the list, and **Open** to carry on from the same minute
- **Rename** changes a backtest's name. Its instrument, playbook, start date and commission stay as they were
- **Delete** removes a backtest with its trades, their screenshots and its drawings, in every browser. It asks first, and makes a backup of all saved data before it deletes

### 3. Reveal Candles

| Action | How |
|--------|-----|
| Next candle | Click **Next** button, press `Space` or `Right Arrow` |
| Go back one step | Click **Back** button or press `Left Arrow`. Close the open trade or cancel the waiting order first |
| Reveal all | Click **All** button |
| Auto-play | Click **Auto** button or press `Shift+Space` |
| Change speed | Click `[1] [5] [15]` to reveal 1, 5, or 15 candles per click |
| Adjust auto-play interval | Drag the speed slider (100ms - 2000ms) |
| Show previous days for context | Change **Ctx** dropdown (0 - 5 days) |

### 4. Navigate Days

| Action | How |
|--------|-----|
| Next day | Click the right arrow or press `Shift+Right Arrow` |
| Previous day | Click the left arrow or press `Shift+Left Arrow` |
| Jump to date | Click the date picker in the toolbar |

### 5. Place a Trade

Trades use a 3-step flow:

1. Press `L` (Long) or `S` (Short), or click the Long/Short buttons in the trade panel
2. **Click the chart** to set your **entry price** — a blue dashed line appears
3. **Click the chart** to set your **stop loss** — a red dashed line appears, and a green TP line is auto-suggested based on your default R:R ratio

You are now on the **Confirm** step:

- **Click the chart again** to adjust your take profit freely (it is not locked)
- Or type values directly in the Entry/SL/TP input fields
- The **Playbook** is the one the backtest was started with
- Add a **comment**
- Click the big **CONFIRM LONG/SHORT TRADE** button

### 6. Order Execution

After confirming, the trade enters **Pending** status (shown with orange dashed lines):

- **Limit order**: Entry price is away from current price — waits for a future candle's price range (low-high) to touch it
- **Market order**: Entry price matches current price — fills immediately

As you reveal candles, the system checks each new candle:
- If the candle's low-high range includes your entry price, the order **fills** and becomes **Active**
- Active trades then check each new candle for SL/TP hits
- When SL or TP is hit, the trade auto-closes and shows a result notification

You can also:
- **Partial Exit** — close part of your position at a price
- **Re-enter** — add back to a partially closed position
- **Manual Close** — close the entire position at a custom price

### 7. Review and Edit Trades

Click **Trades** in the toolbar to see all trades in a sortable, filterable table:

- The list holds the open backtest's trades, and is empty while none is open
- Filter by direction, win/loss, date range
- Sort by any column (click the header)
- Click a row to expand and see full details
- Click **Edit Trade** to change a trade's playbook and notes
- Add or remove a trade's **entry tags** and **exit tags**, from one shared list (click **Tags** in the toolbar to manage it)

### 8. Playbook and Statistics

Click **Playbook** in the toolbar to open the playbook manager:

- Create playbook entries (e.g., "5min ORB", "VWAP Bounce")
- View statistics per playbook: win rate, avg R:R, max R:R, profit factor, expectancy, consecutive wins/losses, avg duration, total P&L
- **Strategy** in the toolbar filters trades by tag, and its tag breakdown shows the results for each tag
- A playbook that a backtest uses cannot be deleted
- **Export** playbooks and backtests, with their trades, as JSON. Screenshots are not in the file
- **Import** an exported file. Each backtest in it is added as a new copy; trades without a backtest are left out

## Tags from Notes

A model in [Ollama](https://ollama.com/download), running on your computer, can tag each trade from its notes: entry tags from the entry note and the notes on additions, exit tags from the exit notes. Each note is sent by itself, so entry tags never see how the trade ended. Notes are not sent anywhere else: cloud models and addresses on other computers are refused.

1. Install Ollama and a model: `ollama pull qwen3.5:4b`
2. Click **Tags** in the toolbar, and under **Tags from notes** click **Check 20 notes**. It uses your newest notes, made up to 20 with sample notes, and adds nothing to your tags or trades. To compare, choose another installed model and check again
3. If the tags are good enough, click **Tags are good: tag my trades with ...**. From then on every trade with a note is tagged, old ones too, and a note is tagged again when you change it

Trades and notes are saved without waiting. While Ollama is off or the model is missing, the app says so and tags the waiting notes later. A note that fails three times is marked on its trade, with **Retry**. Tags you add by hand stay, and a tag you remove does not come back.

Settings are in `.env.example`: `TAGGING_MODEL` and `TAGGING_OLLAMA_URL`.

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `Right Arrow` or `Space` | Reveal next candle |
| `Left Arrow` | Go back one step |
| `Shift + Right Arrow` | Next day |
| `Shift + Left Arrow` | Previous day |
| `Shift + Space` | Toggle auto-play |
| `L` | Start long trade placement |
| `S` | Start short trade placement |
| `Escape` | Cancel trade placement |

Shortcuts are disabled when typing in input fields.

## Data Storage

Playbooks, backtests, their trades, screenshots and drawings, and each instrument's EMAs are stored by the local server only, in `server/data/`. The tag list and each trade's tags are stored there too, with what has been tagged from each note. The server backs `server/data/` up once a day to `ChartVisualiser-backups`, beside the repo.

The browser saves only your display choices, in `localStorage`, for each Chrome profile: time zone, chart layout, days of history for each timeframe, whether a closed trade is screenshotted, the session switches and the time presets.

Older versions also kept a database in the browser (`BacktesterDB`). The first time a profile loads this version with the server running, anything only in it is moved to the server or put in a backup, and then it is removed. If something cannot be moved, the database stays, the app says why, and the next reload tries again. Do not delete it yourself while that message shows: it may hold the only copy of something.

## Resizable Panel

The trade panel on the right can be resized by dragging the thin border between the chart and panel left or right (250px - 600px range).

## Build for Production

```bash
npm run build
```

Output goes to the `dist/` folder. Serve with any static file server.

## Run Tests

```bash
npm test           # single run
npm run test:watch # watch mode
```

## Tech Stack

- React 19 + TypeScript
- Vite 5
- TradingView Lightweight Charts v5
- Zustand (state management)
- Dexie.js (only to empty and remove the database that older versions kept in the browser)
- PapaParse (CSV parsing)

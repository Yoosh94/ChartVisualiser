<!-- Verified 2026-12-24 against 14949c2. -->

# ChartVisualiser

Personal trading backtester: replay 1-minute candles, place trades, review playbooks. The app is `backtester/` (React, TypeScript, Vite, Zustand, Dexie) with a local Node server in `backtester/server/`. It is being re-specified and replaced piece by piece inside the working app, not restarted. Planning docs go in `_bmad-output/`.

## Policy

- Work directly on `main`; feature branches are not required in this repo.
- Keep the app working after every change; no big-bang rewrites.
- `backtester/server/data/` is the user's live data and is not in git. Never edit, clear or test against it; use a scratch `DATA_DIR`.
- Never commit market data (`data/`, `backtester/public/data/*`); only `manifest.json` is tracked.
- In `backtester/research/gold_ema10/`: never edit `engine.py`, `build_universe.py` or `output/`; follow its `SPEC.md`.

## Where things are

- App state and actions: `backtester/src/store/useStore.ts`. Chart: `backtester/src/components/Chart/ChartContainer.tsx`. Both are about 2,000 lines; search them, and put new logic in `src/utils/` with a test.
- Changing saved data: read `src/db/database.ts` (browser), `src/utils/serverStore.ts` and the matching `src/utils/*Store.ts` or `*Sync.ts` first.
- Changing time handling: use the helpers in `src/utils/timezone.ts`.
- Downloading or updating prices: follow `.claude/commands/update-data.md`; instruments are registered in `tools/duka_download.py`.
- Configuring the server or AI keys: see `backtester/.env.example`.
- Ignore the root `*.md` guides other than this file; they describe a deleted N225 chart.

## Running and verifying

- Run npm commands from `backtester/`, not the repo root.
- Before finishing, run `npm test` and `npx tsc -b`. Do not use `npm run build` as a check: it copies about 10 GB of `public/data` into `dist/`.
- `npx tsc -b` excludes test files, and vitest does not type-check them.
- `npm run lint` already fails on existing errors; add no new ones.
- `npm start` runs the app and the server together (`npm run dev` and `npm run server` run one each). It backs up `DATA_DIR` once a day: live data to `ChartVisualiser-backups` beside the repo, any other folder to `<folder>-backups`.
- For live checks, start the server with `DATA_DIR` set to a scratch folder. The user's own app is usually running on ports 8787 and 5173: leave it alone, and use `AI_PROXY_PORT=<port> npm start -- --port <port>`.
- Store tests must stub `fetch`, as `src/store/useStore.test.ts` does.

## Conventions that differ from defaults

- Store every time in UTC. Convert only for display, in the selected chart timezone; never save local time strings or shifted timestamps.
- `backtestDate` (local calendar day) and the AM/PM session tags still break the UTC rule. Do not copy them.
- Convert each time with its own offset (`toZoneTime` / `fromZoneTime`), never one offset for a whole chart or day. On a chart, use `chartAxis`.
- Daily and 4-hour candles start at a New York time set per instrument in `src/utils/tradingDay.ts`. Cut candles only with `candleSpan` or `aggregateCandles`.
- Report all trading analysis in London time (`Europe/London`, DST-aware), never a fixed offset. Price CSVs are UTC; `dates.json` lists JST trading days.
- Name instruments `<BASE>_<SOURCE>` (`EURUSD_DUKA`); `src/utils/pips.ts` derives pip size from the part before the first underscore.

## Known pitfalls

- The app is used from two Chrome profiles, each with its own IndexedDB. Sync new user data through the server, not IndexedDB alone.
- Never use Dexie `id` across browsers; it differs per profile. Match on `uid`, tags included.
- The shared tag list is `tags/<tag uid>`. A trade's tags are not on the trade: they are saved apart, in `trade-tags/<trade uid>` (`src/utils/tagStore.ts`).
- Playbooks and backtests are saved only on the server, with a revision number: use `src/utils/playbookStore.ts` and `src/utils/backtestStore.ts`. A new kind of record saved this way goes in `VERSIONED` in `server/index.mjs` and uses the versioned calls in `src/utils/serverStore.ts`.
- Notes go to a model only through `server/ollama.mjs`, which refuses cloud models and other computers. `tag-notes` and `tagging` records are written by the server alone. Test with `src/test/fakeOllama.mjs`.
- `serverList` returns null when the server cannot be reached. Never treat that as an empty list, or stale copies get pushed over newer ones.
- Every trade belongs to a backtest. Save the replay time and the trades that changed with it in one `saveBacktest` call, so they always match; the server refuses to change such a trade any other way. Trades and screenshots are kept on the server only: statistics and the Strategy Builder read them with `loadSavedTrades` (`src/utils/backtestStore.ts`), and nothing writes them to IndexedDB.
- A trade is its list of actions (`actions`); status, sizes, legs, R and profit follow from them in `server/tradeResults.mjs`, which browser and server share. Change what happened to a trade only by adding an action (`src/utils/tradeCalculations.ts`), never by setting a result. A change to the saved form needs a conversion in `server/conversion.mjs` after a backup, and a higher `TRADE_FORMAT`.
- Delete a trade by saving it through `saveBacktest` with `deletedAt` set, never by removing its file. Re-created trades need a new `uid`.
- A deleted backtest keeps its file, marked with `deletedAt`, so that the server can refuse late saves to it. Never remove that file. A new kind of record inside a backtest must be removed and refused in `server/backtests.mjs` too.
- Before removing user data, call `backUpBeforeRemoval` (`src/utils/backups.ts`) with the browser's own records too. If it fails, remove nothing.
- When new client code needs a newer server, raise `STORE_VERSION` in `server/index.mjs` and `src/utils/serverStatus.ts` together: the user can reload the page while the old server still runs.

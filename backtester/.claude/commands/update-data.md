---
description: Fetch and merge the latest market data (Dukascopy) into the backtester — all sources
argument-hint: "[SYMBOL]  (optional: limit to one, e.g. SPX500_DUKA)"
allowed-tools: Bash(python:*), Bash(cd:*), Read
---

Bring the backtester's price data up to date by downloading only the bars newer than what's
already on disk and merging them into the per-year CSVs.

Optional symbol to limit to: **$ARGUMENTS** (if empty, update EVERY downloaded instrument).

Do this:

1. Run the incremental updater from the repo root (`c:\personalDev\ChartVisualiser`):
   - All downloaded instruments (default): `python tools/duka_download.py --update`
   - Just the indices: `python tools/duka_download.py --update --indices`
   - Just the forex pairs (64, e.g. EURUSD_DUKA): `python tools/duka_download.py --update --forex`
   - One or more instruments: `python tools/duka_download.py --update --symbol <SYMBOL>[,<SYMBOL>...]`
   `--update` with no selector resumes EVERY instrument that already has data (the indices, gold
   and the forex pairs) from its own last bar, re-fetches each partial last day, and
   merges — it never overwrites history. Run `python tools/duka_download.py --list` to see the
   registry. (N225MC/IB and OANDA have separate downloaders — see `tools/README_DATA.md`.)

2. Report back concisely, per instrument:
   - the new last-bar timestamp and how many bars were added (`+N new`), and
   - if it printed `Already up to date`, just say so.
   Summarise the forex pairs as one line (how many updated, their last bar, total `+N`) and only
   name the ones that FAILED or lag behind the rest. A FAILED instrument keeps everything up to its
   last complete year; the script prints the `--update --symbol ...` command that retries it.

3. If the dev server is running, remind me that a hard refresh of the app picks up the new
   data (Vite serves `public/` statically; the app re-reads the CSVs on load).

Do NOT start a full multi-year re-pull unless I explicitly ask — `--update` is the fast path.
A full backfill is `python tools/duka_download.py --indices --start 2020-01-01 --reverse`
(forex: `python tools/duka_download.py --forex --start 2020-01-01`, about 3 hours for all 64 pairs).

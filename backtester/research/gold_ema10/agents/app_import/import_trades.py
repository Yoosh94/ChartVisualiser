"""Import the gold 10-EMA backtest's final trades into the ChartVisualiser backtester app.

Writes through the app's Node document store (server/index.mjs):
    playbooks/<uid>         the "10ema" playbook; description = the strategy rules in plain words
    tag-definitions/<id>    every tag the trades use that the app does not already define
    trades/<uid>            one closed GOLD_DUKA trade per input row
over HTTP (GET/PUT/DELETE <server>/api/store/<collection>/<key>), or — when the server is not
running — by writing the same JSON files into its data directory (<data-dir>/<collection>/<key>.json).
Each Chrome profile pulls these on its next page load (trades, playbooks and tag definitions all
sync through the server).

Safety:
  * uids are uuid5(trade_id), so re-running updates the same documents instead of duplicating them;
  * a manifest (manifests/manifest_<data-dir>.json) records every document this script created and
    the updatedAt it wrote, so it can tell its own untouched documents from ones edited in the app;
  * it never modifies a document it did not create — tags/playbooks that already exist are only
    referenced — and it leaves documents edited in the app since the import alone unless --force;
  * --delete / --prune touch only documents listed in the manifest, and tombstone them (the whole
    last document plus deletedAt) as the app itself does, so profiles that already pulled them drop
    them too instead of pushing them back;
  * a tombstoned uid is dead for good in the app, so a trade re-imported after a delete gets a fresh
    uid derived from its tombstone; a trade the user deleted in the app stays deleted unless --force;
  * --dry-run prints the plan without writing anything.

Input (--input): a pandas pickle (.pkl/.pickle) or CSV of the final trades, one row per trade.
    trade_id          str    stable id of the trade (the engine's '3m10-fixed-L-<fill_ts>' works)
    direction         'long'/'short' (or +1/-1, 'L'/'S')
    fill_ts           int    epoch seconds UTC — OPEN time of the 1m bar the order filled on
    fill_px           float  fill price
    stop_px           float  initial stop (defines 1R)
    tp_px             float  take-profit level, or NaN/empty if the exit had none
    exit_ts           int    epoch seconds UTC — OPEN time of the 1m bar the trade exited on
    exit_px           float  exit price
    close_reason      str    stop/sl/trail/be -> stop_loss, tp/target -> take_profit,
                             eod/time/timeout/session_end -> timeout, manual -> manual
    r_multiple        float  realised R (cross-checked against the prices)
    max_r             float  potential max R before the stop (to eod), capped at 20
    mfe_usd, mae_usd  float  max favourable / adverse excursion in $ while the trade was open
    pattern_tags, zone_tags, interaction_tags
                      list of tag names (in a CSV: JSON/Python list, or 'a|b' / 'a;b')
    comment           str    free text shown in the app's trade list (may be empty)
  optional:
    exit_stop_px      float  the stop in force at exit if it was trailed (default: stop_px)

Usage:
    python import_trades.py --input final_trades.pkl --dry-run
    python import_trades.py --input final_trades.pkl                  # real server (localhost:8787)
    python import_trades.py --input final_trades.pkl --prune          # also drop trades no longer in the input
    python import_trades.py --delete                                   # remove everything this script created
    python import_trades.py --input t.pkl --server http://localhost:8799 --data-dir <scratch>/data
"""
from __future__ import annotations

import argparse
import ast
import json
import math
import os
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

HERE = Path(__file__).resolve().parent
BACKTESTER = HERE.parents[3]                      # .../backtester
DEFAULT_SERVER = 'http://localhost:8787'
DEFAULT_DATA_DIR = BACKTESTER / 'server' / 'data'
DATABASE_TS = BACKTESTER / 'src' / 'db' / 'database.ts'   # the app's seeded default tags
SPEC_MD = HERE.parents[1] / 'SPEC.md'

SYMBOL = 'GOLD_DUKA'
CANDLE_DIR = BACKTESTER / 'public' / 'data' / SYMBOL
DATES_JSON = CANDLE_DIR / 'dates.json'
PLAYBOOK_NAME = '10ema'
LONDON = ZoneInfo('Europe/London')
MAX_RR_CAP = 20                                   # tradeCalculations.ts MAX_RR_CAP

# Fixed namespace so uuid5(trade_id) is the same on every run and every machine.
TRADE_NAMESPACE = uuid.UUID('6f1f3c2e-9b0a-5d4e-8a7b-0e10ea0d0001')

DEFAULT_DESCRIPTION = (
    'Gold (XAU/USD), 3-minute chart with a 10 EMA; times are London. LONG: after a 3m candle closes '
    'below the 10 EMA, take the first bearish candle (close < open) that closes back above the EMA and '
    'buy a break of its high, stop below the candle. SHORT (mirror): after a close above the EMA, the '
    'first bullish candle that closes below it; sell a break of its low, stop above. At most one trade '
    'per side per EMA leg. The pending order is cancelled by a 3m close back through the EMA, or at the '
    '17:00 New York session close. Imported from the gold_ema10 research backtest.'
)

# ---------------------------------------------------------------------------
# Tag taxonomy: name -> (type, colour). Only a fallback for colours — which tags a trade gets comes
# from the input. Colours follow the app's defaults (database.ts): patterns blue, interactions pink,
# supply red / demand green; highs amber, lows teal, opens/closes violet.
# ---------------------------------------------------------------------------
TAXONOMY: dict[str, tuple[str, str]] = {
    # pattern — which entry-order variant produced the fill, and the trend-pullback context
    '10EMA fixed': ('pattern', '#4a9eff'),
    '10EMA trail': ('pattern', '#4a9eff'),
    '10EMA next': ('pattern', '#4a9eff'),
    '15m trend PB': ('pattern', '#4a9eff'),
    # zone — higher-timeframe levels
    'PDH': ('zone', '#f59e0b'), 'PWH': ('zone', '#d97706'), 'PMH': ('zone', '#b45309'),
    'Asia H': ('zone', '#fcd34d'),
    'PDL': ('zone', '#2dd4bf'), 'PWL': ('zone', '#14b8a6'), 'PML': ('zone', '#0d9488'),
    'Asia L': ('zone', '#5eead4'),
    'PDO': ('zone', '#c4b5fd'), 'PDC': ('zone', '#a78bfa'),
    'Day open': ('zone', '#8b5cf6'), 'Week open': ('zone', '#7c3aed'),
    # zone — supply/demand: these slugify to the app's own default tags (15m-demand, ...), so the
    # app's definitions are used as they are and no server document is written for them.
    '15m Demand': ('zone', '#16a34a'), '15m Supply': ('zone', '#dc2626'),
    '30m Demand': ('zone', '#15803d'), '30m Supply': ('zone', '#b91c1c'),
    # interaction
    'Bounce': ('interaction', '#f472b6'), 'Sweep': ('interaction', '#f472b6'),
    'Reclaim': ('interaction', '#f472b6'), 'Retest': ('interaction', '#f472b6'),
    'Fresh zone': ('interaction', '#f472b6'),
    'With 15m trend': ('interaction', '#f9a8d4'), 'Against 15m trend': ('interaction', '#be185d'),
}
TYPE_COLOR = {'pattern': '#4a9eff', 'zone': '#4ade80', 'interaction': '#f472b6'}
TAG_COLUMNS = {'pattern_tags': 'pattern', 'zone_tags': 'zone', 'interaction_tags': 'interaction'}

CLOSE_REASONS = {
    'stop': 'stop_loss', 'stop_loss': 'stop_loss', 'sl': 'stop_loss', 'stopped': 'stop_loss',
    'trail': 'stop_loss', 'trail_stop': 'stop_loss', 'trailing_stop': 'stop_loss',
    'be': 'stop_loss', 'breakeven': 'stop_loss',
    'tp': 'take_profit', 'take_profit': 'take_profit', 'target': 'take_profit',
    'eod': 'timeout', 'timeout': 'timeout', 'time': 'timeout', 'session_end': 'timeout',
    'horizon': 'timeout',
    'manual': 'manual',
}
REQUIRED = ['trade_id', 'direction', 'fill_ts', 'fill_px', 'stop_px', 'tp_px', 'exit_ts', 'exit_px',
            'close_reason', 'r_multiple', 'max_r', 'mfe_usd', 'mae_usd',
            'pattern_tags', 'zone_tags', 'interaction_tags', 'comment']
DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']   # datetime.weekday() order


# ---------------------------------------------------------------------------
# Helpers that must match the app exactly
# ---------------------------------------------------------------------------

def tag_id(name: str) -> str:
    """useStore.addTagDefinition's slug: lower-case, whitespace -> '-', drop anything else."""
    return re.sub(r'[^a-z0-9-]', '', re.sub(r'\s+', '-', name.lower()))


def safe_name(s: str) -> str:
    """server/index.mjs safeName(): the on-disk file name for a collection or key."""
    return re.sub(r'[^a-zA-Z0-9_.-]', '_', str(s))[:128] or '_'


def normalize_playbook_name(name: str) -> str:
    return re.sub(r'\s+', ' ', name.strip().lower())


def legacy_playbook_uid(name: str) -> str:
    """playbookSync.ts legacyPlaybookUid(): FNV-1a over the normalized name's UTF-16 code units.

    Using the name-derived uid (not a random one) matters: reconcilePlaybooks() recreates a
    playbook that trades name under exactly this uid, prefers it when collapsing duplicate rows,
    and checks the delete record against it — so any other uid would fight the app's repair logic.
    """
    key = normalize_playbook_name(name)
    h = 0x811C9DC5
    units = key.encode('utf-16-le')
    for i in range(0, len(units), 2):
        h ^= units[i] | (units[i + 1] << 8)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f'pbl-{_base36(h)}-{_base36(len(units) // 2)}'


def _base36(n: int) -> str:
    digits = '0123456789abcdefghijklmnopqrstuvwxyz'
    out = ''
    while True:
        n, r = divmod(n, 36)
        out = digits[r] + out
        if n == 0:
            return out


TAXONOMY_BY_ID = {tag_id(name): v for name, v in TAXONOMY.items()}


def trade_uid(trade_id: str) -> str:
    return str(uuid.uuid5(TRADE_NAMESPACE, str(trade_id)))


def iso(dt: datetime) -> str:
    """JSON form of a JS Date: UTC, millisecond precision, trailing Z."""
    return dt.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.') + f'{dt.microsecond // 1000:03d}Z'


def london(ts: int) -> datetime:
    return datetime.fromtimestamp(ts, timezone.utc).astimezone(LONDON)


def backtest_date(ts: int) -> str:
    """The day the app lists the trade under: the London calendar date of the fill.

    The app loads a day's trades by exact `backtestDate` match, and a day is the display-timezone
    calendar day (00:00-24:00 London for a London display). Its day list for GOLD_DUKA (dates.json)
    has no Sundays, so a fill in the Sunday-evening session open is filed under Monday, where those
    bars show as context before the day starts (the research's `sess_ldn` convention).
    """
    d = london(ts).date()
    return (d + timedelta(days=1) if d.weekday() == 6 else d).isoformat()


# ---------------------------------------------------------------------------
# Document store backends (same wire format as the app's serverStore.ts)
# ---------------------------------------------------------------------------

class StoreError(RuntimeError):
    pass


class HttpStore:
    kind = 'http'

    def __init__(self, base: str):
        self.base = base.rstrip('/')

    def _req(self, method: str, path: str, body=None):
        data = None if body is None else json.dumps(body, ensure_ascii=False, allow_nan=False).encode('utf-8')
        req = urllib.request.Request(self.base + path, data=data, method=method,
                                     headers={'Content-Type': 'application/json'} if data else {})
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            raise StoreError(f'{method} {path} -> HTTP {e.code}: {e.read()[:200]!r}') from e
        except (urllib.error.URLError, OSError) as e:
            raise StoreError(f'{method} {self.base}{path} failed: {e}') from e

    def reachable(self) -> bool:
        try:
            with urllib.request.urlopen(self.base + '/api/health', timeout=5) as resp:
                return resp.status == 200
        except (urllib.error.URLError, OSError):
            return False

    def list(self, collection: str) -> list[dict]:
        out = self._req('GET', f'/api/store/{urllib.parse.quote(collection, safe="")}')
        return out if isinstance(out, list) else []

    def put(self, collection: str, key: str, doc: dict) -> None:
        self._req('PUT', f'/api/store/{urllib.parse.quote(collection, safe="")}/{urllib.parse.quote(key, safe="")}', doc)

    def delete(self, collection: str, key: str) -> None:
        self._req('DELETE', f'/api/store/{urllib.parse.quote(collection, safe="")}/{urllib.parse.quote(key, safe="")}')


class FileStore:
    """Writes the server's files directly — for when the Node server is not running."""
    kind = 'files'

    def __init__(self, data_dir: Path):
        self.data_dir = data_dir

    def path(self, collection: str, key: str) -> Path:
        return self.data_dir / safe_name(collection) / (safe_name(key) + '.json')

    def list(self, collection: str) -> list[dict]:
        d = self.data_dir / safe_name(collection)
        out = []
        for f in sorted(d.glob('*.json')) if d.is_dir() else []:
            try:
                out.append(json.loads(f.read_text(encoding='utf-8')))
            except (OSError, ValueError):
                pass                                   # the server skips corrupt files too
        return out

    def put(self, collection: str, key: str, doc: dict) -> None:
        p = self.path(collection, key)
        p.parent.mkdir(parents=True, exist_ok=True)
        # Same bytes as the server's JSON.stringify(body); written atomically so a server reading the
        # directory mid-write never sees half a file.
        text = json.dumps(doc, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
        fd, tmp = tempfile.mkstemp(dir=p.parent, suffix='.tmp')
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            f.write(text)
        os.replace(tmp, p)

    def delete(self, collection: str, key: str) -> None:
        try:
            self.path(collection, key).unlink()
        except FileNotFoundError:
            pass


def open_store(args) -> HttpStore | FileStore:
    data_dir = Path(args.data_dir).resolve()
    if args.mode in ('auto', 'http'):
        http = HttpStore(args.server)
        if http.reachable():
            if args.verify_target:
                verify_target(http, FileStore(data_dir))
            return http
        if args.mode == 'http':
            raise StoreError(f'server {args.server} is not reachable')
        print(f'! server {args.server} not reachable - writing files under {data_dir} instead')
    return FileStore(data_dir)


def verify_target(http: HttpStore, files: FileStore) -> None:
    """Refuse to run when the server does not serve --data-dir: the manifest is keyed by data dir,
    and this is what stops a test run against a scratch server from landing in the real store."""
    for collection in ('trades', 'playbooks', 'tag-definitions'):
        served = sorted(json.dumps(d, sort_keys=True) for d in http.list(collection))
        on_disk = sorted(json.dumps(d, sort_keys=True) for d in files.list(collection))
        if served != on_disk:
            raise StoreError(
                f'{http.base} does not appear to serve {files.data_dir} ({collection}: {len(served)} '
                f'documents served vs {len(on_disk)} on disk). Pass the --data-dir the server was '
                f'started with (DATA_DIR), or --no-verify-target.')


# ---------------------------------------------------------------------------
# Input
# ---------------------------------------------------------------------------

@dataclass
class Row:
    trade_id: str
    direction: str
    fill_ts: int
    fill_px: float
    stop_px: float
    exit_stop_px: float
    tp_px: float | None
    exit_ts: int
    exit_px: float
    close_reason: str
    close_reason_raw: str
    r_multiple: float
    max_r: float | None
    mfe_usd: float
    mae_usd: float
    tags: dict[str, list[str]]           # type -> tag names
    comment: str
    warnings: list[str] = field(default_factory=list)


def _num(v) -> float | None:
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _ts(v) -> int | None:
    if isinstance(v, (pd.Timestamp, datetime)):
        t = pd.Timestamp(v)
        if t.tzinfo is None:                           # London or UTC? refuse to guess
            raise ValueError(f'naive datetime {v}; give fill_ts/exit_ts as epoch seconds UTC')
        return int(t.timestamp())
    f = _num(v)
    if f is None:
        return None
    if f > 1e11:                                       # milliseconds by mistake
        raise ValueError(f'timestamp {v} looks like milliseconds; fill_ts/exit_ts are epoch seconds')
    return int(round(f))


def _tag_list(v) -> list[str]:
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return []
    if isinstance(v, str):
        s = v.strip()
        if not s:
            return []
        if s.startswith('['):
            try:
                items = json.loads(s)
            except ValueError:
                items = ast.literal_eval(s)            # pandas writes a list column as Python repr
        else:
            items = re.split(r'[|;]', s)
    else:
        items = list(v)                                # list / tuple / numpy array
    out: list[str] = []
    for x in items:
        name = str(x).strip()
        if name and name not in out:
            out.append(name)
    return out


def _direction(v) -> str:
    s = str(v).strip().lower()
    if s in ('long', 'l', 'buy', '1', '1.0', '+1'):
        return 'long'
    if s in ('short', 's', 'sell', '-1', '-1.0'):
        return 'short'
    raise ValueError(f'direction {v!r} is not long/short/+1/-1')


def load_input(path: Path) -> pd.DataFrame:
    if path.suffix.lower() in ('.pkl', '.pickle'):
        df = pd.read_pickle(path)
    elif path.suffix.lower() == '.csv':
        # round_trip: the default parser can be an ulp off, and a re-import would then "update"
        # every trade for nothing.
        df = pd.read_csv(path, keep_default_na=True, float_precision='round_trip')
    else:
        raise SystemExit(f'unsupported input {path} (use .pkl/.pickle or .csv)')
    if not isinstance(df, pd.DataFrame):
        raise SystemExit(f'{path} does not hold a pandas DataFrame')
    if 'trade_id' not in df.columns and df.index.name == 'trade_id':
        df = df.reset_index()
    missing = [c for c in REQUIRED if c not in df.columns]
    if missing:
        raise SystemExit(f'input is missing columns: {missing}')
    return df


def parse_rows(df: pd.DataFrame) -> tuple[list[Row], list[str]]:
    rows, errors = [], []
    seen: set[str] = set()
    for rec in df.to_dict('records'):
        tid = str(rec['trade_id'])
        try:
            if tid in seen:
                raise ValueError('duplicate trade_id')
            seen.add(tid)
            d = _direction(rec['direction'])
            sgn = 1 if d == 'long' else -1
            fill_ts, exit_ts = _ts(rec['fill_ts']), _ts(rec['exit_ts'])
            fill_px, stop_px, exit_px = _num(rec['fill_px']), _num(rec['stop_px']), _num(rec['exit_px'])
            if None in (fill_ts, exit_ts, fill_px, stop_px, exit_px):
                raise ValueError('fill_ts, exit_ts, fill_px, stop_px and exit_px must all be set')
            if exit_ts < fill_ts:
                raise ValueError('exit_ts is before fill_ts')
            if sgn * (fill_px - stop_px) <= 0:
                raise ValueError('stop_px is not on the losing side of fill_px (risk <= 0)')
            raw = str(rec['close_reason']).strip()
            reason = CLOSE_REASONS.get(raw.lower())
            if reason is None:
                raise ValueError(f'unknown close_reason {raw!r} (known: {sorted(CLOSE_REASONS)})')
            tags = {t: _tag_list(rec[c]) for c, t in TAG_COLUMNS.items()}
            comment = rec['comment']
            row = Row(
                trade_id=tid, direction=d, fill_ts=fill_ts, fill_px=fill_px, stop_px=stop_px,
                exit_stop_px=stop_px if _num(rec.get('exit_stop_px')) is None else _num(rec.get('exit_stop_px')),
                tp_px=_num(rec['tp_px']), exit_ts=exit_ts, exit_px=exit_px,
                close_reason=reason, close_reason_raw=raw,
                r_multiple=_num(rec['r_multiple']) if _num(rec['r_multiple']) is not None else float('nan'),
                max_r=_num(rec['max_r']), mfe_usd=_num(rec['mfe_usd']) or 0.0,
                mae_usd=_num(rec['mae_usd']) or 0.0, tags=tags,
                comment='' if comment is None or (isinstance(comment, float) and math.isnan(comment)) else str(comment),
            )
            if row.tp_px is not None and sgn * (row.tp_px - fill_px) <= 0:
                row.warnings.append('tp_px is not on the winning side of fill_px')
            if _num(rec['mfe_usd']) is None or _num(rec['mae_usd']) is None:
                row.warnings.append('mfe_usd/mae_usd missing - stored as 0')
            if fill_ts % 60 or exit_ts % 60:
                row.warnings.append('fill_ts/exit_ts are not 1m bar open times (multiples of 60 s)')
            rows.append(row)
        except (ValueError, SyntaxError, TypeError) as e:
            errors.append(f'{tid}: {e}')
    rows.sort(key=lambda r: (r.fill_ts, r.trade_id))
    return rows, errors


# ---------------------------------------------------------------------------
# Documents
# ---------------------------------------------------------------------------

@dataclass
class TagPlan:
    id: str
    name: str
    type: str
    color: str
    action: str                     # 'create' | 'update' | 'unchanged' | 'reference' | 'skip'
    note: str = ''


def app_default_tags() -> dict[str, dict]:
    """The tags every profile seeds on first use (database.ts defaultTagDefinitions)."""
    try:
        text = DATABASE_TS.read_text(encoding='utf-8')
    except OSError:
        print(f'! cannot read {DATABASE_TS}; assuming no default tags')
        return {}
    block = text.split('const defaultTagDefinitions', 1)[-1].split('];', 1)[0]
    pat = re.compile(r"\{\s*id:\s*'([^']+)',\s*name:\s*'([^']+)',\s*type:\s*'(zone|pattern|interaction)'"
                     r"(?:,\s*color:\s*'([^']+)')?\s*\}")
    return {m[0]: {'id': m[0], 'name': m[1], 'type': m[2], 'color': m[3] or None} for m in pat.findall(block)}


def trade_doc(r: Row, tag_ids: dict[str, list[str]], now: str, created: str) -> dict:
    sgn = 1 if r.direction == 'long' else -1
    risk = sgn * (r.fill_px - r.stop_px)
    pnl = sgn * (r.exit_px - r.fill_px)                # price points on a size of 1 (= $/oz for gold)
    rmult = pnl / risk
    max_rr = min(r.mfe_usd / risk, MAX_RR_CAP)
    potential = r.max_r if r.max_r is not None else max_rr
    entry, exit_ = london(r.fill_ts), london(r.exit_ts)
    doc = {
        'uid': trade_uid(r.trade_id),
        'datasetName': SYMBOL,
        'symbol': SYMBOL,
        'entryTime': r.fill_ts,
        'entryPrice': r.fill_px,
        'stopLoss': r.exit_stop_px,
        'initialStopLoss': r.stop_px,
        'takeProfit': r.tp_px,
        'weightedEntryPrice': r.fill_px,
        'initialSize': 1,
        'currentSize': 0,
        'direction': r.direction,
        'legs': [
            # tradeId is the creating browser's local IndexedDB id; the app never reads it back.
            {'tradeId': 0, 'type': 'entry', 'time': r.fill_ts, 'price': r.fill_px, 'size': 1},
            {'tradeId': 0, 'type': 'final_exit', 'time': r.exit_ts, 'price': r.exit_px, 'size': 1,
             'pnl': pnl, 'rMultiple': rmult},
        ],
        'status': 'closed',
        'comment': r.comment,
        # No playbookId: it is a per-browser autoincrement, and every profile re-points the trade to
        # its own row for this name after each sync (reconcilePlaybooks).
        'playbookName': PLAYBOOK_NAME,
        'metadata': {
            'patternTags': tag_ids['pattern'],
            'entryZoneTags': tag_ids['zone'],
            'exitZoneTags': [],
            'interactionTags': tag_ids['interaction'],
            'referenceTags': [],
            'entryTimeOfDay': entry.strftime('%H:%M'),
            'entryDayOfWeek': DAY_NAMES[entry.weekday()],
            'exitTimeOfDay': exit_.strftime('%H:%M'),
            'exitDayOfWeek': DAY_NAMES[exit_.weekday()],
        },
        'usedReferenceContext': False,
        'backtestDate': backtest_date(r.fill_ts),
        'createdAt': created,
        'maxFavorableExcursion': r.mfe_usd,
        'maxAdverseExcursion': r.mae_usd,
        'maxRR': max_rr,
        'realizedPnl': pnl,
        'unrealizedPnl': 0,
        'updatedAt': now,
        'pnl': pnl,
        'rMultiple': rmult,
        'pnlPercent': pnl / r.fill_px * 100,
        'riskReward': abs(pnl / risk),
        'weightedExitPrice': r.exit_px,
        'exitPrice': r.exit_px,
        'exitTime': r.exit_ts,
        'duration': r.exit_ts - r.fill_ts,
        'closeReason': r.close_reason,
        'potentialMaxRR': min(max(potential, 0.0), MAX_RR_CAP),
    }
    if doc['takeProfit'] is None:
        del doc['takeProfit']
    return doc


def sanity_warnings(r: Row, doc: dict) -> list[str]:
    out = list(r.warnings)
    if not math.isnan(r.r_multiple) and abs(doc['rMultiple'] - r.r_multiple) > 0.02:
        out.append(f'r_multiple {r.r_multiple:.3f} != {doc["rMultiple"]:.3f} from the prices (prices used)')
    if doc['rMultiple'] > doc['maxRR'] + 1e-6 and doc['maxRR'] < MAX_RR_CAP:
        out.append(f'realised R {doc["rMultiple"]:.2f} exceeds the in-trade max R {doc["maxRR"]:.2f} (mfe_usd too small?)')
    if r.max_r is not None and r.max_r < doc['maxRR'] - 0.05:
        out.append(f'max_r {r.max_r:.2f} is below the in-trade max R {doc["maxRR"]:.2f}')
    return out


def js_numbers(v):
    """Numbers as the server stores them. It re-serialises every body with JSON.stringify, which has
    one number type, so a float that happens to be whole (an R of exactly 2.0 at a 2R target) comes
    back as 2. Writing the same form keeps file-mode output identical to the server's, and keeps
    "unchanged" comparisons from seeing 2.0 != 2."""
    if isinstance(v, float) and v.is_integer():
        return int(v)
    if isinstance(v, dict):
        return {k: js_numbers(x) for k, x in v.items()}
    if isinstance(v, list):
        return [js_numbers(x) for x in v]
    return v


def content(doc: dict) -> str:
    """A document minus its timestamps, for "is there anything to update" comparisons."""
    return json.dumps(js_numbers({k: v for k, v in doc.items() if k not in ('createdAt', 'updatedAt')}),
                      sort_keys=True)


# ---------------------------------------------------------------------------
# Checks against the app's data
# ---------------------------------------------------------------------------

def check_dates(rows: list[Row]) -> list[str]:
    try:
        dates = set(json.loads(DATES_JSON.read_text(encoding='utf-8'))['dates'])
    except (OSError, ValueError, KeyError):
        return [f'cannot read {DATES_JSON}; backtestDate not validated']
    out = [f'{r.trade_id}: backtestDate {backtest_date(r.fill_ts)} is not a day the app can navigate to'
           for r in rows if backtest_date(r.fill_ts) not in dates]
    # The chart only marks trades filed under the day on screen, and only legs up to the last
    # revealed bar of that day, so an exit on a later London day never gets its marker drawn.
    later = [r for r in rows if london(r.exit_ts).date().isoformat() > backtest_date(r.fill_ts)]
    if later:
        out.append(f'{len(later)} trade(s) exit on a later London day than they are filed under '
                   f'(e.g. {later[0].trade_id}); the chart shows only their entry marker')
    return out


def check_candles(rows: list[Row]) -> list[str]:
    """Each fill/exit price must lie inside the app's own 1m bar at fill_ts/exit_ts — catches
    unit/timezone mistakes (ms vs s, London vs UTC, bar close vs bar open)."""
    years = sorted({london(t).year for r in rows for t in (r.fill_ts, r.exit_ts)}
                   | {datetime.fromtimestamp(t, timezone.utc).year for r in rows for t in (r.fill_ts, r.exit_ts)})
    frames = []
    for y in years:
        p = CANDLE_DIR / f'{y}.csv'
        if p.exists():
            f = pd.read_csv(p, usecols=['Date', 'High', 'Low'])
            # Not astype('int64'): pandas 3 may parse to second resolution, not nanoseconds.
            dt = pd.to_datetime(f['Date'], utc=True, format='ISO8601')
            f['ts'] = (dt - pd.Timestamp(0, tz='UTC')) // pd.Timedelta(seconds=1)
            frames.append(f[['ts', 'High', 'Low']])
    if not frames:
        return ['no candle files found; prices not checked against the chart']
    bars = pd.concat(frames).drop_duplicates('ts').set_index('ts')
    out = []
    for r in rows:
        for what, ts, px in (('fill', r.fill_ts, r.fill_px), ('exit', r.exit_ts, r.exit_px)):
            if ts not in bars.index:
                out.append(f'{r.trade_id}: no {SYMBOL} 1m bar at {what}_ts {ts} ({london(ts):%Y-%m-%d %H:%M} London)')
                continue
            hi, lo = bars.at[ts, 'High'], bars.at[ts, 'Low']
            if not (lo - 1e-6 <= px <= hi + 1e-6):
                out.append(f'{r.trade_id}: {what}_px {px} is outside the {london(ts):%Y-%m-%d %H:%M} London bar [{lo}, {hi}]')
    return out


# ---------------------------------------------------------------------------
# Manifest
# ---------------------------------------------------------------------------

def manifest_path(args) -> Path:
    if args.manifest:
        return Path(args.manifest)
    key = safe_name(str(Path(args.data_dir).resolve()).replace(':', ''))
    return HERE / 'manifests' / f'manifest_{key}.json'


def load_manifest(path: Path, args) -> dict:
    if path.exists():
        return json.loads(path.read_text(encoding='utf-8'))
    return {'importer': str(Path(__file__).resolve()), 'data_dir': str(Path(args.data_dir).resolve()),
            'server': args.server, 'playbook': None, 'tags': {}, 'trades': {}, 'runs': []}


def save_manifest(path: Path, m: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(m, indent=1, ensure_ascii=False), encoding='utf-8')
    os.replace(tmp, path)


def own_tombstones(manifest: dict) -> dict:
    """Tombstones this script wrote itself (--delete/--prune), per collection: those deletes were
    ours, so a re-import may bring the documents back. A tombstone the app wrote is the user's."""
    t = manifest.setdefault('tombstones', {})
    for k in ('tags', 'playbooks', 'trades'):
        t.setdefault(k, {})
    return t


def ownership(doc: dict | None, entry: dict | None) -> str:
    """'absent' | 'foreign' (not created here) | 'gone' (created here, since deleted) |
    'ours' (created here, untouched since) | 'edited' (created here, changed in the app since)."""
    if entry is None:
        return 'absent' if doc is None else 'foreign'
    if doc is None:
        return 'gone'
    return 'ours' if doc.get('updatedAt') == entry.get('updatedAt') and not doc.get('deletedAt') else 'edited'


# ---------------------------------------------------------------------------
# Import / delete
# ---------------------------------------------------------------------------

def run_import(args, store, manifest: dict) -> int:
    rows, errors = parse_rows(load_input(Path(args.input)))
    for e in errors:
        print(f'x {e}')
    if errors and args.strict:
        return 2
    if args.limit is not None:
        rows = rows[:args.limit]
    now_dt = datetime.now(timezone.utc)
    now = iso(now_dt)

    # Tombstones written by this script's own --delete: those deletes were ours, so re-importing
    # may re-create the documents. A tombstone written by the app is the user's decision.
    own_tombs = own_tombstones(manifest)

    # ---- tags ----
    defaults = app_default_tags()
    server_tags = {t['id']: t for t in store.list('tag-definitions') if isinstance(t, dict) and t.get('id')}
    for tid, at in own_tombs['tags'].items():
        if server_tags.get(tid, {}).get('deletedAt') == at:
            del server_tags[tid]
    wanted: dict[str, TagPlan] = {}
    for r in rows:
        for typ, names in r.tags.items():
            for name in names:
                tid = tag_id(name)
                if not tid:
                    raise SystemExit(f'{r.trade_id}: tag {name!r} has no usable characters')
                prev = wanted.get(tid)
                if prev and prev.type != typ:
                    raise SystemExit(f'tag {name!r} is used as both {prev.type} and {typ}')
                if prev:
                    continue
                known = TAXONOMY_BY_ID.get(tid)
                color = known[1] if known else TYPE_COLOR[typ]
                wanted[tid] = TagPlan(tid, name, typ, color, 'create',
                                      f'taxonomy lists it as a {known[0]} tag' if known and known[0] != typ else '')
    for tid, plan in wanted.items():
        doc, entry = server_tags.get(tid), manifest['tags'].get(tid)
        existing = doc if doc and not doc.get('deletedAt') else None
        state = ownership(doc, entry if entry and entry.get('created') else None)
        if state == 'absent' and tid in defaults:
            existing = defaults[tid]
            plan.action, plan.note = 'reference', 'app default'
        elif state == 'absent':
            plan.action = 'create'
        elif state == 'ours':
            new = {'id': tid, 'name': plan.name, 'type': plan.type, 'color': plan.color}
            plan.action = 'unchanged' if content(new) == content({k: doc.get(k) for k in new}) else 'update'
        elif state == 'foreign' and existing:
            plan.action, plan.note = 'reference', 'defined in the app'
        elif state == 'foreign':
            plan.action, plan.note = 'skip', 'deleted in the app - trades will show the bare id'
        elif state == 'gone' or (state == 'edited' and not existing):
            plan.action = 'create' if args.force else 'skip'
            plan.note = 'deleted in the app since the last import' + (' - re-creating (--force)' if args.force else '')
        else:   # edited in the app
            plan.action = 'update' if args.force else 'skip'
            plan.note = 'changed in the app since the last import' + (' - overwriting (--force)' if args.force else '')
        if existing and existing.get('type') != plan.type:
            plan.note += f'; WARNING: the app defines it as a {existing.get("type")} tag, the trades list it as {plan.type}'

    # ---- playbook ----
    playbooks = [p for p in store.list('playbooks') if isinstance(p, dict)]
    pb_entry = manifest.get('playbook')
    pb_uid = pb_entry['uid'] if pb_entry else legacy_playbook_uid(PLAYBOOK_NAME)
    pb_doc = next((p for p in playbooks if p.get('uid') == pb_uid), None)
    same_name = [p for p in playbooks if not p.get('deletedAt') and p.get('uid') != pb_uid
                 and normalize_playbook_name(str(p.get('name', ''))) == normalize_playbook_name(PLAYBOOK_NAME)]
    pb_state = ownership(pb_doc, pb_entry)
    while pb_doc and pb_doc.get('deletedAt'):
        # Every profile that saw this tombstone refuses the uid for good (syncPlaybooksFromServer
        # skips deleted uids), so the playbook can only come back under a fresh one — derived from
        # the tombstone, so repeated runs agree on it.
        if own_tombs['playbooks'].get(pb_uid) != pb_doc['deletedAt']:
            if not args.force:
                print(f'x the "{PLAYBOOK_NAME}" playbook ({pb_uid}) was deleted in the app; not re-creating it. '
                      f'Run with --force to re-create it under a new uid.')
                return 2
            # Overridden once with --force: later runs walk past this delete without asking again.
            if not args.dry_run:
                own_tombs['playbooks'][pb_uid] = pb_doc['deletedAt']
        pb_uid = 'pb-' + str(uuid.uuid5(TRADE_NAMESPACE, f'playbook:{PLAYBOOK_NAME}:{pb_doc["deletedAt"]}'))
        pb_doc = next((p for p in playbooks if p.get('uid') == pb_uid), None)
        pb_state = 'absent' if pb_doc is None else 'foreign'
    description = args.description or DEFAULT_DESCRIPTION
    new_pb = {'uid': pb_uid, 'name': PLAYBOOK_NAME, 'description': description,
              **({'rules': args.rules} if args.rules else {})}
    if same_name and pb_state in ('absent', 'gone'):
        pb_action = 'reference'                          # a "10ema" playbook made in the app
    elif pb_state in ('absent', 'gone'):
        pb_action = 'create'
    elif pb_state == 'foreign':
        pb_action = 'reference'                          # e.g. recovered from trades by the app
    elif pb_state == 'ours':
        pb_action = 'unchanged' if content(new_pb) == content({k: pb_doc.get(k) for k in new_pb}) else 'update'
    else:                                                # edited in the app since the import
        pb_action = 'update' if args.force else 'unchanged'

    # ---- trades ----
    server_trades = {t['uid']: t for t in store.list('trades') if isinstance(t, dict) and t.get('uid')}
    # The app shows a trade's charts only when the trade says it has them, then loads them from
    # trade-screenshots/<uid> (written by run_screenshots.py). Checked on disk: listing that
    # collection over HTTP would transfer every image.
    shot_dir = FileStore(Path(args.data_dir).resolve()).data_dir / 'trade-screenshots'
    shot_uids = {p.stem for p in shot_dir.glob('*.json')} if shot_dir.is_dir() else set()
    uid_of = {e['trade_id']: uid for uid, e in manifest['trades'].items()}
    plans, warn_rows = [], []
    for r in rows:
        ids = {typ: [tag_id(n) for n in names] for typ, names in r.tags.items()}
        uid = uid_of.get(r.trade_id) or trade_uid(r.trade_id)
        action = None
        # A tombstoned uid is dead for good in every profile that saw it (syncTradesFromServer never
        # pulls or pushes it again), so a trade that comes back needs a fresh uid — derived from the
        # tombstone, so repeated runs agree on it. A tombstone is never an existing trade.
        while (dead := server_trades.get(uid)) and dead.get('deletedAt'):
            if uid not in own_tombs['trades']:           # deleted in the app: the user's decision
                if not args.force:
                    action = 'skip-deleted-in-app'
                    break
                if not args.dry_run:
                    own_tombs['trades'][uid] = dead['deletedAt']   # overridden once; later runs walk past it
            uid = trade_uid(f'{r.trade_id}@{dead["deletedAt"]}')
        doc, entry = server_trades.get(uid), manifest['trades'].get(uid)
        state = ownership(doc, entry)
        created = doc.get('createdAt', now) if doc and not doc.get('deletedAt') else now
        new = trade_doc(r, ids, now, created)
        new['uid'] = uid
        if uid in shot_uids:
            new['hasScreenshots'] = True
        w = sanity_warnings(r, new)
        if w:
            warn_rows.append((r.trade_id, w))
        if action:
            pass
        elif state == 'absent':
            action = 'create'
        elif state == 'ours':
            action = 'unchanged' if content(new) == content(doc) else 'update'
        elif state == 'gone':
            action = 'create' if args.force else 'skip-deleted-in-app'
        elif state == 'foreign':
            action = 'update' if args.force else 'skip-not-in-manifest'
        else:
            action = 'update' if args.force else 'skip-edited-in-app'
        plans.append((r, uid, new, action))

    prune = []
    if args.prune:
        keep = {uid for _, uid, _, _ in plans}
        prune = [uid for uid, e in manifest['trades'].items() if uid not in keep]

    # ---- report ----
    date_warn = check_dates(rows)
    candle_warn = check_candles(rows) if args.check_candles and rows else []
    count = lambda xs: {a: sum(1 for x in xs if x == a) for a in sorted(set(xs))}
    print(f'target   : {store.kind} {"(" + store.base + ")" if store.kind == "http" else str(store.data_dir)}')
    print(f'input    : {args.input}  rows={len(rows)}' + (f' (limit {args.limit})' if args.limit else '') + f'  rejected={len(errors)}')
    print(f'playbook : "{PLAYBOOK_NAME}" {pb_uid} -> {pb_action}')
    print(f'tags     : {count([p.action for p in wanted.values()])}')
    for p in sorted(wanted.values(), key=lambda p: (p.type, p.name)):
        print(f'    {p.type:<11} {p.name:<20} {p.id:<20} {p.action}{" (" + p.note + ")" if p.note else ""}')
    print(f'trades   : {count([a for *_, a in plans])}' + (f'  prune={len(prune)}' if args.prune else ''))
    for tid, w in warn_rows[:20]:
        print(f'  ! {tid}: ' + '; '.join(w))
    if len(warn_rows) > 20:
        print(f'  ! ... {len(warn_rows) - 20} more rows with warnings')
    for w in (date_warn + candle_warn)[:20]:
        print(f'  ! {w}')
    if len(date_warn + candle_warn) > 20:
        print(f'  ! ... {len(date_warn + candle_warn) - 20} more date/candle warnings')
    if args.strict and (warn_rows or date_warn or candle_warn):
        print('x --strict: not writing because of the warnings above')
        return 2
    if args.dry_run:
        print('dry run - nothing written')
        return 0

    # ---- apply: playbook first, then tags, then trades (the order the app syncs them in) ----
    first_write = True

    def put(collection: str, key: str, doc: dict) -> None:
        nonlocal first_write
        store.put(collection, key, js_numbers(doc))
        if first_write and store.kind == 'http' and args.verify_target:
            # The listing check cannot tell two empty stores apart; the first write can.
            if not FileStore(Path(args.data_dir).resolve()).path(collection, key).exists():
                raise StoreError(f'wrote {collection}/{key} via {store.base} but it did not appear under '
                                 f'{args.data_dir} - the server uses another data dir. Stopping.')
        first_write = False

    if pb_action in ('create', 'update'):
        doc = {**new_pb, 'createdAt': (pb_doc or {}).get('createdAt', now), 'updatedAt': now}
        if pb_doc and 'revision' in pb_doc:
            doc['revision'] = pb_doc['revision']   # the server refuses a save not based on its latest copy
        put('playbooks', pb_uid, doc)
        manifest['playbook'] = {'uid': pb_uid, 'name': PLAYBOOK_NAME, 'updatedAt': now}
    for p in wanted.values():
        if p.action in ('create', 'update'):
            put('tag-definitions', p.id, {'id': p.id, 'name': p.name, 'type': p.type, 'color': p.color, 'updatedAt': now})
            manifest['tags'][p.id] = {'name': p.name, 'type': p.type, 'created': True, 'updatedAt': now}
            own_tombs['tags'].pop(p.id, None)
        elif p.action == 'reference' and p.id not in manifest['tags']:
            manifest['tags'][p.id] = {'name': p.name, 'type': p.type, 'created': False, 'note': p.note}
    written = 0
    for r, uid, doc, action in plans:
        if action in ('create', 'update'):
            put('trades', uid, doc)
            for old in [u for u, e in manifest['trades'].items() if e['trade_id'] == r.trade_id and u != uid]:
                del manifest['trades'][old]              # left behind under a tombstone
            manifest['trades'][uid] = {'trade_id': r.trade_id, 'backtestDate': doc['backtestDate'],
                                       'close_reason': r.close_reason_raw, 'updatedAt': now}
            written += 1
            if written % 250 == 0:
                print(f'  ... {written} trades written')
                save_manifest(args.manifest_path, manifest)
    save_manifest(args.manifest_path, manifest)
    pruned = delete_trades(store, manifest, prune, args, server_trades) if prune else 0
    manifest['runs'] = (manifest.get('runs') or [])[-19:] + [{
        'at': now, 'input': str(Path(args.input).resolve()), 'rows': len(rows), 'written': written,
        'pruned': pruned, 'store': store.kind}]
    save_manifest(args.manifest_path, manifest)
    print(f'done: {written} trades written, {pruned} pruned; manifest {args.manifest_path}')
    return 0


def delete_trades(store, manifest: dict, uids: list[str], args, server_trades: dict | None = None) -> int:
    """Tombstone imported trades, as the app's own delete does. Removing the file instead would be
    undone by the next profile that still holds the trade (syncTradesFromServer pushes up anything
    missing from the server). The tombstone is the whole last document plus deletedAt, so a profile
    still running pre-tombstone code upserts a complete trade rather than a stub."""
    server_trades = server_trades if server_trades is not None else \
        {t['uid']: t for t in store.list('trades') if isinstance(t, dict) and t.get('uid')}
    own_tombs = own_tombstones(manifest)
    now = iso(datetime.now(timezone.utc))
    done = 0
    for uid in uids:
        entry = manifest['trades'][uid]
        doc = server_trades.get(uid)
        state = ownership(doc, entry)
        if doc and doc.get('deletedAt'):                # already deleted (in the app, or earlier)
            del manifest['trades'][uid]
            continue
        if state == 'edited' and not args.force:
            print(f'  ! trade {entry["trade_id"]} was changed in the app since the import - kept (--force to delete)')
            continue
        if state in ('ours', 'edited'):
            store.put('trades', uid, {**doc, 'deletedAt': now, 'updatedAt': now})
            store.delete('trade-screenshots', uid)      # none are made for imported trades; be sure
            own_tombs['trades'][uid] = now
            done += 1
        del manifest['trades'][uid]
    return done


def run_delete(args, store, manifest: dict) -> int:
    trade_uids = list(manifest['trades'])
    tags = [(tid, e) for tid, e in manifest['tags'].items() if e.get('created')]
    print(f'target   : {store.kind} {"(" + store.base + ")" if store.kind == "http" else str(store.data_dir)}')
    print(f'delete   : {len(trade_uids)} trades, {len(tags)} tags, playbook={bool(manifest.get("playbook"))}'
          f'  (all as tombstones)')
    if args.dry_run:
        print('dry run - nothing deleted')
        return 0
    n = delete_trades(store, manifest, trade_uids, args)
    save_manifest(args.manifest_path, manifest)
    now = iso(datetime.now(timezone.utc))
    # Tags and the playbook are tombstoned, not removed: the app syncs both with tombstones, so a
    # profile that already pulled them drops its copy instead of pushing it back up.
    own_tombs = own_tombstones(manifest)
    server_tags = {t['id']: t for t in store.list('tag-definitions') if isinstance(t, dict) and t.get('id')}
    for tid, entry in tags:
        doc = server_tags.get(tid)
        state = ownership(doc, entry)
        if doc and not doc.get('deletedAt') and (state == 'ours' or (state == 'edited' and args.force)):
            store.put('tag-definitions', tid, {**doc, 'deletedAt': now})
            own_tombs['tags'][tid] = now
        elif doc and not doc.get('deletedAt') and state == 'edited':
            print(f'  ! tag {tid} was changed in the app since the import - kept (--force to delete)')
            continue
        del manifest['tags'][tid]                       # tombstoned now, or already gone/deleted
    manifest['tags'] = {k: v for k, v in manifest['tags'].items() if v.get('created')}
    pb = manifest.get('playbook')
    if pb:
        doc = next((p for p in store.list('playbooks') if isinstance(p, dict) and p.get('uid') == pb['uid']), None)
        state = ownership(doc, pb)
        live = doc is not None and not doc.get('deletedAt')
        if live and (state == 'ours' or (state == 'edited' and args.force)):
            store.put('playbooks', pb['uid'], {**doc, 'deletedAt': now})
            own_tombs['playbooks'][pb['uid']] = now
            manifest['playbook'] = None
        elif live and state == 'edited':
            print(f'  ! playbook {pb["uid"]} was changed in the app since the import - kept (--force to delete)')
        else:
            manifest['playbook'] = None
    manifest['runs'] = (manifest.get('runs') or [])[-19:] + [{'at': now, 'deleted_trades': n, 'store': store.kind}]
    save_manifest(args.manifest_path, manifest)
    print(f'done: {n} trades deleted; manifest {args.manifest_path}')
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--input', help='final trades (.pkl/.pickle/.csv); see the module docstring for columns')
    ap.add_argument('--server', default=DEFAULT_SERVER, help=f'Node server base URL (default {DEFAULT_SERVER})')
    ap.add_argument('--data-dir', default=str(DEFAULT_DATA_DIR),
                    help='the server\'s DATA_DIR: file fallback, and the key of the manifest (default: backtester/server/data)')
    ap.add_argument('--mode', choices=['auto', 'http', 'files'], default='auto',
                    help='auto = HTTP if the server answers, else write the files (default)')
    ap.add_argument('--manifest', help='manifest path (default: manifests/manifest_<data-dir>.json next to this script)')
    ap.add_argument('--dry-run', action='store_true', help='print the plan, write nothing')
    ap.add_argument('--limit', type=int, help='import only the first N trades (by fill time)')
    ap.add_argument('--delete', action='store_true', help='remove everything this script created (per the manifest)')
    ap.add_argument('--prune', action='store_true', help='also delete previously imported trades that are not in --input')
    ap.add_argument('--force', action='store_true',
                    help='also overwrite/delete imported documents that were edited or deleted in the app since')
    ap.add_argument('--strict', action='store_true', help='refuse to write if any row is rejected or warned about')
    ap.add_argument('--description', help='playbook description (default: the strategy rules from SPEC.md)')
    ap.add_argument('--description-file', help='read the playbook description from this text file')
    ap.add_argument('--rules', help='optional playbook "rules" text')
    ap.add_argument('--no-check-candles', dest='check_candles', action='store_false',
                    help='skip checking fill/exit prices against the app\'s 1m bars')
    ap.add_argument('--no-verify-target', dest='verify_target', action='store_false',
                    help='skip checking that --server serves --data-dir')
    args = ap.parse_args(argv)
    sys.stdout.reconfigure(errors='replace')             # tag names/comments on a cp1252 console
    if args.description_file:
        args.description = Path(args.description_file).read_text(encoding='utf-8').strip()
    if args.delete == bool(args.input):
        ap.error('give exactly one of --input or --delete')
    if args.prune and args.limit is not None:
        ap.error('--prune with --limit would delete every imported trade past the limit')
    args.manifest_path = manifest_path(args)
    try:
        store = open_store(args)
        manifest = load_manifest(args.manifest_path, args)
        return run_delete(args, store, manifest) if args.delete else run_import(args, store, manifest)
    except StoreError as e:
        print(f'x {e}')
        return 2


if __name__ == '__main__':
    sys.exit(main())

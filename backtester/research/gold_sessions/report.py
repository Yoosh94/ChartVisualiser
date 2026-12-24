"""
Renders report.md from the results dict (build.py calls write()).

Every number comes from results.json; the wording was written for the 2020-01-02 -> 2026-09-18
data, so re-read the prose if the data is extended.
"""
from __future__ import annotations

from pathlib import Path

STATES5 = ('trend_up', 'trend_down', 'consolidation', 'two_way', 'mixed')
COLS6 = ('trend_any', 'trend_up', 'trend_down', 'consolidation', 'two_way', 'mixed')
LABEL = {'trend_up': 'Trend up', 'trend_down': 'Trend down', 'trend_any': 'Trend (either)',
         'consolidation': 'Consolidation', 'two_way': 'Two-way', 'mixed': 'Mixed', 'all': 'Any (average day)'}
SESS = {'asia': 'Asia', 'london': 'London', 'ny': 'New York'}
PAIR_TITLE = {
    'asia_to_london': 'Asia → London, same day (predictive)',
    'london_to_ny': 'London → New York, same day (predictive)',
    'asia_to_ny': 'Asia → New York, same day (predictive; London in between)',
    'ny_to_next_asia': "New York → next trading day's Asia (predictive)",
    'ny_to_next_london': "New York → next trading day's London (predictive)",
    'asia_given_ny': 'Asia on days New York was … (same day, descriptive: Asia happened first)',
    'london_given_ny': 'London on days New York was … (same day, descriptive: London happened first)',
}
LEVEL_PAIR_SHORT = {'asia_to_london': 'London vs Asia', 'london_to_ny': 'NY vs London', 'asia_to_ny': 'NY vs Asia'}
HEADLINE = (
    ('asia_to_london', 'trend_any', 'trend_any'), ('london_to_ny', 'trend_any', 'trend_any'),
    ('ny_to_next_asia', 'trend_any', 'trend_any'), ('ny_to_next_london', 'trend_any', 'trend_any'),
    ('ny_to_next_asia', 'trend_any', 'consolidation'), ('ny_to_next_asia', 'trend_any', 'two_way'),
    ('ny_to_next_asia', 'trend_down', 'trend_up'), ('ny_to_next_asia', 'trend_up', 'trend_up'),
    ('ny_to_next_asia', 'consolidation', 'consolidation'), ('ny_to_next_london', 'consolidation', 'consolidation'),
    ('asia_to_london', 'consolidation', 'consolidation'), ('london_to_ny', 'consolidation', 'consolidation'),
    ('asia_to_london', 'two_way', 'consolidation'), ('asia_to_london', 'trend_down', 'trend_up'),
    ('london_given_ny', 'consolidation', 'consolidation'), ('asia_given_ny', 'consolidation', 'consolidation'),
)


def pct(x, d: int = 1) -> str:
    return '–' if x is None else f'{100 * x:.{d}f}%'


def num(x, d: int = 2) -> str:
    return '–' if x is None else f'{x:.{d}f}'


def pval(p) -> str:
    if p is None:
        return '–'
    return '< 0.001' if p < 0.001 else f'{p:.3f}'


def peq(p) -> str:
    """'p = 0.220' / 'p < 0.001'"""
    s = pval(p)
    return 'p ' + s if s.startswith('<') else 'p = ' + s


def table(head: list[str], rows: list[list[str]]) -> list[str]:
    out = ['| ' + ' | '.join(head) + ' |', '|' + '|'.join('---' for _ in head) + '|']
    out += ['| ' + ' | '.join(str(c) for c in r) + ' |' for r in rows]
    return out + ['']


class R:
    """Lookups into results.json."""

    def __init__(self, res: dict):
        self.res = res
        self.c = {(r['variant'], r['pair'], r['condition_state'], r['outcome_state']): r for r in res['conditional']}
        self.y = {(r['pair'], r['year'], r['condition_state'], r['outcome_state']): r for r in res['conditional_by_year']}
        self.w = {(r['pair'], r['dow'], r['condition_state'], r['outcome_state']): r for r in res['conditional_by_dow']}
        self.d = {(r['variant'], r['pair'], r['subgroup'], r['period'], r['measure'], r['a_dir']): r
                  for r in res['direction']}
        self.lv = {(r['variant'], r['pair'], r['condition_state'], r['measure']): r for r in res['levels']}
        self.rc = {(r['variant'], r['pair'], r['period']): r for r in res['range_corr']}
        self.rt = {(r['variant'], r['pair'], r['measure'], r['a_tercile']): r for r in res['range_tercile']}
        self.x = {(r['variant'], r['pair'], r['grid'], r['period']): r for r in res['chi2']}
        self.sf = {(r['variant'], r['session'], r['group_by'], r['group'], r['state']): r for r in res['state_freq']}
        self.k = [r for r in res['combined']]

    def cell(self, pair, c, o, v='default'):
        return self.c[(v, pair, c, o)]

    def dirn(self, pair, measure, a_dir='any', period='all', v='default', sub=''):
        return self.d[(v, pair, sub, period, measure, a_dir)]

    def lev(self, pair, c, m, v='default'):
        return self.lv[(v, pair, c, m)]


def vs(r: dict, key_p='p', key_b='base') -> str:
    """'24.1% vs 17.2%'"""
    return f'{pct(r[key_p])} vs {pct(r[key_b])}'


def stab(r: dict) -> str:
    """Stability clause for a conditional cell: halves and core hours."""
    return (f'2020–22: {pct(r["half1_p"])} vs {pct(r["half1_base"])}; 2023–26: {pct(r["half2_p"])} vs '
            f'{pct(r["half2_base"])}; core hours: {pct(r["core_p"])} vs {pct(r["core_base"])}')


def write(res: dict, path: Path) -> None:
    path.write_text('\n'.join(render(res)) + '\n', encoding='utf-8')


def render(res: dict) -> list[str]:
    r = R(res)
    d = res['data']
    cal = res['calibration']
    L: list[str] = []
    a = L.append

    # ------------------------------------------------------------------ header
    a('# Gold session relationships: Asia, London, New York')
    a('')
    a(f'XAU/USD (Dukascopy bid, 1-minute bars), {d["first_day"]} → {d["last_day"]}: {d["n_trading_days"]:,} trading '
      f'days (the partial {d["dropped_partial_last_day"]} session is dropped). All times are London time. A trading day '
      'is the gold session that closes 17:00 New York.')
    a('')
    a('- **Sessions** (London clock): **Asia** from the day\'s open (23:00; 22:00 in the US/UK clock-change weeks) to '
      '07:00 · **London** 07:00–13:00 · **New York** 13:00 to the close (22:00; 21:00 in those weeks).')
    a('- **State of a session**, from its own 1m bars. ER = |close − open| / range (how directional); RR = range ÷ '
      'the median range of the same session over the previous 20 days (how big, relative to recent days). '
      '**Trend up / down**: ER ≥ 0.6 and RR ≥ 0.8 · **Consolidation**: RR < 0.8 and ER < 0.4 · **Two-way**: RR ≥ 1.0 '
      'and ER < 0.3 (wide, but closed near its open) · **Mixed**: everything else. "Trend" without a direction '
      'means up or down.')
    a('- **How to read the numbers**: "24% vs 17%" = probability after the condition vs on an average day. '
      '**Lift** = the ratio (1.00 = the condition tells you nothing). "Predictive" = the first session finishes '
      'before the second starts; "descriptive" = looking back at sessions that had already happened.')
    a('')

    # ------------------------------------------------------------------ bottom line
    tt = {p: r.cell(p, 'trend_any', 'trend_any') for p in ('asia_to_london', 'london_to_ny', 'ny_to_next_asia')}
    x_ln = r.x[('default', 'london_to_ny', '5x5', 'all')]
    x_k4 = r.x[('default', 'asia_london_to_ny', '4state_n40', 'all')]
    nc_a = r.cell('ny_to_next_asia', 'consolidation', 'consolidation')
    cont = {p: r.dirn(p, 'continuation_if_both_trend') for p in
            ('asia_to_london', 'london_to_ny', 'ny_to_next_london', 'ny_to_next_asia', 'asia_to_ny')}
    rc = {p: r.rc[('default', p, 'all')] for p in ('asia_to_london', 'london_to_ny', 'ny_to_next_asia')}
    dn_up = r.cell('ny_to_next_asia', 'trend_down', 'trend_up')
    a('## Bottom line')
    a('')
    a('1. **What one session did says little about what the next session will do.** A trending session barely '
      'changes the odds that the next one trends: '
      f'{vs(tt["asia_to_london"])} (Asia → London), {vs(tt["london_to_ny"])} (London → NY), '
      f'{vs(tt["ny_to_next_asia"])} (NY → next Asia). London\'s state and New York\'s state are statistically '
      f'unrelated ({peq(x_ln["p_perm"])}), and knowing Asia as well doesn\'t help ({peq(x_k4["p_perm"])}).')
    a('2. **What does carry over is the size of the move, not whether it trended or which way.** Quiet follows '
      'quiet and wide follows wide: the correlation of relative range between consecutive sessions is '
      f'{num(rc["asia_to_london"]["pearson_log_rr"])} (Asia → London), {num(rc["london_to_ny"]["pearson_log_rr"])} '
      f'(London → NY) and {num(rc["ny_to_next_asia"]["pearson_log_rr"])} (NY → next Asia), in both halves of the '
      'data. In state terms: after a consolidating session the next one consolidates about 1.3–1.4× as often as '
      f'usual (NY consolidation → next Asia consolidation {vs(nc_a)}), and after a trending or two-way session the '
      'next one is less likely to be quiet and more likely to be two-way.')
    a('3. **Trend direction does not carry into the next session.** When two sessions in a row both trend, they go '
      f'the same way about half the time: Asia → London {pct(cont["asia_to_london"]["p"], 0)}, London → NY '
      f'{pct(cont["london_to_ny"]["p"], 0)}, NY → next London {pct(cont["ny_to_next_london"]["p"], 0)}. Two modest '
      f'leans: the next Asia session tends to fade New York (same direction only {pct(cont["ny_to_next_asia"]["p"], 0)}; '
      f'after a NY down-trend Asia trends up {vs(dn_up)}), and Asia and New York on the same day tend to agree '
      f'({pct(cont["asia_to_ny"]["p"], 0)} same direction when both trend).')
    lw = r.lev('london_to_ny', 'trend_any', 'break_with_trend')
    lc = r.lev('london_to_ny', 'trend_any', 'close_with_trend')
    aw = r.lev('asia_to_london', 'trend_any', 'break_with_trend')
    ac = r.lev('asia_to_london', 'trend_any', 'close_with_trend')
    a('4. **Level breaks are geometry, not momentum.** After a trending session the next session trades beyond its '
      f'extreme in the trend direction {pct(aw["p"], 0)} (London after Asia) and {pct(lw["p"], 0)} (NY after London) '
      f'of the time, but the distance from the next session\'s open to that extreme predicts {pct(aw["geo_expected"], 0)} '
      f'and {pct(lw["geo_expected"], 0)} on any day, and the next session closes beyond the trending session\'s close '
      f'only {pct(ac["p"], 0)} / {pct(lc["p"], 0)} of the time.')
    a(f'5. **Confidence.** {cal["observed_consistent"]} of the {cal["n_cells_tested"]} predictive cells meet the '
      'consistency rule (lift ≥ 1.2 or ≤ 0.8 with n ≥ 100, the same way in 2020–22, in 2023–26 and with the '
      f'core-hours windows). With the sessions made unrelated (by shifting one series in time) the same rule '
      f'flags {num(cal["null_mean"], 1)} on average (95th percentile {cal["null_p95"]:.0f}), so the list is real as a '
      f'whole but roughly {pct(cal["expected_false_share"], 0)} of it could be luck. The size/consolidation carry-over '
      'is the part to trust; the directional leans are weaker.')
    a('')

    # ------------------------------------------------------------------ Q1
    ny_tr = {o: r.cell('ny_to_next_asia', 'trend_any', o) for o in COLS6}
    ny_tl = {o: r.cell('ny_to_next_london', 'trend_any', o) for o in COLS6}
    a('**What this means in practice** (a reading of the numbers above, not a tested strategy):')
    a('')
    a('- Don\'t expect a trend day to follow a trend session, or a trend to continue into the next session, because '
      'the last session trended: the odds hardly move.')
    a('- Do expect the *size* to carry: after a quiet session, the next one is more likely quiet too; after a wide '
      'or two-way session, the next one is more likely wide. That is information for targets and stop distances '
      'rather than for direction.')
    a('- After a New York sell-off, the next Asia session is not more likely to keep selling; if anything it bounces.')
    a('- A prior session\'s high or low that the next session opens next to gets taken out most of the time, but '
      'whether the next session then closes further in that direction than the prior session closed is close to '
      'a coin flip.')
    a('')
    a('## The trader\'s questions')
    a('')
    a('### 1. If New York is a trending session, what do Asia and London do?')
    a('')
    a(f'**The next day (predictive).** After a trending NY session (n = {ny_tr["trend_any"]["n_condition"]}):')
    a('')
    a(f'- **Next Asia**: trends {vs(ny_tr["trend_any"])} on an average day, consolidates {vs(ny_tr["consolidation"])}, '
      f'two-way {vs(ny_tr["two_way"])}, mixed {vs(ny_tr["mixed"])}. So a NY trend does not make the next Asia '
      'trend more often; it makes it a little less likely to be quiet and more likely to be wide and two-sided. '
      f'The two-way lean held in both halves and in core hours ({stab(ny_tr["two_way"])}).')
    passing = [LABEL[o] for o in COLS6 if ny_tl[o]['consistent']]
    a(f'- **Next London**: trends {vs(ny_tl["trend_any"])}, consolidates {vs(ny_tl["consolidation"])}, two-way '
      f'{vs(ny_tl["two_way"])}. '
      + ('None of these passes the consistency rule (the two-way lean fails in core hours: '
         f'{pct(ny_tl["two_way"]["core_p"])} vs {pct(ny_tl["two_way"]["core_base"])}).' if not passing
         else f'Passing the consistency rule: {", ".join(passing)}.'))
    up_up = r.cell('ny_to_next_asia', 'trend_up', 'trend_up')
    up_dn = r.cell('ny_to_next_asia', 'trend_up', 'trend_down')
    dn_dn = r.cell('ny_to_next_asia', 'trend_down', 'trend_down')
    ca = cont['ny_to_next_asia']
    a(f'- **Direction**: after a NY up-trend the next Asia trends up {vs(up_up)} and down {vs(up_dn)}; after a NY '
      f'down-trend it trends up {vs(dn_up)} and down {vs(dn_dn)}. On days when both trend, Asia goes NY\'s way '
      f'{pct(ca["p"])} of the time ({pct(ca["base"])} expected; n = {ca["n_den"]}). The "NY down → Asia up" cell held '
      f'in both halves and in core hours ({stab(dn_up)}) but rests on {dn_up["n"]} days: a lean, not a rule.')
    a('')
    ba = {o: r.cell('asia_given_ny', 'trend_any', o) for o in COLS6}
    bl = {o: r.cell('london_given_ny', 'trend_any', o) for o in COLS6}
    au = r.cell('asia_given_ny', 'trend_up', 'trend_up')
    ad = r.cell('asia_given_ny', 'trend_down', 'trend_down')
    a(f'**The same day (descriptive: Asia and London had already happened).** On NY trend days Asia had trended '
      f'{vs(ba["trend_any"])} and consolidated {vs(ba["consolidation"])}; London had trended {vs(bl["trend_any"])} and '
      f'consolidated {vs(bl["consolidation"])}. No real difference. The one same-day link is direction between Asia '
      f'and NY: on NY up-trend days Asia had trended up {vs(au)}, on NY down-trend days Asia had trended down '
      f'{vs(ad)} (the Asia → NY continuation in section 5).')
    a('')

    # ------------------------------------------------------------------ Q2
    at = {o: r.cell('asia_to_london', 'trend_any', o) for o in COLS6}
    adn = {o: r.cell('asia_to_london', 'trend_down', o) for o in COLS6}
    aup = {o: r.cell('asia_to_london', 'trend_up', o) for o in COLS6}
    c_al = cont['asia_to_london']
    a('### 2. If Asia is a trending session, what does London do?')
    a('')
    a(f'After a trending Asia (n = {at["trend_any"]["n_condition"]}) London trends {vs(at["trend_any"])}, consolidates '
      f'{vs(at["consolidation"])}, two-way {vs(at["two_way"])}, mixed {vs(at["mixed"])}. On days both trend, London '
      f'goes Asia\'s way {pct(c_al["p"])} ({pct(c_al["base"])} expected): no follow-through.')
    a('')
    a(f'- **Asia up-trend** (n = {aup["trend_any"]["n_condition"]}): London trends {vs(aup["trend_any"])}, '
      f'consolidates {vs(aup["consolidation"])}; nothing notable.')
    a(f'- **Asia down-trend** (n = {adn["trend_any"]["n_condition"]}): London is rarely quiet (consolidates '
      f'{vs(adn["consolidation"])}) and more often two-way ({vs(adn["two_way"])}); both held in both halves and core '
      f'hours. London also trends *up* {vs(adn["trend_up"])}, which held in both halves but not in core hours '
      f'({pct(adn["trend_up"]["core_p"])} vs {pct(adn["trend_up"]["core_base"])}), so it belongs to the 06:00–08:00 '
      'handover rather than to "London"; don\'t lean on it.')
    la = r.lev('asia_to_london', 'trend_up', 'above_high')
    lcc = r.lev('asia_to_london', 'trend_up', 'close_above_close')
    a(f'- **Levels**: after an Asia up-trend London trades above the Asia high {pct(la["p"])} of the time '
      f'({pct(la["base"])} on an average day, but {pct(la["geo_expected"])} expected just from where London opens) and '
      f'closes above Asia\'s close {pct(lcc["p"])} ({pct(lcc["base"])} on an average day).')
    a('')

    # ------------------------------------------------------------------ Q3
    lt = {o: r.cell('london_to_ny', 'trend_any', o) for o in COLS6}
    c_ln = cont['london_to_ny']
    x_h1 = r.x[('default', 'london_to_ny', '5x5', 'h1')]
    x_h2 = r.x[('default', 'london_to_ny', '5x5', 'h2')]
    nh = r.lev('london_to_ny', 'trend_up', 'above_high')
    ncl = r.lev('london_to_ny', 'trend_up', 'close_above_close')
    ltw = r.cell('london_to_ny', 'two_way', 'consolidation')
    lsw = r.dirn('london_to_ny', 'continuation_of_a_late_swing_if_b_trends')
    lsw_c = r.dirn('london_to_ny', 'continuation_of_a_late_swing_if_b_trends', v='core')
    a('### 3. If London is a trending session, what does New York do?')
    a('')
    a(f'After a trending London (n = {lt["trend_any"]["n_condition"]}) NY trends {vs(lt["trend_any"])}, consolidates '
      f'{vs(lt["consolidation"])}, two-way {vs(lt["two_way"])}. The whole London → NY table is indistinguishable from '
      f'no relationship ({peq(x_ln["p_perm"])}; 2020–22 {peq(x_h1["p_perm"])}, 2023–26 '
      f'{peq(x_h2["p_perm"])}). When both trend, NY goes London\'s way {pct(c_ln["p"])} ({pct(c_ln["base"])} expected, '
      f'n = {c_ln["n_den"]}; within noise).')
    a('')
    a(f'- **Levels**: after a London up-trend NY trades above the London high {pct(nh["p"])} (expected from the '
      f'geometry alone: {pct(nh["geo_expected"])}) and closes above London\'s close {pct(ncl["p"])} '
      f'({pct(ncl["base"])} on an average day).')
    a(f'- **After a two-way London**, NY consolidates less ({vs(ltw)}; both halves and core). When NY then trends, '
      f'it goes against London\'s late swing {pct(1 - lsw["p"], 0)} of the time (n = {lsw["n_den"]}; i.e. it follows '
      "London's final leg back towards its open), but with the core-hours windows that falls to "
      f'{pct(1 - lsw_c["p"], 0)}, so it is a 12:00–13:30 handover effect, not a London one.')
    a('')

    # ------------------------------------------------------------------ Q4
    nca = {o: r.cell('ny_to_next_asia', 'consolidation', o) for o in COLS6}
    ncl_ = {o: r.cell('ny_to_next_london', 'consolidation', o) for o in COLS6}
    bca = r.cell('asia_given_ny', 'consolidation', 'consolidation')
    bcl = r.cell('london_given_ny', 'consolidation', 'consolidation')
    a('### 4. If New York is a consolidating session, what do Asia and London do?')
    a('')
    a(f'**The next day (predictive).** After a consolidating NY (n = {nca["consolidation"]["n_condition"]}):')
    a('')
    a(f'- **Next Asia** consolidates {vs(nca["consolidation"])} (lift {num(nca["consolidation"]["lift"])}), is two-way '
      f'only {vs(nca["two_way"])}, trends {vs(nca["trend_any"])}. Held in both halves and in core hours '
      f'({stab(nca["consolidation"])}). This is the strongest state-to-state link in the study.')
    a(f'- **Next London** consolidates {vs(ncl_["consolidation"])} (lift {num(ncl_["consolidation"]["lift"])}; '
      f'{stab(ncl_["consolidation"])}), trends {vs(ncl_["trend_any"])}.')
    a('')
    a(f'**The same day (descriptive).** On NY consolidation days London had consolidated {vs(bcl)} (both halves) and '
      f'Asia {vs(bca)} (only in 2020–22: {pct(bca["half1_p"])} vs {pct(bca["half1_base"])}, then '
      f'{pct(bca["half2_p"])} vs {pct(bca["half2_base"])}).')
    a('')

    # ------------------------------------------------------------------ other patterns
    acc = r.cell('asia_to_london', 'consolidation', 'consolidation')
    act = r.cell('asia_to_london', 'consolidation', 'two_way')
    atw = r.cell('asia_to_london', 'two_way', 'consolidation')
    atw2 = r.cell('asia_to_london', 'two_way', 'two_way')
    lcc2 = r.cell('london_to_ny', 'consolidation', 'consolidation')
    a('### 5. The rest of what repeats')
    a('')
    a(f'- **Quiet Asia → quiet London**: consolidation {vs(acc)} (lift {num(acc["lift"])}), two-way only {vs(act)}. '
      f'**Quiet London → quiet NY**: {vs(lcc2)} (lift {num(lcc2["lift"])}; both halves, a little under the 1.2 bar).')
    a(f'- **Two-way Asia → active London**: London consolidates only {vs(atw)} and is two-way {vs(atw2)}.')
    ant = cont['asia_to_ny']
    a(f'- **Asia and NY agree on direction**: when both trend they go the same way {pct(ant["p"])} ({pct(ant["base"])} '
      f'expected, n = {ant["n_den"]}); 2020–22 {pct(r.dirn("asia_to_ny", "continuation_if_both_trend", period="h1")["p"])}, '
      f'2023–26 {pct(r.dirn("asia_to_ny", "continuation_if_both_trend", period="h2")["p"])}, core hours '
      f'{pct(r.dirn("asia_to_ny", "continuation_if_both_trend", v="core")["p"])}. Weaker in the first half. One '
      'plausible reading (not tested here) is days dominated by a single macro story that both sessions trade.')
    a('- **(Asia, London) together → NY**: no combination of Asia and London states with n ≥ 40 changes NY\'s odds '
      f'beyond noise (4-state grid {peq(x_k4["p_perm"])}; 5-state grid '
      f'{peq(r.x[("default", "asia_london_to_ny", "5state_n40", "all")]["p_perm"])}). Table 6 below.')
    a('')

    # ------------------------------------------------------------------ two-way reversal
    a('### 6. Two-way sessions and reversals')
    a('')
    a('A two-way session is a reversal inside the session (a wide range that closed near its open). Two questions:')
    a('')
    parts = []
    for p in ('asia_to_london', 'london_to_ny', 'ny_to_next_asia', 'ny_to_next_london'):
        t_, tc = r.dirn(p, 'b_two_way_extends_first'), r.dirn(p, 'b_two_way_extends_first', v='core')
        parts.append(f'{PAIR_TITLE[p].split(" (")[0].split(",")[0]} {pct(t_["p"], 0)} vs {pct(t_["base"], 0)} expected '
                     f'(n = {t_["n_den"]}; core hours {pct(tc["p"], 0)} vs {pct(tc["base"], 0)})')
    a('- *After a trend, does a two-way next session first push on in the trend direction and then reverse (a '
      'failed continuation)?* ' + '; '.join(parts) + '. Small samples and no pattern that repeats across pairs or '
      'window definitions.')
    parts = []
    for p in ('asia_to_london', 'london_to_ny', 'asia_to_ny', 'ny_to_next_asia', 'ny_to_next_london'):
        t_ = r.dirn(p, 'continuation_of_a_late_swing_if_b_trends')
        tc = r.dirn(p, 'continuation_of_a_late_swing_if_b_trends', v='core')
        parts.append(f'{PAIR_TITLE[p].split(" (")[0].split(",")[0]} {pct(t_["p"], 0)} (n = {t_["n_den"]}; core '
                     f'{pct(tc["p"], 0)})')
    a('- *After a two-way session, does the next session\'s trend follow its late swing?* (late swing = from the '
      'first extreme to the second, e.g. high first, then low = late swing down; about 50% expected.) '
      + '; '.join(parts) + '. Only London → NY stands out, and only with the default windows (section 3).')
    a('')

    # ------------------------------------------------------------------ levels summary
    a('### 7. Levels: does the next session take out the previous session\'s high / low?')
    a('')
    a('On an average day, and after each state of the earlier session. "geo" = the rate you would expect just from '
      'where the later session opens relative to the earlier session\'s high and low (in units of its usual range): '
      'when the observed rate is close to geo, the state adds nothing beyond the distance.')
    a('')
    for key, title in (('asia_to_london', 'London vs the Asia range'), ('london_to_ny', 'New York vs the London range'),
                       ('asia_to_ny', 'New York vs the Asia range')):
        rows = []
        for c in ('all',) + STATES5 + ('trend_any',):
            q = {m: r.lev(key, c, m) for m in ('above_high', 'below_low', 'both', 'neither', 'close_above_close')}
            geo = lambda m: '' if c == 'all' else f' (geo {pct(q[m]["geo_expected"], 0)})'   # noqa: E731
            rows.append([LABEL[c], q['above_high']['n_den'], pct(q['above_high']['p']) + geo('above_high'),
                         pct(q['below_low']['p']) + geo('below_low'), pct(q['both']['p']) + geo('both'),
                         pct(q['neither']['p']) + geo('neither'), pct(q['close_above_close']['p'])])
        a(f'**{title}**')
        a('')
        L += table(['Earlier session was', 'n', 'Above its high', 'Below its low', 'Both', 'Neither',
                    'Closes above its close'], rows)
    cs = r.lev('london_to_ny', 'consolidation', 'both')
    cn = r.lev('london_to_ny', 'consolidation', 'neither')
    devs = [(abs(x['p'] - x['geo_expected']), x) for x in res['levels']
            if x['variant'] == 'default' and x['condition_state'] in STATES5 and x['n_den'] >= 150
            and x['measure'] in ('above_high', 'below_low', 'both', 'neither') and x['geo_expected'] is not None]
    dmax, xmax = max(devs, key=lambda t: t[0])
    a(f'Useful as they stand (e.g. after a consolidating London, NY takes out both sides {pct(cs["p"])} of the time and '
      f'stayed inside it on {cn["n_num"]} of {cn["n_den"]} days), but every row with n ≥ 150 is within '
      f'{100 * dmax:.0f} percentage points of what the distance alone predicts (the largest gap: '
      f'{LEVEL_PAIR_SHORT[xmax["pair"]]} after a {LABEL[xmax["condition_state"]].lower()} session, '
      f'"{xmax["measure"].replace("_", " ")}" {pct(xmax["p"])} vs geo {pct(xmax["geo_expected"])}, which fits the '
      'wider ranges that follow a wide session), and "closes above its close" stays near 50% whatever the earlier '
      'session did. Direction-adjusted versions (break / close with the trend) are in `results.json` → `levels`.')
    a('')

    # ------------------------------------------------------------------ range
    a('### 8. Size carry-over (relative range)')
    a('')
    rows = []
    for p in ('asia_to_london', 'london_to_ny', 'ny_to_next_asia', 'asia_to_ny', 'ny_to_next_london'):
        c0, c1, c2 = (r.rc[('default', p, per)] for per in ('all', 'h1', 'h2'))
        cc = r.rc[('core', p, 'all')]
        t = [r.rt[('default', p, 'b_rr_ge_1', q)] for q in ('low', 'mid', 'high')]
        rows.append([PAIR_TITLE[p].split(' (')[0], f'{num(c0["pearson_log_rr"])} [{num(c0["lo"])}, {num(c0["hi"])}]',
                     num(c1['pearson_log_rr']), num(c2['pearson_log_rr']), num(cc['pearson_log_rr']),
                     pct(t[0]['p'], 0), pct(t[1]['p'], 0), pct(t[2]['p'], 0), pct(t[0]['base'], 0)])
    L += table(['Pair', 'corr log RR [95% CI]', '2020–22', '2023–26', 'core hours',
                'P(B RR ≥ 1) if A RR low third', 'mid third', 'high third', 'average day'], rows)
    t0 = r.rt[('default', 'asia_to_london', 'b_rr_ge_1', 'low')]
    t2 = r.rt[('default', 'asia_to_london', 'b_rr_ge_1', 'high')]
    a(f'Reading: when Asia\'s range is in its bottom third (RR < {num(t0["a_rr_to"])}), London is bigger than its '
      f'recent median {pct(t0["p"], 0)} of the time; when Asia is in its top third (RR ≥ {num(t2["a_rr_from"])}), '
      f'{pct(t2["p"], 0)}. This is the most dependable relationship here, and it is about volatility, not direction.')
    a('')

    # ------------------------------------------------------------------ confidence
    a('### 9. How confident, and does it hold over time?')
    a('')
    rows = []
    for p in ('asia_to_london', 'london_to_ny', 'asia_to_ny', 'ny_to_next_asia', 'ny_to_next_london'):
        xa = r.x[('default', p, '5x5', 'all')]
        rows.append([PAIR_TITLE[p].split(' (')[0], xa['n'], num(xa['cramers_v'], 3), pval(xa['p_perm']),
                     pval(xa['p_shift']), pval(r.x[('default', p, '5x5', 'h1')]['p_perm']),
                     pval(r.x[('default', p, '5x5', 'h2')]['p_perm']), pval(r.x[('core', p, '5x5', 'all')]['p_perm'])])
    for g, lab in (('5state_n40', '(Asia, London) → NY, 5-state combos n ≥ 40'),
                   ('4state_n40', '(Asia, London) → NY, 4-state combos n ≥ 40')):
        xa = r.x[('default', 'asia_london_to_ny', g, 'all')]
        rows.append([lab, xa['n'], num(xa['cramers_v'], 3), pval(xa['p_perm']), pval(xa['p_shift']),
                     pval(r.x[('default', 'asia_london_to_ny', g, 'h1')]['p_perm']),
                     pval(r.x[('default', 'asia_london_to_ny', g, 'h2')]['p_perm']),
                     pval(r.x[('core', 'asia_london_to_ny', g, 'all')]['p_perm'])])
    a('**Is the state of B related to the state of A at all?** Chi-square test of independence (5 × 5 states). '
      'p (perm) shuffles the days; p (shift) shifts one series in time by ≥ 30 days, which keeps volatility '
      'clustering, so it is the stricter one. Cramér\'s V: 0 = unrelated, 0.1 ≈ weak.')
    a('')
    L += table(['Pair', 'n', "Cramér's V", 'p (perm)', 'p (shift)', 'p 2020–22', 'p 2023–26', 'p core hours'], rows)
    sig = [p for p in ('asia_to_london', 'london_to_ny', 'asia_to_ny', 'ny_to_next_asia', 'ny_to_next_london')
           if r.x[('default', p, '5x5', 'all')]['p_shift'] < 0.05]
    a('The descriptive "given NY" tables are the Asia → NY and London → NY tables read from the other side '
      '(lift is symmetric), so they have the same tests. Related at the 5% level (shift test): '
      + ', '.join(f'{PAIR_TITLE[p].split(" (")[0]} (V = {num(r.x[("default", p, "5x5", "all")]["cramers_v"], 3)}; '
                  f'2020–22 {peq(r.x[("default", p, "5x5", "h1")]["p_perm"])}, 2023–26 '
                  f'{peq(r.x[("default", p, "5x5", "h2")]["p_perm"])})' for p in sig)
      + '. Weak, and each is carried by one half of the data, which is why the individual cells below are judged on '
        'consistency rather than on the table test.')
    a('')
    fam = [x for x in res['conditional'] + res['combined'] if x.get('q_bh') is not None]
    q05 = [x for x in fam if x['q_bh'] < 0.05]
    a(f'**Individual cells.** {cal["observed_consistent"]} of {cal["n_cells_tested"]} predictive cells pass the '
      f'consistency rule; by chance {num(cal["null_mean"], 1)} would (median {cal["null_median"]:.0f}, 95th percentile '
      f'{cal["null_p95"]:.0f}, max {cal["null_max"]} in {cal["n_shifts"]} shifted runs; {peq(cal["p_value"])}). '
      f'A false-discovery-rate correction over all {len(fam)} reported cells keeps {len(q05)} at q < 0.05'
      + (': ' + '; '.join(f'{PAIR_TITLE.get(x["pair"], x["pair"]).split(",")[0].split(" (")[0]}: '
                          f'{LABEL.get(x["condition_state"], x["condition_state"])} → '
                          f'{LABEL[x["outcome_state"]].lower()} ({vs(x)}, q = {num(x["q_bh"], 3)})' for x in q05) if q05 else '')
      + '. So read the consistent list as candidates: the ones that fit the size story are the believable ones. '
        'Table 3 lists them.')
    a('')
    rows = []
    years = sorted({k[1] for k in r.y})
    for p, c, o in HEADLINE:
        x = r.cell(p, c, o)
        yr = [r.y.get((p, yy, c, o)) for yy in years]
        rows.append([f'{PAIR_TITLE[p].split(" (")[0]}: {LABEL[c]} → {LABEL[o]}', x['n_condition'],
                     f'{pct(x["p"])} vs {pct(x["base"])}', num(x['lift']),
                     f'{pct(x["half1_p"], 0)} / {pct(x["half1_base"], 0)}', f'{pct(x["half2_p"], 0)} / {pct(x["half2_base"], 0)}',
                     f'{pct(x["core_p"], 0)} / {pct(x["core_base"], 0)}']
                    + [('–' if q is None else f'{pct(q["p"], 0)}/{pct(q["base_group"], 0)} ({q["n_condition"]})') for q in yr])
    a('**Headline cells by period** (conditional / average day; per year: conditional / that year\'s average (n))')
    a('')
    L += table(['Cell', 'n', 'All years', 'Lift', '2020–22', '2023–26', 'Core hours'] + [str(y) for y in years], rows)

    # ------------------------------------------------------------------ weekday
    a('### 10. Day of week')
    a('')
    rows = []
    for s in ('asia', 'london', 'ny'):
        for dname in ('Mon', 'Tue', 'Wed', 'Thu', 'Fri'):
            q = {st: r.sf[('default', s, 'dow', dname, st)] for st in COLS6}
            rows.append([SESS[s], dname, q['trend_any']['n_sessions']] + [pct(q[st]['p']) for st in COLS6])
        q = {st: r.sf[('default', s, 'all', 'all', st)] for st in COLS6}
        rows.append([SESS[s], '**all**', q['trend_any']['n_sessions']] + [f'**{pct(q[st]["p"])}**' for st in COLS6])
    mon = {st: r.sf[('default', 'asia', 'dow', 'Mon', st)] for st in COLS6}
    alla = {st: r.sf[('default', 'asia', 'all', 'all', st)] for st in COLS6}
    monny = {st: r.sf[('default', 'ny', 'dow', 'Mon', st)] for st in COLS6}
    wk = [r.w[('ny_to_next_asia', dn, 'consolidation', 'consolidation')] for dn in ('Mon', 'Tue', 'Wed', 'Thu', 'Fri')]
    a(f'- **Monday Asia** (the Sunday-evening reopen) is different: it consolidates {pct(mon["consolidation"]["p"])} '
      f'(all Asia sessions {pct(alla["consolidation"]["p"])}), is two-way {pct(mon["two_way"]["p"])} '
      f'({pct(alla["two_way"]["p"])}) and trends down {pct(mon["trend_down"]["p"])} ({pct(alla["trend_down"]["p"])}), '
      'plausibly because weekend news is traded at the reopen. That also shifts the "Friday NY → next Asia" rows.')
    a(f'- **Monday New York** is the quietest NY: consolidation {pct(monny["consolidation"]["p"])}, two-way '
      f'{pct(monny["two_way"]["p"])}. Thursday NY trends most ({pct(r.sf[("default", "ny", "dow", "Thu", "trend_any")]["p"])}).')
    a('- The headline carry-over holds on every weekday, e.g. NY consolidation → next Asia consolidation: '
      + ', '.join(f'{dn} {pct(q["p"], 0)} vs {pct(q["base_group"], 0)}' for dn, q in zip(('Mon', 'Tue', 'Wed', 'Thu', 'Fri→Mon'), wk))
      + '. No weekday reverses a headline relationship; per-weekday cells are in `results.json` → '
        '`conditional_by_dow`.')
    a('')
    L += table(['Session', 'Weekday', 'n', 'Trend (either)', 'Trend up', 'Trend down', 'Consolidation', 'Two-way',
                'Mixed'], rows)

    # ------------------------------------------------------------------ core hours
    a('### 11. Core-hours check (Asia 00:00–06:00, London 08:00–12:00, NY 13:30–17:30)')
    a('')
    a('The conclusions do not change: states stay close to independent (London → NY '
      f'{peq(r.x[("core", "london_to_ny", "5x5", "all")]["p_perm"])}; Asia → NY becomes borderline, '
      f'{peq(r.x[("core", "asia_to_ny", "5x5", "all")]["p_perm"])}, V = '
      f'{num(r.x[("core", "asia_to_ny", "5x5", "all")]["cramers_v"], 3)}), size still carries over '
      f'(correlations {num(r.rc[("core", "asia_to_london", "all")]["pearson_log_rr"])} / '
      f'{num(r.rc[("core", "london_to_ny", "all")]["pearson_log_rr"])} / '
      f'{num(r.rc[("core", "ny_to_next_asia", "all")]["pearson_log_rr"])}), and consolidation still follows '
      f'consolidation (lifts {num(acc["core_lift"])} Asia → London, {num(nca["consolidation"]["core_lift"])} NY → next '
      f'Asia, {num(ncl_["consolidation"]["core_lift"])} NY → next London). What does not survive are the two '
      'directional patterns tied to a handover (Asia down → London up; two-way London → NY against its late swing). '
      'The core windows leave gaps between sessions, so anything that only works across 06:00–08:00 or 12:00–13:30 '
      'disappears there.')
    a('')

    # ------------------------------------------------------------------ tables
    a('## Tables')
    a('')
    a('### Table 1. How often each state occurs')
    a('')
    rows = []
    for s in ('asia', 'london', 'ny'):
        q = {st: r.sf[('default', s, 'all', 'all', st)] for st in COLS6}
        qc = {st: r.sf[('core', s, 'all', 'all', st)] for st in COLS6}
        rows.append([SESS[s], q['trend_any']['n_sessions']] + [pct(q[st]['p']) for st in COLS6])
        rows.append([SESS[s] + ' (core hours)', qc['trend_any']['n_sessions']] + [pct(qc[st]['p']) for st in COLS6])
    L += table(['Session', 'n', 'Trend (either)', 'Trend up', 'Trend down', 'Consolidation', 'Two-way', 'Mixed'], rows)
    rows = []
    years_sf = sorted({k[3] for k in r.sf if k[2] == 'year'})
    for s in ('asia', 'london', 'ny'):
        for yy in years_sf:
            q = {st: r.sf[('default', s, 'year', yy, st)] for st in COLS6}
            rows.append([SESS[s], yy, q['trend_any']['n_sessions']] + [pct(q[st]['p']) for st in COLS6])
    a('By year:')
    a('')
    L += table(['Session', 'Year', 'n', 'Trend (either)', 'Trend up', 'Trend down', 'Consolidation', 'Two-way',
                'Mixed'], rows)
    low = [(SESS[k[1]], k[3], k[4], v['p']) for k, v in r.sf.items()
           if k[0] == 'default' and k[2] == 'year' and k[4] in STATES5 and v['p'] < 0.08]
    overall = {(s, st): r.sf[('default', s, 'all', 'all', st)]['p'] for s in ('asia', 'london', 'ny') for st in STATES5}
    rarest = min(overall, key=overall.get)
    a(f'No state is below 8% of sessions overall (the rarest is {SESS[rarest[0]]} {LABEL[rarest[1]].lower()} at '
      f'{pct(overall[rarest])}), so the definitions were used unchanged. Below 8% in a single year: '
      + ', '.join(f'{s} {LABEL[st].lower()} {y} ({pct(p)})' for s, y, st, p in low)
      + '. Mostly down-trends, which are rarer than up-trends in every session over this period (up vs down: '
      + ', '.join(f'{SESS[s]} {pct(overall[(s, "trend_up")])} vs {pct(overall[(s, "trend_down")])}' for s in ('asia', 'london', 'ny'))
      + '). Use "trend (either way)" when a direction-specific cell is thin.')
    a('')

    # Table 2: conditional tables
    a('### Table 2. Conditional state tables')
    a('')
    a('Rows: the state of the first session (n days). Cells: P(later session in that state) and, in brackets, the lift. '
      '**Bold** = passes the consistency rule. Last row: the average day. 95% intervals, halves and core-hours '
      'numbers for every cell are in `results.json` → `conditional` and `csv/conditional.csv`.')
    a('')
    for p in ('asia_to_london', 'london_to_ny', 'asia_to_ny', 'ny_to_next_asia', 'ny_to_next_london',
              'asia_given_ny', 'london_given_ny'):
        rows = []
        for c in STATES5 + ('trend_any',):
            q = [r.cell(p, c, o) for o in COLS6]
            rows.append([LABEL[c], q[0]['n_condition']]
                        + [(f'**{pct(x["p"])} ({num(x["lift"])})**' if x['consistent'] else f'{pct(x["p"])} ({num(x["lift"])})')
                           for x in q])
        q = [r.cell(p, 'trend_any', o) for o in COLS6]
        rows.append(['Average day', q[0]['n_total']] + [pct(x['base']) for x in q])
        a(f'**{PAIR_TITLE[p]}**')
        a('')
        L += table(['First session was', 'n'] + [LABEL[o] for o in COLS6], rows)

    # Table 3: consistent cells
    a('### Table 3. Cells that pass the consistency rule')
    a('')
    rows = []
    for x in sorted((x for x in res['conditional'] if x.get('consistent')),
                    key=lambda x: (x['kind'] != 'predictive', -abs(x['z']))):
        rows.append([PAIR_TITLE[x['pair']].split(' (')[0], x['kind'], LABEL[x['condition_state']], LABEL[x['outcome_state']],
                     x['n_condition'], f'{pct(x["p"])} vs {pct(x["base"])}', num(x['lift']), num(x['half1_lift']),
                     num(x['half2_lift']), num(x['core_lift']), num(x['z']), num(x['q_bh'])])
    L += table(['Pair', 'Kind', 'First session', 'Later session', 'n', 'p vs average', 'Lift', 'Lift 2020–22',
                'Lift 2023–26', 'Lift core', 'z', 'q (BH)'], rows)
    a('Descriptive rows repeat predictive cells from the other side (same lift). z = adjusted residual of the cell; '
      'q = Benjamini–Hochberg adjusted p over every cell reported.')
    a('')

    # Table 4: direction
    a('### Table 4. Direction: continuation vs reversal')
    a('')
    rows = []
    for p in ('asia_to_london', 'london_to_ny', 'asia_to_ny', 'ny_to_next_asia', 'ny_to_next_london'):
        c0 = r.dirn(p, 'continuation_if_both_trend')
        h1 = r.dirn(p, 'continuation_if_both_trend', period='h1')
        h2 = r.dirn(p, 'continuation_if_both_trend', period='h2')
        cc = r.dirn(p, 'continuation_if_both_trend', v='core')
        s_ = r.dirn(p, 'b_trend_same')
        o_ = r.dirn(p, 'b_trend_opposite')
        tw = r.dirn(p, 'b_two_way_extends_first')
        rows.append([PAIR_TITLE[p].split(' (')[0], c0['n_den'], f'{pct(c0["p"])} [{pct(c0["lo"], 0)}, {pct(c0["hi"], 0)}]',
                     pct(c0['base']), f'{pct(h1["p"])} (n {h1["n_den"]})', f'{pct(h2["p"])} (n {h2["n_den"]})',
                     f'{pct(cc["p"])} (n {cc["n_den"]})', f'{pct(s_["p"])} vs {pct(s_["base"])}',
                     f'{pct(o_["p"])} vs {pct(o_["base"])}', f'{pct(tw["p"])} vs {pct(tw["base"])} (n {tw["n_den"]})'])
    L += table(['Pair', 'Both trended (n)', 'Same direction [95% CI]', 'Expected', '2020–22', '2023–26', 'Core hours',
                'B trends with A (given A trended)', 'B trends against A (given A trended)',
                'Two-way B pushed A\'s way first, then reversed'], rows)
    a('"Expected" allows for the fact that up-trends are more common than down-trends. By direction (up/down) and for '
      'two-way first sessions (late-swing measures), see `results.json` → `direction`.')
    a('')
    rows = []
    for sub, lab in (('asia_same_trend', 'Asia trended the same way'), ('asia_opposite_trend', 'Asia trended the other way'),
                     ('asia_no_trend', 'Asia did not trend'), ('asia_consolidation', 'Asia consolidated'),
                     ('asia_two_way', 'Asia was two-way'), ('asia_any', 'Any Asia')):
        s_ = r.dirn('asia_london_to_ny', 'b_trend_same', sub=sub)
        o_ = r.dirn('asia_london_to_ny', 'b_trend_opposite', sub=sub)
        rows.append([lab, s_['n_den'], f'{pct(s_["p"])} vs {pct(s_["base"])}', f'{pct(o_["p"])} vs {pct(o_["base"])}'])
    a('London trended; did NY trend the same way, by what Asia did?')
    a('')
    L += table(['Asia', 'London trend days', 'NY trends with London', 'NY trends against London'], rows)
    sa = r.dirn('asia_london_to_ny', 'b_trend_same', sub='asia_same_trend')
    sa_o = r.dirn('asia_london_to_ny', 'b_trend_opposite', sub='asia_same_trend')
    ds = r.dirn('asia_london_to_ny', 'b_trend_same', sub='asia_opposite_trend')
    do = r.dirn('asia_london_to_ny', 'b_trend_opposite', sub='asia_opposite_trend')
    sac = r.dirn('asia_london_to_ny', 'b_trend_same', sub='asia_same_trend', v='core')
    doc = r.dirn('asia_london_to_ny', 'b_trend_opposite', sub='asia_opposite_trend', v='core')
    a(f'When Asia and London trended the same way, NY trended their way {vs(sa)} and against them only {vs(sa_o)} '
      f'(n = {sa["n_den"]}; core hours {vs(sac)}). When they trended opposite ways, NY trended with London {vs(ds)} '
      f'and against it {vs(do)} (n = {do["n_den"]}; core hours, against London {vs(doc)}). A few dozen days each: '
      'hints, not findings.')
    a('')

    # Table 5 (levels) are in section 7; Table 6 combined
    a('### Table 5. Levels (see section 7)')
    a('')
    a('### Table 6. (Asia, London) → New York, combinations with n ≥ 40')
    a('')
    rows = []
    kk = [x for x in r.k if x['variant'] == 'default' and x['grid'] == '4state']
    combos = sorted({x['condition_state'] for x in kk}, key=lambda s: -next(x['n_condition'] for x in kk if x['condition_state'] == s))
    for cs_ in combos:
        q = {x['outcome_state']: x for x in kk if x['condition_state'] == cs_}
        aa, ll = cs_.split('|')
        rows.append([LABEL[aa], LABEL[ll], q['trend_any']['n_condition']]
                    + [f'{pct(q[o]["p"])} ({num(q[o]["lift"])})' for o in COLS6])
    q = {x['outcome_state']: x for x in kk if x['condition_state'] == combos[0]}
    rows.append(['Average day', '', q['trend_any']['n_total']] + [pct(q[o]['base']) for o in COLS6])
    L += table(['Asia', 'London', 'n', 'NY trend (either)', 'NY trend up', 'NY trend down', 'NY consolidation',
                'NY two-way', 'NY mixed'], rows)
    a('Trend up and down merged so that more combinations reach n = 40; the 5-state version is in `results.json` → '
      '`combined` (grid "5state").')
    a('')

    # ------------------------------------------------------------------ definitions / method
    df_ = res['definitions']
    a('## Definitions and method')
    a('')
    a(f'- **Data**: {d["source"]}. Trading days {d["first_day"]} → {d["last_day"]}; partial final session '
      f'{d["dropped_partial_last_day"]} dropped. {d["n_mismatch_days"]} days fall in the US/UK clock-change weeks.')
    a('- **Sessions** are cut from each trading day\'s own 1m bars by London clock time. In clock-change weeks Asia '
      'is 9 hours (22:00–07:00) and NY 8 hours (13:00–21:00), which nudges RR by roughly ±6% on those days; US data '
      'at 08:30 New York then lands at 12:30 London, inside the London session.')
    a(f'- **Usable sessions**: at least 85% of the expected 1m bars. This removes {d["n_ny_short_days"]} US-holiday '
      'early-close New York sessions (they would read as "consolidation" only because they are cut short); the same '
      'days are removed from NY in the core-hours variant. The RR baseline uses the previous 20 usable sessions, so '
      'the first 20 days of the data have no state.')
    a('- **Pairs**: same-day pairs use the same trading day; "next" pairs pair NY with the following trading day '
      '(Friday → Monday, and across holidays). Year, half and weekday are those of the first session\'s day.')
    a('- **Statistics**: 95% Wilson intervals; chi-square test of independence with p-values from 10,000 label '
      'permutations and from circular time shifts (≥ 30 days); cell z = adjusted residual; q = Benjamini–Hochberg; '
      'consistency rule and its chance calibration as described in section 9; level "geo" expectations from '
      'quantile bins of the distance between the later session\'s open and the earlier session\'s levels.')
    a('- **Consistency rule** (the lead\'s criteria, with the 1.1 / 0.9 thresholds for the halves and the core-hours '
      'variant set before looking at any conditional result): ' + df_['consistent_rule']['text'] + '. I had also '
      'planned to require an FDR q < 0.05; only one cell meets that, so q is reported alongside instead of used '
      'as a filter, and the chance calibration in section 9 measures how many consistent cells luck alone produces.')
    a('')
    a('## Files')
    a('')
    a('- `results.json`: every table, machine-readable; its `README` key documents each section and field.')
    a('- `sessions.csv`: one row per trading day with each session\'s open/high/low/close, range, ER, RR, state, '
      'bar count, time of high/low (London), plus the core-hours variant (`core_` columns). Join on `sess_ny` (the '
      'engine\'s day number) or `date`. An empty state means the session is unusable (`*_note` = short / warmup).')
    a('- `csv/*.csv`: the same tables as `results.json`, one file each.')
    a('- Scripts: `build.py` (runs everything: `python gold_sessions/build.py` from `backtester/research`), '
      '`sessions_data.py` (session table), `analysis.py` (all statistics), `stats_utils.py` (Wilson, chi-square, '
      'permutation / shift tests, BH), `report.py` (this file), `verify.py` (independent checks: OHLC recomputed from '
      'the raw CSVs, RR, states, every cell re-counted; all pass).')
    return L

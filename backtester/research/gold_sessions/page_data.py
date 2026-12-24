"""
Compact extract of results.json for the interactive session page (page_template.html).

  python gold_sessions/page_data.py   -> gold_sessions/page_data.json
  python gold_sessions/build_page.py  -> gold_sessions/gold_sessions.html
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def rnd(x, k=4):
    return None if x is None else round(float(x), k)


def main():
    r = json.loads((HERE / 'results.json').read_text(encoding='utf-8'))
    cond = []
    for c in r['conditional']:
        row = {'v': c['variant'], 'pair': c['pair'], 'a': c['condition_state'], 'b': c['outcome_state'],
               'nc': c['n_condition'], 'n': c['n'], 'p': rnd(c['p']), 'lo': rnd(c['lo']), 'hi': rnd(c['hi']),
               'base': rnd(c['base']), 'lift': rnd(c['lift'], 3), 'q': rnd(c.get('q_bh')),
               'ok': bool(c.get('consistent'))}
        for h in ('half1', 'half2'):
            row[h] = {'nc': c.get(f'{h}_n_condition'), 'p': rnd(c.get(f'{h}_p')), 'base': rnd(c.get(f'{h}_base')),
                      'lift': rnd(c.get(f'{h}_lift'), 3)}
        if c['variant'] == 'default':
            row['core'] = {'p': rnd(c.get('core_p')), 'base': rnd(c.get('core_base')), 'lift': rnd(c.get('core_lift'), 3)}
        cond.append(row)

    levels = [{'v': x['variant'], 'pair': x['pair'], 'a': x['condition_state'], 'm': x['measure'],
               'n': x['n_den'], 'p': rnd(x['p']), 'lo': rnd(x['lo']), 'hi': rnd(x['hi']),
               'base': rnd(x['base']), 'geo': rnd(x.get('geo_expected'))}
              for x in r['levels']
              if x['measure'] in ('above_high', 'below_low', 'both', 'neither', 'close_above_close')]
    direction = [{'v': x['variant'], 'pair': x['pair'], 'period': x['period'], 'dir': x['a_dir'],
                  'n': x['n_den'], 'p': rnd(x['p']), 'lo': rnd(x['lo']), 'hi': rnd(x['hi']), 'base': rnd(x['base'])}
                 for x in r['direction'] if x['measure'] == 'continuation_if_both_trend' and x['subgroup'] == '']
    rcorr = [{'v': x['variant'], 'pair': x['pair'], 'period': x['period'], 'r': rnd(x['pearson_log_rr'], 3),
              'lo': rnd(x['lo'], 3), 'hi': rnd(x['hi'], 3), 'n': x['n']} for x in r['range_corr']]
    rterc = [{'v': x['variant'], 'pair': x['pair'], 't': x['a_tercile'], 'n': x['n_den'], 'p': rnd(x['p']),
              'lo': rnd(x['lo']), 'hi': rnd(x['hi']), 'base': rnd(x['base']),
              'h1': rnd(x.get('half1_p')), 'h2': rnd(x.get('half2_p'))}
             for x in r['range_tercile'] if x['measure'] == 'b_rr_ge_1']
    freq = [{'v': x['variant'], 's': x['session'], 'state': x['state'], 'p': rnd(x['p']), 'n': x['n'],
             'ns': x['n_sessions']}
            for x in r['state_freq'] if x['group_by'] == 'all']
    chi = [{'v': x['variant'], 'pair': x['pair'], 'p': rnd(x['p_perm']), 'V': rnd(x['cramers_v'], 3), 'n': x['n']}
           for x in r['chi2'] if x['grid'] == '5x5' and x['period'] == 'all']
    out = {
        'meta': {'first': r['data']['first_day'], 'last': r['data']['last_day'], 'days': r['data']['n_trading_days'],
                 'variants': {k: v['label'] for k, v in r['definitions']['variants'].items()},
                 'states': r['definitions']['states'], 'calibration': r['calibration']},
        'pairs': r['pairs'], 'cond': cond, 'levels': levels, 'direction': direction,
        'rcorr': rcorr, 'rterc': rterc, 'freq': freq, 'chi': chi,
    }
    path = HERE / 'page_data.json'
    path.write_text(json.dumps(out, separators=(',', ':')), encoding='utf-8')
    print(f'{path} ({path.stat().st_size / 1e3:.0f} KB)')


if __name__ == '__main__':
    main()

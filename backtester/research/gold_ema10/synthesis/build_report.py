"""
Assemble the interactive report: inline dashboard_data.json into report_template.html.

  python synthesis/dashboard_data.py && python synthesis/build_report.py
  -> report/gold_ema10_report.html
"""
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / 'report' / 'gold_ema10_report.html'


def main():
    html = (HERE / 'report_template.html').read_text(encoding='utf-8')
    data = (HERE / 'dashboard_data.json').read_text(encoding='utf-8')
    # the JSON sits inside a <script> element; neutralise any closing-tag sequence
    data = data.replace('</', '<\\/')
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(html.replace('__TRADE_DATA__', data), encoding='utf-8')
    print(f'{OUT} ({OUT.stat().st_size / 1e6:.1f} MB)')


if __name__ == '__main__':
    main()

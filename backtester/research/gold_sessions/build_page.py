"""
Assemble the interactive session page: inline page_data.json into page_template.html.

  python gold_sessions/page_data.py && python gold_sessions/build_page.py
  -> gold_sessions/gold_sessions.html
"""
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main():
    html = (HERE / 'page_template.html').read_text(encoding='utf-8')
    data = (HERE / 'page_data.json').read_text(encoding='utf-8').replace('</', '<\\/')
    out = HERE / 'gold_sessions.html'
    out.write_text(html.replace('__PAGE_DATA__', data), encoding='utf-8')
    print(f'{out} ({out.stat().st_size / 1e3:.0f} KB)')


if __name__ == '__main__':
    main()

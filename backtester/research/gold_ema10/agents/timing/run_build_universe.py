"""Run the shared build_universe.py unchanged (same argv) and print this process's peak memory.

  python agents/timing/run_build_universe.py --tf 1 --ema 10
"""
import runpy
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(ROOT), str(HERE)]
from _memutil import mem  # noqa: E402

sys.argv = [str(ROOT / 'build_universe.py')] + sys.argv[1:]
runpy.run_path(str(ROOT / 'build_universe.py'), run_name='__main__')
print('memory:', mem(), flush=True)

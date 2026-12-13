"""Run tests/qa.html headless and print failures. usage: python tools/run_qa.py [base_url]"""
import sys
from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080'
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'{BASE}/tests/qa.html')
    pg.wait_for_function("document.title.startsWith('QA ')", timeout=120000)
    print(pg.title())
    for t in pg.eval_on_selector_all('.ng', 'els => els.map(e => e.textContent)'):
        print('  FAIL', t[:300])
    if errs:
        print('pageerrors', errs)
    b.close()

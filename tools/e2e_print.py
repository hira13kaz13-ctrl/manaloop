"""Print/PDF of the all-materials book: PDF pages must equal the A4 sheet count, UI chrome hidden.
usage: python tools/e2e_print.py   (server on :8080).  Writes C:/Cursor/_shots/book.pdf"""
import json, os, re
from playwright.sync_api import sync_playwright

OUT = r'C:\Cursor\_shots'
os.makedirs(OUT, exist_ok=True)
errors = []
SETUP = open(os.path.join(os.path.dirname(__file__), 'e2e_stress.py'), encoding='utf-8').read().split('SETUP = r"""')[1].split('"""')[0]

with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_context(viewport={'width': 1000, 'height': 1000}).new_page()
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.goto('http://localhost:8080/index.html')
    pg.wait_for_timeout(500)
    pg.click('#btnDemo')
    pg.wait_for_timeout(800)
    cid = pg.evaluate("location.hash.split('/')[2]")
    pg.evaluate(SETUP)
    pg.evaluate("h => { location.hash = h }", f'/c/{cid}/all')
    pg.wait_for_timeout(2500)
    sheets = pg.evaluate("document.querySelectorAll('.sheet').length")
    tall = pg.evaluate("document.querySelectorAll('.sheet.tall').length")
    path = os.path.join(OUT, 'book.pdf')
    pg.pdf(path=path, prefer_css_page_size=True, print_background=True)
    data = open(path, 'rb').read()
    pages = len(re.findall(rb'/Type\s*/Page[^s]', data))
    print('sheets', sheets, 'tall', tall, 'pdf pages', pages, 'bytes', len(data))
    print('PRINT', 'PASS' if pages == sheets and not tall else 'FAIL')
    b.close()
print('ERRORS:', json.dumps(errors, ensure_ascii=False))

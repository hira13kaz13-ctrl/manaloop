"""Screenshots to check the flat (no-gradient) design: home, course, new-course, reader.
usage: python tools/shot_flat.py (server on :8080) -> C:/Cursor/_shots/flat_*.png"""
import os
from playwright.sync_api import sync_playwright
OUT = r'C:\Cursor\_shots'
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_context(viewport={'width': 700, 'height': 900}).new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://localhost:8080/index.html'); pg.wait_for_timeout(500)
    pg.click('#btnDemo'); pg.wait_for_timeout(800)
    cid = pg.evaluate("location.hash.split('/')[2]")
    pg.evaluate("() => { const c = [...App.courses.values()][0]; c.cours[0].progress.weak = c.cours[0].progress.weak || {}; return saveCourse(c); }")
    for name, h in (('home', '/'), ('course', f'/c/{cid}'), ('new', '/new'), ('in1', f'/c/{cid}/k/0/in1')):
        pg.evaluate("h => { location.hash = h }", h); pg.wait_for_timeout(1500)
        pg.screenshot(path=os.path.join(OUT, f'flat_{name}.png'))
    # no gradients anywhere in computed styles on the visited screens
    print('errors', errs)
    b.close()

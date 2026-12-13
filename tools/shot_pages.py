"""Screenshots of the reader (Input①) and test paper in A4 (width 1000) and phone paper (width 390).
usage: python tools/shot_pages.py   (server on :8080)  -> C:/Cursor/_shots/pg_*.png"""
import os
from playwright.sync_api import sync_playwright
OUT = r'C:\Cursor\_shots'
SETUP = open(os.path.join(os.path.dirname(__file__), 'e2e_stress.py'), encoding='utf-8').read().split('SETUP = r"""')[1].split('"""')[0]
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    for tag, vw, vh in (('a4', 1000, 1300), ('ph', 390, 800)):
        pg = b.new_context(viewport={'width': vw, 'height': vh}).new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto('http://localhost:8080/index.html'); pg.wait_for_timeout(500)
        pg.click('#btnDemo'); pg.wait_for_timeout(800)
        cid = pg.evaluate("location.hash.split('/')[2]")
        pg.evaluate(SETUP)
        pg.evaluate("() => { const c = [...App.courses.values()][0]; c.cours.forEach(k => { k.progress.step = 4; }); const q = c.cours[0].in1.test; q.push({ id: 'zz1', type: 'cloze', q: '幻覚や妄想のように本来ないものが加わる症状を{{陽性症状}}という。', blanks: [['陽性症状']], bank: ['陰性症状', '陽性症状', '解体症状', '認知機能障害'], point: q[0].point, explanation: '陽性症状の定義' }); return saveCourse(c); }")
        for name, h in (('in1', f'/c/{cid}/k/0/in1'), ('mini', f'/c/{cid}/k/0/mini')):
            pg.evaluate("h => { location.hash = h }", h); pg.wait_for_timeout(2200)
            pg.screenshot(path=os.path.join(OUT, f'pg_{tag}_{name}.png'))
            if name == 'mini':
                print(tag, 'cols', pg.evaluate("getComputedStyle(document.querySelector('#tpaper')).columnCount"), 'paper w', pg.evaluate("document.querySelector('#tpaper').getBoundingClientRect().width"), 'selects', pg.locator('select.blank').count())
        print(tag, 'errors', errs)
    b.close()

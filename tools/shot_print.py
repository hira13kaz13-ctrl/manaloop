"""Screenshot a route in print media. usage: python tools/shot_print.py k/0/mini [grade]   -> C:/Cursor/_shots/pp_*.png"""
import os, sys
from playwright.sync_api import sync_playwright
OUT = r'C:\Cursor\_shots'
SETUP = open(os.path.join(os.path.dirname(__file__), 'e2e_stress.py'), encoding='utf-8').read().split('SETUP = r"""')[1].split('"""')[0]
route = sys.argv[1] if len(sys.argv) > 1 else 'k/0/mini'
grade = len(sys.argv) > 2
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_context(viewport={'width': 1000, 'height': 1000}).new_page()
    pg.goto('http://localhost:8080/index.html'); pg.wait_for_timeout(500)
    pg.click('#btnDemo'); pg.wait_for_timeout(800)
    cid = pg.evaluate("location.hash.split('/')[2]")
    pg.evaluate(SETUP)
    pg.evaluate("() => { const c = [...App.courses.values()][0]; c.cours.forEach(k => { k.progress.step = 4; }); return saveCourse(c); }")
    pg.evaluate("h => { location.hash = h }", f'/c/{cid}/{route}'); pg.wait_for_timeout(2000)
    if grade:
        pg.click('#btnSubmit'); pg.wait_for_timeout(1500)
    pg.emulate_media(media='print'); pg.wait_for_timeout(400)
    name = 'pp_' + route.replace('/', '_') + ('_res' if grade else '') + '.png'
    pg.screenshot(path=os.path.join(OUT, name), full_page=True)
    path = os.path.join(OUT, name.replace('.png', '.pdf'))
    pg.pdf(path=path, prefer_css_page_size=True, print_background=True)
    print(name, pg.evaluate("[document.documentElement.scrollHeight, document.querySelector('#tpaper')?.getBoundingClientRect().width]"))
    b.close()

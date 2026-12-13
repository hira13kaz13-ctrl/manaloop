"""Smoke / visual check of ManaLoop using the installed Edge via Playwright.
usage: python tools/e2e.py   (needs `python -m http.server 8080` running in the app folder)
Screenshots go to C:/Cursor/_shots
"""
import json, os
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8080/'
OUT = r'C:\Cursor\_shots'
os.makedirs(OUT, exist_ok=True)
errors = []


def shot(page, name, full=False):
    page.screenshot(path=os.path.join(OUT, name + '.png'), full_page=full)


def goto(page, hash_):
    page.evaluate("h => { location.hash = h }", hash_)
    page.wait_for_timeout(700)


def main():
    with sync_playwright() as p:
        b = p.chromium.launch(channel='msedge', headless=True)
        ctx = b.new_context(viewport={'width': 430, 'height': 900}, device_scale_factor=1)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e) + ' ' + str(getattr(e, 'stack', ''))[:400]))
        page.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' else None)
        page.goto(BASE + 'index.html')
        page.wait_for_timeout(600)
        page.click('#btnDemo')
        page.wait_for_timeout(900)
        cid = page.evaluate("location.hash.split('/')[2]")
        print('course id', cid)
        shot(page, '02_course', True)

        goto(page, '/')
        shot(page, '03_home', True)

        # reader
        goto(page, f'/c/{cid}/k/0/in1')
        page.wait_for_timeout(900)
        info = page.evaluate("""() => ({
          sheets: document.querySelectorAll('.paper.sheet').length,
          tall: document.querySelectorAll('.paper.sheet.tall').length,
          pill: document.querySelector('#ppPos')?.textContent,
          sec: document.querySelector('#ppSec')?.textContent,
          blk: document.querySelectorAll('.blk').length,
        })""")
        print('reader', info)
        shot(page, '04_reader_top')
        # next page
        page.click('[data-nav=next]')
        page.wait_for_timeout(1500)
        print('after next', page.evaluate("document.querySelector('#ppPos')?.textContent"))
        shot(page, '05_reader_p2')
        # TOC
        page.click('[data-nav=toc]')
        page.wait_for_timeout(400)
        shot(page, '06_toc')
        items = page.evaluate("[...document.querySelectorAll('.toc-item')].map(e=>e.innerText.replace(/\\n/g,' '))")
        print('toc', items)
        if len(items) > 2:
            page.locator('.toc-item').nth(2).click()
            page.wait_for_timeout(1500)
        print('after toc click', page.evaluate("document.querySelector('#ppPos')?.textContent"))
        pos_before = page.evaluate("JSON.stringify(App && App.courses && [...App.courses.values()][0].progress?.pos || null)") if False else None

        # resume: leave and come back
        page.wait_for_timeout(1500)
        print('saved pos', page.evaluate("new Promise(r=>{const q=indexedDB.open('manaloop');q.onsuccess=()=>r('db')})").__class__.__name__ if False else '')
        goto(page, '/')
        goto(page, f'/c/{cid}/k/0/in1')
        page.wait_for_timeout(1000)
        print('resumed at', page.evaluate("document.querySelector('#ppPos')?.textContent"))
        shot(page, '07_resumed')

        # A4 mode (tablet width)
        page.set_viewport_size({'width': 1000, 'height': 900})
        page.wait_for_timeout(1200)
        print('a4', page.evaluate("""() => ({
          sheets: document.querySelectorAll('.paper.sheet').length,
          tall: document.querySelectorAll('.paper.sheet.tall').length,
          pill: document.querySelector('#ppPos')?.textContent,
          sec: document.querySelector('#ppSec')?.textContent,
          h: [...document.querySelectorAll('.paper.sheet')].map(e=>Math.round(e.getBoundingClientRect().height)),
          foot: [...document.querySelectorAll('.sheet-foot')].map(e=>e.innerText.replace(/\\n/g,' ')),
        })"""))
        shot(page, '08_reader_a4')
        page.evaluate("document.querySelector('#view').scrollTo(0, 1200)")
        page.wait_for_timeout(500)
        shot(page, '08b_reader_a4_p2')
        print('pill after scroll', page.evaluate("document.querySelector('#ppPos')?.textContent"))
        page.set_viewport_size({'width': 430, 'height': 900})
        page.wait_for_timeout(800)

        # tests
        goto(page, f'/c/{cid}/k/0/mini')
        page.wait_for_timeout(900)
        shot(page, '09_mini', True)
        goto(page, f'/c/{cid}/drill')
        page.wait_for_timeout(900)
        shot(page, '10_drill')
        goto(page, '/settings')
        page.wait_for_timeout(900)
        shot(page, '11_settings', True)
        goto(page, '/diag')
        page.wait_for_timeout(700)
        shot(page, '12_diag', True)
        b.close()


main()
print('ERRORS:', json.dumps(errors, ensure_ascii=False, indent=1))

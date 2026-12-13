"""2-column A4 reader, figures and the integrated 'all materials' book (demo course)."""
import json, os
from playwright.sync_api import sync_playwright

OUT = r'C:\Cursor\_shots'
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_context(viewport={'width': 1000, 'height': 1000}).new_page()
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8080/index.html')
    pg.wait_for_timeout(500)
    pg.click('#btnDemo')
    pg.wait_for_timeout(800)
    cid = pg.evaluate("location.hash.split('/')[2]")
    go = lambda h: (pg.evaluate("h => { location.hash = h }", h), pg.wait_for_timeout(1200))

    go(f'/c/{cid}')
    pg.screenshot(path=os.path.join(OUT, '50_course_bookcard.png'))
    print('book card:', pg.locator('.book-card').count())

    go(f'/c/{cid}/k/0/in1')
    info = pg.evaluate("""() => ({sheets: document.querySelectorAll('.sheet').length, tall: document.querySelectorAll('.sheet.tall').length,
      cols: document.querySelectorAll('.sheet .col').length, figs: document.querySelectorAll('.fig').length,
      font: getComputedStyle(document.querySelector('.sheet .md p')).fontSize})""")
    print('in1', info)
    pg.screenshot(path=os.path.join(OUT, '51_in1_2col.png'))

    go(f'/c/{cid}/all')
    info = pg.evaluate("""() => ({sheets: document.querySelectorAll('.sheet').length, tall: document.querySelectorAll('.sheet.tall').length,
      figs: document.querySelectorAll('.fig').length, pos: document.querySelector('#ppPos')?.textContent,
      foot: [...document.querySelectorAll('.sheet-foot')].map(e => e.innerText.replace(/\\n/g, ' '))})""")
    print('book', info)
    pg.screenshot(path=os.path.join(OUT, '52_book_p1.png'))
    pg.evaluate("document.querySelector('.sheet:nth-of-type(2)')?.scrollIntoView()")
    pg.wait_for_timeout(500)
    pg.screenshot(path=os.path.join(OUT, '53_book_p2.png'))
    pg.click('[data-nav=toc]')
    pg.wait_for_timeout(400)
    print('toc items:', pg.locator('.toc-item').count())
    pg.screenshot(path=os.path.join(OUT, '54_book_toc.png'))
    pg.keyboard.press('Escape')
    pg.evaluate("document.querySelector('#modal').hidden = true")

    # phone width (flow)
    pg.set_viewport_size({'width': 430, 'height': 900})
    pg.wait_for_timeout(1200)
    pg.screenshot(path=os.path.join(OUT, '55_book_phone.png'))
    print('phone figs', pg.locator('.fig').count(), 'sheets', pg.locator('.sheet').count())

    # position resume in book
    pg.set_viewport_size({'width': 1000, 'height': 1000})
    pg.wait_for_timeout(1200)
    pg.evaluate("document.querySelector('#reader').scrollTop = 900")
    pg.wait_for_timeout(1500)
    go('/')
    go(f'/c/{cid}/all')
    print('resumed scrollTop', pg.evaluate("document.querySelector('#reader').scrollTop"))
    b.close()
print('ERRORS:', json.dumps(errors, ensure_ascii=False, indent=1))

"""Print/PDF of Input①/Input②/復習 readers and test papers (答案/解説): PDF must have pages, UI chrome hidden, no clipped content.
usage: python tools/e2e_print2.py   (server on :8080).  Writes C:/Cursor/_shots/print_*.pdf / *.png"""
import json, os, re
from playwright.sync_api import sync_playwright

OUT = r'C:\Cursor\_shots'
os.makedirs(OUT, exist_ok=True)
errors = []
fails = []
SETUP = open(os.path.join(os.path.dirname(__file__), 'e2e_stress.py'), encoding='utf-8').read().split('SETUP = r"""')[1].split('"""')[0]


def pdf_pages(pg, name):
    path = os.path.join(OUT, f'print_{name}.pdf')
    pg.pdf(path=path, prefer_css_page_size=True, print_background=True)
    data = open(path, 'rb').read()
    return len(re.findall(rb'/Type\s*/Page[^s]', data))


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
    # 画面の鍵（クールの進行）を外して、どの画面も開けるようにする
    pg.evaluate("() => { const c = [...App.courses.values()][0]; c.cours.forEach(k => { k.progress.step = 4; }); return saveCourse(c); }")
    # readers with sheets: pages == sheets
    for name, h in [('in1', f'/c/{cid}/k/0/in1'), ('in2', f'/c/{cid}/k/0/in2'), ('review', f'/c/{cid}/k/0/review')]:
        pg.evaluate("h => { location.hash = h }", h)
        pg.wait_for_timeout(2200)
        sheets = pg.evaluate("document.querySelectorAll('.sheet').length")
        tall = pg.evaluate("document.querySelectorAll('.sheet.tall').length")
        n = pdf_pages(pg, name)
        ok = sheets > 0 and n == sheets and not tall
        print(name, 'sheets', sheets, 'tall', tall, 'pdf pages', n, 'PASS' if ok else 'FAIL', pg.evaluate('location.hash'))
        if not ok:
            fails.append(name)
    # test papers (答案 → 解説): 印刷ボタンがあり、操作ボタン類は出ず、余白つきA4で複数ページに収まる
    pg.evaluate("() => { window.__printed = 0; window.print = () => { window.__printed++; }; }")
    for name, h in [('mini', f'/c/{cid}/k/0/mini'), ('final', f'/c/{cid}/final')]:
        pg.evaluate("h => { location.hash = h }", h)
        pg.wait_for_timeout(2000)
        pg.evaluate("() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; }")
        for phase in ('ans', 'res'):
            if phase == 'res':
                pg.click('#btnSubmit')
                pg.wait_for_timeout(500)
                pg.click('#modal:not([hidden]) .btn.primary')
                pg.wait_for_timeout(1200)
            pg.evaluate("window.__printed = 0")
            pg.click('#tbActions button[aria-label*="印刷"]')
            pg.wait_for_timeout(900)
            printed = pg.evaluate("window.__printed")
            vis = pg.evaluate("""() => { const r = document.querySelector('#tpaper').getBoundingClientRect(); return [r.width, r.height]; }""")
            path = os.path.join(OUT, f'print_{name}_{phase}.pdf')
            pg.pdf(path=path, prefer_css_page_size=True, print_background=True)
            import fitz
            doc = fitz.open(path)
            w, h_ = doc[0].rect.width, doc[0].rect.height
            for i in range(min(len(doc), 3)):
                doc[i].get_pixmap(dpi=60).save(os.path.join(OUT, f'print_{name}_{phase}_{i + 1}.png'))
            text = ''.join(pg_.get_text() for pg_ in doc)
            hidden_ok = 'もう一度解く' not in text and '間違えた問題だけ表示' not in text
            a4 = abs(w - 595) < 3 and abs(h_ - 842) < 3
            ok = printed == 1 and len(doc) >= 1 and hidden_ok and a4
            print(name, phase, 'print called', printed, 'pages', len(doc), 'A4', a4, 'buttons hidden', hidden_ok, 'PASS' if ok else 'FAIL')
            if not ok:
                fails.append(f'{name}-{phase}')
            doc.close()
            if phase == 'res':
                pg.evaluate("h => { location.hash = h }", '/')
    b.close()
print('PRINT2', 'PASS' if not fails else 'FAIL ' + ','.join(fails))
print('ERRORS:', json.dumps(errors, ensure_ascii=False))

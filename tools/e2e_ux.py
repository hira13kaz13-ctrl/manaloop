"""UX checks: draft autosave/restore on the new-course form, compact top overlay while generating,
flush of pending saves on pagehide.  usage: python tools/e2e_ux.py  (server on :8080)"""
import json, os
from playwright.sync_api import sync_playwright

OUT = r'C:\Cursor\_shots'
os.makedirs(OUT, exist_ok=True)
errors = []
ok_all = True

def check(name, cond, extra=''):
    global ok_all
    ok_all &= bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name, extra)

with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    ctx = b.new_context(viewport={'width': 820, 'height': 1000})
    pg = ctx.new_page()
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8080/index.html')
    pg.wait_for_timeout(500)

    # 1) draft autosave
    pg.evaluate("location.hash = '/new'")
    pg.wait_for_timeout(500)
    pg.fill('#nText', '不随意運動について学びたい')
    pg.fill('#nGoal', '来月の試験')
    pg.click('[data-int="hard"]')
    pg.wait_for_timeout(700)
    pg.reload()
    pg.wait_for_timeout(800)
    pg.evaluate("location.hash = '/new'")
    pg.wait_for_timeout(500)
    check('下書き: 文章が復元される', pg.input_value('#nText') == '不随意運動について学びたい')
    check('下書き: 目標が復元される', pg.input_value('#nGoal') == '来月の試験')
    check('下書き: 強度が復元される', pg.evaluate("document.querySelector('.int.sel')?.dataset.int") == 'hard')

    # 2) compact overlay at the top
    pg.evaluate("(() => { window.__g = runGen('第1クールの学習テキストを作成中…', s => new Promise(r => setTimeout(r, 4000))); return 1; })()")
    pg.wait_for_timeout(1500)
    box = pg.evaluate("(() => { const r = document.querySelector('.ov-card').getBoundingClientRect(); return { top: r.top, h: r.height, w: r.width }; })()")
    check('待機案内: 画面の上に寄っている', box['top'] < 40, str(box))
    check('待機案内: 小さい（高さ80px以下）', box['h'] <= 80, str(box))
    bg = pg.evaluate("getComputedStyle(document.querySelector('#overlay')).backgroundColor")
    check('待機案内: 背景を暗くしない', bg in ('rgba(0, 0, 0, 0)', 'transparent'), bg)
    pg.screenshot(path=os.path.join(OUT, '80_overlay_compact.png'))
    pg.wait_for_timeout(3500)
    check('待機案内: 終わると消える', pg.evaluate("document.querySelector('#overlay').hidden"))

    # 3) pending save flush
    pg.click('#btnDemo') if pg.query_selector('#btnDemo') else None
    pg.evaluate("location.hash = '/'")
    pg.wait_for_timeout(600)
    if not pg.query_selector('.ccard'):
        pg.evaluate("addDemo()")
        pg.wait_for_timeout(800)
    r = pg.evaluate("""async () => {
      const c = [...App.courses.values()][0];
      c.__mark = Date.now();
      saveSoon(c);
      const before = _pendingSaves.size;
      window.dispatchEvent(new Event('pagehide'));
      await new Promise(r => setTimeout(r, 200));
      const rec = await DB.get('courses', c.id);
      return { before, after: _pendingSaves.size, saved: rec && rec.__mark === c.__mark };
    }""")
    check('自動保存: pagehideで待たずに即保存', r['before'] == 1 and r['after'] == 0 and r['saved'], str(r))
    b.close()
print('ERRORS:', json.dumps(errors, ensure_ascii=False))
print('ALL OK' if ok_all and not errors else 'SOME FAILED')

"""Backup reminder, calendar manual events, accuracy chart.   usage: python tools/e2e_extras.py   (server on :8080)"""
import json, os
from playwright.sync_api import sync_playwright

OUT = r'C:\Cursor\_shots'
os.makedirs(OUT, exist_ok=True)
errors = []
ok = True


def check(name, cond, detail=''):
    global ok
    ok = ok and bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + (f'  {detail}' if detail and not cond else ''))


with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_context(viewport={'width': 430, 'height': 900}).new_page()
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8080/index.html')
    pg.wait_for_timeout(500)
    pg.click('#btnDemo')
    pg.wait_for_timeout(900)
    cid = pg.evaluate("location.hash.split('/')[2]")

    # --- backup reminder: fresh course -> none; old backup -> banner; "あとで" hides it
    pg.evaluate("h => { location.hash = h }", '/')
    pg.wait_for_timeout(500)
    check('backup banner hidden for a new course', pg.locator('.backup-box').count() == 0)
    pg.evaluate("() => { UIPrefs.lastBackup = Date.now() - 20 * 864e5; saveUI(); route(); }")
    pg.wait_for_timeout(500)
    check('backup banner shown after 20 days', pg.locator('.backup-box').count() == 1)
    pg.screenshot(path=os.path.join(OUT, '90_home_backup.png'), full_page=True)
    pg.click('[data-bk-later]')
    pg.wait_for_timeout(200)
    check('"あとで" hides the banner', pg.locator('.backup-box').count() == 0)
    pg.evaluate("() => { route(); }")
    pg.wait_for_timeout(400)
    check('snooze persists for the next view', pg.locator('.backup-box').count() == 0)

    # --- calendar: add a manual event
    pg.click('[data-evadd]')
    pg.wait_for_timeout(300)
    pg.fill('#evText', '統計の模試')
    pg.click('#modal [data-i="1"]')
    pg.wait_for_timeout(400)
    check('manual event appears in the day panel', pg.locator('.ev-item').count() == 1 and '統計の模試' in pg.inner_text('.ev-item'))
    check('manual event marks the calendar cell', pg.locator('.cal-cell.sel .dots i.ev').count() == 1)
    check('manual event stored', pg.evaluate("UIPrefs.events.length") == 1)
    pg.screenshot(path=os.path.join(OUT, '91_calendar_event.png'), full_page=True)
    pg.click('[data-evdel]')
    pg.wait_for_timeout(300)
    check('manual event can be deleted', pg.locator('.ev-item').count() == 0)

    # --- accuracy chart on the course page
    pg.evaluate("h => { location.hash = h }", f'/c/{cid}')
    pg.wait_for_timeout(600)
    check('no chart with fewer than 2 attempts', pg.locator('.score-card').count() == 0)
    pg.evaluate("""() => { const c = [...App.courses.values()][0]; const now = Date.now();
      c.scoreLog = [['mini', 6, 8, 9], ['main', 9, 16, 7], ['rtest', 11, 16, 5], ['main', 15, 22, 3], ['final', 22, 25, 1], ['drill', 7, 8, 0]]
        .map(([kind, ok, n, d], i) => ({ key: 'a' + i, at: now - d * 864e5, kind, k: 0, correct: ok, total: n })); route(); }""")
    pg.wait_for_timeout(600)
    check('accuracy chart is shown', pg.locator('.score-card svg circle').count() >= 6, str(pg.locator('.score-card svg circle').count()))
    pg.screenshot(path=os.path.join(OUT, '92_score_chart.png'), full_page=True)

    # --- scoreLog is written when a test is graded (applyResults)
    n0 = pg.evaluate("[...App.courses.values()][0].scoreLog.length")
    pg.evaluate("() => { const c = [...App.courses.values()][0]; const k = c.cours[0]; const qs = k.in1.test.slice(0, 4); applyResults(c, 'mini', 0, qs, [true, true, false, true], 'att-x'); applyResults(c, 'mini', 0, qs, [true, true, true, true], 'att-x'); }")
    n1 = pg.evaluate("[...App.courses.values()][0].scoreLog.length")
    last = pg.evaluate("(() => { const l = [...App.courses.values()][0].scoreLog; return l[l.length - 1].correct; })()")
    check('graded attempts are logged once (regrade overwrites)', n1 == n0 + 1 and last == 4, f'{n0}->{n1} last={last}')

    b.close()
print('ERRORS:', json.dumps(errors, ensure_ascii=False))
print('EXTRAS', 'PASS' if ok and not errors else 'FAIL')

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
    # edit: change text and date (+2 days) -> the same event moves; then delete it from the dialog
    pg.click('.ev-item .ev-text')
    pg.wait_for_timeout(300)
    check('edit dialog is prefilled', pg.input_value('#evText') == '統計の模試')
    pg.fill('#evText', '統計の本試験')
    pg.fill('#evDate', pg.evaluate("ymd(startOfDay(Date.now()) + 2 * 864e5 + 3600e3)"))
    pg.click('#modal [data-i="2"]')
    pg.wait_for_timeout(400)
    check('edited event keeps one entry with the new text', pg.evaluate('UIPrefs.events.length') == 1 and pg.evaluate('UIPrefs.events[0].text') == '統計の本試験')
    check('edited event moved by 2 days', pg.evaluate('(UIPrefs.events[0].at - startOfDay(Date.now())) / 864e5') in (2, 1.9583333333333333, 2.0416666666666665))
    pg.click('.ev-item .ev-text')
    pg.wait_for_timeout(300)
    pg.click('#modal [data-i="1"]')
    pg.wait_for_timeout(400)
    check('event can be deleted from the edit dialog', pg.evaluate('UIPrefs.events.length') == 0 and pg.locator('.ev-item').count() == 0)
    pg.click('[data-evadd]')
    pg.wait_for_timeout(300)
    pg.fill('#evText', '削除用')
    pg.click('#modal [data-i="1"]')
    pg.wait_for_timeout(400)
    pg.click('[data-evdel]')
    pg.wait_for_timeout(300)
    check('manual event can be deleted', pg.locator('.ev-item').count() == 0)

    # --- accuracy chart on the course page
    pg.evaluate("h => { location.hash = h }", f'/c/{cid}')
    pg.wait_for_timeout(600)
    check('no chart with fewer than 2 attempts', pg.locator('.score-card').count() == 0)
    pg.evaluate("""() => { const c = [...App.courses.values()][0]; const now = Date.now();
      c.scoreLog = [['mini', 6, 8, 9], ['main', 9, 16, 7], ['rtest', 11, 16, 5], ['main', 15, 22, 3], ['final', 22, 25, 1], ['drill', 7, 8, 0]]
        .map(([kind, ok, n, d], i) => ({ key: 'a' + i, at: now - d * 864e5, kind, k: (kind === 'final' || kind === 'drill') ? null : (i % 2), correct: ok, total: n })); route(); }""")
    pg.wait_for_timeout(600)
    check('accuracy chart is shown', pg.locator('.score-card svg.fg-svg circle').count() >= 6, str(pg.locator('.score-card svg.fg-svg circle').count()))
    # filter chips: すべて / 第1 / 第2 / 総まとめ・解き直し
    n_all = pg.locator('.score-card svg.fg-svg circle').count()
    check('filter chips are shown', pg.locator('.score-chips .chip').count() >= 3, str(pg.locator('.score-chips .chip').count()))
    pg.click('.score-chips .chip[data-scsel="g"]')
    pg.wait_for_timeout(200)
    check('総まとめ・解き直し filter shows only those (2 points)', pg.locator('.score-card svg.fg-svg circle').count() == 2, str(pg.locator('.score-card svg.fg-svg circle').count()))
    check('selected chip is highlighted', pg.locator('.score-chips .chip.on').inner_text() == '総まとめ・解き直し')
    pg.click('.score-chips .chip[data-scsel="0"]')
    pg.wait_for_timeout(200)
    n0c = pg.locator('.score-card svg.fg-svg circle').count()
    check('第1 filter shows fewer points than all', 0 < n0c < n_all, f'{n0c}/{n_all}')
    pg.click('.score-chips .chip[data-scsel="all"]')
    pg.wait_for_timeout(200)
    check('すべて restores every point', pg.locator('.score-card svg.fg-svg circle').count() == n_all)
    # fold toggle must work after visiting screens repeatedly (listeners must not stack up)
    for h in ('/', f'/c/{cid}', '/', f'/c/{cid}'):
        pg.evaluate("h => { location.hash = h }", h)
        pg.wait_for_timeout(350)
    was = pg.evaluate("document.querySelector('.score-card').classList.contains('folded')")
    pg.click('.score-card [data-fold]')
    pg.wait_for_timeout(150)
    check('fold toggles once after repeated visits', pg.evaluate("document.querySelector('.score-card').classList.contains('folded')") != was)
    pg.click('.score-card [data-fold]')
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

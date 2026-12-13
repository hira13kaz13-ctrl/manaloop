"""Full flow on the demo course: mini -> in2 -> main (wrong answers) -> review calendar -> weak drill."""
import json, os
from playwright.sync_api import sync_playwright

BASE = 'http://localhost:8080/'
OUT = r'C:\Cursor\_shots'
errors = []


def shot(page, name, full=False):
    page.screenshot(path=os.path.join(OUT, name + '.png'), full_page=full)


def confirm_if_any(page, label):
    page.wait_for_timeout(400)
    btn = page.locator('#modal:not([hidden]) .btn', has_text=label)
    if btn.count():
        btn.first.click()
        page.wait_for_timeout(500)


def answer_all(page):
    n = page.locator('section.tq').count()
    for i in range(n):
        sec = page.locator('section.tq').nth(i)
        if sec.locator('.blank').count():
            for j in range(sec.locator('.blank').count()):
                sec.locator('.blank').nth(j).fill('zzz')
        else:
            sec.locator('.choice').first.click()
    return n


def main():
    with sync_playwright() as p:
        b = p.chromium.launch(channel='msedge', headless=True)
        ctx = b.new_context(viewport={'width': 430, 'height': 900})
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        page.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' else None)
        page.goto(BASE + 'index.html')
        page.wait_for_timeout(500)
        page.click('#btnDemo')
        page.wait_for_timeout(800)
        cid = page.evaluate("location.hash.split('/')[2]")
        go = lambda h: (page.evaluate("h => { location.hash = h }", h), page.wait_for_timeout(700))
        go(f'/c/{cid}/k/0/in1')
        page.click('#rbNext'); confirm_if_any(page, '進む')
        page.wait_for_timeout(600)
        print('url', page.url.split('#')[1])
        n = answer_all(page)
        print('mini questions', n)
        shot(page, '20_mini_answered')
        page.click('#btnSubmit'); confirm_if_any(page, '採点する')
        page.wait_for_timeout(600)
        shot(page, '21_mini_result')
        page.click('#rbNext'); page.wait_for_timeout(1200)
        print('url', page.url.split('#')[1])
        # in2 -> main
        page.click('#rbNext'); confirm_if_any(page, '進む')
        page.wait_for_timeout(800)
        print('url', page.url.split('#')[1])
        n = answer_all(page)
        print('main questions', n)
        page.click('#btnSubmit'); confirm_if_any(page, '採点する')
        page.wait_for_timeout(800)
        shot(page, '22_main_result')
        print('next-review:', page.locator('.next-review').first.inner_text().replace('\n', ' ') if page.locator('.next-review').count() else None)
        # adjust
        if page.locator('[data-adj]').count():
            page.locator('[data-adj="1.6"]').click(); page.wait_for_timeout(500)
            print('after adj:', page.locator('.next-review').first.inner_text().replace('\n', ' '))
        go('/')
        shot(page, '23_home_weak', True)
        print('weak box:', page.locator('.weak-box').count(), page.locator('.cal-cell.has').count(), 'cells with review')
        go(f'/c/{cid}')
        shot(page, '24_course_weak', True)
        go(f'/c/{cid}/drill')
        page.wait_for_timeout(800)
        n = page.locator('section.tq').count()
        print('drill questions', n)
        shot(page, '25_drill')
        # drill: answer all wrong again, then see result note
        if n:
            answer_all(page)
            page.click('#btnSubmit'); confirm_if_any(page, '採点する')
            page.wait_for_timeout(600)
            shot(page, '26_drill_result')
            print('drill note:', page.locator('.next-review').first.inner_text().replace('\n', ' ') if page.locator('.next-review').count() else None)
        # review reader reschedule modal
        go(f'/c/{cid}/k/0/review')
        page.wait_for_timeout(800)
        print('review url', page.url.split('#')[1], 'resched btn', page.locator('[data-resched]').count())
        b.close()


main()
print('ERRORS:', json.dumps(errors, ensure_ascii=False, indent=1))

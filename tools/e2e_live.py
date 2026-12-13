"""Check the published site: loads, Service Worker, manifest, offline reload, no 4xx/JS errors.
usage: python tools/e2e_live.py https://<user>.github.io/<repo>/
"""
import sys
from playwright.sync_api import sync_playwright

U = sys.argv[1]
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    c = b.new_context()
    pg = c.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('response', lambda r: errs.append('HTTP %d %s' % (r.status, r.url)) if r.status >= 400 else None)
    pg.goto(U)
    pg.wait_for_timeout(4000)
    print('title', pg.title())
    print('sw', pg.evaluate('navigator.serviceWorker.getRegistration().then(r=>!!(r&&r.active))'))
    print('manifest', pg.evaluate("fetch(document.querySelector('link[rel=manifest]').href).then(r=>r.json()).then(j=>j.name+' | '+j.icons.length+' icons')"))
    c.set_offline(True)
    pg.reload()
    pg.wait_for_timeout(2500)
    print('offline ok', 'ManaLoop' in pg.inner_text('body'))
    print('errors', errs)
    b.close()

"""Service worker precache + offline reload check (run with the local server up)."""
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    c = b.new_context()
    pg = c.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://localhost:8080/index.html')
    pg.wait_for_timeout(3500)
    print('sw active', pg.evaluate('navigator.serviceWorker.getRegistration().then(r=>!!(r&&r.active))'))
    print('cache', pg.evaluate('caches.keys().then(async k=>{const c=await caches.open(k[0]);return [k[0],(await c.keys()).length]})'))
    c.set_offline(True)
    pg.reload()
    pg.wait_for_timeout(2500)
    print('offline title', pg.title(), '| body.offline', pg.evaluate("document.body.classList.contains('offline')"))
    print('text', pg.inner_text('body')[:60].replace('\n', ' '))
    pg.evaluate("location.hash='/settings'")
    pg.wait_for_timeout(800)
    print('settings offline ok', 'AI' in pg.inner_text('body'))
    print('errors', errs)
    b.close()

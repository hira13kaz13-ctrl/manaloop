"""A4 layout must not change with zoom: same lines per paragraph, same page breaks, nothing clipped.
usage: python tools/e2e_zoom.py   (server on :8080)  — also checks the scroll area follows the zoom (transform)."""
import json, os, sys
from playwright.sync_api import sync_playwright

OUT = r'C:\Cursor\_shots'
os.makedirs(OUT, exist_ok=True)
errors = []

MEASURE = """
() => {
  const rows = [];
  for (const el of document.querySelectorAll('.sheet [data-a]')) {
    const sheet = [...document.querySelectorAll('.sheet')].indexOf(el.closest('.sheet'));
    const col = [...el.closest('.cols') ? el.closest('.cols').children : []].indexOf(el.closest('.col'));
    const r = document.createRange(); r.selectNodeContents(el);
    const tops = new Set([...r.getClientRects()].map(b => Math.round(b.top / (window.__s || 1))));
    rows.push(`${el.dataset.a}|p${sheet}c${col}|${el.textContent.length}`);
  }
  return rows;
}
"""
LINES = """
() => {
  const out = [];
  for (const p of document.querySelectorAll('.sheet .md p, .sheet .md li')) {
    const s = p.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(p);
    const k = s.height / Math.max(1, parseFloat(getComputedStyle(p).lineHeight) * (s.width / p.offsetWidth));   // lines at this scale
    out.push(Math.round(k * 10) / 10);
  }
  return out;
}
"""

with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    VW = int(sys.argv[1]) if len(sys.argv) > 1 else 1000     # 1000: A4 2段組 / 500: 画面幅表示（どちらも拡縮で組み直さない）
    pg = b.new_context(viewport={'width': VW, 'height': 1000}).new_page()
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8080/index.html')
    pg.wait_for_timeout(500)
    pg.click('#btnDemo')
    pg.wait_for_timeout(800)
    cid = pg.evaluate("location.hash.split('/')[2]")
    pg.evaluate("h => { location.hash = h }", f'/c/{cid}/k/0/in1')
    pg.wait_for_timeout(1800)
    results = []
    for target in ['fit', 0.5, 1.0, 1.6, 2.3, 'fit']:
        if target != 'fit':
            pg.evaluate("t => { const z = document.querySelector('#zLbl'); }", target)
            # set zoom by repeated button clicks is imprecise: call the real handler through wheel(ctrl) instead
            cur = float(pg.inner_text('#zLbl').strip('%')) / 100
            f = target / cur
            pg.evaluate("f => { const r = document.querySelector('#reader'); r.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: -Math.log(f) / 0.01, clientX: 300, clientY: 300, bubbles: true, cancelable: true })); }", f)
        else:
            pg.click('#zLbl')
        pg.wait_for_timeout(400)
        info = pg.evaluate("""() => {
          const fit = document.querySelector('.papers-fit'), pp = document.querySelector('#papers'), rd = document.querySelector('#reader');
          const sheets = [...document.querySelectorAll('.sheet')];
          const per = sheets.map(s => [...s.querySelectorAll('.col')].map(c => c.querySelectorAll('[data-a]').length).join('/'));
          // wrapped-line signature: height of every paragraph divided by scale
          const sc = pp.getBoundingClientRect().width / pp.offsetWidth;
          const heights = [...document.querySelectorAll('.paper .md p, .paper .md li, .paper .pt-text')].map(p => { const r = document.createRange(); r.selectNodeContents(p); return new Set([...r.getClientRects()].filter(b => b.width > 0).map(b => Math.round(b.top / sc / 6))).size; });
          const clipped = sheets.filter(s => !s.classList.contains('tall')).flatMap((s, i) => [...s.querySelectorAll('.col')].filter(c => c.scrollHeight > c.clientHeight + 1).map(() => i));
          return { bw: pp.offsetWidth, lbl: document.querySelector('#zLbl').textContent, scale: Math.round(sc * 1000) / 1000, sheets: sheets.length, per: per.join(' '), heights: heights.join(','),
            fitW: Math.round(fit.getBoundingClientRect().width), scrollW: rd.scrollWidth, clientW: rd.clientWidth, fitH: Math.round(fit.getBoundingClientRect().height), scrollH: rd.scrollHeight, clipped };
        }""")
        results.append(info)
        print(info['lbl'], 'scale', info['scale'], 'sheets', info['sheets'], 'fitW', info['fitW'], 'scrollW/clientW', info['scrollW'], info['clientW'], 'fitH', info['fitH'], 'scrollH', info['scrollH'], 'clipped', info['clipped'])
    base = results[0]
    ok = all(r['per'] == base['per'] and r['heights'] == base['heights'] and r['sheets'] == base['sheets'] and not r['clipped'] for r in results)
    ok2 = all(abs(r['fitW'] - r['bw'] * r['scale']) < 2 and (r['scrollW'] >= r['fitW'] - 1) for r in results)
    print('LAYOUT IDENTICAL AT EVERY ZOOM:', ok)
    print('SCROLL AREA FOLLOWS ZOOM:', ok2)
    pg.screenshot(path=os.path.join(OUT, f'70_zoom_fit_{VW}.png'))
    b.close()
print('ERRORS:', json.dumps(errors, ensure_ascii=False))


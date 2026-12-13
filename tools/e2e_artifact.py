"""Run the single-file artifact build inside a simulated Claude-artifact sandbox:
 - localStorage / indexedDB blocked
 - window.storage (artifact storage API) mocked, persisted across reloads via sessionStorage
 - window.claude.complete mocked with tests/mock-ai.js (faults can be injected)
usage: python tools/build_artifact.py && python tools/e2e_artifact.py [dist/manaloop-artifact.html]
(needs `python -m http.server 8080` in the app folder)
"""
import json, os, sys
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FILE = sys.argv[1] if len(sys.argv) > 1 else 'dist/manaloop-artifact.html'
URL = 'http://localhost:8080/' + FILE.replace('\\', '/')
OUT = r'C:\Cursor\_shots'
errors = []

SANDBOX = r"""
(() => {
  const deny = () => { throw new DOMException('The operation is insecure.', 'SecurityError'); };
  Object.defineProperty(window, 'localStorage', { get: deny, configurable: true });
  Object.defineProperty(window, 'indexedDB', { get: deny, configurable: true });
  const KEY = '__mock_artifact_storage';
  const load = () => JSON.parse(sessionStorage.getItem(KEY) || '{}');
  const save = o => sessionStorage.setItem(KEY, JSON.stringify(o));
  window.storage = {
    async get(k) { const o = load(); if (!(k in o)) throw new Error('Key not found: ' + k); return { key: k, value: o[k], shared: false }; },
    async set(k, v) { if (typeof v !== 'string') throw new Error('value must be string'); const o = load(); o[k] = v; save(o); return { key: k, value: v, shared: false }; },
    async delete(k) { const o = load(); delete o[k]; save(o); return { key: k, deleted: true }; },
    async list(prefix) { return { keys: Object.keys(load()).filter(k => !prefix || k.startsWith(prefix)) }; },
  };
})();
"""

COMPLETE = r"""
window.__claudeCalls = 0;
window.claude = {
  async complete(prompt) {
    window.__claudeCalls++;
    const body = prompt.startsWith(SYS) ? prompt.slice(SYS.length) : prompt;   // mock-ai matches on the task text, not the shared system prompt
    const r = await fetch('https://generativelanguage.googleapis.com/mock', { method: 'POST', body: JSON.stringify({ contents: [{ parts: [{ text: body }] }] }) });
    const j = await r.json();
    return j.candidates[0].content.parts[0].text;
  },
};
"""


def main():
    mock = open(os.path.join(ROOT, 'tests', 'mock-ai.js'), encoding='utf-8').read()
    with sync_playwright() as p:
        b = p.chromium.launch(channel='msedge', headless=True)
        ctx = b.new_context(viewport={'width': 430, 'height': 900})
        ctx.add_init_script(SANDBOX)
        ctx.add_init_script(mock)
        ctx.add_init_script(COMPLETE)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        page.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' else None)
        page.goto(URL)
        page.wait_for_timeout(900)
        info = page.evaluate("({art: window.ARTIFACT_MODE, boot: Boot.info, prov: Settings.provider, hasKey: hasKey()})")
        print('boot', info)

        # settings page
        page.evaluate("location.hash='/settings'")
        page.wait_for_timeout(500)
        print('settings has artifact card:', 'Claude（このアーティファクト内）' in page.inner_text('body'), '| key field hidden:', page.locator('#sKey').count() == 0)
        page.screenshot(path=os.path.join(OUT, '30_artifact_settings.png'), full_page=True)
        page.locator('#sTest').click()
        page.wait_for_timeout(1200)
        print('connection test:', page.inner_text('#sTestRes'))

        # create a course from text
        page.evaluate("location.hash='/new'")
        page.wait_for_timeout(500)
        page.fill('#nText', '心理統計の基礎。平均値、中央値、分散、標準偏差、正規分布、信頼区間を学びたい。')
        page.click('#btnCreate')
        page.wait_for_timeout(2500)
        print('after create url:', page.url.split('#')[1], '| calls:', page.evaluate('window.__claudeCalls'))
        cid = page.url.split('/')[-1] if '/c/' in page.url else None

        # open Input1 (generation), then mini test
        if cid:
            page.evaluate(f"location.hash='/c/{cid}/k/0/in1'")
            page.wait_for_timeout(4500)
            print('in1 url:', page.url.split('#')[1], '| reader paper:', page.locator('.paper').count(), '| calls:', page.evaluate('window.__claudeCalls'))
            page.screenshot(path=os.path.join(OUT, '31_artifact_reader.png'))
            page.click('#rbNext')
            page.wait_for_timeout(400)
            m = page.locator('#modal:not([hidden]) .btn', has_text='進む')
            if m.count():
                m.first.click()
            page.wait_for_timeout(5000)
            print('mini url:', page.url.split('#')[1], '| questions:', page.locator('section.tq').count(), '| calls:', page.evaluate('window.__claudeCalls'))
            page.screenshot(path=os.path.join(OUT, '32_artifact_mini.png'))

        # persistence through reload (artifact storage)
        keys = page.evaluate("Object.keys(JSON.parse(sessionStorage.getItem('__mock_artifact_storage')||'{}'))")
        print('stored keys:', [k[:40] for k in keys])
        page.reload()
        page.wait_for_timeout(900)
        print('after reload courses:', page.evaluate('App.courses.size'), '| provider:', page.evaluate('Settings.provider'))
        page.screenshot(path=os.path.join(OUT, '33_artifact_home.png'))

        # file rejection (image/pdf) in key-less mode
        page.evaluate("location.hash='/new'")
        page.wait_for_timeout(400)
        page.set_input_files('#nFile', files=[{'name': 'a.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4'}])
        page.wait_for_timeout(500)
        print('pdf toast:', page.inner_text('#toast')[:60])
        b.close()


main()
print('ERRORS:', json.dumps(errors, ensure_ascii=False, indent=1))

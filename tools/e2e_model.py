"""Gemini model auto-switch: default model returns 404 (retired) -> app lists models and switches."""
import json
from playwright.sync_api import sync_playwright

seen = []


def handler(route):
    url = route.request.url
    seen.append(url.split('/v1beta/')[-1].split('?')[0])
    if '/models?' in url or url.endswith('/models'):
        body = {'models': [
            {'name': 'models/gemini-2.5-flash', 'supportedGenerationMethods': ['generateContent']},
            {'name': 'models/gemini-3.5-flash-lite', 'supportedGenerationMethods': ['generateContent']},
            {'name': 'models/gemini-3.5-flash', 'supportedGenerationMethods': ['generateContent']},
            {'name': 'models/gemini-3.5-flash-image', 'supportedGenerationMethods': ['generateContent']},
            {'name': 'models/embedding-001', 'supportedGenerationMethods': ['embedContent']},
        ]}
        return route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
    if 'gemini-3.5-flash-lite:generateContent' in url:
        return route.fulfill(status=404, content_type='application/json', body=json.dumps({'error': {'message': 'This model is no longer available to new users'}}))
    if 'gemini-3.5-flash:generateContent' in url:
        ok = {'candidates': [{'content': {'parts': [{'text': '{"ok":true}'}]}, 'finishReason': 'STOP'}]}
        return route.fulfill(status=200, content_type='application/json', body=json.dumps(ok))
    return route.fulfill(status=500, body='{}')


with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_context(viewport={'width': 430, 'height': 900}).new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('https://generativelanguage.googleapis.com/**', handler)
    pg.goto('http://localhost:8080/index.html')
    pg.wait_for_timeout(500)
    pg.evaluate("Settings.provider='gemini'; Settings.keys.gemini='AIzaTEST'; Settings.models.gemini=''; location.hash='/settings'")
    pg.wait_for_timeout(500)
    pg.click('#sTest')
    pg.wait_for_timeout(1500)
    print('result:', pg.inner_text('#sTestRes'))
    print('saved model:', pg.evaluate('Settings.models.gemini'))
    print('requests:', seen)
    pg.screenshot(path=r'C:\Cursor\_shots\40_model_switch.png')
    print('errors', errs)
    b.close()

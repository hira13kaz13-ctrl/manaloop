"""Decode the newest CDP Page.captureScreenshot JSON in ~/.cursor/browser-logs to a PNG.
usage: python tools/cdp_png.py out.png
"""
import base64, glob, json, os, sys

files = sorted(glob.glob(os.path.expanduser('~/.cursor/browser-logs/cdp-response-Page.captureScreenshot-*.json')), key=os.path.getmtime)
d = json.load(open(files[-1], encoding='utf-8'))
d = d.get('result', d)
open(sys.argv[1], 'wb').write(base64.b64decode(d['data']))
print('ok', files[-1])

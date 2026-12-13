"""Build a single-file HTML for use as a Claude artifact (or any standalone page).

usage:
  python tools/build_artifact.py            # dist/manaloop-artifact.html (minified, with demo, no Word)
  python tools/build_artifact.py --no-demo  # drop the demo course (-15KB)
  python tools/build_artifact.py --word     # also inline mammoth (+640KB) so .docx can be read
  python tools/build_artifact.py --raw      # no minify (readable, for debugging)
"""
import argparse, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument('--no-demo', action='store_true')
ap.add_argument('--word', action='store_true')
ap.add_argument('--raw', action='store_true')
ap.add_argument('--out', default=os.path.join(ROOT, 'dist', 'manaloop-artifact.html'))
a = ap.parse_args()

rd = lambda p: open(os.path.join(ROOT, p), encoding='utf-8').read()

try:
    import rjsmin, rcssmin
    jsmin, cssmin = rjsmin.jsmin, rcssmin.cssmin
except ImportError:
    jsmin = cssmin = lambda s: s
    print('(rjsmin/rcssmin not installed: pip install rjsmin rcssmin  -> not minified)')
if a.raw:
    jsmin = cssmin = lambda s: s

files = ['js/util.js', 'js/quality.js', 'js/figure.js', 'js/ai.js', 'js/gen.js']
if (not a.no_demo):
    files.append('js/demo.js')
files += ['js/artifact.js', 'js/app.js']
# demo.js がない場合に app.js が buildDemoCourse を参照するため、スタブを足す
stub = '' if (not a.no_demo) else "function buildDemoCourse(){throw new Error('デモは含まれていません')}\n"

js = '\n'.join(jsmin(rd(f)) for f in files[:-1]) + '\n' + stub + jsmin(rd(files[-1]))
css = cssmin(rd('styles.css'))

html = rd('index.html')
body = re.search(r'<body>(.*?)<noscript>', html, re.S).group(1)
if not (not a.no_demo):
    # デモ用のボタンは消す（無いと押しても動かない）
    body = body
mammoth = ''
if a.word:
    mammoth = '<script>' + rd('js/vendor/mammoth.browser.min.js').replace('</script', '<\\/script') + '</script>\n'

out = f'''<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>ManaLoop（マナループ）</title>
<style>{css}</style></head>
<body>{body}
{mammoth}<script>{js.replace('</script', '<\\/script')}</script>
</body></html>
'''
os.makedirs(os.path.dirname(a.out), exist_ok=True)
open(a.out, 'w', encoding='utf-8', newline='\n').write(out)
n = os.path.getsize(a.out)
print(f'wrote {a.out}: {n/1024:.0f} KB, {len(out):,} chars  (demo={not a.no_demo}, word={a.word}, minify={not a.raw})')


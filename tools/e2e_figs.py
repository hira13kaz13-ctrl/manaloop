"""Figure gallery with Gemini-style specs on 不随意運動 (incl. a hand-written basal ganglia svg): checks every spec is
accepted by Figure.inspect and renders; screenshots the Input page.   usage: python tools/e2e_figs.py"""
import json, os
from playwright.sync_api import sync_playwright

OUT = r'C:\Cursor\_shots'
os.makedirs(OUT, exist_ok=True)
errors = []

BG_SVG = (
    "<svg viewBox='0 0 320 230'>"
    "<defs><marker id='a' markerWidth='8' markerHeight='8' refX='6' refY='4' orient='auto'><path d='M0,0 L8,4 L0,8 z' fill='#4f46e5'/></marker>"
    "<marker id='b' markerWidth='8' markerHeight='8' refX='6' refY='4' orient='auto'><path d='M0,0 L8,4 L0,8 z' fill='#ef4444'/></marker></defs>"
    "<rect x='110' y='8' width='100' height='30' rx='8' fill='#eef2ff' stroke='#4f46e5' stroke-width='2'/>"
    "<text x='160' y='28' font-size='12' text-anchor='middle'>大脳皮質</text>"
    "<rect x='20' y='86' width='80' height='34' rx='8' fill='#ecfdf5' stroke='#10b981' stroke-width='2'/>"
    "<text x='60' y='107' font-size='12' text-anchor='middle'>線条体</text>"
    "<rect x='220' y='86' width='80' height='34' rx='8' fill='#fff7ed' stroke='#f59e0b' stroke-width='2'/>"
    "<text x='260' y='107' font-size='12' text-anchor='middle'>視床下核</text>"
    "<rect x='110' y='140' width='100' height='34' rx='8' fill='#fef2f2' stroke='#ef4444' stroke-width='2'/>"
    "<text x='160' y='161' font-size='12' text-anchor='middle'>淡蒼球内節</text>"
    "<rect x='110' y='190' width='100' height='30' rx='8' fill='#eef2ff' stroke='#4f46e5' stroke-width='2'/>"
    "<text x='160' y='210' font-size='12' text-anchor='middle'>視床</text>"
    "<line x1='140' y1='38' x2='70' y2='84' stroke='#4f46e5' stroke-width='2' marker-end='url(#a)'/>"
    "<line x1='70' y1='120' x2='130' y2='138' stroke='#ef4444' stroke-width='2' marker-end='url(#b)'/>"
    "<line x1='250' y1='120' x2='190' y2='138' stroke='#4f46e5' stroke-width='2' marker-end='url(#a)'/>"
    "<line x1='160' y1='174' x2='160' y2='188' stroke='#ef4444' stroke-width='2' marker-end='url(#b)'/>"
    "<text x='62' y='72' font-size='10' fill='#047857'>直接路</text>"
    "<text x='252' y='72' font-size='10' fill='#b45309'>間接路</text>"
    "</svg>"
)

SPECS = [
    {'type': 'tree', 'title': '不随意運動の分類', 'root': '不随意運動',
     'children': [{'label': '振戦', 'children': ['安静時', '姿勢時', '企図時']}, {'label': '舞踏・バリズム', 'children': ['速く不規則']},
                  {'label': 'ジストニア', 'children': ['持続的な筋収縮', 'ねじれ姿勢']}, {'label': 'チック・ミオクローヌス', 'children': ['突然の素早い動き']}], 'caption': '動きの速さ・規則性・持続で見分ける。'},
    {'type': 'compare', 'title': '振戦の3分類', 'columns': [
        {'title': '安静時振戦', 'items': ['動作で軽減', '4〜6Hz', 'パーキンソン病']},
        {'title': '姿勢時振戦', 'items': ['姿勢保持で出現', '6〜12Hz', '本態性振戦']},
        {'title': '企図振戦', 'items': ['目標に近づくと増悪', '3〜5Hz', '小脳疾患']}]},
    {'type': 'svg', 'title': '大脳基底核の直接路と間接路（模式図）', 'svg': BG_SVG, 'caption': '青＝興奮、赤＝抑制。直接路は運動を促進し、間接路は抑制する。'},
    {'type': 'flow', 'title': '遅発性ジスキネジアへの対応', 'nodes': ['症状の確認（AIMS）', '原因薬剤の評価', '抗精神病薬の減量・変更', 'VMAT2阻害薬の検討', '経過観察']},
    {'type': 'matrix', 'title': '動きの量と速さ', 'x': '動きの速さ', 'y': '動きの量', 'cells': ['舞踏運動', 'バリズム', '振戦', 'ジストニア']},
    {'type': 'Flowchart', 'steps': ['a', 'b', 'c'], 'title': '別名typeでも読める'},
    {'type': 'cycle', 'title': '薬剤性パーキンソニズムの悪循環', 'nodes': ['抗精神病薬', 'ドパミン遮断', 'パーキンソニズム', '抗コリン薬追加', '認知機能低下']},
    {'type': 'timeline', 'title': '用語の歴史', 'events': [{'when': '1817', 'text': 'パーキンソン病の記載'}, {'when': '1872', 'text': 'ハンチントン病の記載'}, {'when': '1950年代', 'text': '抗精神病薬の登場と遅発性ジスキネジア'}]},
]

SETUP = r"""
(specs) => {
  const c = [...App.courses.values()][0];
  const d = c.cours[0].in1;
  const out = [];
  d.sections = specs.map((sp, i) => {
    const r = Figure.inspect(sp, { text: '' });
    out.push(`${sp.type}:${r.status}${r.why ? ' ' + r.why : ''}${r.warn && r.warn.length ? ' [' + r.warn.join(',') + ']' : ''}`);
    return { heading: `図の確認${i + 1}：${sp.title || ''}`, body: `図の下に続く本文です。**重要語**を確認します。\n\n- 箇条書き1\n- 箇条書き2`, points: [{ id: `A${i + 1}-1`, text: `**図${i + 1}**の確認` }], figure: r.fig || null };
  });
  return saveCourse(c).then(() => out);
}
"""

with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_context(viewport={'width': 1000, 'height': 1000}).new_page()
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.goto('http://localhost:8080/index.html')
    pg.wait_for_timeout(500)
    pg.click('#btnDemo')
    pg.wait_for_timeout(800)
    cid = pg.evaluate("location.hash.split('/')[2]")
    res = pg.evaluate(SETUP, SPECS)
    for r in res: print(' ', r)
    pg.evaluate("h => { location.hash = h }", f'/c/{cid}/k/0/in1')
    pg.wait_for_timeout(1800)
    print('figures rendered:', pg.evaluate("document.querySelectorAll('.fig').length"), '/', len(SPECS))
    for i in range(2):
        pg.evaluate(f"document.querySelectorAll('.sheet')[{i}].scrollIntoView()")
        pg.wait_for_timeout(300)
        pg.screenshot(path=os.path.join(OUT, f'8{i}_figs.png'))
    b.close()
print('ERRORS:', json.dumps(errors, ensure_ascii=False))

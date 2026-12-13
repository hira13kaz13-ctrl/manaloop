import sys
"""Stress the 2-column A4 pagination: many sections, a very tall table, a long list, every figure type.
Checks: no clipped column, no orphan heading at a column bottom, no figure/checkpoint box cut by a column edge,
long table/list split across columns (not one huge 'tall' page), and the all-materials book (10+ sheets).
usage: python tools/e2e_stress.py   (server on :8080)"""
import json, os
from playwright.sync_api import sync_playwright

OUT = r'C:\Cursor\_shots'
os.makedirs(OUT, exist_ok=True)
errors = []
SETUP = r"""
() => {
  const c = [...App.courses.values()][0];
  const para = n => Array.from({ length: n }, (_, i) => `これは長い本文の段落${i + 1}です。**重要語${i + 1}**は、データの要約において欠かせない概念であり、実際の分析では前提条件を確認してから使う。`).join('\n\n');
  const table = '| 行 | 値A | 値B |\n|---|---|---|\n' + Array.from({ length: 60 }, (_, i) => `| ${i + 1} | ${i * 3} | ${i * 7}`).join(' |\n') + ' |';
  const list = Array.from({ length: 36 }, (_, i) => `- 箇条書きの項目${i + 1}：少し長めの説明文を入れて折り返しも起こす（**語${i + 1}**）`).join('\n');
  const note = '> 補足: 注意書きのブロックです。\n> 2行目の注意。';
  const figs = [
    { type: 'cycle', title: 'サイクル', nodes: ['計画する', '実行する', '評価する', '改善する', '共有する'] },
    { type: 'tree', title: '分類', root: '統計', children: [{ label: '記述統計', children: ['代表値', '散布度'] }, { label: '推測統計', children: ['推定', '検定'] }, '確率'] },
    { type: 'timeline', title: '歴史', events: [{ when: '1900', text: 'カイ二乗検定の提案' }, { when: '1908', text: 't検定' }, { when: '1925', text: '分散分析' }] },
    { type: 'line', title: '推移', unit: '点', labels: ['1回', '2回', '3回', '4回', '5回'], series: [{ name: 'A', values: [50, 60, 65, 80, 85] }, { name: 'B', values: [40, 45, 70, 72, 90] }] },
    { type: 'pie', title: '内訳', labels: ['甲', '乙', '丙'], values: [50, 30, 20], unit: '%' },
    { type: 'matrix', title: '2×2', x: '難易度', y: '重要度', cells: ['優先', '計画的に', '余裕で', '後回し'] },
    { type: 'flow', title: '手順（長い語を含む）', nodes: ['データを集める', '欠損値と外れ値を確認する', '要約統計量を計算する', '分布の形を確認して指標を選ぶ', '結果を解釈して報告する'] },
    { type: 'compare', title: '比較', columns: [{ title: '甲', items: ['特徴1', '特徴2'] }, { title: '乙', items: ['特徴A', '特徴B'] }, { title: '丙', items: ['特徴X', '特徴Y'] }] },
    { type: 'svg', title: '模式図', svg: "<svg viewBox='0 0 320 120'><rect x='10' y='30' width='90' height='50' rx='8' fill='#e0e7ff' stroke='#4f46e5' stroke-width='2'/><text x='55' y='60' text-anchor='middle' font-size='14'>入力</text><line x1='100' y1='55' x2='200' y2='55' stroke='#4f46e5' stroke-width='2'/><circle cx='250' cy='55' r='35' fill='#dcfce7' stroke='#16a34a' stroke-width='2'/><text x='250' y='60' text-anchor='middle' font-size='14'>結果</text></svg>" },
  ];
  const mk = (pre, n) => Array.from({ length: n }, (_, i) => ({
    heading: `ストレス節${i + 1}（見出しはやや長めにして折り返しを確認する）`,
    body: i === 3 ? para(2) + '\n\n' + table : i === 5 ? para(2) + '\n\n' + list + '\n\n' + note : para(5),
    points: [0, 1, 2].map(j => ({ id: `${pre}${i + 1}-${j + 1}`, text: `**重要語${i + 1}**に関する命題${j + 1}（チェックポイントの文言が表示されること）` })),
    figure: Figure.normalize(figs[i % figs.length]) || null,
  }));
  let n = 0;
  c.cours.forEach(k => { for (const [key, pre] of [['in1', 'A'], ['in2', 'B']]) if (k[key]) { k[key].sections = mk(pre, 9); n++; } });
  return saveCourse(c).then(() => ({ docs: n, figs: c.cours[0].in1.sections.map(s => s.figure && s.figure.type) }));
}
"""

MEASURE = """
() => {
  const sh = [...document.querySelectorAll('.sheet')];
  const cols = sh.flatMap((s, i) => [...s.querySelectorAll('.col')].map((c, j) => ({ s, i, j, c })));
  const orphans = [], cut = [];
  for (const { s, i, j, c } of cols) {
    const last = c.lastElementChild;
    if (last && (last.dataset.keep === '1')) orphans.push(`p${i + 1}c${j + 1}:${last.textContent.slice(0, 14)}`);
    const cb = c.getBoundingClientRect();
    if (!s.classList.contains('tall')) for (const e of c.querySelectorAll('.fig, .checks, .md-table, ul, ol')) {
      const b = e.getBoundingClientRect();
      if (b.bottom > cb.bottom + 2) cut.push(`p${i + 1}c${j + 1}:${e.className || e.localName}`);
    }
  }
  const clipped = sh.filter(s => !s.classList.contains('tall')).flatMap((s, i) => [...s.querySelectorAll('.col')].filter(c => c.scrollHeight > c.clientHeight + 1).map(() => i + 1));
  const fill = sh.map(s => Math.round(100 * Math.max(...[...s.querySelectorAll('.col')].map(c => c.lastElementChild ? c.lastElementChild.getBoundingClientRect().bottom - c.getBoundingClientRect().top : 0)) / Math.max(1, s.querySelector('.cols').getBoundingClientRect().height)));
  const pts = [...document.querySelectorAll('.pt-text')];
  return { sheets: sh.length, tall: sh.filter(s => s.classList.contains('tall')).length, figs: document.querySelectorAll('.fig').length,
    ptEmpty: pts.filter(p => !p.textContent.trim()).length, pts: pts.length, orphans, cut, clipped, fill,
    splitRows: document.querySelectorAll('[data-a$="~"]').length,
    tableRows: [...document.querySelectorAll('.sheet [data-a^="d0s3b2"] tbody tr')].length,   // 全体で60行そろっているか（分割で欠落しない）
    listItems: [...document.querySelectorAll('.sheet [data-a^="d0s5b2"] li')].length };       // 36項目
}
"""

with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_context(viewport={'width': int(sys.argv[1]) if len(sys.argv) > 1 else 1000, 'height': 1000}).new_page()
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8080/index.html')
    pg.wait_for_timeout(500)
    pg.click('#btnDemo')
    pg.wait_for_timeout(800)
    cid = pg.evaluate("location.hash.split('/')[2]")
    print('setup:', pg.evaluate(SETUP))
    bad = 0
    for name, route in [('in1', f'/c/{cid}/k/0/in1'), ('book', f'/c/{cid}/all')]:
        pg.evaluate("h => { location.hash = h }", route)
        pg.wait_for_timeout(2200)
        info = pg.evaluate(MEASURE)
        print(name, json.dumps(info, ensure_ascii=False))
        problems = []
        if info['clipped']: problems.append('clipped ' + str(info['clipped']))
        if info['orphans']: problems.append('orphan headings ' + str(info['orphans']))
        if info['cut']: problems.append('cut boxes ' + str(info['cut']))
        if info['ptEmpty']: problems.append('empty checkpoint text')
        if info['tall']: problems.append(f"{info['tall']} tall sheets")
        want = 1 if name == 'in1' else 1   # the book view contains the same doc once as d0
        if info['tableRows'] != 60 * want or info['listItems'] != 36 * want: problems.append(f"split lost rows: table {info['tableRows']}/60, list {info['listItems']}/36")
        print('  ->', 'OK' if not problems else 'PROBLEMS: ' + '; '.join(problems))
        bad += bool(problems)
        for i in range(min(info['sheets'], 5)):
            pg.evaluate(f"document.querySelectorAll('.sheet')[{i}].scrollIntoView()")
            pg.wait_for_timeout(250)
            pg.screenshot(path=os.path.join(OUT, f'6{i}_{name}.png'))
    print('STRESS', 'PASS' if not bad else 'FAIL')
    b.close()
print('ERRORS:', json.dumps(errors, ensure_ascii=False, indent=1))

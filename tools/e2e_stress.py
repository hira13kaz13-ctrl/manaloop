"""Stress the 2-column A4 pagination: many sections, a very tall table, every figure type."""
import json, os
from playwright.sync_api import sync_playwright

OUT = r'C:\Cursor\_shots'
errors = []
SETUP = r"""
() => {
  const c = [...App.courses.values()][0];
  const d = c.cours[0].in1;
  const para = n => Array.from({ length: n }, (_, i) => `これは長い本文の段落${i + 1}です。**重要語${i + 1}**は、データの要約において欠かせない概念であり、実際の分析では前提条件を確認してから使う。`).join('\n\n');
  const table = '| 行 | 値A | 値B |\n|---|---|---|\n' + Array.from({ length: 60 }, (_, i) => `| ${i + 1} | ${i * 3} | ${i * 7}`).join(' |\n') + ' |';
  const figs = [
    { type: 'cycle', title: 'サイクル', nodes: ['計画', '実行', '評価', '改善', '共有'] },
    { type: 'tree', title: '分類', root: '統計', children: [{ label: '記述統計', children: ['代表値', '散布度'] }, { label: '推測統計', children: ['推定', '検定'] }, '確率'] },
    { type: 'timeline', title: '歴史', events: [{ when: '1900', text: 'カイ二乗検定の提案' }, { when: '1908', text: 't検定' }, { when: '1925', text: '分散分析' }] },
    { type: 'line', title: '推移', unit: '点', labels: ['1回', '2回', '3回', '4回', '5回'], series: [{ name: 'A', values: [50, 60, 65, 80, 85] }, { name: 'B', values: [40, 45, 70, 72, 90] }] },
    { type: 'pie', title: '内訳', labels: ['甲', '乙', '丙'], values: [50, 30, 20], unit: '%' },
    { type: 'matrix', title: '2×2', x: '難易度', y: '重要度', cells: ['優先', '計画的に', '余裕で', '後回し'] },
    { type: 'svg', title: '模式図', svg: '<svg viewBox="0 0 320 120"><rect x="10" y="30" width="90" height="50" rx="8" fill="#e0e7ff" stroke="#4f46e5" stroke-width="2"/><text x="55" y="60" text-anchor="middle" font-size="14">入力</text><line x1="100" y1="55" x2="200" y2="55" stroke="#4f46e5" stroke-width="2"/><circle cx="250" cy="55" r="35" fill="#dcfce7" stroke="#16a34a" stroke-width="2"/><text x="250" y="60" text-anchor="middle" font-size="14">結果</text></svg>' },
  ];
  d.sections = Array.from({ length: 9 }, (_, i) => ({
    heading: `ストレス節${i + 1}`, body: i === 3 ? para(2) + '\n\n' + table : para(6), points: [`**重要語${i + 1}**は大切`, `別の命題${i + 1}`],
    figure: Figure.normalize(figs[i % figs.length]) || null,
  }));
  return saveCourse(c).then(() => d.sections.map(s => s.figure && s.figure.type));
}
"""

with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_context(viewport={'width': 1000, 'height': 1000}).new_page()
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8080/index.html')
    pg.wait_for_timeout(500)
    pg.click('#btnDemo')
    pg.wait_for_timeout(800)
    cid = pg.evaluate("location.hash.split('/')[2]")
    print('figure types stored:', pg.evaluate(SETUP))
    pg.evaluate("h => { location.hash = h }", f'/c/{cid}/k/0/in1')
    pg.wait_for_timeout(1800)
    info = pg.evaluate("""() => {
      const sh = [...document.querySelectorAll('.sheet')];
      return { sheets: sh.length, tall: sh.filter(s => s.classList.contains('tall')).length,
        figs: document.querySelectorAll('.fig').length,
        clipped: sh.filter(s => !s.classList.contains('tall')).flatMap((s, i) => [...s.querySelectorAll('.col')].filter(c => c.scrollHeight > c.clientHeight + 1).map(c => i)),
        fill: sh.map(s => Math.round(100 * Math.max(...[...s.querySelectorAll('.col')].map(c => c.lastElementChild ? c.lastElementChild.getBoundingClientRect().bottom - c.getBoundingClientRect().top : 0)) / Math.max(1, s.querySelector('.cols').getBoundingClientRect().height))) }
    }""")
    print(info)
    for i in range(min(info['sheets'], 6)):
        pg.evaluate(f"document.querySelectorAll('.sheet')[{i}].scrollIntoView()")
        pg.wait_for_timeout(250)
        pg.screenshot(path=os.path.join(OUT, f'6{i}_stress.png'))
    b.close()
print('ERRORS:', json.dumps(errors, ensure_ascii=False, indent=1))

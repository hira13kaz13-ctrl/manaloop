'use strict';
/* ===========================================================================
   図表（Figure）: AIが出力した「図の仕様(JSON)」を検査・整形し、HTML/SVGで描画する。
   ・AIが自由なHTMLを書かない → 安全で、出力量も小さく、見た目がそろう
   ・種類: flow(手順) / cycle(循環) / bar(棒) / line(折れ線) / pie(円) / timeline(年表) /
           tree(階層・マインドマップ) / compare(比較) / matrix(2×2) / svg(簡単な模式図。厳格に無害化)
   ・Figure.inspect(spec) は「採用/不採用とその理由」を返す（実AIの診断・チューニング用）
   =========================================================================== */
const Figure = (() => {
  const TYPES = ['flow', 'cycle', 'bar', 'line', 'pie', 'timeline', 'tree', 'compare', 'matrix', 'svg'];
  const PAL = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899'];
  /** 実AIが書きがちな別名 → 正規のtype */
  const ALIAS = {
    flowchart: 'flow', flow_chart: 'flow', process: 'flow', steps: 'flow', procedure: 'flow', sequence: 'flow', pathway: 'flow',
    loop: 'cycle', circular: 'cycle', cycle_diagram: 'cycle',
    mindmap: 'tree', mind_map: 'tree', hierarchy: 'tree', taxonomy: 'tree', classification: 'tree', concept_map: 'tree',
    comparison: 'compare', table: 'compare', comparison_table: 'compare',
    '2x2': 'matrix', quadrant: 'matrix', two_by_two: 'matrix',
    bar_chart: 'bar', barchart: 'bar', column: 'bar', column_chart: 'bar', histogram: 'bar',
    line_chart: 'line', linechart: 'line', graph: 'line',
    pie_chart: 'pie', piechart: 'pie', donut: 'pie',
    timeline_chart: 'timeline', time_line: 'timeline',
    diagram: 'svg', schematic: 'svg', illustration: 'svg', image: 'svg', drawing: 'svg', anatomy: 'svg',
  };
  const A = v => (Array.isArray(v) ? v : []);
  /** 文字列を整える。長すぎる場合は途中で切らずに「…」を付ける */
  const T = (v, n = 28) => {
    const s = String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s;
  };
  const N = v => {
    if (v === '' || v == null || typeof v === 'boolean') return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const x = Number(String(v).replace(/[,，％%\s]/g, '').replace(/^[+＋]/, '').replace(/[－−ー]/, '-'));
    return Number.isFinite(x) ? x : null;
  };
  const E = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const label = n => (n && typeof n === 'object' ? (n.label ?? n.text ?? n.title ?? n.name ?? n.value ?? '') : n);
  const normType = t => {
    const s = String(t ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    return TYPES.includes(s) ? s : (ALIAS[s] || '');
  };
  const isNone = f => {
    if (f == null || f === false || f === 0) return true;
    if (typeof f === 'string') return /^\s*(null|none|nil|なし|無し|ない|false|n\/a|-)?\s*$/i.test(f);
    if (typeof f !== 'object') return true;
    if (Array.isArray(f)) return f.length === 0;
    const keys = Object.keys(f).filter(k => f[k] != null && f[k] !== '' && !(Array.isArray(f[k]) && !f[k].length));
    if (!keys.length) return true;
    return keys.length === 1 && keys[0] === 'type' && /^(null|none|なし)$/i.test(String(f.type));
  };

  /* ---------- 検査・整形 ---------- */
  /** @returns {{none?:true, why?:string, type?:string, fig?:object, warn?:string[], stat?:object}} */
  function check(raw, ctx = {}) {
    let f = raw;
    if (typeof f === 'string') {
      const s = f.trim();
      if (/^[{[]/.test(s)) { try { f = JSON.parse(s); } catch { return { why: 'figureが壊れたJSON文字列' }; } }
    }
    if (isNone(f)) return { none: true };
    if (typeof f !== 'object' || Array.isArray(f)) return { why: 'figureがオブジェクトでない（文章で書かれた）' };
    let type = normType(f.type);
    if (!type && String(f.type ?? '').trim() === '') {   // typeが無いときだけ、他のキーから推測する
      if (f.svg) type = 'svg';
      else if (f.nodes || f.steps) type = 'flow';
      else if (f.events) type = 'timeline';
      else if (f.columns) type = 'compare';
      else if (f.root) type = 'tree';
      else if (f.cells) type = 'matrix';
      else if (f.series) type = 'line';
      else if (f.labels && f.values) type = 'bar';
    }
    if (!type) return { why: `typeが不明(${T(f.type, 14) || '欠落'})` };
    const out = { type, title: T(f.title, 44), caption: T(f.caption, 70) };
    const warn = [];
    const no = why => ({ why, type });
    switch (type) {
      case 'flow':
      case 'cycle': {
        const nodes = A(f.nodes ?? f.steps ?? f.items).map(n => T(label(n), type === 'flow' ? 30 : 24)).filter(Boolean).slice(0, type === 'flow' ? 8 : 7);
        const min = type === 'flow' ? 2 : 3;
        if (nodes.length < min) return no(`${type}: ノードが${nodes.length}個（${min}個以上必要）`);
        out.nodes = nodes;
        break;
      }
      case 'bar':
      case 'pie': {
        let L = A(f.labels), V = A(f.values);
        if (!L.length && A(f.data).length) { L = A(f.data).map(label); V = A(f.data).map(d => d?.value ?? d?.y ?? d?.count); }
        const rows = L.map((l, i) => ({ l: T(label(l), 16), v: N(V[i]) })).filter(r => r.l && r.v != null && (type === 'bar' || r.v > 0)).slice(0, type === 'bar' ? 10 : 7);
        if (rows.length < 2) return no(`${type}: 有効な数値データが${rows.length}件（2件以上必要）`);
        out.labels = rows.map(r => r.l); out.values = rows.map(r => r.v); out.unit = T(f.unit, 8);
        break;
      }
      case 'line': {
        const labels = A(f.labels).map(l => T(label(l), 8)).slice(0, 14);
        let series = A(f.series).map(s => ({ name: T(s?.name, 12), values: A(s?.values).slice(0, labels.length).map(N) }))
          .filter(s => s.values.length === labels.length && s.values.every(x => x != null)).slice(0, 3);
        if (!series.length && A(f.values).length >= labels.length && labels.length) series = [{ name: '', values: A(f.values).slice(0, labels.length).map(N) }].filter(s => s.values.every(x => x != null));
        if (labels.length < 2) return no('line: 横軸ラベルが2つ未満');
        if (!series.length) return no('line: 系列の長さ/数値が不正');
        out.labels = labels; out.series = series; out.unit = T(f.unit, 8);
        break;
      }
      case 'timeline': {
        const ev = A(f.events ?? f.items).map(e => ({ when: T(e?.when ?? e?.time ?? e?.year ?? e?.date, 12), text: T(e?.text ?? e?.label ?? e?.title ?? e?.event ?? (typeof e === 'string' ? e : ''), 50) })).filter(e => e.text).slice(0, 8);
        if (ev.length < 2) return no(`timeline: 出来事が${ev.length}件`);
        out.events = ev;
        break;
      }
      case 'tree': {
        const root = T(f.root ?? f.center ?? f.title, 22);
        const kids = A(f.children ?? f.branches).map(k => ({ label: T(label(k), 20), children: A(typeof k === 'object' && k ? k.children : []).map(x => T(label(x), 22)).filter(Boolean).slice(0, 5) }))
          .filter(k => k.label).slice(0, 6);
        if (!root) return no('tree: rootがない');
        if (kids.length < 2) return no(`tree: 枝が${kids.length}個（2個以上必要）`);
        out.root = root; out.children = kids;
        break;
      }
      case 'compare': {
        let cols = A(f.columns ?? f.cols ?? f.items).map(c => ({ title: T(c?.title ?? c?.name ?? c?.label, 16), items: A(c?.items ?? c?.points).map(x => T(label(x), 36)).filter(Boolean).slice(0, 6) })).filter(c => c.title && c.items.length);
        if (cols.length < 2 && A(f.headers).length > 2 && A(f.rows).length) {   // 表形式（headers + rows）で書かれた場合
          const hs = A(f.headers).map(h => T(h, 16));
          cols = hs.slice(1).map((h, i) => ({ title: h, items: A(f.rows).map(r => (A(r)[0] ? `${T(A(r)[0], 10)}：` : '') + T(A(r)[i + 1], 24)).filter(x => x.replace('：', '')).slice(0, 6) })).filter(c => c.title && c.items.length);
        }
        cols = cols.slice(0, 3);
        if (cols.length < 2) return no(`compare: 列が${cols.length}個（2個以上必要）`);
        out.columns = cols;
        break;
      }
      case 'matrix': {
        const cells = A(f.cells ?? f.quadrants).map(x => T(label(x), 28));
        if (cells.length < 4 || cells.slice(0, 4).some(x => !x)) return no('matrix: 4マス分の文字が揃っていない');
        out.cells = cells.slice(0, 4); out.x = T(f.x ?? f.xLabel, 14); out.y = T(f.y ?? f.yLabel, 14);
        break;
      }
      case 'svg': {
        const r = svgCheck(f.svg ?? f.code ?? f.content);
        if (r.why) return no(r.why);
        out.svg = r.html; out.svgStat = r.stat;
        warn.push(...r.warn);
        break;
      }
    }
    // 数値グラフ: 本文にまったく出てこない数値だけで作られた図は、創作の可能性が高いので使わない
    if (['bar', 'pie', 'line'].includes(type) && ctx.text) {
      const vals = type === 'line' ? out.series.flatMap(s => s.values) : out.values;
      const hay = String(ctx.text).normalize('NFKC').replace(/,/g, '');
      const hit = vals.filter(v => new RegExp(`(^|[^\\d.])${String(v).replace('.', '\\.')}(?![\\d])`).test(hay)).length;
      out.grounded = Math.round((hit / vals.length) * 100);
      if (vals.length >= 3 && hit === 0) return no(`${type}: 数値が本文に1つも出てこない（創作の疑い）`);
      if (hit === 0) warn.push('数値が本文に出てこない');
    }
    return { fig: out, type, warn, stat: out.svgStat };
  }

  const normalize = spec => check(spec).fig || null;
  /** 採用/不採用と理由。ctx.text に節の本文を渡すと数値の根拠も調べる */
  function inspect(spec, ctx = {}) {
    const r = check(spec, ctx);
    if (r.none) return { status: 'none' };
    if (r.why) return { status: 'rejected', why: r.why, type: r.type || '' };
    return { status: 'ok', fig: r.fig, type: r.fig.type, warn: r.warn, stat: r.stat };
  }

  /* ---------- SVGの無害化（許可した要素・属性だけを作り直す） ---------- */
  const OK_TAG = new Set(['svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan', 'defs', 'marker']);
  const CONTAINER = new Set(['svg', 'g', 'defs', 'marker', 'text', 'tspan']);
  const OK_ATTR = ['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'd', 'points', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap',
    'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity', 'transform', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'marker-end', 'marker-start',
    'markerWidth', 'markerHeight', 'refX', 'refY', 'orient', 'markerUnits', 'viewBox', 'dx', 'dy'];
  const ATTR_CANON = new Map(OK_ATTR.map(x => [x.toLowerCase(), x]));
  const STYLE_OK = new Set(['fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'font-size', 'font-weight', 'opacity', 'fill-opacity', 'stroke-opacity', 'text-anchor', 'dominant-baseline']);
  const SAFE_VAL = /^[\w\s.,#%()\-+:/]*$/;
  const NS = 'http://www.w3.org/2000/svg';
  let seq = 0;

  const num = v => { const x = parseFloat(String(v ?? '').replace(/px$/i, '')); return Number.isFinite(x) ? x : null; };
  const unprefix = s => s.replace(/(^|#)(?:fg\d+-)+/g, '$1');

  /** 文字の幅の概算（全角=1em、半角=0.55em） */
  const textW = (s, fs) => { let w = 0; for (const ch of s) w += ch.charCodeAt(0) < 0x100 ? 0.55 : 1; return w * fs; };

  function svgCheck(src) {
    let s = String(src ?? '').trim();
    s = s.replace(/^```(?:svg|xml|html)?\s*/i, '').replace(/```\s*$/, '').trim();
    const a = s.search(/<svg[\s>]/i);
    if (a < 0) return { why: 'svg: <svg>タグがない' };
    const b = s.toLowerCase().lastIndexOf('</svg>');
    s = b > a ? s.slice(a, b + 6) : s.slice(a);
    if (s.length > 6000) return { why: `svg: 長すぎる（${s.length}字）` };
    // XMLで解釈できない実体参照・単独の & を直す
    s = s.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)[a-z][a-z0-9]*;/gi, ' ').replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;');
    if (!/<svg[^>]*\sxmlns\s*=/i.test(s)) s = s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');

    let root = null;
    try {
      const d = new DOMParser().parseFromString(s, 'image/svg+xml');
      if (!d.querySelector('parsererror') && d.documentElement && d.documentElement.localName.toLowerCase() === 'svg') root = d.documentElement;
    } catch { /* 次へ */ }
    let lenient = false;
    if (!root) {   // タグの閉じ忘れなどは、寛容なHTMLパーサで救う
      try { root = new DOMParser().parseFromString(s, 'text/html').querySelector('svg'); lenient = !!root; } catch { /* */ }
    }
    if (!root) return { why: 'svg: 構文エラーで解析できない' };

    const pre = `fg${++seq}-`;
    const warn = [];
    if (lenient) warn.push('svgの構文を自動修復');
    let count = 0, dropped = 0;
    const build = (node, parent) => {
      if (node.nodeType === 3) {
        if (parent.localName === 'text' || parent.localName === 'tspan') {
          const t = node.nodeValue.replace(/\s+/g, ' ');
          if (t.trim() || parent.childNodes.length) parent.appendChild(document.createTextNode(t.slice(0, 80)));
        }
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = node.localName.toLowerCase();
      if (!OK_TAG.has(tag)) { dropped++; return; }
      if (++count > 200) return;
      const el = document.createElementNS(NS, tag);
      const style = {};
      for (const at of node.attributes) {
        const nm = at.name.toLowerCase();
        const val = String(at.value);
        if (nm === 'style') {
          for (const dcl of val.split(';')) {
            const i = dcl.indexOf(':');
            if (i < 0) continue;
            const p = dcl.slice(0, i).trim().toLowerCase();
            if (STYLE_OK.has(p)) style[p] = dcl.slice(i + 1).trim();
          }
          continue;
        }
        if (nm === 'id') { if (/^[\w-]{1,40}$/.test(val)) el.setAttribute('id', pre + unprefix(val)); continue; }
        const canon = ATTR_CANON.get(nm);
        if (canon) put(el, canon, val);
      }
      for (const [p, val] of Object.entries(style)) if (!el.hasAttribute(p)) put(el, p, val);
      parent.appendChild(el);
      // 図形の中に子要素が入れ子になっていた場合（閉じ忘れ）は、兄弟として救う
      const holder = CONTAINER.has(tag) ? el : parent;
      for (const ch of node.childNodes) build(ch, holder);
    };
    const put = (el, name, val) => {
      if (val.length > 800 || !SAFE_VAL.test(val) || /javascript|data:|expression/i.test(val)) return;
      if (/url\(/i.test(val)) {
        const m = unprefix(val.trim()).match(/^url\(#([\w-]+)\)$/);
        if (!m) return;
        val = `url(#${pre}${m[1]})`;
      }
      el.setAttribute(name, val);
    };

    const svg = document.createElementNS(NS, 'svg');
    // ルートの属性
    const rootProbe = { w: num(root.getAttribute('width')), h: num(root.getAttribute('height')) };
    let vb = (root.getAttribute('viewBox') || root.getAttribute('viewbox') || '').trim().split(/[\s,]+/).map(Number);
    const vbOk = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0 && vb[2] <= 2000 && vb[3] <= 2000;
    if (!vbOk) vb = rootProbe.w > 0 && rootProbe.h > 0 && rootProbe.w <= 2000 && rootProbe.h <= 2000 ? [0, 0, rootProbe.w, rootProbe.h] : [0, 0, 320, 220];
    for (const ch of root.childNodes) build(ch, svg);
    // ルートのstyle/文字属性（font-size など）を引き継ぐ
    for (const nm of ['font-size', 'font-weight', 'fill', 'stroke', 'stroke-width', 'text-anchor']) { const v = root.getAttribute(nm); if (v) put(svg, nm, v); }
    if (count < 3) return { why: 'svg: 図形が少なすぎる/許可外の要素ばかり' };
    if (dropped) warn.push(`許可外の要素を${dropped}個除去`);

    /* --- 色・太さの既定値（省略されると黒塗り・線なしになるため） --- */
    const inh = (el, at) => { for (let n = el; n && n.nodeType === 1; n = n.parentNode) { const v = n.getAttribute(at); if (v != null) return v; } return null; };
    const all = [...svg.querySelectorAll('*')];
    for (const el of all) {
      const t = el.localName;
      if (t === 'marker') {
        // 矢じりは「書いたとおりのpx」で表示する（既定だと線の太さ倍になり、巨大な矢印になる）
        el.setAttribute('markerUnits', 'userSpaceOnUse');
        if (!el.hasAttribute('markerWidth')) el.setAttribute('markerWidth', '8');
        if (!el.hasAttribute('markerHeight')) el.setAttribute('markerHeight', '8');
      } else if (t === 'text' || t === 'tspan') {
        if (inh(el, 'fill') == null) el.setAttribute('fill', '#1f2340');
        if (inh(el, 'font-size') == null) el.setAttribute('font-size', '12');
      } else if (t === 'line') {
        if (inh(el, 'stroke') == null) el.setAttribute('stroke', '#4b5070');
        if (inh(el, 'stroke-width') == null) el.setAttribute('stroke-width', '1.5');
      } else if (['rect', 'circle', 'ellipse', 'polygon', 'polyline', 'path'].includes(t)) {
        const hasF = inh(el, 'fill') != null, hasS = inh(el, 'stroke') != null;
        const open = t === 'polyline' || t === 'path';
        if (!hasF && !hasS) {
          el.setAttribute('stroke', '#4f46e5'); el.setAttribute('stroke-width', '1.5');
          el.setAttribute('fill', open ? 'none' : '#eef1fb');
        } else if (!hasF) el.setAttribute('fill', 'none');
        if (hasS && inh(el, 'stroke-width') == null && !el.hasAttribute('stroke-width')) el.setAttribute('stroke-width', '1.5');
      }
    }

    /* --- 概算で外接枠を求め、はみ出していれば viewBox を広げる／文字の重なりを数える --- */
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = (ax, ay, bx, by) => { x0 = Math.min(x0, ax); y0 = Math.min(y0, ay); x1 = Math.max(x1, bx); y1 = Math.max(y1, by); };
    const boxes = [];
    let texts = 0, shapes = 0;
    const hasXf = el => { for (let n = el; n && n.nodeType === 1; n = n.parentNode) if (n.hasAttribute('transform')) return true; return false; };
    const g = (el, at, d = 0) => num(el.getAttribute(at)) ?? d;
    for (const el of all) {
      const t = el.localName;
      if (t === 'text') {
        texts++;
        if (hasXf(el)) continue;
        const fs = num(inh(el, 'font-size')) || 12;
        const anchor = inh(el, 'text-anchor') || 'start';
        const kids = [...el.children].filter(k => k.localName === 'tspan' && k.hasAttribute('x'));
        const parts = kids.length ? kids.map(k => ({ s: k.textContent.trim(), x: g(k, 'x'), y: k.hasAttribute('y') ? g(k, 'y') : g(el, 'y'), fs: num(inh(k, 'font-size')) || fs, a: inh(k, 'text-anchor') || anchor }))
          : [{ s: el.textContent.trim(), x: g(el, 'x'), y: g(el, 'y'), fs, a: anchor }];
        for (const p of parts) {
          if (!p.s) continue;
          const w = textW(p.s, p.fs);
          const l = p.a === 'middle' ? p.x - w / 2 : p.a === 'end' ? p.x - w : p.x;
          const bx = { l, r: l + w, t: p.y - p.fs * 0.85, b: p.y + p.fs * 0.25 };
          boxes.push(bx);
          grow(bx.l, bx.t, bx.r, bx.b);
        }
      } else if (['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'].includes(t)) {
        shapes++;
        if (hasXf(el)) continue;
        if (t === 'rect') grow(g(el, 'x'), g(el, 'y'), g(el, 'x') + g(el, 'width'), g(el, 'y') + g(el, 'height'));
        else if (t === 'circle') grow(g(el, 'cx') - g(el, 'r'), g(el, 'cy') - g(el, 'r'), g(el, 'cx') + g(el, 'r'), g(el, 'cy') + g(el, 'r'));
        else if (t === 'ellipse') grow(g(el, 'cx') - g(el, 'rx'), g(el, 'cy') - g(el, 'ry'), g(el, 'cx') + g(el, 'rx'), g(el, 'cy') + g(el, 'ry'));
        else if (t === 'line') grow(Math.min(g(el, 'x1'), g(el, 'x2')), Math.min(g(el, 'y1'), g(el, 'y2')), Math.max(g(el, 'x1'), g(el, 'x2')), Math.max(g(el, 'y1'), g(el, 'y2')));
        else { const n = (el.getAttribute('points') || '').split(/[\s,]+/).map(Number).filter(Number.isFinite); for (let i = 0; i + 1 < n.length; i += 2) grow(n[i], n[i + 1], n[i], n[i + 1]); }
      } else if (t === 'path') shapes++;
    }
    if (!texts) return { why: 'svg: 文字（ラベル）がない図は使わない' };
    if (shapes < 2) return { why: 'svg: 図形が2個未満' };

    let grew = false;
    if (Number.isFinite(x0)) {
      const pad = 6, [vx, vy, vw, vh] = vb;
      const nx = Math.min(vx, x0 - (x0 < vx - 2 ? pad : 0)), ny = Math.min(vy, y0 - (y0 < vy - 2 ? pad : 0));
      const nr = Math.max(vx + vw, x1 + (x1 > vx + vw + 2 ? pad : 0)), nb = Math.max(vy + vh, y1 + (y1 > vy + vh + 2 ? pad : 0));
      if ((nr - nx) / vw > 1.7 || (nb - ny) / vh > 1.7) return { why: `svg: 要素が枠から大きくはみ出している（${Math.round(nr - nx)}×${Math.round(nb - ny)} / 枠 ${vw}×${vh}）` };
      if (nx < vx || ny < vy || nr > vx + vw || nb > vy + vh) { vb = [nx, ny, nr - nx, nb - ny].map(v => Math.round(v * 10) / 10); grew = true; warn.push('はみ出しのため表示範囲を拡大'); }
    }
    let overlaps = 0;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const A1 = boxes[i], B1 = boxes[j];
      const iw = Math.min(A1.r, B1.r) - Math.max(A1.l, B1.l), ih = Math.min(A1.b, B1.b) - Math.max(A1.t, B1.t);
      if (iw <= 0 || ih <= 0) continue;
      const small = Math.min((A1.r - A1.l) * (A1.b - A1.t), (B1.r - B1.l) * (B1.b - B1.t)) || 1;
      if ((iw * ih) / small > 0.3) overlaps++;
    }
    if (overlaps >= 3) return { why: `svg: 文字の重なりが${overlaps}箇所` };
    if (overlaps) warn.push(`文字の重なり${overlaps}箇所`);

    /* --- 細長い図にしない: 縦横比を 1:1.25〜2:1 に収める（余白を足して中央に置く） --- */
    let reshaped = false;
    {
      let [vx, vy, vw, vh] = vb;
      if (vw / vh > 2) { const nh = vw / 2; vy -= (nh - vh) / 2; vh = nh; reshaped = true; }
      else if (vw / vh < 0.8) { const nw = vh * 0.8; vx -= (nw - vw) / 2; vw = nw; reshaped = true; }
      if (reshaped) vb = [vx, vy, vw, vh].map(v => Math.round(v * 10) / 10);
    }
    svg.setAttribute('viewBox', vb.join(' '));
    svg.setAttribute('class', 'fg-svg');
    return { html: svg.outerHTML, warn, stat: { len: s.length, texts, shapes, grew, overlaps, lenient, reshaped } };
  }
  /** 互換: 無害化したSVGの文字列（不正なら空文字） */
  const sanitizeSVG = src => svgCheck(src).html || '';

  /* ---------- 描画 ---------- */
  const lines = (s, n) => { const a = []; for (let i = 0; i < s.length; i += n) a.push(s.slice(i, i + n)); return a.slice(0, 3); };
  const fmt = v => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en') : String(Math.round(v * 100) / 100));

  function svgCycle(nodes) {
    const n = nodes.length, W = 320, H = 240, cx = W / 2, cy = H / 2;
    const cpl = n > 5 ? 6 : n > 4 ? 7 : 8;                       // 1行の文字数
    const boxW = cpl * 11 + 16, boxH = 40;
    const rx = Math.min(112, W / 2 - boxW / 2 - 4), ry = 82;
    const pos = nodes.map((_, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
    let arrows = '', boxes = '';
    pos.forEach((p, i) => {
      const q = pos[(i + 1) % n];
      const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
      const sh = Math.min(boxW / 2 / Math.abs(dx / L || 1e-6), boxH / 2 / Math.abs(dy / L || 1e-6)) + 3;
      const x1 = p[0] + (dx / L) * sh, y1 = p[1] + (dy / L) * sh, x2 = q[0] - (dx / L) * sh, y2 = q[1] - (dy / L) * sh;
      arrows += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--c)" stroke-width="2" marker-end="url(#fgArr)"/>`;
    });
    nodes.forEach((t, i) => {
      const [x, y] = pos[i], ls = lines(t, cpl);
      boxes += `<rect x="${(x - boxW / 2).toFixed(1)}" y="${(y - boxH / 2).toFixed(1)}" width="${boxW}" height="${boxH}" rx="9" fill="#fff" stroke="var(--c)" stroke-width="2"/>`
        + ls.map((l, j) => `<text x="${x.toFixed(1)}" y="${(y + (j - (ls.length - 1) / 2) * 12 + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#1f2340">${E(l)}</text>`).join('');
    });
    return `<svg class="fg-svg" viewBox="0 0 ${W} ${H}"><defs><marker id="fgArr" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--c)"/></marker></defs>${arrows}${boxes}</svg>`;
  }

  function svgBar(f) {
    const W = 320, padL = 92, padR = 46, n = f.labels.length;
    const rowH = Math.max(24, Math.min(38, Math.ceil(150 / n))), H = Math.max(150, n * rowH + 8);   // 項目が少なくても細長い帯にしない
    const top0 = Math.round((H - n * rowH) / 2) - 4;
    const max = Math.max(...f.values.map(Math.abs), 1e-9);
    const rows = f.labels.map((l, i) => {
      const v = f.values[i], w = Math.max(2, (Math.abs(v) / max) * (W - padL - padR)), y = 4 + top0 + i * rowH, cyy = y + rowH / 2 + 4;
      return `<text x="${padL - 6}" y="${cyy}" text-anchor="end" font-size="12" font-weight="700" fill="#1f2340">${E(l)}</text>`
        + `<rect x="${padL}" y="${y + 4}" width="${w.toFixed(1)}" height="${rowH - 8}" rx="4" fill="${PAL[i % PAL.length]}"/>`
        + `<text x="${(padL + w + 5).toFixed(1)}" y="${cyy}" font-size="12" font-weight="800" fill="#4b5070">${E(fmt(v))}${E(f.unit)}</text>`;
    }).join('');
    return `<svg class="fg-svg" viewBox="0 0 ${W} ${H}">${rows}</svg>`;
  }

  function svgLine(f) {
    const W = 320, H = 190, L = 40, R = 10, Tp = 14, B = 34;
    const all = f.series.flatMap(s => s.values);
    let lo = Math.min(...all), hi = Math.max(...all);
    if (lo === hi) { lo -= 1; hi += 1; }
    const pad = (hi - lo) * 0.08; lo -= pad; hi += pad;
    const X = i => L + (i * (W - L - R)) / Math.max(1, f.labels.length - 1), Y = v => Tp + (1 - (v - lo) / (hi - lo)) * (H - Tp - B);
    let g = '';
    for (let i = 0; i <= 4; i++) {
      const v = lo + ((hi - lo) * i) / 4, y = Y(v);
      g += `<line x1="${L}" y1="${y.toFixed(1)}" x2="${W - R}" y2="${y.toFixed(1)}" stroke="#e4e7f4"/><text x="${L - 4}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="10.5" fill="#8a90b0">${E(fmt(v))}</text>`;
    }
    const step = Math.ceil(f.labels.length / 7);
    f.labels.forEach((l, i) => { if (i % step === 0) g += `<text x="${X(i).toFixed(1)}" y="${H - B + 14}" text-anchor="middle" font-size="10.5" fill="#4b5070">${E(l)}</text>`; });
    f.series.forEach((s, k) => {
      const pts = s.values.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
      g += `<polyline points="${pts}" fill="none" stroke="${PAL[k % PAL.length]}" stroke-width="2.5" stroke-linejoin="round"/>`
        + s.values.map((v, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="3" fill="${PAL[k % PAL.length]}"/>`).join('');
    });
    const legend = f.series.length > 1 || f.series[0].name
      ? f.series.map((s, k) => `<text x="${L + k * 90}" y="${H - 4}" font-size="11" font-weight="700" fill="${PAL[k % PAL.length]}">● ${E(s.name)}</text>`).join('') : '';
    return `<svg class="fg-svg" viewBox="0 0 ${W} ${H}">${g}${legend}</svg>${f.unit ? `<div class="fg-unit">単位：${E(f.unit)}</div>` : ''}`;
  }

  function svgPie(f) {
    const total = f.values.reduce((a, b) => a + b, 0), R = 70, cx = 80, cy = 80;
    let a0 = -Math.PI / 2, paths = '';
    f.values.forEach((v, i) => {
      const a1 = a0 + (v / total) * 2 * Math.PI, large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a) => `${(cx + R * Math.cos(a)).toFixed(1)} ${(cy + R * Math.sin(a)).toFixed(1)}`;
      paths += f.values.length === 1 ? `<circle cx="${cx}" cy="${cy}" r="${R}" fill="${PAL[0]}"/>` : `<path d="M${cx} ${cy} L${p(a0)} A${R} ${R} 0 ${large} 1 ${p(a1)} Z" fill="${PAL[i % PAL.length]}" stroke="#fff" stroke-width="2"/>`;
      a0 = a1;
    });
    const legend = f.labels.map((l, i) => `<li><i style="background:${PAL[i % PAL.length]}"></i>${E(l)} <b>${E(fmt(f.values[i]))}${E(f.unit)}</b> <small>${Math.round((f.values[i] / total) * 100)}%</small></li>`).join('');
    return `<div class="fg-pie"><svg class="fg-svg" viewBox="0 0 160 160">${paths}</svg><ul>${legend}</ul></div>`;
  }

  function body(f) {
    switch (f.type) {
      case 'flow':
        // 矢印は「次の手順」とセットにして、折り返しても矢印だけが行末に取り残されないようにする
        const vert = true;   // 手順は常に縦並び（横一列の細長い帯にならず、折り返しで矢印の向きも迷わない）
        return `<div class="fg-flow${vert ? ' vert' : ''}">${f.nodes.map((n, i) => `<div class="fg-step">${i ? '<span class="fg-arrow" aria-hidden="true">▶</span>' : ''}<div class="fg-node"><i>${i + 1}</i><span>${E(n)}</span></div></div>`).join('')}</div>`;
      case 'cycle': return svgCycle(f.nodes);
      case 'bar': return svgBar(f);
      case 'line': return svgLine(f);
      case 'pie': return svgPie(f);
      case 'timeline':
        return `<ol class="fg-tl">${f.events.map(e => `<li>${e.when ? `<b>${E(e.when)}</b>` : ''}<span>${E(e.text)}</span></li>`).join('')}</ol>`;
      case 'tree':
        return `<div class="fg-tree"><div class="fg-root">${E(f.root)}</div><div class="fg-kids">${f.children.map((k, i) => `<div class="fg-kid" style="--k:${PAL[i % PAL.length]}"><b>${E(k.label)}</b>${k.children.map(x => `<span>${E(x)}</span>`).join('')}</div>`).join('')}</div></div>`;
      case 'compare':
        return `<div class="fg-cmp" style="--n:${f.columns.length}">${f.columns.map((c, i) => `<div style="--k:${PAL[i % PAL.length]}"><h5>${E(c.title)}</h5><ul>${c.items.map(x => `<li>${E(x)}</li>`).join('')}</ul></div>`).join('')}</div>`;
      case 'matrix':
        return `<div class="fg-mx">${f.y ? `<div class="fg-my">${E(f.y)}</div>` : ''}<div class="fg-mg">${f.cells.map((c, i) => `<div style="--k:${PAL[i]}">${E(c)}</div>`).join('')}</div>${f.x ? `<div class="fg-mxl">${E(f.x)} →</div>` : ''}</div>`;
      case 'svg': return sanitizeSVG(f.svg);
    }
    return '';
  }

  /** 図の仕様 → <figure> のHTML（不正な仕様なら空文字） */
  function html(spec) {
    const f = normalize(spec);
    if (!f) return '';
    const inner = body(f);
    if (!inner) return '';
    return `<figure class="fig fig-${f.type}">${f.title ? `<div class="fig-title">${E(f.title)}</div>` : ''}${inner}${f.caption ? `<figcaption>${E(f.caption)}</figcaption>` : ''}</figure>`;
  }

  return { normalize, inspect, html, sanitizeSVG, TYPES };
})();

/** AIへの図表ルール（学習テキスト生成プロンプトに付ける） */
const FIGURE_RULES = `図表(figure)のルール（各セクションに "figure" を必ず書く。付けないなら null）:
- 付ける基準: 図にすると本文の理解がはっきり助けられる場合だけ（手順・分類・比較・循環・時間経過・数値の比較・仕組みや構造の模式）。文章と表で足りるセクションは null。1つの学習テキスト全体で 2〜4個。同じ type を続けない。
- 図の文字は、そのセクションの本文・チェックポイントに出てくる語を使う（図にだけ新しい情報を入れない）。絵やHTMLは書かず、次の「図の仕様」をJSONで書く。type は次から選ぶ:
  ・手順・流れ: {"type":"flow","title":"","nodes":["手順1","手順2"],"caption":""}  （2〜8個、各20字以内）
  ・循環・サイクル: {"type":"cycle","title":"","nodes":["","",""]}  （3〜7個、各10字以内）
  ・階層・分類・マインドマップ: {"type":"tree","title":"","root":"中心","children":[{"label":"","children":["",""]}]}  （枝2〜6、各枝の子は5つまで）
  ・比較（2〜3列）: {"type":"compare","title":"","columns":[{"title":"","items":["",""]}]}  （各列の項目は同じ観点・同じ順序で並べる）
  ・2×2の分類: {"type":"matrix","title":"","x":"横軸","y":"縦軸","cells":["左上","右上","左下","右下"]}
  ・年表・経過: {"type":"timeline","title":"","events":[{"when":"","text":""}]}
  ・棒グラフ: {"type":"bar","title":"","unit":"","labels":[""],"values":[0]}  ／ 円グラフ: {"type":"pie","title":"","labels":[""],"values":[0]}
  ・折れ線: {"type":"line","title":"","unit":"","labels":[""],"series":[{"name":"","values":[0]}]}
  ・模式図（構造・位置関係・回路・しくみ。上の型で表せない時だけ）: {"type":"svg","title":"","svg":"<svg viewBox='0 0 320 200'>…</svg>","caption":""}
    svgの書き方: JSON内で壊れないよう、svg内の属性値は必ずシングルクォート(')で書く。viewBox は '0 0 320 高さ'（高さは160〜240。横長の帯や縦長の図にしない。図は小さくてよいが、文字は font-size 12 以上で読めるように）。使える要素は rect/circle/ellipse/line/polyline/polygon/path/text/g/defs/marker のみ。
    すべての図形に fill と stroke を書く（淡い塗り #eef2ff #ecfdf5 #fff7ed ＋ 濃い線 #4f46e5 #10b981 #f59e0b #ef4444）。文字は <text x y font-size='12' text-anchor='middle'> で、1行10字以内（長い語は2つの text に分ける）、図形の中央または横に置き、他の文字や枠の外にはみ出させない（x は 20〜300、y は viewBox の内側）。
    矢印は <line> に marker-end='url(#a)' を付け、先頭に <defs><marker id='a' markerWidth='8' markerHeight='8' refX='6' refY='4' orient='auto'><path d='M0,0 L8,4 L0,8 z' fill='#4f46e5'/></marker></defs> を1回だけ定義する。全体で 2000字以内・要素 40個以内。
- グラフの数値は、本文に書いてある値か、一般に確立した値だけを使う（本文にも書く）。創作した統計値は使わない。概念を示す図には数値を使わない。
- caption は図の読み方を60字以内で。`;

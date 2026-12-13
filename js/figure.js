'use strict';
/* ===========================================================================
   図表（Figure）: AIが出力した「図の仕様(JSON)」を検査・整形し、HTML/SVGで描画する。
   ・AIが自由なHTMLを書かない → 安全で、出力量も小さく、見た目がそろう
   ・種類: flow(手順) / cycle(循環) / bar(棒) / line(折れ線) / pie(円) / timeline(年表) /
           tree(階層・マインドマップ) / compare(比較) / matrix(2×2) / svg(簡単な模式図。厳格に無害化)
   =========================================================================== */
const Figure = (() => {
  const TYPES = ['flow', 'cycle', 'bar', 'line', 'pie', 'timeline', 'tree', 'compare', 'matrix', 'svg'];
  const PAL = ['#4f46e5', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6', '#ec4899'];
  const A = v => (Array.isArray(v) ? v : []);
  const T = (v, n = 28) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const N = v => { if (v === '' || v == null) return null; const x = Number(v); return Number.isFinite(x) ? x : null; };
  const E = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const label = n => (n && typeof n === 'object' ? (n.label ?? n.text ?? n.title ?? n.name ?? '') : n);

  /* ---------- 検査・整形 ---------- */
  function normalize(f) {
    if (!f || typeof f !== 'object') return null;
    const type = String(f.type || '').toLowerCase();
    if (!TYPES.includes(type)) return null;
    const out = { type, title: T(f.title, 44), caption: T(f.caption, 70) };
    switch (type) {
      case 'flow':
      case 'cycle': {
        const nodes = A(f.nodes ?? f.steps).map(n => T(label(n), 22)).filter(Boolean).slice(0, type === 'flow' ? 8 : 7);
        if (nodes.length < (type === 'flow' ? 2 : 3)) return null;
        out.nodes = nodes;
        break;
      }
      case 'bar':
      case 'pie': {
        const L = A(f.labels), V = A(f.values);
        const rows = L.map((l, i) => ({ l: T(label(l), 14), v: N(V[i]) })).filter(r => r.l && r.v != null && (type === 'bar' || r.v > 0)).slice(0, type === 'bar' ? 10 : 7);
        if (rows.length < 2) return null;
        out.labels = rows.map(r => r.l); out.values = rows.map(r => r.v); out.unit = T(f.unit, 8);
        break;
      }
      case 'line': {
        const labels = A(f.labels).map(l => T(label(l), 8)).slice(0, 14);
        let series = A(f.series).map(s => ({ name: T(s?.name, 12), values: A(s?.values).slice(0, labels.length).map(N) }))
          .filter(s => s.values.length === labels.length && s.values.every(x => x != null)).slice(0, 3);
        if (!series.length && A(f.values).length === labels.length) series = [{ name: '', values: A(f.values).map(N) }].filter(s => s.values.every(x => x != null));
        if (labels.length < 2 || !series.length) return null;
        out.labels = labels; out.series = series; out.unit = T(f.unit, 8);
        break;
      }
      case 'timeline': {
        const ev = A(f.events).map(e => ({ when: T(e?.when ?? e?.time ?? e?.year, 12), text: T(e?.text ?? e?.label, 40) })).filter(e => e.text).slice(0, 8);
        if (ev.length < 2) return null;
        out.events = ev;
        break;
      }
      case 'tree': {
        const root = T(f.root, 20);
        const kids = A(f.children).map(k => ({ label: T(label(k), 18), children: A(typeof k === 'object' ? k.children : []).map(x => T(label(x), 18)).filter(Boolean).slice(0, 5) }))
          .filter(k => k.label).slice(0, 6);
        if (!root || kids.length < 2) return null;
        out.root = root; out.children = kids;
        break;
      }
      case 'compare': {
        const cols = A(f.columns).map(c => ({ title: T(c?.title, 16), items: A(c?.items).map(x => T(x, 30)).filter(Boolean).slice(0, 6) })).filter(c => c.title && c.items.length).slice(0, 3);
        if (cols.length < 2) return null;
        out.columns = cols;
        break;
      }
      case 'matrix': {
        const cells = A(f.cells).map(x => T(label(x), 24));
        if (cells.length < 4 || cells.slice(0, 4).some(x => !x)) return null;
        out.cells = cells.slice(0, 4); out.x = T(f.x ?? f.xLabel, 14); out.y = T(f.y ?? f.yLabel, 14);
        break;
      }
      case 'svg': {
        const s = sanitizeSVG(f.svg);
        if (!s) return null;
        out.svg = s;
        break;
      }
    }
    return out;
  }

  /* ---------- SVGの無害化（許可した要素・属性だけを作り直す） ---------- */
  const OK_TAG = new Set(['svg', 'g', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'path', 'text', 'tspan', 'defs', 'marker']);
  const OK_ATTR = new Set(['x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height', 'd', 'points', 'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap',
    'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity', 'transform', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline', 'id', 'marker-end', 'marker-start',
    'markerWidth', 'markerHeight', 'refX', 'refY', 'orient', 'markerUnits', 'viewBox', 'dx', 'dy']);
  const SAFE_VAL = /^[\w\s.,#%()\-+:/]*$/;
  function sanitizeSVG(src) {
    const s = String(src ?? '').trim();
    if (!s || s.length > 6000 || !/<svg[\s>]/i.test(s)) return '';
    let doc;
    try { doc = new DOMParser().parseFromString(s, 'image/svg+xml'); } catch { return ''; }
    const root = doc.documentElement;
    if (!root || root.localName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) return '';
    const NS = 'http://www.w3.org/2000/svg';
    let count = 0;
    const copy = node => {
      if (node.nodeType === 3) return document.createTextNode(node.nodeValue.slice(0, 80));
      if (node.nodeType !== 1) return null;
      const tag = node.localName;
      if (!OK_TAG.has(tag) || ++count > 160) return null;
      const el = document.createElementNS(NS, tag);
      for (const a of node.attributes) {
        const name = a.name;
        if (!OK_ATTR.has(name) && !OK_ATTR.has(name.toLowerCase())) continue;
        const val = a.value;
        if (val.length > 800 || !SAFE_VAL.test(val) || /javascript|data:|expression/i.test(val)) continue;
        if (/url\(/i.test(val) && !/^url\(#[\w-]+\)$/.test(val.trim())) continue;
        el.setAttribute(name, val);
      }
      for (const ch of node.childNodes) { const x = copy(ch); if (x) el.appendChild(x); }
      return el;
    };
    const out = copy(root);
    if (!out || count < 2) return '';
    let vb = (root.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (vb.length !== 4 || vb.some(x => !Number.isFinite(x)) || vb[2] <= 0 || vb[3] <= 0 || vb[2] > 2000 || vb[3] > 2000) vb = [0, 0, 320, 220];
    out.setAttribute('viewBox', vb.join(' '));
    out.removeAttribute('width'); out.removeAttribute('height');
    out.setAttribute('class', 'fg-svg');
    return out.outerHTML;
  }

  /* ---------- 描画 ---------- */
  const lines = (s, n) => { const a = []; for (let i = 0; i < s.length; i += n) a.push(s.slice(i, i + n)); return a.slice(0, 3); };
  const fmt = v => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en') : String(Math.round(v * 100) / 100));

  function svgCycle(nodes) {
    const W = 320, H = 240, cx = W / 2, cy = H / 2, rx = 112, ry = 82, n = nodes.length;
    const pos = nodes.map((_, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
    const boxW = n > 5 ? 74 : 86, boxH = 34;
    let arrows = '', boxes = '';
    pos.forEach((p, i) => {
      const q = pos[(i + 1) % n];
      const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
      const sh = Math.min(boxW / 2 / Math.abs(dx / L || 1e-6), boxH / 2 / Math.abs(dy / L || 1e-6)) + 3;
      const x1 = p[0] + (dx / L) * sh, y1 = p[1] + (dy / L) * sh, x2 = q[0] - (dx / L) * sh, y2 = q[1] - (dy / L) * sh;
      arrows += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="var(--c)" stroke-width="2" marker-end="url(#fgArr)"/>`;
    });
    nodes.forEach((t, i) => {
      const [x, y] = pos[i], ls = lines(t, n > 5 ? 6 : 7);
      boxes += `<rect x="${(x - boxW / 2).toFixed(1)}" y="${(y - boxH / 2).toFixed(1)}" width="${boxW}" height="${boxH}" rx="9" fill="#fff" stroke="var(--c)" stroke-width="2"/>`
        + ls.map((l, j) => `<text x="${x.toFixed(1)}" y="${(y + (j - (ls.length - 1) / 2) * 12 + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#1f2340">${E(l)}</text>`).join('');
    });
    return `<svg class="fg-svg" viewBox="0 0 ${W} ${H}"><defs><marker id="fgArr" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--c)"/></marker></defs>${arrows}${boxes}</svg>`;
  }

  function svgBar(f) {
    const rowH = 24, padL = 92, W = 320, padR = 46, H = f.labels.length * rowH + 8;
    const max = Math.max(...f.values.map(Math.abs), 1e-9);
    const rows = f.labels.map((l, i) => {
      const v = f.values[i], w = Math.max(2, (Math.abs(v) / max) * (W - padL - padR)), y = 4 + i * rowH;
      return `<text x="${padL - 6}" y="${y + 15}" text-anchor="end" font-size="11" font-weight="700" fill="#1f2340">${E(l)}</text>`
        + `<rect x="${padL}" y="${y + 3}" width="${w.toFixed(1)}" height="${rowH - 8}" rx="4" fill="${PAL[i % PAL.length]}"/>`
        + `<text x="${(padL + w + 5).toFixed(1)}" y="${y + 15}" font-size="11" font-weight="800" fill="#4b5070">${E(fmt(v))}${E(f.unit)}</text>`;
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
      g += `<line x1="${L}" y1="${y.toFixed(1)}" x2="${W - R}" y2="${y.toFixed(1)}" stroke="#e4e7f4"/><text x="${L - 4}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#8a90b0">${E(fmt(v))}</text>`;
    }
    const step = Math.ceil(f.labels.length / 7);
    f.labels.forEach((l, i) => { if (i % step === 0) g += `<text x="${X(i).toFixed(1)}" y="${H - B + 14}" text-anchor="middle" font-size="9.5" fill="#4b5070">${E(l)}</text>`; });
    f.series.forEach((s, k) => {
      const pts = s.values.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
      g += `<polyline points="${pts}" fill="none" stroke="${PAL[k % PAL.length]}" stroke-width="2.5" stroke-linejoin="round"/>`
        + s.values.map((v, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="3" fill="${PAL[k % PAL.length]}"/>`).join('');
    });
    const legend = f.series.length > 1 || f.series[0].name
      ? f.series.map((s, k) => `<text x="${L + k * 90}" y="${H - 4}" font-size="10" font-weight="700" fill="${PAL[k % PAL.length]}">● ${E(s.name)}</text>`).join('') : '';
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
        return `<div class="fg-flow">${f.nodes.map((n, i) => `${i ? '<span class="fg-arrow">▶</span>' : ''}<div class="fg-node"><i>${i + 1}</i><span>${E(n)}</span></div>`).join('')}</div>`;
      case 'cycle': return svgCycle(f.nodes);
      case 'bar': return svgBar(f);
      case 'line': return svgLine(f);
      case 'pie': return svgPie(f);
      case 'timeline':
        return `<ol class="fg-tl">${f.events.map(e => `<li><b>${E(e.when)}</b><span>${E(e.text)}</span></li>`).join('')}</ol>`;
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

  return { normalize, html, sanitizeSVG, TYPES };
})();

/** AIへの図表ルール（学習テキスト生成プロンプトに付ける） */
const FIGURE_RULES = `図表(figure)のルール（任意。理解の助けになるときだけ付ける。無理に付けない。出力が長くなるので、1クール全体で多くても2〜4個、各セクション最大1つ。不要なら "figure":null）:
- イラスト・図・グラフは、次の「図の仕様」をJSONで書く（絵やHTMLは書かない）。type は次から選ぶ:
  ・手順・流れ: {"type":"flow","title":"","nodes":["手順1","手順2"],"caption":""}  （2〜8個、各22字以内）
  ・循環・サイクル: {"type":"cycle","title":"","nodes":["","",""]}  （3〜7個、各12字以内が望ましい）
  ・階層・分類・マインドマップ: {"type":"tree","title":"","root":"中心","children":[{"label":"","children":["",""]}]}
  ・比較（2〜3列）: {"type":"compare","title":"","columns":[{"title":"","items":["",""]}]}
  ・2×2の分類: {"type":"matrix","title":"","x":"横軸","y":"縦軸","cells":["左上","右上","左下","右下"]}
  ・年表・経過: {"type":"timeline","title":"","events":[{"when":"","text":""}]}
  ・棒グラフ: {"type":"bar","title":"","unit":"","labels":[""],"values":[0]}  ／ 円グラフ: {"type":"pie","title":"","labels":[""],"values":[0]}
  ・折れ線: {"type":"line","title":"","unit":"","labels":[""],"series":[{"name":"","values":[0]}]}
  ・簡単な模式図: {"type":"svg","title":"","svg":"<svg viewBox=\\"0 0 320 220\\">…</svg>"}  （rect/circle/line/path/text のみ。他の方法で表せない時だけ。1000字以内）
- グラフの数値は、資料にある値か、一般に確立した値だけを使う。創作した統計値は使わない。概念を示す図には数値を使わない。
- 文字は短く（ラベルは各セクションの本文に出てくる語を使う）。caption は図の読み方を60字以内で。`;

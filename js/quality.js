'use strict';

/* ============================================================
   生成した問題の品質チェック（AIの出力は必ず検査してから使う）
   - 文字列の正規化／類似度
   - チェックポイントIDの解決（表記ゆれ・欠落の救済）
   - 穴埋めの問題点検出（答えの漏洩・空欄過多・文脈不足 など）
   - 重複の除去 ／ 網羅チェック ／ 重要語の穴埋めカバー率
   ============================================================ */
const Quality = (() => {
  const nfkc = s => String(s ?? '').normalize('NFKC');
  const kata2hira = s => s.replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
  // 小数点・桁区切り・マイナス記号は意味を持つので消さない
  const PUNCT = /[\s\u3000「」『』“”"'`・、。:：;；!！?？()（）［］\[\]{}｛｝<>＜＞ー~〜]/g;

  /** 比較用に正規化（全角半角・カナひらがな・記号・長音の揺れを吸収） */
  const fold = s => kata2hira(nfkc(s).toLowerCase()).replace(/[\u2010-\u2015\u2212]/g, '-').replace(PUNCT, '').replace(/[.,]+$/, '');

  const grams = s => {
    const t = fold(s), set = new Set();
    if (t.length === 1) set.add(t);
    for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
    return set;
  };
  /** 文字bigramのJaccard類似度（0〜1） */
  function sim(a, b) {
    const A = grams(a), B = grams(b);
    if (!A.size || !B.size) return 0;
    let n = 0;
    for (const x of A) if (B.has(x)) n++;
    return n / (A.size + B.size - n);
  }
  /** bに含まれるbigramのうち、aにも含まれる割合（短い文が長い文に含まれるか） */
  function contain(long, short) {
    const A = grams(long), B = grams(short);
    if (!B.size) return 0;
    let n = 0;
    for (const x of B) if (A.has(x)) n++;
    return n / B.size;
  }

  /* ---------- チェックポイントIDの解決 ---------- */
  const normId = s => nfkc(s).toUpperCase().replace(/[\u2010-\u2015\u2212\u30fc]/g, '-').replace(/\s+/g, '');

  /**
   * AIが返した point を、実在するチェックポイントIDに解決する。
   * valid: Map(id → ポイント本文)。見つからなければ問題文との類似度で推定、それでも無理なら ''。
   */
  function resolvePoint(raw, valid, hay = '') {
    const t = normId(raw);
    if (valid.has(t)) return t;
    const keys = [...valid.keys()];
    // "第2クール B1-3" / "K2:B1-3" / "2-B1-3" / "B1-3, A2-1" などから候補を拾う
    const re = /(?:(\d+)\s*[:\/_\-.]?\s*)?([AB]\d+-\d+)/g;
    let m;
    while ((m = re.exec(t))) {
      const withK = m[1] ? `${m[1]}:${m[2]}` : null;
      if (withK && valid.has(withK)) return withK;
      if (valid.has(m[2])) return m[2];
      const tail = keys.filter(k => k.endsWith(':' + m[2]));
      if (tail.length === 1) return tail[0];
    }
    if (hay) {
      let best = '', bs = 0;
      for (const [id, text] of valid) {
        const s = contain(hay, text);
        if (s > bs) { bs = s; best = id; }
      }
      if (bs >= 0.34) return best;
    }
    return '';
  }

  /* ---------- 重要語（本文の **太字**） ---------- */
  function extractTerms(text) {
    const out = [];
    for (const m of String(text || '').matchAll(/\*\*([^*\n]+?)\*\*/g)) {
      const t = m[1].trim();
      if (t.length >= 2 && t.length <= 14) out.push(t);
    }
    return [...new Set(out)];
  }
  /** 誰でも知っている一般語・頻出語は、穴埋めにしても学びにならないので出題の対象にしない */
  const TRIVIAL = ['意識', '歩行', '運動', '言語', '呼吸', '食事', '動作', '会話', '脳', '神経', '神経系', '中枢神経', '中枢神経系', '末梢神経', '末梢神経系', '患者', '症状', '疾患', '病気', '治療', '診断', '検査', '薬', '薬物', '医師', '人間', '心', '精神', '身体', '感情', '行動', '思考', '記憶', '睡眠', 'データ', '方法', '結果', '問題', '原因', '影響', '目的', '定義', '概念', '理論', '要因', '状態', '機能', '作用', '情報', '研究', '調査', '分析', '変化', '関係', '特徴', '種類', '原則', '基本', '社会', '環境', '年齢', '性別', '男性', '女性', '子ども', '高齢者', '平均', '合計', '割合', '確率'].map(x => fold(x));
  const isTrivialTerm = t => TRIVIAL.includes(fold(t));
  const blankAnswers = q => (q.blanks || []).flat();
  /** 重要語が、いずれかの穴埋めの正解になっているか */
  function termCovered(term, qs) {
    const f = fold(term);
    if (!f) return true;
    return qs.some(q => q.type === 'cloze' && blankAnswers(q).some(a => {
      const g = fold(a);
      if (g === f) return true;
      return Math.min(g.length, f.length) >= 3 && (g.includes(f) || f.includes(g));
    }));
  }

  /* ---------- 穴埋めの問題点 ---------- */
  /** hard: 出題すると不公平／成立しない。soft: 注意 */
  function clozeIssues(text, blanks) {
    const hard = [], soft = [];
    const rest = text.replace(/\{\{.+?\}\}/g, '\u0000');
    const restF = fold(rest.replace(/\u0000/g, ''));
    if (blanks.length > 3) hard.push('空欄が多すぎる');
    if (/\u0000.{0,1}\u0000/.test(rest.replace(/\n/g, ''))) hard.push('空欄が隣接している');
    if (restF.length < 8) hard.push('文脈が短すぎる');
    blanks.forEach(alts => {
      const a = fold(alts[0]);
      if (!a) return hard.push('空欄が空');
      if (alts[0].length > 14) hard.push('答えが長すぎる');
      if (/^[ぁ-ん]$/.test(a) || /^(これ|それ|あれ|もの|こと|ため)$/.test(a) || isTrivialTerm(alts[0])) hard.push('答えが一般的すぎる');
      if (a.length >= 3 && restF.includes(a)) hard.push('答えが問題文中に出ている');
      else if (a.length === 2 && restF.includes(a)) soft.push('答えが問題文中に出ている');
    });
    return { hard: [...new Set(hard)], soft: [...new Set(soft)] };
  }

  /* ---------- 重複 ---------- */
  function signature(q) {
    if (q.type === 'cloze') return q.q.replace(/\{\{(.+?)\}\}/g, (_, x) => x.split(/[|｜]/)[0]);
    if (q.type === 'multi') return q.q + ' ' + q.answers.map(i => q.choices[i]).join(' ');
    if (q.type === 'tf') return q.q;
    return q.q + ' ' + q.choices[q.answer];
  }
  const THRESH = { cloze: 0.72, tf: 0.85, single: 0.7, multi: 0.7 };
  /** 重複する問題を取り除く。avoid（既出の問題）とも照合する。 */
  function dedupe(qs, avoid = []) {
    const kept = [], removed = [];
    const sigs = [];
    const prior = avoid.map(a => ({ type: a.type || qType(a), s: signature({ ...a, type: a.type || qType(a) }) }));
    for (const q of qs) {
      const s = signature(q);
      const th = THRESH[q.type] || 0.75;
      const hit = sigs.find(x => x.type === q.type && sim(x.s, s) >= th) || prior.find(x => x.type === q.type && sim(x.s, s) >= th + 0.05);
      if (hit) { removed.push(q); continue; }
      sigs.push({ type: q.type, s });
      kept.push(q);
    }
    return { kept, removed };
  }

  /* ---------- 網羅 ---------- */
  /** points: [{id, min}] → 不足しているものを返す */
  function missingPoints(qs, points) {
    const cnt = new Map();
    qs.forEach(q => cnt.set(q.point, (cnt.get(q.point) || 0) + 1));
    return points.filter(p => (cnt.get(p.id) || 0) < (p.min || 1));
  }

  return { fold, sim, contain, normId, resolvePoint, extractTerms, isTrivialTerm, termCovered, clozeIssues, signature, dedupe, missingPoints };
})();

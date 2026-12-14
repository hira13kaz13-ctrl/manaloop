'use strict';

/* mini/main/final は「最低ライン」の目安問題数。実際は全チェックポイントを網羅するため、これ以上になることが多い */
const INTENSITY = {
  light:    { label: 'ライト',       desc: '要点だけサクッと',         cours: '2〜3', sections: '3〜4', points: '3〜4', mini: 8,  main: 10, final: 15, depth: '簡潔に、要点に絞って',                       col: '#047857' },
  standard: { label: 'スタンダード', desc: '理解と定着のバランス型',   cours: '3〜5', sections: '4〜6', points: '3〜5', mini: 12, main: 16, final: 25, depth: '標準的な詳しさで、具体例を交えて',           col: '#4f46e5' },
  hard:     { label: 'しっかり',     desc: '背景・理由まで深く理解',   cours: '4〜6', sections: '5〜7', points: '3〜5', mini: 16, main: 22, final: 35, depth: '詳細に、背景・理由・例外・具体例まで',       col: '#b45309' },
  exam:     { label: '試験対策',     desc: '頻出論点とひっかけを網羅', cours: '4〜7', sections: '5〜8', points: '4〜6', mini: 20, main: 28, final: 45, depth: '出題されやすい論点・比較表・ひっかけ・数値を重視して', col: '#be123c' },
};
const COLORS = ['#4f46e5', '#0369a1', '#047857', '#b45309', '#be123c', '#6d28d9', '#0f766e', '#be185d'];

const SYS = `あなたは優秀な教材作成者・家庭教師です。学習者が提供した資料と目標に基づき、正確で分かりやすい日本語の学習教材と確認問題を作ります。
- 資料がある場合は資料の内容を最優先し、資料にない事実を作らないこと（補足する場合は一般的に確立した知識のみ）。
- 学習者が初めて学ぶことを想定し、専門用語は初出で簡潔に説明する。
- 出力は指定されたJSONオブジェクトのみ。前後に説明文やコードフェンスを付けない。
- JSONの文字列内の改行は \\n と書く。文字列内で二重引用符(")を使わず、必要なら「」を使う。末尾カンマを付けない。`;

const TONE_RULE = `文体: 学習テキスト（導入文lead・本文body・チェックポイントpoints・表の文・補足）はすべて「である調（常体）」で書く。文末は「〜である」「〜する」「〜となる」「〜できる」「〜される」「〜という」などにし、「です」「ます」「でしょう」「ください」などの丁寧語・敬体は使わない。読者に語りかける呼びかけ（「〜しましょう」「〜してみてください」）も使わず、「〜する」「〜に注意する」「〜を確認する」のように言い切る。体言止めも可。`;

const FORMAT_RULES = `${TONE_RULE}

本文(body)の書式ルール:
- 1つのクールをA4 1枚に収める必要はない。必要な説明は省略せず、複数ページ分になってよい。
- 段落は改行で区切る。"- "で箇条書き、"1. "で番号リスト。
- 覚えるべき重要語・用語・数値は必ず **重要語** で囲む（後で穴埋め問題になる）。重要語は「その資料に固有で、覚える価値が高く、穴埋めにしても答えが1つに決まる語」を、1セクションあたり3〜8個、1語10字以内で選ぶ。誰でも知っている一般的・頻出の語（意識、脳、中枢神経系、患者、症状、データ、方法 など）は太字にしない。最重要の一文は ==最重要の一文== で囲む（1セクション1〜2箇所まで）。
- 補足・コツ・注意・具体例は行頭を "> " にする。
- 比較が有効な箇所は表 "| 項目 | 内容 |" を使う（2行目は "|---|---|"）。
- 見出し記号 # は使わない（小見出しが必要なら "### " のみ可）。

チェックポイント(points)のルール:
- 1ポイント＝1つの命題（事実・定義・関係）。40字以内の言い切りの文。本文に根拠があること。
- 「〜を理解する」のような曖昧な文は不可。後でそのまま問題にできる、具体的な内容にする。
- 各ポイントの中心となる語を **太字** にする。
- 同じ内容のポイントを複数作らない。`;

const TEST_RULES = `## 問題形式（type を必ず指定。各チェックポイントに最も適した形式を選ぶ）
- "single"（4択）: {"type":"single","q":"","choices":["","","",""],"answer":0}
- "multi"（複数選択。4〜5択から当てはまるものをすべて選ぶ）: {"type":"multi","q":"当てはまるものをすべて選べ。…","choices":["","","","",""],"answers":[0,2]}  ※正解は2つ以上、全選択肢が正解になるのは不可
- "tf"（正誤判定）: {"type":"tf","q":"（主張文を1つ）","answer":0}  ※answer: 0=正しい, 1=誤り。ひっかけ（一部だけ誤りの文）も作る。正しい文と誤りの文を半々にする
- "cloze"（穴埋め）: {"type":"cloze","q":"標準偏差は分散の{{平方根|ルート}}である。","hint":"4文字・数学用語"}
  ・答えにしたい語を {{ }} で囲み、同義語・略称・表記ゆれは | で並べる（先頭が代表的な答え）。
  ・空欄は1問につき1〜3個。答えは10字以内の語句。
  ・穴埋めにしてよいのは【覚える価値の高い重要語】だけ。その分野を学ぶ人なら誰でも知っている一般的・頻出の語（例：意識、脳、中枢神経系、患者、症状、データ、方法、結果）、常識で答えられる語、文脈から自明な語は、空欄にしない。問うなら、この資料に固有の専門用語・診断名・基準・数値・人名・区別すべき概念にする。
  ・似た用語が複数あって紛らわしい語（例：陽性症状と陰性症状、感度と特異度）は、語群から選ぶ形にしてよい。その場合は "bank":["正解","紛らわしい語1","紛らわしい語2"] を付ける（3〜6語。すべての空欄の正解を含める。正解の位置はばらす）。語群を付けた問題は hint を省いてよい。
  ・文脈から答えが【1つに決まる】文にする（同じ分野の別の語を入れても成立してしまう文は不可）。必ず hint に「字数・分類・単位」などの手がかりを書く。
  ・答えと同じ語を、問題文の空欄以外の部分に書かない。空欄どうしを隣り合わせにしない。教科書の文をそのまま写すだけでなく、定義や関係を問う文にする。

## 形式の選び方
- 穴埋め（cloze）は「重要な語」を問う場合だけに使う。学習テキストで **太字** になっている語のうち、この資料に固有で覚える価値が高い語（専門用語・診断名・基準・数値・人名・区別が必要な概念）を cloze にする。一般的で頻出の語（意識・脳・中枢神経系・患者・症状 など）は穴埋めにせず、概念の理解を single / multi / tf で問う。紛らわしい語がある場合は、語群つき（bank）の穴埋めにしてよい。
- 概念の理解・比較・使い分けは single、性質・分類・条件の列挙は multi、命題の真偽判断は tf を使う。
- 1つのチェックポイントから、異なる形式で複数問出題してよい。重要なポイントほど複数形式・複数問にする。
- 同じ知識を同じ形式・同じ言い回しで繰り返さない（重複禁止）。
- single / multi の誤答の選択肢は、もっともらしいが明確に誤りであるものにする。選択肢どうしの内容を重複させない。
- explanation は正解の理由と誤答のポイントを100字以内で。
- 各問題に point（対応するチェックポイントID。1つだけ。IDは資料に書かれたものをそのまま）を付ける。`;

const loadSources = async id => (await DB.get('sources', id))?.items || [];
const newProgress = () => ({ step: 0, points: {}, weak: {}, pstat: {}, mini: null, main: null, lastReview: null, scroll: {}, pos: {}, session: null });
const clampInt = (v, a, b, d) => { const n = parseInt(v, 10); return isNaN(n) ? d : clamp(n, a, b); };

const qType = q => q.type || (arr(q.blanks).length ? 'cloze' : arr(q.answers).length ? 'multi' : (arr(q.choices).length === 2 ? 'tf' : 'single'));
function answerText(q) {
  const t = qType(q);
  if (t === 'cloze') return q.blanks.map(b => b[0]).join(' / ');
  if (t === 'multi') return q.answers.map(i => q.choices[i]).join(' / ');
  return q.choices[q.answer];
}
const plainQ = q => q.q.replace(/\{\{([^}|]+)[^}]*\}\}/g, '【$1】');

function courOutline(c, cur) {
  return c.cours.map((k, i) => `${i + 1}. ${k.title}（${k.domain}／難易度${k.difficulty}）${i === cur ? ' ← 今回' : ''}`).join('\n');
}
function docPointList(doc) {
  return doc.sections.map(s => `[${s.heading}]\n` + s.points.map(p => `${p.id}: ${p.text}`).join('\n')).join('\n');
}

/* ---------- 正規化 ---------- */
function normalizePlan(j) {
  if (!j || !arr(j.cours).length) throw new Error('コース構成を作成できませんでした。もう一度お試しください。');
  return {
    title: str(j.title, '新しいコース'),
    summary: str(j.summary),
    goal: str(j.goal),
    cours: j.cours.map((k, i) => ({
      id: uid(),
      title: str(k.title, `クール${i + 1}`),
      domain: str(k.domain, '基礎'),
      difficulty: clampInt(k.difficulty, 1, 5, 2),
      objective: str(k.objective),
      topics: arr(k.topics).map(String).slice(0, 12),
      color: COLORS[i % COLORS.length],
      in1: null, in2: null, reviewTest: null,
      progress: newProgress(),
      review: null,
    })),
  };
}
/** 1つの学習テキストに付ける図の上限（出力量と読みやすさのため） */
const figureCap = n => Math.min(5, Math.max(2, Math.ceil(n / 2)));
const rawFig = f => { try { return (typeof f === 'string' ? f : JSON.stringify(f)).slice(0, 700); } catch { return String(f).slice(0, 200); } };

/** fstat を渡すと、図表の採用/不採用の集計（実AIの診断用）が入る */
function normalizeDoc(d, prefix, fstat) {
  const secs = arr(d?.sections).filter(s => s && (s.heading || s.body));
  if (!secs.length) throw new Error('学習テキストを作成できませんでした。もう一度お試しください。');
  const fs = Object.assign(fstat || {}, { prefix, sections: secs.length, cap: figureCap(secs.length), proposed: 0, accepted: 0, rejected: [], accepts: [], capped: 0, warns: [] });
  const sections = secs.map((s, i) => {
    const points = arr(s.points).map(p => str(typeof p === 'object' ? p?.text : p).replace(/^[-・\s]+/, ''))
      .filter(Boolean).map((t, j) => ({ id: `${prefix}${i + 1}-${j + 1}`, text: t }));
    // 図表（任意）。壊れた仕様・根拠のない数値の図は捨てる
    const ins = Figure.inspect(s.figure, { text: str(s.body) + '\n' + points.map(p => p.text).join('\n') });
    let figure = null;
    if (ins.status !== 'none') {
      fs.proposed++;
      if (ins.status === 'ok') {
        if (fs.accepted >= fs.cap) { fs.capped++; fs.rejected.push({ sec: i + 1, type: ins.type, why: `上限(${fs.cap}個)超過`, raw: '' }); }
        else {
          figure = ins.fig; fs.accepted++;
          fs.accepts.push({ sec: i + 1, type: ins.type, ...(ins.stat ? { svg: ins.stat } : {}), ...(ins.fig.grounded != null ? { grounded: ins.fig.grounded } : {}) });
          ins.warn.forEach(w => fs.warns.push(`第${i + 1}節 ${ins.type}: ${w}`));
        }
      } else fs.rejected.push({ sec: i + 1, type: ins.type, why: ins.why, raw: rawFig(s.figure) });
    }
    return { heading: str(s.heading, `セクション${i + 1}`), body: str(s.body), points, figure };
  });
  if (fs.proposed) GEN.log('figures', { prefix, sections: fs.sections, proposed: fs.proposed, accepted: fs.accepted, rejected: fs.rejected.length });
  return { title: str(d.title), lead: str(d.lead), sections };
}

/** 選択肢の番号を柔軟に読む（0始まり数値 / "A" / 選択肢の文面） */
function choiceIndex(v, choices) {
  if (typeof v === 'string' && !/^\d+$/.test(v.trim())) {
    const t = v.trim();
    if (/^[A-Ha-hＡ-Ｈ]$/.test(t)) return 'ABCDEFGH'.indexOf(t.normalize('NFKC').toUpperCase());
    const i = choices.findIndex(c => Quality.fold(c) === Quality.fold(t));
    return i;
  }
  const n = parseInt(v, 10);
  return isNaN(n) ? -1 : n;
}

/** onDrop(理由) で、捨てた問題の理由を集計できる */
function normalizeQuestion(q, onDrop) {
  const drop = why => { onDrop?.(why); return null; };
  if (!q || !q.q) return drop('空');
  let text = String(q.q).trim();
  const base = { id: uid(), explanation: str(q.explanation), point: String(q.point || '').trim().toUpperCase().replace(/\s/g, '') };
  const hint = str(q.hint).slice(0, 40);
  if (hint) base.hint = hint;
  const type = String(q.type || '').toLowerCase();

  let holes = text.match(/\{\{.+?\}\}/g);
  if (!holes && (type === 'cloze' || type === 'fill')) {
    const ans = typeof q.answer === 'string' ? q.answer : arr(q.blanks)[0];
    const ph = /[（(][\s\u3000]*[）)]|＿{2,}|_{2,}|□+|■+/;
    if (ans && ph.test(text)) { text = text.replace(ph, `{{${String(ans).trim()}}}`); holes = text.match(/\{\{.+?\}\}/g); }
  }
  if (type === 'cloze' || type === 'fill' || holes) {
    if (!holes) return drop('穴埋めの形式不正');
    const blanks = holes.map(h => h.slice(2, -2).split(/[|｜]/).map(x => x.trim()).filter(Boolean));
    if (blanks.some(b => !b.length)) return drop('空欄が空');
    const iss = Quality.clozeIssues(text, blanks);
    if (iss.hard.length) return drop('穴埋め:' + iss.hard[0]);
    // 語群から選ぶ穴埋め（任意）: 3〜7語で、すべての空欄の正解が語群に含まれるときだけ採用
    let bank = arr(q.bank ?? q.wordbank ?? q.options).map(x => String(x).trim()).filter(Boolean);
    bank = [...new Map(bank.map(x => [Quality.fold(x), x])).values()];
    const inBank = b => bank.some(x => Quality.fold(x) === Quality.fold(b[0]));
    if (bank.length < 3 || bank.length > 7 || !blanks.every(inBank)) bank = [];
    return { ...base, type: 'cloze', q: text, blanks, ...(bank.length ? { bank: shuffle(bank) } : {}) };
  }

  const choices = arr(q.choices).map(c => String(c).trim()).filter(Boolean);
  if (new Set(choices.map(Quality.fold)).size !== choices.length) return drop('選択肢が重複');

  if (type === 'tf' || (!type && choices.length === 2)) {
    let isFalse;
    if (typeof q.answer === 'boolean') isFalse = !q.answer;
    else if (typeof q.answer === 'string' && !/^\d+$/.test(q.answer.trim())) {
      if (/誤|×|✕|偽|false|incorrect|いいえ/i.test(q.answer)) isFalse = true;
      else if (/正|○|〇|真|true|correct|はい/i.test(q.answer)) isFalse = false;
      else return drop('正誤の答えが不明');
    } else {
      const n = parseInt(q.answer, 10);
      if (isNaN(n) || n < 0 || n > 1) return drop('正誤の答えが不正');
      isFalse = choices.length === 2 ? /誤|×|偽/.test(choices[n]) : n === 1;
    }
    return { ...base, type: 'tf', q: text, choices: ['正しい', '誤り'], answer: isFalse ? 1 : 0 };
  }

  if (type === 'multi' || arr(q.answers).length > 1) {
    const ans = [...new Set(arr(q.answers).map(n => choiceIndex(n, choices)).filter(n => n >= 0 && n < choices.length))];
    if (choices.length < 3 || ans.length < 2 || ans.length >= choices.length) return drop('複数選択の形式不正');
    const order = shuffle(choices.map((_, i) => i));
    return {
      ...base, type: 'multi', q: text,
      choices: order.map(i => choices[i]),
      answers: ans.map(i => order.indexOf(i)).sort((a, b) => a - b),
    };
  }

  const ans = choiceIndex(q.answer, choices);
  if (choices.length < 2 || ans < 0 || ans >= choices.length) return drop('4択の形式不正');
  const order = shuffle(choices.map((_, i) => i));
  return { ...base, type: 'single', q: text, choices: order.map(i => choices[i]), answer: order.indexOf(ans) };
}
function normalizeTest(list) {
  const qs = arr(list).map(q => normalizeQuestion(q)).filter(Boolean);
  if (!qs.length) throw new Error('問題を作成できませんでした。もう一度お試しください。');
  return qs;
}

/* ============================================================
   問題生成（分割 → 検査 → 重複除去 → 不足補充 → 穴埋め検証）
   ============================================================ */
const BATCH_POINTS = 18;

/** 学習テキストを「出題用セクション」に変換 */
function sectionsOf(doc, { prefix = '', label = '', bodyMax = 0, min = 1, required = true, weak = null } = {}) {
  return doc.sections.map(s => ({
    label: `${label}${s.heading}`,
    body: bodyMax ? s.body.slice(0, bodyMax) : '',
    terms: Quality.extractTerms(s.body + '\n' + s.points.map(p => p.text).join('\n')).filter(t => !Quality.isTrivialTerm(t)),
    points: s.points.map(p => {
      const isWeak = !!weak?.[p.id];
      return { id: prefix + p.id, text: p.text, min: isWeak ? Math.max(min, 2) : min, required: weak ? isWeak : required };
    }),
  }));
}
function makeBatches(sections, maxPts = BATCH_POINTS) {
  const out = []; let cur = [], n = 0;
  for (const s of sections) {
    const m = s.points.length;
    if (cur.length && n + m > maxPts) { out.push(cur); cur = []; n = 0; }
    cur.push(s); n += m;
  }
  if (cur.length) out.push(cur);
  return out;
}
const materialOf = batch => batch.map(s =>
  `### ${s.label}\n${s.body ? s.body + '\n' : ''}チェックポイント:\n${s.points.map(p => `${p.id}: ${p.text}`).join('\n')}`).join('\n\n');

function testPrompt({ head, batch, count, idRule, extra, requireTerms, ref, clozeMax = null }) {
  const pts = batch.flatMap(s => s.points);
  const req = pts.filter(p => p.required !== false);
  const allT = [...new Set(batch.flatMap(s => s.terms))];
  const terms = requireTerms && clozeMax == null ? allT : [];
  const clozeRule = clozeMax == null ? '' : `- 【形式の配分】穴埋め（cloze）は最小限にする。この範囲での穴埋めは最大 ${clozeMax} 問まで（0問でもよい）。穴埋めにしてよいのは、この資料に固有の「重要な用語名」（専門用語・診断名・基準名・人名・重要な数値など、名称そのものを覚える価値が高いもの）だけ。意識・歩行・脳・症状・患者・データのような一般的で普遍的な語は絶対に空欄にしない。\n  穴埋め以外は、4択（single）を中心に、○×（tf）を多めに、必要に応じて複数選択（multi）で出題する（目安: 4択5割・○×3〜4割・複数選択1割・穴埋めは最小限）。\n${clozeMax > 0 && allT.length ? `  穴埋めにしてよい重要語の候補（この中から特に重要なものだけ。使わなくてよい）: ${allT.map(t => `「${t}」`).join('')}\n` : ''}`;
  return `## ${head}

## 出題の元になる学習内容
${materialOf(batch)}
${ref ? `\n## 参考（このポイントからも出題してよい）\n${ref}\n` : ''}
## タスク
上の内容から確認テストを作成してください。出題範囲は上に書かれた内容のみです。
${req.length ? `- 【必須】次のチェックポイントそれぞれについて、指定数以上の問題を作る（1つも漏らさない）: ${req.map(p => p.id + (p.min > 1 ? `（${p.min}問以上）` : '')).join('、')}` : '- チェックポイントの重要度に応じて、偏りなく出題する。'}
- 合計で ${count} 問以上にする。
${terms.length ? `- 次の重要語を、穴埋め問題の空欄にする（関連する語は1問にまとめてよい。1問あたり空欄は最大3つ。紛らわしい語は bank つきの語群選択にしてよい）: ${terms.map(t => `「${t}」`).join('')}\n  ただし、一般的・頻出で覚える価値の低い語、文脈から自明な語は空欄にせず、飛ばしてよい（無理に穴埋めにしない）。\n` : ''}${clozeRule}- point は ${idRule}。
${extra || ''}
${TEST_RULES}

## 出力JSON
{"test":[{"type":"single","q":"","choices":["","","",""],"answer":0,"explanation":"","point":""},{"type":"cloze","q":"…{{答え}}…","hint":"","explanation":"","point":""}]}`;
}

async function genTest({ head, sections, count, idRule, extra = '', ref = '', refPoints = [], avoid = [], requireTerms = false, extraBatches = [], verify = true, clozeMax = null, signal }) {
  const t0 = Date.now();
  const allPts = sections.flatMap(s => s.points);
  const valid = new Map([...allPts, ...refPoints, ...extraBatches.flatMap(e => e.batch.flatMap(s => s.points))].map(p => [p.id, p.text]));
  const stats = { drop: {}, dup: 0, partial: 0, unresolved: 0 };
  const bump = why => { stats.drop[why] = (stats.drop[why] || 0) + 1; };

  const ingest = list => {
    const out = [];
    for (const raw of list) {
      const q = normalizeQuestion(raw, bump);
      if (!q) continue;
      const hay = q.q + ' ' + q.explanation + ' ' + answerText(q);
      q.point = Quality.resolvePoint(q.point, valid, hay);
      if (!q.point) stats.unresolved++;
      out.push(q);
    }
    return out;
  };

  async function runBatch(batch, n, opt = {}, depth = 0) {
    const prompt = testPrompt({ head, batch, count: n, idRule, extra: (extra || '') + (opt.extra ? '\n' + opt.extra : ''), requireTerms: opt.requireTerms ?? requireTerms, ref,
      clozeMax: clozeMax == null ? null : (opt.clozeMax ?? Math.ceil(clozeMax * batch.reduce((s, x) => s + x.points.length, 0) / (allPts.length || 1))) });
    let j;
    try { j = await AI.json({ system: SYS, prompt, signal }, { tag: 'test' }); }
    catch (e) {
      if (e instanceof AIFormatError && batch.length > 1 && depth < 3) {
        GEN.log('split-test', { sections: batch.length });
        GEN.say('出力が長すぎたため、範囲を分けて作り直しています…');
        const mid = Math.ceil(batch.length / 2);
        const a = await runBatch(batch.slice(0, mid), Math.ceil(n / 2), opt, depth + 1);
        const b = await runBatch(batch.slice(mid), Math.max(1, Math.floor(n / 2)), opt, depth + 1);
        return [...a, ...b];
      }
      throw e;
    }
    const list = arr(j.test).slice();
    if (j.__partial) { stats.partial++; list.pop(); }   // 途切れた出力の最後の1問は不完全な可能性があるので捨てる（不足は後で補充）
    return ingest(list);
  }

  const addUnique = (qs, fresh) => {
    const { kept, removed } = Quality.dedupe(fresh, [...qs, ...avoid]);
    stats.dup += removed.length;
    return [...qs, ...kept];
  };

  /* 1) 範囲を分けて生成 */
  const batches = makeBatches(sections);
  const total = allPts.length || 1;
  let qs = [];
  for (let b = 0; b < batches.length; b++) {
    GEN.say(batches.length > 1 ? `問題を作成中…（${b + 1}/${batches.length}）` : '問題を作成中…');
    const n = batches[b].reduce((s, x) => s + x.points.length, 0);
    qs = addUnique(qs, await runBatch(batches[b], Math.max(n, Math.round(count * n / total))));
  }
  for (const eb of extraBatches) {
    GEN.say('複数範囲にまたがる問題を作成中…');
    qs = addUnique(qs, await runBatch(eb.batch, eb.count, { extra: eb.extra, requireTerms: false }));
  }

  /* 2) 不足の補充（未出題ポイント・重要語）最大2回 */
  const reqPts = allPts.filter(p => p.required !== false).map(p => ({ id: p.id, min: p.min || 1 }));
  const allTerms = requireTerms ? [...new Set(sections.flatMap(s => s.terms))] : [];
  for (let round = 0; round < 2; round++) {
    const missP = Quality.missingPoints(qs, reqPts);
    // 重要語の取りこぼしは「3語以上」あるときだけ補充する（一般的な語を無理に穴埋めにさせない）
    const missT0 = allTerms.filter(t => !Quality.termCovered(t, qs));
    const missT = missT0.length >= 3 ? missT0 : [];
    if (!missP.length && !missT.length) break;
    GEN.say(`不足分を補充中…（未出題 ${missP.length}ポイント／重要語 ${missT.length}語）`);
    GEN.log('fill', { round, missP: missP.length, missT: missT.length });
    const missIds = new Set(missP.map(p => p.id));
    const subs = sections.map(s => ({
      ...s,
      terms: s.terms.filter(t => missT.includes(t)),
      points: s.points.map(p => ({ ...p, required: missIds.has(p.id) })),
    })).filter(s => s.terms.length || s.points.some(p => p.required));
    const need = missP.length + Math.ceil(missT.length / 2);
    for (const batch of makeBatches(subs)) {
      qs = addUnique(qs, await runBatch(batch, Math.max(need, 2), { requireTerms: true, clozeMax: 0, extra: '- これは不足分の補充です。上で【必須】とされたものだけを確実に出題する。' }));
    }
  }

  /* 3) 問題数が足りなければ、出題の薄いポイントから追加 */
  if (qs.length < count * 0.85 && allPts.length) {
    const cnt = new Map();
    qs.forEach(q => cnt.set(q.point, (cnt.get(q.point) || 0) + 1));
    const thin = [...allPts].sort((a, b) => (cnt.get(a.id) || 0) - (cnt.get(b.id) || 0)).slice(0, 14);
    const ids = new Set(thin.map(p => p.id));
    const subs = sections.map(s => ({ ...s, terms: [], points: s.points.filter(p => ids.has(p.id)).map(p => ({ ...p, required: false })) })).filter(s => s.points.length);
    GEN.say('問題を追加中…');
    for (const batch of makeBatches(subs)) {
      qs = addUnique(qs, await runBatch(batch, count - qs.length, { requireTerms: false, clozeMax: 0, extra: '- 既に出題済みの内容とは別の角度・別の形式で出題する。' }));
    }
  }

  /* 3.5) 穴埋めの上限（clozeMax指定時）: 超えた分は、同じポイントに他の問題がある穴埋めから捨てる */
  if (clozeMax != null) {
    const cl = qs.filter(q => q.type === 'cloze');
    let over = cl.length - clozeMax;
    for (const q of cl.slice().reverse()) {
      if (over <= 0) break;
      if (qs.some(o => o !== q && o.point === q.point && o.type !== 'cloze')) { qs = qs.filter(o => o !== q); over--; bump('穴埋めの上限超過'); }
    }
  }

  /* 4) 穴埋めの答えが一意か、AIにもう一度確認させる */
  let verifyStat = null;
  if (verify && Settings.verifyCloze !== false) verifyStat = await verifyClozes(qs, valid, signal);
  if (verifyStat) qs = verifyStat.qs;

  /* 5) 学習テキストの順に並べる */
  const order = new Map([...valid.keys()].map((id, i) => [id, i]));
  qs = qs.map((q, i) => ({ q, i })).sort((a, b) => ((order.get(a.q.point) ?? 9999) - (order.get(b.q.point) ?? 9999)) || a.i - b.i).map(x => x.q);

  const missP = Quality.missingPoints(qs, reqPts);
  const missT = allTerms.filter(t => !Quality.termCovered(t, qs));
  const qa = {
    at: Date.now(), ms: Date.now() - t0, requested: count, got: qs.length,
    points: { total: reqPts.length, missing: missP.length, missingIds: missP.map(p => p.id).slice(0, 20) },
    terms: { total: allTerms.length, missing: missT.length, missingList: missT.slice(0, 20) },
    types: qs.reduce((m, q) => ((m[q.type] = (m[q.type] || 0) + 1), m), {}),
    dropped: stats.drop, dup: stats.dup, partial: stats.partial, unresolved: stats.unresolved,
    verify: verifyStat ? verifyStat.stat : null,
    calls: GEN.events.filter(e => e.t >= t0 && e.type === 'call').length,
  };
  GEN.log('test-done', { head, ...qa });
  if (!qs.length) throw new Error('問題を作成できませんでした。もう一度お試しください。');
  return { qs, qa };
}

/** 穴埋めの別解を補い、答えが一意に決まらない問題は直す／捨てる */
async function verifyClozes(qs, valid, signal) {
  const cl = qs.filter(q => q.type === 'cloze');
  const stat = { checked: 0, ambiguous: 0, fixed: 0, dropped: 0, alts: 0, failed: 0, trivial: 0 };
  if (!cl.length) return { qs, stat };
  const byId = new Map(cl.map((q, i) => [`c${i + 1}`, q]));
  const drop = new Set();
  const triv = new Set();   // 答えが一般的すぎる穴埋め（他に同じポイントの問題があれば捨てる）
  const CH = 30;
  for (let i = 0; i < cl.length; i += CH) {
    const chunk = cl.slice(i, i + CH);
    GEN.say(`穴埋めの答えが一意か確認中…（${Math.min(i + CH, cl.length)}/${cl.length}）`);
    const list = chunk.map((q, j) => `c${i + j + 1}: ${q.q}${q.hint ? `　（ヒント: ${q.hint}）` : ''}`).join('\n');
    const prompt = `## 穴埋め問題の品質チェック
次の穴埋め問題は {{正解|別解}} の形式で空欄と正解が書かれています。各問題を検査してください。
1. 文脈（とヒント）だけから、空欄に入る語が1つに決まるか。同じ分野の別の語・別の概念を入れても文が成立するなら ambiguous=true。
2. 正解と同じ意味で認めるべき表記（略称・英語表記・ひらがな表記・別名）があれば、空欄ごとの配列で alts に挙げる（無ければ []）。
3. ambiguous=true の場合は、正解を変えずに答えが1つに決まるよう問題文を直した fix を出す（空欄の数と正解は同じ。{{ }} は維持。hintで手がかりを足してもよい）。ambiguous=false なら fix は null。
4. 空欄の答えが「その分野を学ぶ人なら誰でも知っている一般的・頻出の語」（例：意識、脳、中枢神経系、患者、症状、データ）で、答えさせても学びにならない場合は trivial=true。その分野に固有の専門用語・診断名・基準・数値・区別が必要な語なら trivial=false。

## 問題
${list}

## 出力JSON
{"checks":[{"id":"c1","ambiguous":false,"trivial":false,"alts":[["別解"]],"fix":null},{"id":"c2","ambiguous":true,"trivial":false,"alts":[],"fix":{"q":"…{{正解}}…","hint":"…"}}]}`;
    let res;
    try { res = await AI.json({ system: SYS, prompt, signal }, { tag: 'verify', retry: 0 }); }
    catch (e) {
      if (e.name === 'AbortError') throw e;
      stat.failed++; GEN.log('verify-fail', { msg: e.message }); continue;
    }
    for (const ck of arr(res.checks)) {
      const q = byId.get(String(ck.id).trim().toLowerCase());
      if (!q) continue;
      stat.checked++;
      arr(ck.alts).forEach((list, j) => {
        if (!q.blanks[j]) return;
        for (const a of arr(Array.isArray(list) ? list : [list]).map(x => String(x).trim()).filter(Boolean)) {
          if (a.length > 14 || q.blanks[j].some(x => Quality.fold(x) === Quality.fold(a)) || q.blanks[j].length >= 6) continue;
          q.blanks[j].push(a); stat.alts++;
        }
      });
      if (ck.trivial === true) { triv.add(q); stat.trivial++; }
      if (ck.ambiguous === true) {
        stat.ambiguous++;
        const f = ck.fix && ck.fix.q ? normalizeQuestion({ type: 'cloze', q: ck.fix.q, hint: ck.fix.hint || q.hint, explanation: q.explanation, point: q.point }) : null;
        const same = f && f.blanks.length === q.blanks.length && f.blanks.every((b, j) => Quality.fold(b[0]) === Quality.fold(q.blanks[j][0]));
        if (same) { q.q = f.q; q.hint = f.hint; q.blanks = f.blanks.map((b, j) => [...new Set([...b, ...q.blanks[j]])]); stat.fixed++; }
        else drop.add(q);
      }
    }
  }
  const kept = [];
  for (const q of qs) {
    if (triv.has(q) && !drop.has(q) && qs.some(o => o !== q && !drop.has(o) && !triv.has(o) && o.point === q.point)) { stat.dropped++; continue; }
    if (drop.has(q) && qs.some(o => o !== q && !drop.has(o) && o.point === q.point)) { stat.dropped++; continue; }
    if (drop.has(q)) q.warn = 'ambiguous';
    kept.push(q);
  }
  return { qs: kept, stat };
}

/* ============================================================
   学習テキスト生成（1回で作る → 崩れ/途切れならセクションごとに分割）
   ============================================================ */
const DOC_JSON = '{"input":{"title":"テキストのタイトル","lead":"導入文(80字以内)","sections":[{"heading":"","body":"","points":[""],"figure":null}]}}';

async function genDoc({ ctx, task, nSections, sources, signal, label }) {
  let single = null;
  try {
    single = await AI.json({ system: SYS, prompt: `${ctx}\n\n## タスク\n${task}\n${FORMAT_RULES}\n${FIGURE_RULES}\n\n## 出力JSON\n${DOC_JSON}`, sources, signal }, { tag: 'doc' });
  } catch (e) { if (!(e instanceof AIFormatError)) throw e; }
  if (single && !single.__partial && arr(single.input?.sections).length) return single.input;
  GEN.log('doc-split', { label, why: single ? 'partial' : 'badjson' });
  return splitDoc({ ctx, task, nSections, sources, signal });
}

async function splitDoc({ ctx, task, nSections, sources, signal }) {
  GEN.say('出力が長いため、セクションごとに分けて作成します…');
  const o = await AI.json({
    system: SYS, sources, signal,
    prompt: `${ctx}\n\n## タスク\n${task}\nまず、この学習テキストの「セクション構成」だけを作成してください（本文はまだ書かない）。セクション数は${nSections}個。\n${TONE_RULE}\n\n## 出力JSON\n{"title":"テキストのタイトル","lead":"導入文(80字以内)","outline":[{"heading":"","gist":"このセクションで扱う内容(60字以内)"}]}`,
  }, { tag: 'outline' });
  const outline = arr(o.outline).filter(x => x && x.heading);
  if (!outline.length) throw new AIFormatError('セクション構成を作成できませんでした。');
  const outlineText = outline.map((x, i) => `${i + 1}. ${x.heading} — ${str(x.gist)}`).join('\n');
  const sections = [];
  const STEP = 2;
  for (let a = 0; a < outline.length; a += STEP) {
    const idx = outline.slice(a, a + STEP).map((_, j) => a + j);
    GEN.say(`セクション ${idx[0] + 1}〜${idx[idx.length - 1] + 1} / ${outline.length} を作成中…`);
    const ask = list => `${ctx}\n\n## 学習テキスト全体のセクション構成\n${outlineText}\n\n## タスク\n${task}\n上の構成のうち、セクション ${list.map(i => i + 1).join('、')} だけの本文とチェックポイントを作成してください（見出しは構成のとおり）。\n${FORMAT_RULES}\n${FIGURE_RULES}\n\n## 出力JSON\n{"sections":[{"heading":"","body":"","points":[""],"figure":null}]}`;
    let got;
    try { got = arr((await AI.json({ system: SYS, prompt: ask(idx), sources, signal }, { tag: 'section' })).sections); }
    catch (e) {
      if (!(e instanceof AIFormatError) || idx.length < 2) throw e;
      got = [];
      for (const i of idx) got.push(...arr((await AI.json({ system: SYS, prompt: ask([i]), sources, signal }, { tag: 'section1' })).sections));
    }
    sections.push(...got);
  }
  return { title: o.title, lead: o.lead, sections };
}

/* ---------- コース設計 ---------- */
async function genPlan({ goal, intensity, sources, signal }) {
  const I = INTENSITY[intensity];
  const prompt = `## 学習者の情報
学びたいもの: 上記の「学習者の入力テキスト」および添付資料
学習者の目標: ${goal || '（未指定。内容から適切に設定）'}
学習強度: ${I.label}（${I.desc}）

## タスク
学ぶ内容全体を分析し、学習コースを設計してください。
内容を「領域（テーマ）」と「難易度」に応じて ${I.cours} 個のクールに分割し、基礎→応用の順に並べます。
資料の分量が少なければクール数を少なめに、多ければ多めにしてください。
各クールは「Input① → ミニテスト → Input② → 本テスト」の順に学習します。1クールの学習テキストはA4で複数枚になってもよいので、無理に詰め込まず内容のまとまりで分けてください。
資料の内容に漏れが出ないよう、各クールの topics に扱う内容を具体的に挙げてください（全クールで資料全体を網羅すること）。

## 出力JSON
{"title":"コース名(20字以内)","summary":"コース概要(80字以内)","goal":"到達目標(60字以内)","cours":[{"title":"クール名(20字以内)","domain":"領域名(10字以内)","difficulty":1〜5の整数,"objective":"このクールの到達目標(50字以内)","topics":["扱うトピック"]}]}`;
  GEN.say('内容を分析してコースを設計中…');
  return normalizePlan(await AI.json({ system: SYS, prompt, sources, signal }, { tag: 'plan' }));
}

async function genPartA(c, k, signal) {
  const I = INTENSITY[c.intensity], cour = c.cours[k];
  const sources = await loadSources(c.id);
  const ctx = `## コース「${c.title}」
到達目標: ${c.goal}
学習強度: ${I.label}（詳しさ: ${I.depth}）
全クール構成:
${courOutline(c, k)}

## 今回: 第${k + 1}クール「${cour.title}」
領域: ${cour.domain} ／ 難易度: ${cour.difficulty}/5
到達目標: ${cour.objective}
トピック: ${cour.topics.join('、')}`;
  const task = `このクールの「Input①（基礎の学習テキスト）」を作成してください。他のクールの範囲には踏み込まないこと。
- A4の学習プリントとして読む想定。${I.sections}個のセクションで構成（A4で複数枚になってよい。内容は省略せず十分に説明する）。
- 各セクション: heading(見出し)、body(本文)、points(このセクションで必ず押さえるべきチェックポイントを${I.points}個。後で1つずつ確認テストになる)。`;
  GEN.say(`第${k + 1}クールの学習テキストを作成中…`);
  const figA = {};
  const doc = normalizeDoc(await genDoc({ ctx, task, nSections: I.sections, sources, signal, label: `A${k + 1}` }), 'A', figA);
  const { qs, qa } = await genTest({
    head: `第${k + 1}クール「${cour.title}」ミニテスト（Input①の確認）`,
    sections: sectionsOf(doc, { bodyMax: 2500 }),
    count: I.mini,
    idRule: 'チェックポイントID（"A1-2" の形式。資料の「チェックポイント:」に書かれたIDをそのまま）',
    requireTerms: false,
    clozeMax: Math.max(1, Math.round(I.mini * 0.12)),   // ミニテストの穴埋めは最小限（重要な用語名だけ）
    signal,
  });
  doc.test = qs;
  cour.in1 = doc;
  cour.qa = { ...(cour.qa || {}), mini: qa, figA };
}

async function genPartB(c, k, signal) {
  const I = INTENSITY[c.intensity], cour = c.cours[k], pr = cour.progress;
  const sources = await loadSources(c.id);
  const wrongQs = arr(pr.mini?.wrongIds).map(id => cour.in1.test.find(q => q.id === id)).filter(Boolean);
  const unsure = cour.in1.sections.flatMap(s => s.points).filter(p => (pr.points[p.id] || 0) > 0 && pr.points[p.id] < 3);
  const ctx = `## コース「${c.title}」
到達目標: ${c.goal}
学習強度: ${I.label}（詳しさ: ${I.depth}）
全クール構成:
${courOutline(c, k)}

## 今回: 第${k + 1}クール「${cour.title}」（領域: ${cour.domain} ／ 難易度: ${cour.difficulty}/5）
到達目標: ${cour.objective}

## Input①で学んだポイント
${docPointList(cour.in1)}

## ミニテストの結果: ${pr.mini ? `${pr.mini.correct}/${pr.mini.total}問正解` : '未実施'}
${wrongQs.length ? '誤答した問題:\n' + wrongQs.map(q => `- ${plainQ(q)}（正解: ${answerText(q)}／ポイント ${q.point}）`).join('\n') : '誤答なし'}
${unsure.length ? '学習者が「あいまい/まだ」と自己評価したポイント:\n' + unsure.map(p => `- ${p.id}: ${p.text}`).join('\n') : ''}`;
  const task = `「Input②（発展・定着の学習テキスト）」を作成してください。
- Input①を踏まえ、応用・具体例・関連知識・よくある誤解へ発展させる。Input①の単純な繰り返しは避ける。
- 誤答・あいまいなポイントがあれば、別の角度から丁寧に解説し直すセクションを必ず含める。
- ${I.sections}個のセクション（A4で複数枚になってよい）。各セクションに points を${I.points}個。`;
  GEN.say('Input② を作成中…');
  const figB = {};
  const doc = normalizeDoc(await genDoc({ ctx, task, nSections: I.sections, sources, signal, label: `B${k + 1}` }), 'B', figB);
  const prevList = cour.in1.test.slice(0, 40).map(q => '  · ' + plainQ(q)).join('\n');
  const { qs, qa } = await genTest({
    head: `第${k + 1}クール「${cour.title}」本テスト（Input①＋②の総合）`,
    sections: sectionsOf(doc, { bodyMax: 2500 }),
    ref: docPointList(cour.in1),
    refPoints: cour.in1.sections.flatMap(s => s.points),
    count: I.main,
    idRule: 'チェックポイントID（Input②は "B1-2"、Input①は "A2-1" の形式。資料に書かれたIDをそのまま）',
    requireTerms: true,
    avoid: cour.in1.test,
    extra: `- Input②の全チェックポイントを必ず網羅する。そのうえで、参考として挙げたInput①のポイントからも重要なものを出題する。
- 半分以上は応用・思考型にする。
- 次のミニテストと同じ問題は避ける:\n${prevList}
${wrongQs.length ? '- ミニテストで誤答した内容は、形式を変えて再度出題する。' : ''}`,
    signal,
  });
  doc.test = qs;
  cour.in2 = doc;
  cour.qa = { ...(cour.qa || {}), main: qa, figB };
}

/** 総まとめ：クールごとに分割して全チェックポイントを網羅 ＋ 複数クールにまたがる統合問題 */
async function genFinal(c, signal) {
  const I = INTENSITY[c.intensity];
  const sections = c.cours.flatMap((k, i) => [k.in1, k.in2].filter(Boolean).flatMap((d, di) =>
    sectionsOf(d, { prefix: `${i + 1}:`, label: `第${i + 1}クール「${k.title}」 ${di ? 'Input②' : 'Input①'}: ` })));
  const mixed = [];
  const maxSec = Math.max(...c.cours.map(k => Math.max(k.in1?.sections.length || 0, k.in2?.sections.length || 0)));
  for (let s = 0; s < maxSec && mixed.length < 40; s++) {
    c.cours.forEach((k, i) => [k.in1, k.in2].forEach((d, di) => {
      const sec = d?.sections[s];
      if (sec && sec.points[0] && mixed.length < 40) mixed.push({ id: `${i + 1}:${sec.points[0].id}`, text: `［第${i + 1}クール］${sec.points[0].text}`, required: false });
    }));
  }
  const nMix = Math.max(3, Math.round(I.final * 0.3));
  const { qs, qa } = await genTest({
    head: `コース「${c.title}」総まとめテスト（到達目標: ${c.goal}）`,
    sections,
    count: I.final,
    idRule: '最も関連するチェックポイントIDを "クール番号:ポイントID" 形式で、資料に書かれたとおりに（例: "2:B1-3"）',
    extra: '- 各クールの重要語のうち、覚える価値の高い語だけを穴埋めで出題する（一般的で頻出の語は穴埋めにしない）。',
    extraBatches: [{
      batch: [{ label: '全クールの代表ポイント', body: '', terms: [], points: mixed }],
      count: nMix,
      extra: `- 【統合問題】複数のクールの知識を組み合わせて考える問題を ${nMix} 問作る（point は主に関係するポイントを1つ）。`,
    }],
    signal,
  });
  return { test: qs, qa };
}

async function genReviewTest(c, k, signal) {
  const I = INTENSITY[c.intensity], cour = c.cours[k], pr = cour.progress;
  const weak = pr.weak || {};
  const all = [
    ...sectionsOf(cour.in1, { label: 'Input①: ', bodyMax: 1200, weak }),
    ...(cour.in2 ? sectionsOf(cour.in2, { label: 'Input②: ', bodyMax: 1200, weak }) : []),
  ];
  const hasWeak = s => s.points.some(p => p.required);
  let pick = all.filter(hasWeak);
  const rest = shuffle(all.filter(s => !hasWeak(s)));
  while (pick.length < all.length && pick.flatMap(s => s.points).length < 12) pick.push(rest.shift());
  pick = pick.filter(Boolean);
  const weakN = Object.keys(weak).length;
  GEN.say('復習用の新しい問題を作成中…');
  const { qs, qa } = await genTest({
    head: `第${k + 1}クール「${cour.title}」復習テスト`,
    sections: pick,
    count: I.main,
    idRule: 'チェックポイントID（"A1-2" や "B2-1" の形式。資料に書かれたIDをそのまま）',
    extra: `- 苦手なポイント（${weakN ? Object.keys(weak).join(', ') : 'なし'}）を重点的に、複数の形式で繰り返し出題する。
- 以前と同じ知識を問う場合も、問い方・形式・具体例を変える。`,
    signal,
  });
  cour.qa = { ...(cour.qa || {}), rtest: qa };
  return qs;
}

/** 苦手ポイントの新問題を追加生成（再出題用）。list: [{k, pid, text}] */
async function genPointQuestions(c, list, signal) {
  const byK = new Map();
  list.forEach(w => (byK.get(w.k) || byK.set(w.k, []).get(w.k)).push(w));
  const sections = [...byK].map(([k, ws]) => ({
    label: `第${k + 1}クール「${c.cours[k].title}」`, body: '', terms: [],
    points: ws.map(w => ({ id: `${k + 1}:${w.pid}`, text: w.text, min: 2, required: true })),
  }));
  GEN.say('苦手ポイントの新しい問題を作成中…');
  const { qs } = await genTest({
    head: `コース「${c.title}」苦手ポイントの再出題用問題`,
    sections, count: list.length * 2,
    idRule: '最も関連するチェックポイントIDを "クール番号:ポイントID" 形式で、資料に書かれたとおりに',
    extra: '- 学習者が間違えたポイントです。これまでと違う角度・具体例・形式で、理解を確かめる問題にする。',
    verify: true, signal,
  });
  let n = 0;
  for (const q of qs) {
    const m = String(q.point).match(/^(\d+):(.+)$/);
    if (!m || !c.cours[+m[1] - 1]) continue;
    const cour = c.cours[+m[1] - 1];
    (cour.extraQ ||= []).push({ ...q, point: m[2] });
    n++;
  }
  return n;
}

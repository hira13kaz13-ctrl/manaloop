'use strict';
/* AIの「よくある失敗」を再現するモックAPI（Gemini形式）。実キーなしで生成パイプラインを検証する。
   MOCK.faults で有効化:
     fence         … 出力をコードフェンスで囲む
     trailing      … 末尾カンマ・生改行・不正エスケープを混ぜる（学習テキスト）
     truncDocOnce  … 学習テキストの1回目を途中で切る（MAX_TOKENS）
     truncTestOnce … 問題の1回目を途中で切る
     skipPoints    … チェックポイントの1/3を（初回のみ）出題しない
     skipTerms     … 重要語の穴埋めを（初回のみ）出さない
     dupes         … 同じ問題を重複して出す
     leak          … 答えが問題文に出ている穴埋めを混ぜる
     badIds        … pointを "a1-2" "第1クール B1-3" など崩す
     ambiguous     … あいまいな穴埋めを混ぜる（検証パスで直させる）
     badJsonOnce   … 最初の1回だけ壊れたJSONを返す */
const MOCK = { faults: {}, calls: [], used: {} };
const once = k => (MOCK.used[k] ? false : (MOCK.used[k] = true));

const TERMS = ['平均値', '中央値', '最頻値', '分散', '標準偏差', '偏差', '正規分布', '標本', '母集団', '信頼区間', 'p値', '効果量', '相関係数', '回帰直線', '帰無仮説', '有意水準'];
let termCursor = 0;
const nextTerm = () => TERMS[termCursor++ % TERMS.length];
const rnd = n => Array.from({ length: n }, () => String.fromCharCode(0x3042 + Math.floor(Math.random() * 70))).join('');

function mockDoc(prefix, nSec, nPts) {
  const sections = [];
  for (let i = 0; i < nSec; i++) {
    const ts = [nextTerm(), nextTerm(), nextTerm(), nextTerm()];
    sections.push({
      heading: `${prefix}セクション${i + 1}`,
      body: `${ts.map(t => `**${t}**はデータ分析で重要な概念である。`).join('\n')}\n\n- ${ts[0]}と${ts[1]}の違いを押さえる\n\n> 補足: 例を使って確認する。\n\n| 項目 | 内容 |\n|---|---|\n| ${ts[2]} | 説明 |`,
      points: Array.from({ length: nPts }, (_, j) => `**${ts[j % 4]}**は概念${i + 1}-${j + 1}を表す`),
      // 図表は任意。先頭は正しい図、2番目は壊れた図(捨てられるべき)、あとは null
      figure: i === 0 ? { type: 'flow', title: '流れ', nodes: [ts[0], ts[1], ts[2]] } : i === 1 ? { type: 'bar', labels: ['a'], values: ['x'] } : null,
    });
  }
  return { input: { title: `${prefix}テキスト`, lead: '導入です。', sections } };
}

const resp = (text, finish = 'STOP') => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: finish }] }), { status: 200, headers: { 'content-type': 'application/json' } });
const fenced = s => (MOCK.faults.fence ? '```json\n' + s + '\n```' : s);

function buildTest(prompt) {
  const m = prompt.match(/【必須】次のチェックポイントそれぞれについて.*?: (.+)\n/);
  const ids = m ? m[1].split('、').map(x => x.replace(/（.*?）/, '').trim()) : [];
  const mins = {};
  if (m) m[1].split('、').forEach(x => { const mm = x.match(/^(.+?)（(\d+)問以上）/); if (mm) mins[mm[1]] = +mm[2]; });
  const tm = prompt.match(/重要語は、すべて穴埋め問題の空欄にする.*?: (.+)\n/);
  const terms = tm ? [...tm[1].matchAll(/「(.+?)」/g)].map(x => x[1]) : [];
  const countM = prompt.match(/合計で (\d+) 問以上/);
  const want = countM ? +countM[1] : 8;
  const filling = prompt.includes('不足分の補充');
  const keep = ids.filter((id, i) => !(MOCK.faults.skipPoints && !filling && i % 3 === 1));
  const out = [];
  let n = 0;
  const idStr = id => {
    if (!MOCK.faults.badIds) return id;
    const k = n++ % 4;
    return k === 0 ? id.toLowerCase() : k === 1 ? '第1クール ' + id.replace(/^\d+:/, '') : k === 2 ? id.replace('-', '－') : id;
  };
  keep.forEach((id, i) => {
    const t = terms[i % Math.max(1, terms.length)] || nextTerm();
    out.push({ type: 'cloze', q: `${rnd(9)}を扱う${id}の解説で「${rnd(8)}」とされる統計用語は{{${t}}}である。`, hint: `${t.length}文字`, explanation: '説明', point: idStr(id) });
    out.push({ type: 'single', q: `${id}に関する次の記述のうち正しいものはどれか。${rnd(14)}`, choices: ['正しい記述' + rnd(3), '誤り1' + rnd(3), '誤り2' + rnd(3), '誤り3' + rnd(3)], answer: 0, explanation: '説明', point: idStr(id) });
    if ((mins[id] || 1) > 1) out.push({ type: 'tf', q: `${rnd(12)}は${id}に関する記述である。`, answer: i % 2, explanation: '説明', point: idStr(id) });
  });
  terms.forEach((t, i) => {
    if (MOCK.faults.skipTerms && !filling) return;
    out.push({ type: 'cloze', q: `${rnd(10)}という文脈で「${rnd(8)}」を意味する語は{{${t}}}である。`, hint: '用語', explanation: '説明', point: ids[i % Math.max(1, ids.length)] || '' });
  });
  if (MOCK.faults.dupes && out.length > 1) out.push({ ...out[0] }, { ...out[1] });
  if (MOCK.faults.leak) out.push({ type: 'cloze', q: `平均値は、すべての値を合計してデータ数で割った値であり、平均値を{{平均値}}という。`, hint: '用語', explanation: '', point: ids[0] || '' });
  if (MOCK.faults.ambiguous) out.push({ type: 'cloze', q: `${rnd(10)}のばらつきを表す指標である{{分散}}は、偏差の2乗の平均である（あいまい検証用）。`, hint: '', explanation: '', point: ids[0] || '' });
  while (out.length < want) out.push({ type: 'tf', q: `${rnd(16)}の記述は正しい。`, answer: 0, explanation: '', point: ids[out.length % Math.max(1, ids.length)] || '' });
  return { test: out };
}

window.fetch = async (url, init) => {
  if (!String(url).includes('generativelanguage')) return new Response('{}', { status: 404 });
  const b = JSON.parse(init.body);
  const prompt = b.contents[0].parts.at(-1).text;
  const f = MOCK.faults;
  await new Promise(r => setTimeout(r, 3));
  MOCK.calls.push(prompt.slice(0, 80).replace(/\n/g, ' '));

  if (prompt.includes('{"ok":true}')) return resp('{"ok":true}');

  if (prompt.includes('学習コースを設計')) {
    return resp(fenced(JSON.stringify({ title: 'モック統計コース', summary: '概要', goal: '目標', cours: [
      { title: 'クールA', domain: '基礎', difficulty: 1, objective: 'x', topics: ['平均'] },
      { title: 'クールB', domain: '応用', difficulty: 3, objective: 'y', topics: ['推定'] }] })));
  }
  if (prompt.includes('穴埋め問題の品質チェック')) {
    const rows = [...prompt.matchAll(/^(c\d+): (.+)$/gm)];
    const checks = rows.map(([, id, text]) => {
      const amb = /あいまい検証用/.test(text);
      const fixQ = text.replace(/　（ヒント.*$/, '').replace('（あいまい検証用）', '').replace('データ', '').replace('を表す指標である', 'を表す、偏差の2乗の平均として定義される指標である');
      return { id, ambiguous: amb, alts: [], fix: amb ? { q: fixQ, hint: '2文字・散布度' } : null };
    });
    return resp(fenced(JSON.stringify({ checks })));
  }
  if (prompt.includes('「セクション構成」だけ')) {
    return resp(fenced(JSON.stringify({ title: '分割テキスト', lead: '導入', outline: Array.from({ length: 4 }, (_, i) => ({ heading: `分割セクション${i + 1}`, gist: '要点' })) })));
  }
  if (prompt.includes('だけの本文とチェックポイントを作成')) {
    const ms = prompt.match(/セクション ([\d、]+) だけ/);
    const idx = ms ? ms[1].split('、').map(Number) : [1];
    const d = mockDoc('分割', idx.length, 3).input.sections.map((s, i) => ({ ...s, heading: `分割セクション${idx[i]}` }));
    return resp(fenced(JSON.stringify({ sections: d })));
  }
  if (prompt.includes('"input"')) {
    const isB = prompt.includes('Input②（発展');
    const doc = mockDoc(isB ? 'B' : 'A', isB ? 3 : 4, 3);
    const text = JSON.stringify(doc);
    if (f.truncDocOnce && once('truncDoc')) return resp(text.slice(0, Math.floor(text.length * 0.6)), 'MAX_TOKENS');
    if (f.badJsonOnce && once('badJson')) return resp('{"input": {"title": "壊れた" "sections": [');
    if (f.trailing) return resp(text.replace('導入です。', '導入です。\n改行"引用"で\\(x)').replace(/\]\}\}$/, '],}},'));
    return resp(fenced(text));
  }
  if (prompt.includes('確認テストを作成')) {
    const text = JSON.stringify(buildTest(prompt));
    if (f.truncTestOnce && once('truncTest')) return resp(text.slice(0, Math.floor(text.length * 0.55)), 'MAX_TOKENS');
    return resp(fenced(text));
  }
  return resp('{}');
};

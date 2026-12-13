'use strict';

const PROVIDERS = {
  gemini: {
    label: 'Google Gemini',
    defaultModel: 'gemini-3.5-flash-lite',   // 提供終了(404)の場合は自動で使えるモデルを探して切り替える
    keyUrl: 'https://aistudio.google.com/apikey',
    note: '無料枠あり。PDF・写真をそのまま読めます（おすすめ）',
    maxOut: 65536,
  },
  claude: {
    label: 'Anthropic Claude',
    defaultModel: 'claude-sonnet-4-5',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    note: '日本語の文章が丁寧。PDF・写真に対応',
    maxOut: 20000,
  },
  openai: {
    label: 'OpenAI (ChatGPT)',
    defaultModel: 'gpt-4.1-mini',
    keyUrl: 'https://platform.openai.com/api-keys',
    note: 'PDF・写真に対応',
    maxOut: 16000,
  },
};

const hasKey = () => !!PROVIDERS[Settings.provider]?.noKey || !!(Settings.keys[Settings.provider] || '').trim();
const currentModel = () => (Settings.models[Settings.provider] || '').trim() || PROVIDERS[Settings.provider].defaultModel;

/** 出力が上限で途切れた／JSONが壊れていた場合のエラー */
class AIFormatError extends Error {
  constructor(msg, { truncated = false, text = '' } = {}) { super(msg); this.name = 'AIFormatError'; this.truncated = truncated; this.text = text; }
}

const sleep = (ms, signal) => new Promise((res, rej) => {
  const h = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(h); rej(new DOMException('aborted', 'AbortError')); }, { once: true });
});

/** 一時的なエラー（混雑・レート制限・ネットワーク）は自動で再試行する */
async function postJSON(url, headers, body, signal) {
  const waits = [2500, 6000, 14000];
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      if (attempt < waits.length) { await sleep(waits[attempt], signal); continue; }
      throw new Error('通信に失敗しました（ネットワーク接続を確認してください）: ' + e.message);
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    if ([429, 500, 502, 503, 504, 529].includes(res.status) && attempt < waits.length) {
      GEN.log('retry', { status: res.status, attempt: attempt + 1 });
      GEN.say(`AIが混み合っています。再試行中…（${attempt + 1}/${waits.length}）`);
      await sleep(waits[attempt], signal);
      continue;
    }
    const msg = data?.error?.message || data?.message || res.statusText;
    const err = new Error(`APIエラー (${res.status}): ${msg}`);
    err.status = res.status;
    throw err;
  }
}

/** Geminiのモデルは入れ替わりが早い（古いモデルは新規ユーザーに提供終了になる）。
 *  利用可能な flash 系の安定版を一覧から探し、新しい順（同世代は通常版→lite）に返す。 */
async function geminiCandidates(key, exclude, signal) {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key }, signal });
  const j = await res.json().catch(() => ({}));
  const ver = n => parseFloat((n.match(/^gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  return arr(j.models)
    .filter(m => arr(m.supportedGenerationMethods).includes('generateContent'))
    .map(m => String(m.name || '').replace(/^models\//, ''))
    .filter(n => /^gemini-\d+(\.\d+)?-flash(-lite)?$/.test(n) && !exclude.includes(n))
    .sort((a, b) => (ver(b) - ver(a)) || ((a.includes('lite') ? 1 : 0) - (b.includes('lite') ? 1 : 0)));
}

/* ---------- 壊れたJSONの修復 ----------
   ・コードフェンス／前置きの除去 ・末尾カンマ ・文字列内の生改行 ・不正なバックスラッシュ
   ・文字列内のエスケープされていない " ・出力が途中で切れた場合は、完結している部分までを救出 */
function repairJSON(src) {
  const s = String(src || '');
  let i = s.search(/[{[]/);
  if (i < 0) return null;
  let out = '', inStr = false, isKey = false, snap = null;
  const stack = [];
  const top = () => stack[stack.length - 1];
  const mark = () => { snap = { len: out.length, close: stack.map(t => (t.t === '{' ? '}' : ']')).reverse().join('') }; };
  const valueDone = () => { const t = top(); if (t && t.t === '{') t.expect = 'comma'; mark(); };
  const stripComma = () => { out = out.replace(/,\s*$/, ''); };
  for (; i < s.length;) {
    const ch = s[i];
    if (inStr) {
      if (ch === '\\') {
        const n = s[i + 1];
        if (n === undefined) { i++; continue; }
        if ('"\\/bfnrt'.includes(n)) { out += ch + n; i += 2; continue; }
        if (n === 'u' && /^[0-9a-fA-F]{4}$/.test(s.substr(i + 2, 4))) { out += s.substr(i, 6); i += 6; continue; }
        out += '\\\\'; i++; continue;
      }
      if (ch === '"') {
        const rest = s.slice(i + 1).match(/^\s*(.)/);
        if (rest && !',}]:'.includes(rest[1])) { out += '\\"'; i++; continue; }
        inStr = false; out += ch; i++;
        if (isKey) top().expect = 'colon'; else valueDone();
        continue;
      }
      if (ch === '\n') { out += '\\n'; i++; continue; }
      if (ch === '\r') { i++; continue; }
      if (ch === '\t') { out += '\\t'; i++; continue; }
      out += ch; i++; continue;
    }
    if (/\s/.test(ch)) { out += ch; i++; continue; }
    if (ch === '"') { inStr = true; const t = top(); isKey = !!t && t.t === '{' && t.expect === 'key'; out += ch; i++; continue; }
    if (ch === '{') { stack.push({ t: '{', expect: 'key' }); out += ch; i++; continue; }
    if (ch === '[') { stack.push({ t: '[' }); out += ch; i++; continue; }
    if (ch === '}' || ch === ']') {
      stripComma();
      if (!stack.length) { i++; break; }
      stack.pop(); out += ch; i++; valueDone();
      if (!stack.length) break;
      continue;
    }
    if (ch === ',') { out += ch; const t = top(); if (t && t.t === '{') t.expect = 'key'; i++; continue; }
    if (ch === ':') { out += ch; const t = top(); if (t) t.expect = 'value'; i++; continue; }
    const m = s.slice(i).match(/^[^\s,\]}:]+/);
    if (!m) { i++; continue; }
    out += m[0]; i += m[0].length; valueDone();
  }
  if (!stack.length && !inStr) return { text: out, complete: true };
  if (!snap) return null;
  return { text: out.slice(0, snap.len) + snap.close, complete: false };
}

/** @returns {{value:any, complete:boolean}} */
function parseJSONLoose(t) {
  const s = String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return { value: JSON.parse(s), complete: true }; } catch {}
  const r = repairJSON(s);
  if (r) { try { return { value: JSON.parse(r.text), complete: r.complete }; } catch {} }
  throw new AIFormatError('AIの出力を読み取れませんでした（JSONが壊れていました）。', { text: s });
}

const AI = {
  /** 生の応答テキストと「出力上限で途切れたか」を返す */
  async raw({ system, prompt, sources = [], signal, maxTokens }) {
    const p = Settings.provider;
    const key = (Settings.keys[p] || '').trim();
    const model = currentModel();
    if (!key) throw new Error('APIキーが未設定です。設定画面で入力してください。');
    const limit = maxTokens || PROVIDERS[p].maxOut;

    const texts = sources.filter(x => x.kind === 'text');
    const files = sources.filter(x => x.kind === 'file');
    let full = prompt;
    if (texts.length) full = texts.map(t => `【資料: ${t.name || 'テキスト'}】\n${t.text}`).join('\n\n') + '\n\n' + full;
    if (files.length) full = `（添付ファイル ${files.length}件: ${files.map(f => f.name).join('、')}）\n\n` + full;

    if (p === 'gemini') {
      const parts = [...files.map(f => ({ inline_data: { mime_type: f.mime, data: f.data } })), { text: full }];
      const body = {
        system_instruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0.4, responseMimeType: 'application/json', maxOutputTokens: limit },
      };
      const call = m => postJSON(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, { 'x-goog-api-key': key }, body, signal);
      let data;
      try { data = await call(model); }
      catch (e) {
        // モデルが提供終了／存在しない(404)なら、使えるモデルを探して自動で切り替える
        if (e.status !== 404) throw e;
        GEN.say('このモデルは使えないため、利用できるモデルを探しています…');
        let cands = [];
        try { cands = await geminiCandidates(key, [model], signal); } catch {}
        let found = null;
        for (const m of cands) {
          try { data = await call(m); found = m; break; }
          catch (e2) { if (![400, 403, 404, 429].includes(e2.status)) throw e2; }   // このモデルは使えない → 次へ
        }
        if (!found) throw e;
        Settings.models.gemini = found;
        saveSettings();
        GEN.log('model-switch', { from: model, to: found });
        GEN.say(`モデルを ${found} に切り替えました`);
      }
      const cand = data.candidates?.[0];
      const out = cand?.content?.parts?.map(x => x.text || '').join('') || '';
      if (!out) throw new Error('AIから応答がありませんでした（' + (cand?.finishReason || data.promptFeedback?.blockReason || '理由不明') + '）');
      return { text: out, truncated: cand?.finishReason === 'MAX_TOKENS' };
    }

    if (p === 'claude') {
      const content = [
        ...files.map(f => (f.mime === 'application/pdf'
          ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data } }
          : { type: 'image', source: { type: 'base64', media_type: f.mime, data: f.data } })),
        { type: 'text', text: full },
      ];
      const data = await postJSON(
        'https://api.anthropic.com/v1/messages',
        { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        { model, max_tokens: limit, temperature: 0.4, system, messages: [{ role: 'user', content }] },
        signal,
      );
      return { text: arr(data.content).filter(b => b.type === 'text').map(b => b.text).join(''), truncated: data.stop_reason === 'max_tokens' };
    }

    if (p === 'openai') {
      const content = [
        { type: 'text', text: full },
        ...files.map(f => (f.mime.startsWith('image/')
          ? { type: 'image_url', image_url: { url: `data:${f.mime};base64,${f.data}` } }
          : { type: 'file', file: { filename: f.name, file_data: `data:${f.mime};base64,${f.data}` } })),
      ];
      const data = await postJSON(
        'https://api.openai.com/v1/chat/completions',
        { Authorization: `Bearer ${key}` },
        { model, max_completion_tokens: limit, messages: [{ role: 'system', content: system }, { role: 'user', content }], response_format: { type: 'json_object' } },
        signal,
      );
      const ch = data.choices?.[0];
      return { text: ch?.message?.content || '', truncated: ch?.finish_reason === 'length' };
    }
    throw new Error('不明なAIプロバイダです');
  },

  async call(opts) { return (await AI.raw(opts)).text; },

  /**
   * JSONとして取得する。
   * 戻り値の __partial が true の場合、出力が途切れたため「完結している部分だけ」を救出した結果。
   * JSONが壊れていた場合は1回だけ自動で作り直す。
   */
  async json(opts, { tag = 'ai', retry = 1 } = {}) {
    const t0 = Date.now();
    for (let n = 0; ; n++) {
      const r = await AI.raw(opts);
      try {
        const { value, complete } = parseJSONLoose(r.text);
        const partial = r.truncated || !complete;
        if (partial && value && typeof value === 'object') Object.defineProperty(value, '__partial', { value: true });
        GEN.log('call', { tag, ms: Date.now() - t0, chars: r.text.length, truncated: r.truncated, partial, tries: n + 1 });
        return value;
      } catch (e) {
        if (!(e instanceof AIFormatError)) throw e;
        e.truncated = r.truncated;
        GEN.log('badjson', { tag, chars: r.text.length, truncated: r.truncated, tries: n + 1 });
        if (n >= retry) throw e;
        GEN.say('AIの出力が崩れたため、作り直しています…');
      }
    }
  },
};


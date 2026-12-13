'use strict';
/* ===========================================================================
   Claude アーティファクト版アダプタ（tools/build_artifact.py のビルドにだけ入ります）
   ・AI    : window.claude.complete(prompt) を使う（APIキー不要。利用はClaudeの利用枠に乗る）
   ・保存  : window.storage（アーティファクト用ストレージ）→ IndexedDB → メモリ の順に自動選択
   ・PWA   : 無効（Service Worker は使えないため）
   ・制約  : 写真/PDFは直接読めない（テキストの貼り付け・.txt/.md のみ）。Wordは --word ビルドのみ
   =========================================================================== */
window.ARTIFACT_MODE = true;

const hasClaude = typeof window.claude?.complete === 'function';
const hasStorage = typeof window.storage?.get === 'function' && typeof window.storage?.set === 'function';

/* ---------- AI ---------- */
if (hasClaude) {
  PROVIDERS.artifact = {
    label: 'Claude（このアーティファクト内）',
    defaultModel: 'Claude',
    keyUrl: '#',
    note: 'APIキー不要。あなたのClaudeの利用枠で動きます。写真・PDFは未対応（文章を貼り付け）',
    help: 'このアーティファクトに内蔵のClaudeを使います。APIキーは不要で、利用量はあなたのClaudeの利用枠に含まれます。写真・PDFは直接読めないため、文章を貼り付けるかテキストファイルで追加してください。',
    maxOut: 8000,
    noKey: true,
  };
  const raw0 = AI.raw.bind(AI);
  const abortable = (p, signal) => (!signal ? p : Promise.race([p, new Promise((_, rej) => {
    if (signal.aborted) rej(new DOMException('aborted', 'AbortError'));
    signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')), { once: true });
  })]));
  AI.raw = async function (opts) {
    if (Settings.provider !== 'artifact') return raw0(opts);
    const { system = '', prompt = '', sources = [], signal } = opts;
    if (sources.some(s => s.kind === 'file')) throw new Error('この版では写真・PDFを直接読めません。文章を貼り付けるか、テキストファイルで追加してください。');
    const texts = sources.map(t => `【資料: ${t.name || 'テキスト'}】\n${t.text}`).join('\n\n');
    const full = [system, texts, prompt, '※ 出力はJSONのみ（前置き・説明・コードフェンスは不要）。'].filter(Boolean).join('\n\n');
    const waits = [3000, 8000];
    for (let n = 0; ; n++) {
      try {
        const r = await abortable(window.claude.complete(full), signal);
        const text = typeof r === 'string' ? r : (r?.completion ?? r?.text ?? r?.content ?? '');
        if (!String(text).trim()) throw new Error('AIから応答がありませんでした');
        return { text: String(text), truncated: false };   // 出力上限は不明。途切れは repairJSON が検知して分割生成に回る
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        if (n < waits.length && /rate|limit|overload|busy|timeout|429|5\d\d|network|fetch/i.test(String(e.message || e))) {
          GEN.log('retry', { status: 'artifact', attempt: n + 1 });
          GEN.say(`AIが混み合っています。再試行中…（${n + 1}/${waits.length}）`);
          await new Promise(res => setTimeout(res, waits[n]));
          continue;
        }
        throw new Error('Claudeの呼び出しに失敗しました: ' + (e.message || e));
      }
    }
  };
}

/* ---------- 保存 ---------- */
const Boot = {
  info: { ai: hasClaude, storage: 'memory' },
  ready: null,
};
(() => {
  const orig = { get: DB.get, put: DB.put, del: DB.del, all: DB.all, clear: DB.clear };
  const mem = { courses: new Map(), sources: new Map() };
  const memImpl = {
    get: async (st, k) => mem[st].get(k),
    put: async (st, v) => { mem[st].set(v.id, structuredClone(v)); return v.id; },
    del: async (st, k) => { mem[st].delete(k); },
    all: async st => [...mem[st].values()].map(v => structuredClone(v)),
    clear: async st => { mem[st].clear(); },
  };
  const S = () => window.storage;
  const pre = st => `ml-${st}-`;
  const storeImpl = {
    async get(st, k) { try { const r = await S().get(pre(st) + k); return r?.value ? JSON.parse(r.value) : undefined; } catch { return undefined; } },
    async put(st, v) { await S().set(pre(st) + v.id, JSON.stringify(v)); return v.id; },
    async del(st, k) { try { await S().delete(pre(st) + k); } catch {} },
    async all(st) {
      const l = await S().list(pre(st));
      const out = [];
      await Promise.all(arr(l?.keys).map(async key => {
        try { const r = await S().get(key); if (r?.value) out.push(JSON.parse(r.value)); } catch {}
      }));
      return out;
    },
    async clear(st) { const l = await S().list(pre(st)); await Promise.all(arr(l?.keys).map(k => S().delete(k).catch(() => {}))); },
  };
  const use = (impl, label) => { Object.assign(DB, impl); Boot.info.storage = label; };
  use(memImpl, 'memory');

  Boot.ready = (async () => {
    // 1) アーティファクト用ストレージ
    if (hasStorage) {
      try {
        await S().set('ml-probe', '1');
        use(storeImpl, 'artifact');
        // 設定・表示設定も保存・復元
        for (const [k, obj] of [['manaloop.settings', Settings], ['manaloop.ui', UIPrefs]]) {
          try { const r = await S().get('ml-cfg-' + k); if (r?.value) Object.assign(obj, JSON.parse(r.value)); } catch {}
        }
        const save0 = Store.save.bind(Store);
        const timers = {};
        Store.save = (k, v) => {
          save0(k, v);
          clearTimeout(timers[k]);
          timers[k] = setTimeout(() => { S().set('ml-cfg-' + k, JSON.stringify(v)).catch(() => {}); }, 400);
        };
      } catch { /* 次へ */ }
    }
    // 2) IndexedDB（サンドボックス外で開いた場合など）
    if (Boot.info.storage === 'memory') {
      try {
        Object.assign(DB, orig);
        await Promise.race([DB.all('courses'), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500))]);
        Boot.info.storage = 'indexeddb';
      } catch { use(memImpl, 'memory'); }
    }
    // 既定のAI: キー不要の内蔵Claudeがあれば、保存済みの選択が無い限りそれを使う
    if (hasClaude && !LS.get('manaloop.settings') && Settings.provider === 'gemini' && !Settings.keys.gemini) Settings.provider = 'artifact';
    if (hasClaude && Boot.info.storage === 'artifact' && Settings.provider === 'gemini' && !Settings.keys.gemini && !Settings.keys.claude && !Settings.keys.openai) Settings.provider = 'artifact';
  })();
})();

/* ---------- PWA（この版では無効） ---------- */
const PWA = {
  init() {},
  refresh() {},
  render(box) {
    if (!box) return;
    const st = Boot.info.storage;
    const row = (ok, t, d) => `<div class="pwa-row ${ok === true ? 'ok' : ok === false ? 'ng' : ''}"><span class="pwa-st">${ok === true ? '✓' : ok === false ? '!' : 'i'}</span><div><b>${t}</b><br><span class="muted small">${d}</span></div></div>`;
    box.innerHTML =
      row(null, 'アーティファクト版です', 'ホーム画面への追加・オフライン動作はできません（公開版のPWAで使えます）。') +
      row(Boot.info.ai ? true : false, Boot.info.ai ? '内蔵Claudeが使えます' : '内蔵Claudeが見つかりません', Boot.info.ai ? 'AI設定で「Claude（このアーティファクト内）」を選ぶとAPIキーなしで教材を作れます。' : 'この環境では window.claude が無いようです。設定でAPIキーを入れて使ってください（通信が許可されている場合）。') +
      (st === 'memory'
        ? row(false, 'データはこの画面を閉じると消えます', 'この環境ではデータを保存できませんでした。設定の「バックアップを書き出す」で、こまめに保存してください。')
        : row(true, st === 'artifact' ? 'アーティファクトのストレージに保存中' : 'ブラウザに保存中', '次回アーティファクトを開いたときに続きから使えます。'));
  },
};

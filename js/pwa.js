'use strict';

/* ホーム画面への追加（PWA）・オフライン対応・データ保護の状態管理 */
const PWA = {
  deferred: null,       // Android/PC Chrome の beforeinstallprompt
  sw: 'unknown',        // unknown | unsupported | insecure | registering | ready | error
  persisted: null,
  boxes: new Set(),

  isStandalone: () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  isIOS: () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
  secure: () => window.isSecureContext,

  async init() {
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); PWA.deferred = e; PWA.refresh(); });
    window.addEventListener('appinstalled', () => { PWA.deferred = null; toast('ホーム画面に追加しました'); PWA.refresh(); });
    const net = () => {
      document.body.classList.toggle('offline', !navigator.onLine);
      PWA.refresh();
    };
    window.addEventListener('online', () => { net(); toast('オンラインに戻りました'); });
    window.addEventListener('offline', () => { net(); toast('オフラインです。学習・復習・テストは使えます（AIでの教材作成は通信が必要）', 4500); });
    document.body.classList.toggle('offline', !navigator.onLine);

    try { PWA.persisted = await navigator.storage?.persisted?.(); } catch {}
    // iPad/iPhone・Chrome は、使われている/ホーム画面に追加されているアプリのデータを保護しやすい
    if (PWA.persisted === false && PWA.isStandalone()) PWA.persist();

    if (!('serviceWorker' in navigator)) PWA.sw = 'unsupported';
    else if (!PWA.secure()) PWA.sw = 'insecure';
    else {
      PWA.sw = 'registering';
      const had = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) PWA.showUpdate(); });
      try {
        const reg = await navigator.serviceWorker.register('sw.js');
        await navigator.serviceWorker.ready;
        PWA.sw = 'ready';
        reg.update().catch(() => {});
      } catch (e) { console.warn('SW', e); PWA.sw = 'error'; }
    }
    PWA.refresh();
  },

  async persist() {
    try { PWA.persisted = await navigator.storage.persist(); } catch { PWA.persisted = false; }
    PWA.refresh();
    return PWA.persisted;
  },

  showUpdate() {
    let bar = $('#updateBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'updateBar';
      document.body.appendChild(bar);
    }
    bar.innerHTML = `新しいバージョンに更新されました <button class="btn sm white" id="updReload">再読み込み</button><button class="icon-btn sm" id="updClose" aria-label="閉じる">${ic('x')}</button>`;
    bar.hidden = false;
    $('#updReload').onclick = () => location.reload();
    $('#updClose').onclick = () => { bar.hidden = true; };
  },

  async install() {
    if (!PWA.deferred) return;
    PWA.deferred.prompt();
    await PWA.deferred.userChoice.catch(() => {});
    PWA.deferred = null;
    PWA.refresh();
  },

  render(box) {
    PWA.boxes.add(box);
    PWA.paint(box);
  },
  refresh() { PWA.boxes.forEach(b => (b.isConnected ? PWA.paint(b) : PWA.boxes.delete(b))); },

  paint(box) {
    const row = (ok, title, body) => `<div class="pwa-row ${ok === true ? 'ok' : ok === false ? 'ng' : ''}"><span class="pwa-st">${ok === true ? '✓' : ok === false ? '!' : '・'}</span><div><b>${title}</b><div class="muted small">${body}</div></div></div>`;
    let install;
    if (PWA.isStandalone()) install = row(true, 'ホーム画面のアプリとして起動中', 'アドレスバーのない全画面で使えています。');
    else if (PWA.deferred) install = row(null, 'ホーム画面に追加できます', '<button class="btn primary sm" id="pwaInstall">ホーム画面に追加</button>');
    else if (PWA.isIOS()) install = row(null, 'iPad / iPhone：ホーム画面に追加', `Safari で開き、画面の${ic('share', 'inl')}<b>共有ボタン</b> →「<b>ホーム画面に追加</b>」→「追加」。
      <br>※ Chrome など他のブラウザではなく <b>Safari</b> で行ってください。
      <br><b>⚠ ホーム画面のアプリは、Safariとは別の保存領域</b>です。Safariで作ったコースは自動では引き継がれません。追加する<b>前</b>に「設定 → バックアップを書き出す」、追加した<b>アプリ側</b>で「バックアップを読み込む」を行ってください（ファイルは「ファイル」アプリ経由で渡せます）。`);
    else install = row(null, 'ホーム画面に追加', 'Chrome / Edge ではアドレスバー右のインストールボタン、またはメニュー →「アプリをインストール」。');

    const swRow = {
      ready: row(true, 'オフライン対応：有効', 'アプリ本体を端末に保存済みです。電波がなくても学習・復習・テストができます（AIでの教材作成だけは通信が必要）。'),
      registering: row(null, 'オフライン対応：準備中', '初回の読み込み中です。少し待ってから再度開いてください。'),
      insecure: row(false, 'オフライン対応：無効（HTTPS が必要）', 'この開き方（http）ではオフライン保存・ホーム画面追加が使えません。GitHub Pages などHTTPSで公開したURLから開いてください（手順は 公開手順.md）。'),
      unsupported: row(false, 'オフライン対応：非対応', 'このブラウザは Service Worker に対応していません。'),
      error: row(false, 'オフライン対応：登録に失敗', 'ページを再読み込みしてください。'),
      unknown: row(null, 'オフライン対応：確認中', ''),
    }[PWA.sw];

    const per = PWA.persisted === true ? row(true, '学習データの保護：有効', '端末の空き容量が少なくなっても、学習データが自動で消されにくい設定です。')
      : navigator.storage?.persist ? row(PWA.isStandalone() ? false : null, '学習データの保護：未設定', `ブラウザの容量整理でデータが消えることがあります。<button class="btn sm" id="pwaPersist">消えにくくする</button>${PWA.isIOS() ? '<br>※ iPad/iPhoneはホーム画面に追加したアプリで使うと、Safariのデータ自動削除（7日間未使用）の対象外になります。' : ''}`)
      : '';
    box.innerHTML = install + swRow + per + `<p class="muted small">バックアップ（設定 →「バックアップを書き出す」）も定期的に取っておくと安心です。</p>`;
    const i = $('#pwaInstall', box), p = $('#pwaPersist', box);
    if (i) i.onclick = () => PWA.install();
    if (p) p.onclick = async () => { const ok = await PWA.persist(); toast(ok ? '保護を有効にしました' : 'ブラウザが許可しませんでした（ホーム画面に追加すると許可されやすくなります）', 4000); };
  },
};

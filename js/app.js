'use strict';

const APP_NAME = 'ManaLoop';
const STEPS = [
  { key: 'in1', label: 'Input①', icon: 'book' },
  { key: 'mini', label: 'ミニテスト', icon: 'pen' },
  { key: 'in2', label: 'Input②', icon: 'book' },
  { key: 'main', label: '本テスト', icon: 'award' },
];
const App = { courses: new Map(), cleanups: [], routeId: 0 };

/* ================= 共通UI ================= */
function go(path) { location.hash = '#' + path; }
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}
function modal({ title, body, buttons = [{ label: 'OK', value: true, cls: 'primary' }] }) {
  return new Promise(res => {
    const m = $('#modal');
    m.innerHTML = `<div class="modal-card"><h3>${esc(title)}</h3><div class="modal-body">${body}</div>
      <div class="modal-btns">${buttons.map((b, i) => `<button class="btn ${b.cls || ''}" data-i="${i}">${esc(b.label)}</button>`).join('')}</div></div>`;
    m.hidden = false;
    m.onclick = e => {
      const b = e.target.closest('button[data-i]');
      if (b) { m.hidden = true; res(buttons[+b.dataset.i].value); }
      else if (e.target === m) { m.hidden = true; res(null); }
    };
  });
}
const confirmBox = (title, body, ok = 'OK', cls = 'primary') =>
  modal({ title, body: `<p>${esc(body)}</p>`, buttons: [{ label: 'キャンセル', value: false }, { label: ok, value: true, cls }] });

async function runGen(title, fn) {
  const ctrl = new AbortController();
  const ov = $('#overlay');
  ov.innerHTML = `<div class="ov-card compact" role="status" aria-live="polite"><div class="spinner"></div>
    <div class="ov-main"><div class="ov-title">${esc(title)}</div>
    <div class="ov-msg" id="ovMsg">AIが作成中です（通常30秒〜2分、問題が多いと数分）</div></div>
    <div class="ov-time" id="ovTime">0秒</div><button class="btn sm" id="ovCancel">中止</button></div>`;
  ov.hidden = false;
  const t0 = Date.now();
  const timer = setInterval(() => { const el = $('#ovTime'); if (el) el.textContent = Math.floor((Date.now() - t0) / 1000) + '秒'; }, 1000);
  $('#ovCancel').onclick = () => ctrl.abort();
  GEN.onProgress = msg => { const el = $('#ovMsg'); if (el) el.textContent = msg; };
  let err = null;
  try { await fn(ctrl.signal); } catch (e) { err = e; }
  GEN.onProgress = null;
  clearInterval(timer);
  ov.hidden = true;
  if (!err) return true;
  if (err.name === 'AbortError') return false;
  console.error(err);
  const retry = await modal({
    title: '作成できませんでした',
    body: `<p>${esc(err.message)}</p><p class="muted small">設定（APIキー・モデル名）を確認するか、少し待ってから再試行してください。</p>`,
    buttons: [{ label: '閉じる', value: false }, { label: '再試行', value: true, cls: 'primary' }],
  });
  return retry ? runGen(title, fn) : false;
}

function setBarHidden(h) {
  UIPrefs.barHidden = h;
  saveUI();
  document.body.classList.toggle('bar-hidden', h);
}
function setBar({ title, sub = '', back = null, actions = [] }) {
  $('#tbTitle').textContent = title;
  $('#tbSub').textContent = sub;
  $('#tbSub').hidden = !sub;
  const b = $('#btnBack');
  b.hidden = !back;
  if (back) b.dataset.go = back; else delete b.dataset.go;
  const box = $('#tbActions');
  box.innerHTML = actions.map((a, i) =>
    `<button class="icon-btn" data-i="${i}" title="${esc(a.label)}" aria-label="${esc(a.label)}">${ic(a.icon)}</button>`).join('');
  box.onclick = e => {
    const btn = e.target.closest('button[data-i]');
    if (!btn) return;
    const a = actions[+btn.dataset.i];
    if (a.go) go(a.go); else a.onClick?.(btn);
  };
  document.title = title === APP_NAME ? APP_NAME : `${title} - ${APP_NAME}`;
}
function foldBtn(key) {
  const folded = !!UIPrefs.folds[key];
  return `<button class="fold-btn" data-fold="${esc(key)}" aria-label="${folded ? '開く' : '折りたたむ'}">${ic(folded ? 'down' : 'up')}</button>`;
}
function bindFolds(root) {
  if (root._foldH) root.removeEventListener('click', root._foldH);   // 画面を行き来しても、リスナーが重ならないように（重なると折りたたみが打ち消し合う）
  root.addEventListener('click', root._foldH = e => {
    const b = e.target.closest('[data-fold]');
    if (!b) return;
    e.stopPropagation();
    const key = b.dataset.fold;
    UIPrefs.folds[key] = !UIPrefs.folds[key];
    saveUI();
    b.closest('.foldable')?.classList.toggle('folded', !!UIPrefs.folds[key]);
    b.innerHTML = ic(UIPrefs.folds[key] ? 'down' : 'up');
  });
}

/* ================= データ操作 ================= */
function saveCourse(c) {
  c.updatedAt = Date.now();
  App.courses.set(c.id, c);
  return DB.put('courses', c).catch(e => toast('保存に失敗しました: ' + e.message));
}
/* 自動保存: 変更は0.5秒後にまとめて保存。タブを隠す・閉じる・アプリを切り替える時は待たずに即保存（iOSは裏に回ると止まるため） */
const _pendingSaves = new Map();
let _pendingTimer = 0;
function flushSaves() {
  clearTimeout(_pendingTimer);
  for (const c of _pendingSaves.values()) saveCourse(c);
  _pendingSaves.clear();
}
function saveSoon(c) {
  _pendingSaves.set(c.id, c);
  clearTimeout(_pendingTimer);
  _pendingTimer = setTimeout(flushSaves, 500);
}
window.addEventListener('pagehide', flushSaves);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushSaves(); });

const isCourUnlocked = (c, k) => k === 0 || c.cours[k - 1].progress.step >= 4;
const allCoursDone = c => c.cours.every(k => k.progress.step >= 4);
function courseStats(c) {
  const total = c.cours.length * 4 + 1;
  let done = c.cours.reduce((s, k) => s + Math.min(k.progress.step, 4), 0);
  if (c.finalProgress?.results?.length) done++;
  return { total, done, pct: Math.round((done / total) * 100) };
}
function nextAction(c) {
  const i = c.cours.findIndex(k => k.progress.step < 4);
  if (i >= 0) {
    const s = STEPS[c.cours[i].progress.step];
    return { text: `第${i + 1}クール · ${s.label}`, path: `/c/${c.id}/k/${i}/${s.key}` };
  }
  if (!c.finalProgress?.results?.length) return { text: '総まとめテスト', path: `/c/${c.id}/final` };
  return { text: '修了 · 復習モード', path: `/c/${c.id}` };
}
function dueLabel(due) {
  const d = Math.round((due - startOfDay(Date.now())) / DAY);
  if (d < 0) return `${-d}日超過`;
  if (d === 0) return '今日';
  if (d === 1) return '明日';
  return `${d}日後`;
}
function reviewList() {
  const end = startOfDay(Date.now()) + DAY;
  const out = [];
  for (const c of App.courses.values()) {
    c.cours.forEach((k, i) => {
      if (k.review?.due && k.progress.step >= 4) out.push({ c, k, i, due: k.review.due, isDue: k.review.due < end });
    });
  }
  return out.sort((a, b) => a.due - b.due);
}
const reviewCfg = () => ({ speed: clamp(+Settings.review?.speed || 1, 0.3, 3), max: clamp(+Settings.review?.max || 120, 7, 365) });
function schedule(cour, ratio, attempt) {
  const R = reviewCfg();
  const r = cour.review || (cour.review = { interval: 0, due: null, history: [] });
  const last = r.history[r.history.length - 1];
  let adj = 1;
  if (attempt && last && last.attempt === attempt) { adj = last.adj || 1; r.interval = last.prev; r.history.pop(); }   // 同じ答案の再採点は上書き
  const prev = r.interval;
  let iv;
  if (!r.history.length) iv = ratio >= 0.9 ? 3 : ratio >= 0.7 ? 2 : 1;
  else if (ratio >= 0.9) iv = r.interval * 2.5;
  else if (ratio >= 0.7) iv = r.interval * 1.8;
  else if (ratio >= 0.5) iv = r.interval * 1.1;
  else iv = 1;
  iv = clamp(Math.round((iv || 1) * (ratio >= 0.5 || !r.history.length ? R.speed : 1) * adj), 1, R.max);
  r.interval = iv;
  r.due = startOfDay(Date.now()) + iv * DAY;
  const ent = { at: Date.now(), score: ratio, attempt, prev };
  if (adj !== 1) ent.adj = adj;
  r.history.push(ent);
}
/** 次回の復習を早める/遅らせる（結果画面のボタン）。同じ答案の再採点でも維持される */
function adjustReview(cour, factor) {
  const r = cour.review;
  if (!r?.history.length) return;
  const R = reviewCfg();
  const ent = r.history[r.history.length - 1];
  ent.adj = clamp((ent.adj || 1) * factor, 0.1, 10);
  const target = factor < 1 ? Math.floor(r.interval * factor) : Math.max(Math.ceil(r.interval * factor), r.interval + 1);
  r.interval = clamp(target, 1, R.max);
  r.due = startOfDay(Date.now()) + r.interval * DAY;
}
/** 復習日を日数で直接指定（0=今日） */
function setReviewIn(cour, days) {
  const r = cour.review || (cour.review = { interval: 1, due: null, history: [] });
  r.due = startOfDay(Date.now()) + days * DAY;
  r.interval = Math.max(1, days);
}
function findPoint(c, k, pid) {
  const cour = c.cours[k];
  if (!cour) return null;
  for (const d of [cour.in1, cour.in2]) if (d) for (const s of d.sections) for (const p of s.points) if (p.id === pid) return p;
  return null;
}
/* ---------- 苦手ポイント（チェックポイント単位） ---------- */
/** weak[pid] は「間違えた回数」（旧データの true は1回扱い） */
const weakCount = v => (typeof v === 'number' ? v : v ? 1 : 0);
function weakPoints(c) {
  const out = [];
  c.cours.forEach((cour, k) => {
    for (const [pid, v] of Object.entries(cour.progress.weak || {})) {
      const p = findPoint(c, k, pid);
      if (!p) continue;
      const st = cour.progress.pstat?.[pid] || {};
      out.push({ k, pid, text: p.text, n: weakCount(v), at: st.at || 0, cour });
    }
  });
  return out.sort((a, b) => b.n - a.n || a.at - b.at);
}
const weakTotal = () => [...App.courses.values()].reduce((s, c) => s + weakPoints(c).length, 0);

/** そのチェックポイントを問う全ての問題（各テスト・復習問題・総まとめ・追加問題） */
function questionsForPoint(c, k, pid) {
  const cour = c.cours[k];
  const own = [...arr(cour.in1?.test), ...arr(cour.in2?.test), ...arr(cour.reviewTest), ...arr(cour.extraQ)].filter(q => q.point === pid);
  const fin = arr(c.final?.test).filter(q => q.point === `${k + 1}:${pid}`);
  const seen = new Set();
  return [...own, ...fin].filter(q => !seen.has(q.id) && seen.add(q.id));
}
/** 苦手ポイントの再出題セットを作る（1ポイントにつき最大2問・前回と違う問題を優先） */
function buildDrill(c, { max = 24 } = {}) {
  const pool = [];
  let missing = 0;
  for (const w of weakPoints(c)) {
    const st = w.cour.progress.pstat?.[w.pid] || {};
    const cand = shuffle(questionsForPoint(c, w.k, w.pid));
    if (!cand.length) { missing++; continue; }
    cand.sort((a, b) => (st.lastQ === a.id) - (st.lastQ === b.id) || (st.lastType === qType(a)) - (st.lastType === qType(b)));
    for (const q of cand.slice(0, w.n >= 2 ? 2 : 1)) pool.push({ ...q, point: `${w.k + 1}:${w.pid}` });
  }
  const qs = shuffle(pool).slice(0, max);
  qs.missing = missing;
  return qs;
}
function missingQuestionPoints(c) {
  return weakPoints(c).filter(w => !questionsForPoint(c, w.k, w.pid).length);
}

function pointRef(kind, k, pid) {
  if (!pid) return null;
  if (kind === 'final' || kind === 'drill') {
    const m = String(pid).match(/^(\d+):(.+)$/);
    return m ? { k: +m[1] - 1, pid: m[2] } : null;
  }
  return { k, pid };
}
const stars = n => '★'.repeat(n) + '<span class="off">' + '★'.repeat(5 - n) + '</span>';

/* ================= ルーター ================= */
function route() {
  App.cleanups.splice(0).forEach(f => { try { f(); } catch {} });
  document.body.classList.remove('immersive');
  $('#modal').hidden = true;
  const v = $('#view');
  v.onclick = v.oninput = v.onchange = v.onkeydown = null;
  v.className = '';
  v.scrollTop = 0;
  App.routeId++;
  const p = (location.hash.slice(1) || '/').split('/').filter(Boolean);
  if (!p.length) return viewHome();
  if (p[0] === 'new') return viewNew();
  if (p[0] === 'settings') return viewSettings();
  if (p[0] === 'diag') return viewDiag();
  if (p[0] === 'c') {
    const c = App.courses.get(p[1]);
    if (!c) return go('/');
    if (!p[2]) return viewCourse(c);
    if (p[2] === 'final') return viewTest(c, null, 'final');
    if (p[2] === 'drill') return viewTest(c, null, 'drill');
    if (p[2] === 'all') return viewBook(c);
    if (p[2] === 'k') {
      const k = +p[3];
      if (!c.cours[k]) return go('/c/' + c.id);
      if (['in1', 'in2', 'review'].includes(p[4])) return viewInput(c, k, p[4]);
      if (['mini', 'main', 'rtest'].includes(p[4])) return viewTest(c, k, p[4]);
    }
  }
  go('/');
}

/* ---------- バックアップのリマインド（端末のデータが消えても戻せるように） ---------- */
const BACKUP_DAYS = 14;
function backupAgeDays() {
  if (!App.courses.size) return null;
  const ref = UIPrefs.lastBackup || Math.min(...[...App.courses.values()].map(c => c.createdAt || Date.now()));
  return Math.floor((Date.now() - ref) / 864e5);
}
function backupBannerHTML() {
  const d = backupAgeDays();
  if (d == null || d < BACKUP_DAYS || (UIPrefs.backupSnooze || 0) > Date.now()) return '';
  return `<section class="backup-box"><div class="bk-txt">${ic('download')}<div><b>バックアップをおすすめします</b>
    <small>${UIPrefs.lastBackup ? `最後に書き出してから ${d}日` : 'まだ一度も書き出していません'}。端末の故障・ブラウザのデータ削除に備えて、ファイルに保存しておくと安心です。</small></div></div>
    <div class="bk-btns"><button class="btn sm primary" data-go="/settings">書き出す</button><button class="btn sm" data-bk-later>あとで</button></div></section>`;
}

/* ================= ホーム ================= */
function viewHome() {
  setBar({ title: APP_NAME, sub: 'なんでも学習サポーター', actions: [{ icon: 'settings', label: '設定', go: '/settings' }] });
  const reviews = reviewList();
  const due = reviews.filter(r => r.isDue);
  const courses = [...App.courses.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  const v = $('#view');
  v.innerHTML = `<div class="page">
    ${due.length ? `<section class="due-box foldable ${UIPrefs.folds.due ? 'folded' : ''}">
      <div class="due-head">${ic('clock')}<b>今日の復習 ${due.length}件</b>${foldBtn('due')}</div>
      <div class="fold-body">${due.map(r => `<button class="due-item" data-go="/c/${r.c.id}/k/${r.i}/review" style="--c:${r.k.color}">
        <span class="due-num">${r.i + 1}</span><span class="due-txt"><b>${esc(r.k.title)}</b><small>${esc(r.c.title)}</small></span>
        <span class="due-when">${dueLabel(r.due)}</span>${ic('chevR')}</button>`).join('')}</div>
    </section>` : ''}
    ${backupBannerHTML()}
    ${weakBoxHTML()}
    <button class="btn primary big btn-new" data-go="/new">${ic('plus')} 新しい学びを始める</button>
    ${courses.length ? `<h2 class="sec-title">学習中のコース</h2>
    <div class="course-grid">${courses.map(courseCard).join('')}</div>` : `
    <div class="empty">
      <div class="empty-ic">${ic('zap')}</div>
      <h2>学びたいものを送るだけ</h2>
      <p>テキスト・写真・PDF・Wordから、AIが<br><b>学習テキスト → テスト → 復習</b>のコースを作ります。</p>
      <button class="btn" id="btnDemo">${ic('book')} デモコースで試してみる</button>
      ${PWA.isStandalone() && PWA.isIOS() ? `<p class="muted small ios-note">Safariで作ったコースがここに無いときは、ホーム画面のアプリは<b>別の保存領域</b>だからです。Safari側の「設定 → バックアップを書き出す」で保存し、このアプリの「設定 → バックアップを読み込む」で移せます。</p>` : ''}
    </div>`}
    ${courses.length ? `<section class="card cal-card foldable ${UIPrefs.folds.cal ? 'folded' : ''}">
      <div class="cal-title">${ic('calendar')}<b>復習カレンダー</b><span class="muted small">${reviews.length ? `予定 ${reviews.length}件` : '復習予定なし'}</span>${foldBtn('cal')}</div>
      <div class="fold-body" id="calBox">${calendarHTML()}</div>
    </section>` : ''}
  </div>`;
  bindFolds(v);
  const demo = $('#btnDemo');
  if (demo) demo.onclick = addDemo;
  v.onclick = e => {
    if (e.target.closest('[data-bk-later]')) { UIPrefs.backupSnooze = Date.now() + 7 * 864e5; saveUI(); e.target.closest('.backup-box').remove(); return; }
    const evAdd = e.target.closest('[data-evadd]'), evDel = e.target.closest('[data-evdel]');
    if (evAdd) { addUserEvent(+evAdd.dataset.evadd).then(ok => { if (ok) $('#calBox').innerHTML = calendarHTML(); }); return; }
    const evEdit = e.target.closest('[data-evedit]');
    if (evEdit) { const ev = userEvents().find(x => x.id === evEdit.dataset.evedit); if (ev) addUserEvent(ev.at, ev).then(ok => { if (ok) $('#calBox').innerHTML = calendarHTML(); }); return; }
    if (evDel) { UIPrefs.events = userEvents().filter(x => x.id !== evDel.dataset.evdel); saveUI(); $('#calBox').innerHTML = calendarHTML(); return; }
    const nav = e.target.closest('[data-calnav]');
    const day = e.target.closest('[data-cal]');
    if (!nav && !day) return;
    const cal = App.cal;
    if (nav) {
      if (nav.dataset.calnav === 'today') { const t = new Date(); cal.y = t.getFullYear(); cal.m = t.getMonth(); cal.sel = startOfDay(t); }
      else { const d = new Date(cal.y, cal.m + +nav.dataset.calnav, 1); cal.y = d.getFullYear(); cal.m = d.getMonth(); }
    } else cal.sel = +day.dataset.cal;
    $('#calBox').innerHTML = calendarHTML();
  };
}

/* ---------- 復習カレンダー ---------- */
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
function activityDays() {
  const m = new Map();
  const add = t => { if (t) { const d = startOfDay(t); m.set(d, (m.get(d) || 0) + 1); } };
  for (const c of App.courses.values()) {
    c.cours.forEach(k => {
      arr(k.review?.history).forEach(h => add(h.at));
      add(k.progress.mini?.at); add(k.progress.main?.at); add(k.progress.lastReview?.at);
    });
    arr(c.finalProgress?.results).forEach(r => add(r.at));
    arr(c.drill?.results).forEach(r => add(r.at));
  }
  return m;
}
function calendarHTML() {
  const t0 = new Date();
  const cal = App.cal || (App.cal = { y: t0.getFullYear(), m: t0.getMonth(), sel: startOfDay(t0) });
  const today = startOfDay(Date.now());
  const byDay = new Map();
  reviewList().forEach(r => {
    const d = Math.max(startOfDay(r.due), today);   // 期限切れは「今日」に表示
    (byDay.get(d) || byDay.set(d, []).get(d)).push(r);
  });
  const act = activityDays();
  const evByDay = new Map();
  userEvents().forEach(e => (evByDay.get(e.at) || evByDay.set(e.at, []).get(e.at)).push(e));
  const lead = new Date(cal.y, cal.m, 1).getDay();
  const len = new Date(cal.y, cal.m + 1, 0).getDate();
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span class="cal-cell empty"></span>';
  for (let d = 1; d <= len; d++) {
    const ts = startOfDay(new Date(cal.y, cal.m, d));
    const items = byDay.get(ts) || [];
    const evs = evByDay.get(ts) || [];
    const dots = items.slice(0, 3).map(r => `<i style="background:${r.k.color}"></i>`).join('') + (items.length > 3 ? `<small>+${items.length - 3}</small>` : '') + (evs.length ? '<i class="ev" title="自分の予定"></i>' : '');
    cells += `<button class="cal-cell ${ts === today ? 'today' : ''} ${ts === cal.sel ? 'sel' : ''} ${items.length || evs.length ? 'has' : ''} ${ts < today ? 'past' : ''}" data-cal="${ts}">
      <span class="cd">${d}</span><span class="dots">${dots}</span>${act.get(ts) ? '<em class="did" title="学習した日">✓</em>' : ''}</button>`;
  }
  const items = byDay.get(cal.sel) || [];
  const selD = new Date(cal.sel);
  const panel = items.length
    ? items.map(r => `<button class="due-item flat" data-go="/c/${r.c.id}/k/${r.i}/review" style="--c:${r.k.color}">
        <span class="due-num">${r.i + 1}</span><span class="due-txt"><b>${esc(r.k.title)}</b><small>${esc(r.c.title)}</small></span>
        <span class="due-when">${dueLabel(r.due)}</span>${ic('chevR')}</button>`).join('')
    : (evByDay.get(cal.sel) ? '' : `<p class="muted small cal-empty">${act.get(cal.sel) ? `この日は ${act.get(cal.sel)}件 学習しました ✓` : 'この日の予定はありません'}</p>`);
  const evPanel = (evByDay.get(cal.sel) || []).map(e => `<div class="ev-item"><i></i><button class="ev-text" data-evedit="${esc(e.id)}" aria-label="予定を編集">${esc(e.text)}</button><button class="icon-btn sm" data-evedit="${esc(e.id)}" aria-label="予定を編集">${ic('edit')}</button><button class="icon-btn sm" data-evdel="${esc(e.id)}" aria-label="予定を削除">${ic('x')}</button></div>`).join('');
  return `<div class="cal-nav">
      <button class="icon-btn sm" data-calnav="-1" aria-label="前の月">${ic('chevL')}</button>
      <b>${cal.y}年${cal.m + 1}月</b>
      <button class="icon-btn sm" data-calnav="1" aria-label="次の月">${ic('chevR')}</button>
      <button class="btn sm cal-today" data-calnav="today">今日</button></div>
    <div class="cal-grid">${WEEK.map((w, i) => `<span class="cal-w ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</span>`).join('')}${cells}</div>
    <div class="cal-sel"><span>${selD.getMonth() + 1}月${selD.getDate()}日（${WEEK[selD.getDay()]}）${items.length ? ` · 復習 ${items.length}件` : ''}</span><button class="btn sm" data-evadd="${cal.sel}">${ic('plus')} 予定を追加</button></div>
    <div class="cal-list">${panel}${evPanel}</div>`;
}

/* ---------- 自分の予定（復習カレンダーに手動で追加するメモ） ---------- */
const userEvents = () => arr(UIPrefs.events).filter(e => e && e.at && e.text);
const ymd = ts => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** 予定の追加（ev を渡すと編集：内容・日付の変更、削除） */
async function addUserEvent(day, ev = null) {
  const ok = await modal({
    title: ev ? '予定を編集' : '予定を追加',
    body: `<label class="fld">予定の内容<input id="evText" type="text" maxlength="40" placeholder="例：統計の模試／レポート提出" autocomplete="off" value="${ev ? esc(ev.text) : ''}"></label>
      <label class="fld">日付<input id="evDate" type="date" value="${ymd(ev ? ev.at : day)}"></label>`,
    buttons: [{ label: 'キャンセル', value: false }, ...(ev ? [{ label: '削除', value: 'del', cls: 'danger' }] : []), { label: ev ? '保存' : '追加', value: true, cls: 'primary' }],
  });
  if (!ok) return false;
  if (ok === 'del') {
    UIPrefs.events = userEvents().filter(x => x.id !== ev.id);
    saveUI();
    return true;
  }
  const text = ($('#evText').value || '').trim().slice(0, 40);
  const m = String($('#evDate').value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!text || !m) { toast('内容と日付を入れてください'); return false; }
  const at = startOfDay(new Date(+m[1], +m[2] - 1, +m[3]));
  const list = userEvents().filter(e => e.at > Date.now() - 400 * 864e5 && !(ev && e.id === ev.id));   // 古い予定は1年ほどで整理
  list.push({ id: ev ? ev.id : uid(), at, text });
  UIPrefs.events = list.slice(-300);
  saveUI();
  if (App.cal) { const d = new Date(at); App.cal.y = d.getFullYear(); App.cal.m = d.getMonth(); App.cal.sel = at; }
  return true;
}

function weakBoxHTML() {
  const rows = [...App.courses.values()].map(c => ({ c, w: weakPoints(c) })).filter(x => x.w.length);
  if (!rows.length) return '';
  const total = rows.reduce((s, x) => s + x.w.length, 0);
  return `<section class="weak-box foldable ${UIPrefs.folds.weak ? 'folded' : ''}">
    <div class="due-head">${ic('alert')}<b>苦手ポイント ${total}件</b>${foldBtn('weak')}</div>
    <div class="fold-body">${rows.map(({ c, w }) => `<button class="due-item" data-go="/c/${c.id}/drill" style="--c:${c.cours[w[0].k].color}">
      <span class="due-num">${w.length}</span><span class="due-txt"><b>${esc(c.title)}</b><small>${esc(w.slice(0, 2).map(x => x.text.replace(/\*\*/g, '')).join(' ／ '))}${w.length > 2 ? ' …' : ''}</small></span>
      <span class="due-when">再出題</span>${ic('chevR')}</button>`).join('')}</div>
  </section>`;
}
function courseCard(c) {
  const st = courseStats(c);
  const na = nextAction(c);
  const dueN = c.cours.filter(k => k.review?.due && k.review.due < startOfDay(Date.now()) + DAY).length;
  const c1 = c.cours[0]?.color || '#4f46e5', c2 = c.cours[c.cours.length - 1]?.color || '#db2777';
  return `<button class="ccard" data-go="/c/${c.id}">
    <div class="ccard-top" style="background:linear-gradient(135deg,${c1},${c2})">
      <div class="ccard-badges"><span class="badge">${esc(INTENSITY[c.intensity]?.label || '')}</span><span class="badge">${c.cours.length}クール</span>${dueN ? `<span class="badge hot">復習 ${dueN}</span>` : ''}</div>
      <div class="ccard-title">${esc(c.title)}</div>
    </div>
    <div class="ccard-body">
      <div class="pbar"><i style="width:${st.pct}%"></i></div>
      <div class="ccard-row"><span>${st.pct}% 完了</span><span class="next">次: ${esc(na.text)}</span></div>
    </div>
  </button>`;
}
async function addDemo() {
  const c = buildDemoCourse();
  await saveCourse(c);
  toast('デモコースを追加しました');
  go('/c/' + c.id);
}

/* ================= 新規作成 ================= */
const MAMMOTH_URL = new URL('js/vendor/mammoth.browser.min.js', document.baseURI).href;   // 同梱（オフラインでもWordを読める）
function loadScript(src) {
  return new Promise((res, rej) => {
    if ([...document.scripts].some(s => s.src === src)) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('ライブラリを読み込めません（ネット接続を確認）'));
    document.head.appendChild(s);
  });
}
const fileToBase64 = f => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1]);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(f);
});
function compressImage(file, max = 1600, q = 0.85) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      res(cv.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('画像を読み込めません')); };
    img.src = url;
  });
}
async function readFileItem(f) {
  const name = f.name || 'file';
  const ext = name.split('.').pop().toLowerCase();
  const isImg = f.type.startsWith('image/') || ['heic', 'heif', 'jpg', 'jpeg', 'png', 'webp'].includes(ext);
  const isPdf = ext === 'pdf' || f.type === 'application/pdf';
  if (PROVIDERS[Settings.provider]?.noKey && (isImg || isPdf)) {
    throw new Error('この版では写真・PDFを直接読めません。文章をコピーして貼り付けるか、テキストファイルで追加してください');
  }
  if (isImg) {
    const url = await compressImage(f);
    const data = url.split(',')[1];
    return { kind: 'file', name, mime: 'image/jpeg', data, thumb: url, size: data.length * 0.75 };
  }
  if (ext === 'pdf' || f.type === 'application/pdf') {
    return { kind: 'file', name, mime: 'application/pdf', data: await fileToBase64(f), size: f.size };
  }
  if (ext === 'docx') {
    if (!window.mammoth) {
      if (window.ARTIFACT_MODE) throw new Error('この版ではWord(.docx)を読み込めません。本文をコピーして貼り付けてください');
      await loadScript(MAMMOTH_URL);
    }
    const r = await window.mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() });
    if (!r.value.trim()) throw new Error('文章を取り出せませんでした');
    return { kind: 'text', name, text: r.value, size: r.value.length };
  }
  if (ext === 'doc') throw new Error('.doc形式は非対応です。Wordで .docx かPDFに保存し直してください');
  if (f.type.startsWith('text/') || ['txt', 'md', 'csv', 'json', 'tsv'].includes(ext)) {
    const text = await f.text();
    return { kind: 'text', name, text, size: text.length };
  }
  throw new Error('未対応の形式です');
}
const fmtSize = n => (n > 1e6 ? (n / 1e6).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1e3)) + 'KB');

function viewNew() {
  setBar({ title: '新しい学び', sub: '学習対象と強度を設定', back: '/' });
  const st = { files: [], intensity: 'standard' };
  const v = $('#view');
  v.innerHTML = `<div class="page narrow">
    <section class="card">
      <h3><span class="step-n">1</span>学びたいもの</h3>
      <textarea id="nText" placeholder="例：「心理統計の基礎を学びたい」「この資料を覚えたい」など。&#10;教科書の文章をそのまま貼り付けてもOK。"></textarea>
      <div class="drop" id="drop" role="button" tabindex="0">${ic('upload')}<div><b>ファイルを追加</b><small>写真・PDF・Word(.docx)・テキスト（複数可）</small></div></div>
      <div class="row-btns"><button class="btn" id="btnCam">${ic('camera')} 写真を撮る</button></div>
      <input type="file" id="nFile" multiple accept="image/*,.pdf,.docx,.txt,.md,.csv" hidden>
      <input type="file" id="nCam" accept="image/*" capture="environment" hidden>
      <ul class="file-list" id="fileList"></ul>
      <label class="fld">${ic('target')} 目標（任意）<input type="text" id="nGoal" placeholder="例：来月の試験で8割取る／仕事で説明できるレベル"></label>
    </section>
    <section class="card">
      <h3><span class="step-n">2</span>学習強度</h3>
      <div class="int-grid">${Object.entries(INTENSITY).map(([id, I]) => `
        <button class="int ${id === st.intensity ? 'sel' : ''}" data-int="${id}" style="background:${I.grad}">
          <b>${I.label}</b><small>${I.desc}</small><span class="meta">${I.cours}クール · 総まとめ${I.final}問</span>
        </button>`).join('')}</div>
    </section>
    ${hasKey() ? '' : `<div class="warn">${ic('lock')} 教材の自動作成にはAIのAPIキーが必要です。<a href="#/settings">設定でキーを入力 ›</a></div>`}
    <button class="btn primary big" id="btnCreate">${ic('zap')} コースを作成する</button>
  </div>`;

  // 入力中の内容（文章・目標・強度）は自動で下書き保存し、閉じても戻ってきたら復元する
  const dr = UIPrefs.draft;
  if (dr && (dr.text || dr.goal)) {
    $('#nText').value = dr.text || '';
    $('#nGoal').value = dr.goal || '';
    if (INTENSITY[dr.intensity]) { st.intensity = dr.intensity; $$('.int', v).forEach(b => b.classList.toggle('sel', b.dataset.int === st.intensity)); }
    toast('前回の入力を復元しました');
  }
  const saveDraft = debounce(() => {
    if (st.created) return;
    UIPrefs.draft = { text: $('#nText')?.value || '', goal: $('#nGoal')?.value || '', intensity: st.intensity };
    saveUI();
  }, 400);
  $('#nText').addEventListener('input', saveDraft);
  $('#nGoal').addEventListener('input', saveDraft);
  const flushDraft = () => { if (!st.created && $('#nText')) { UIPrefs.draft = { text: $('#nText').value, goal: $('#nGoal').value, intensity: st.intensity }; saveUI(); } };
  window.addEventListener('pagehide', flushDraft);
  App.cleanups.push(() => { flushDraft(); window.removeEventListener('pagehide', flushDraft); });

  const renderFiles = () => {
    $('#fileList').innerHTML = st.files.map((f, i) => `<li class="file-item">
      ${f.thumb ? `<img src="${f.thumb}" alt="">` : `<span class="fi-ic ${f.mime === 'application/pdf' ? 'pdf' : /\.docx$/i.test(f.name) ? 'doc' : 'txt'}">${esc((f.name.split('.').pop() || '').toUpperCase().slice(0, 4))}</span>`}
      <span class="fi-name">${esc(f.name)}<small>${fmtSize(f.size)}</small></span>
      <button class="icon-btn sm" data-rm="${i}" aria-label="削除">${ic('x')}</button></li>`).join('');
  };
  const addFiles = async list => {
    for (const f of list) {
      try { st.files.push(await readFileItem(f)); renderFiles(); }
      catch (e) { toast(`${f.name}: ${e.message}`, 4000); }
    }
  };
  $('#nFile').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  $('#nCam').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
  $('#btnCam').onclick = () => $('#nCam').click();
  const drop = $('#drop');
  drop.onclick = () => $('#nFile').click();
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); addFiles([...e.dataTransfer.files]); };
  const onPaste = e => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); addFiles(files); }
  };
  document.addEventListener('paste', onPaste);
  App.cleanups.push(() => document.removeEventListener('paste', onPaste));

  v.onclick = e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { st.files.splice(+rm.dataset.rm, 1); renderFiles(); return; }
    const it = e.target.closest('[data-int]');
    if (it) { st.intensity = it.dataset.int; $$('.int', v).forEach(b => b.classList.toggle('sel', b === it)); saveDraft(); }
  };

  $('#btnCreate').onclick = async () => {
    const text = $('#nText').value.trim();
    const goal = $('#nGoal').value.trim();
    if (!text && !st.files.length) return toast('学びたいものを入力するか、ファイルを追加してください');
    if (!hasKey()) {
      if (await confirmBox('APIキーが未設定です', '教材の自動作成にはAIのAPIキーが必要です。設定画面を開きますか？', '設定を開く')) go('/settings');
      return;
    }
    const total = st.files.reduce((s, f) => s + (f.size || 0), 0);
    if (total > 15e6 && !(await confirmBox('ファイルが大きめです', `合計 ${fmtSize(total)} あります。AIが処理できない場合は、ファイルを分けて別コースにしてください。続けますか？`, '続ける'))) return;
    const sources = st.files.map(({ thumb, size, ...f }) => f);
    if (text) sources.unshift({ kind: 'text', name: '学習者の入力テキスト', text });
    let plan;
    const ok = await runGen('内容を分析してコースを設計中…', async sig => { plan = await genPlan({ goal, intensity: st.intensity, sources, signal: sig }); });
    if (!ok) return;
    const c = {
      id: uid(), ...plan, intensity: st.intensity, userGoal: goal,
      sourceNames: st.files.map(f => f.name), createdAt: Date.now(), updatedAt: Date.now(),
      final: null, finalProgress: { session: null, results: [] },
    };
    if (!c.goal) c.goal = goal;
    await DB.put('sources', { id: c.id, items: sources });
    await saveCourse(c);
    st.created = true; delete UIPrefs.draft; saveUI();
    go('/c/' + c.id);
  };
}

/* ================= コース画面 ================= */
function viewCourse(c) {
  setBar({
    title: c.title, sub: `${INTENSITY[c.intensity]?.label}コース · ${c.cours.length}クール`, back: '/',
    actions: [{
      icon: 'trash', label: 'コースを削除', onClick: async () => {
        if (!(await confirmBox('コースを削除', `「${c.title}」と学習記録をすべて削除します。元に戻せません。`, '削除する', 'danger'))) return;
        App.courses.delete(c.id);
        await DB.del('courses', c.id);
        await DB.del('sources', c.id);
        toast('削除しました');
        go('/');
      },
    }],
  });
  const st = courseStats(c);
  const na = nextAction(c);
  const fkey = 'c-' + c.id;
  const done = allCoursDone(c);
  const fr = c.finalProgress?.results || [];
  const best = fr.length ? Math.max(...fr.map(r => r.correct / r.total)) : null;
  const v = $('#view');
  v.innerHTML = `<div class="page">
    <section class="chero foldable ${UIPrefs.folds[fkey] ? 'folded' : ''}">
      <div class="chero-row">
        <div class="chero-main"><div class="chero-pct">${st.pct}<small>%</small></div>
          <div class="pbar light"><i style="width:${st.pct}%"></i></div></div>
        <button class="btn white" data-go="${na.path}">${ic('chevR')} ${esc(na.text)}</button>
        ${foldBtn(fkey)}
      </div>
      <div class="fold-body chero-detail">
        ${c.summary ? `<p>${esc(c.summary)}</p>` : ''}
        ${c.goal ? `<p class="goal">${ic('target')} ${esc(c.goal)}</p>` : ''}
        ${c.sourceNames?.length ? `<p class="srcs">${ic('file')} ${c.sourceNames.map(esc).join('、')}</p>` : ''}
      </div>
    </section>
    ${weakCourseHTML(c)}
    ${bookCardHTML(c)}
    ${scoreChartHTML(c)}
    ${c.cours.map((k, i) => courCard(c, k, i)).join('')}
    <div class="cour final ${done ? '' : 'locked'}">
      <button class="cour-head" ${done ? `data-go="/c/${c.id}/final"` : 'disabled'}>
        <div class="cour-num">${ic('award')}</div>
        <div class="cour-info"><div class="cour-title">総まとめテスト</div>
          <div class="cour-meta">${done ? (best != null ? `<span class="tag">最高 ${Math.round(best * 100)}%</span><span>${fr.length}回受験</span>` : '<span>全クールの総復習</span>') : '<span>全クール修了で解放</span>'}</div></div>
        <div class="cour-go">${done ? (fr.length ? 'もう一度' : '挑戦する') : ic('lock')}</div>
      </button>
    </div>
    </div>`;
  bindFolds(v);
  v.onclick = e => {   // 正答率グラフの絞り込み（すべて／クール別／総まとめ・解き直し）
    const b = e.target.closest('[data-scsel]');
    if (!b) return;
    (App.scoreSel ||= {})[c.id] = /^\d+$/.test(b.dataset.scsel) ? +b.dataset.scsel : b.dataset.scsel;
    b.closest('.score-card').outerHTML = scoreChartHTML(c);
  };
}
/* ---------- 正答率の推移 ---------- */
const SCORE_KIND = { mini: ['ミニ', '#0ea5e9'], main: ['本テスト', '#4f46e5'], rtest: ['復習', '#f59e0b'], final: ['総まとめ', '#e11d48'], drill: ['解き直し', '#10b981'] };
/** 受験の記録（新しいデータは c.scoreLog、それ以前のデータは各クールの結果から復元）を時系列にそろえる */
function scoreSeries(c) {
  const m = new Map();
  const add = (kind, k, o) => {
    if (!o?.at || !o.total) return;
    const key = o.attempt || `${kind}${k}${o.at}`;
    m.set(key, { key, at: o.at, kind, k, correct: o.correct, total: o.total });
  };
  c.cours.forEach((cour, k) => { add('mini', k, cour.progress.mini); add('main', k, cour.progress.main); add('rtest', k, cour.progress.lastReview); });
  arr(c.finalProgress?.results).forEach(r => add('final', null, r));
  arr(c.drill?.results).forEach(r => add('drill', null, r));
  arr(c.scoreLog).forEach(e => m.set(e.key, e));
  return [...m.values()].sort((a, b) => a.at - b.at);
}
function scoreChartHTML(c) {
  const series = scoreSeries(c);
  if (series.length < 2) return '';
  const kOf = e => (e.k == null ? 'g' : e.k);   // 'g' = クールをまたぐ記録（総まとめ・解き直し）
  const have = new Set(series.map(kOf));
  let sel = (App.scoreSel ||= {})[c.id] ?? 'all';
  if (sel !== 'all' && !have.has(sel)) sel = 'all';
  const all = sel === 'all' ? series : series.filter(e => kOf(e) === sel);
  const chips = have.size < 2 ? '' : `<div class="score-chips">${[['all', 'すべて'], ...c.cours.map((_, i) => [i, `第${i + 1}`]).filter(([i]) => have.has(i)), ...(have.has('g') ? [['g', '総まとめ・解き直し']] : [])]
    .map(([key, label]) => `<button class="chip ${key === sel ? 'on' : ''}" data-scsel="${key}" data-sc="${c.id}">${label}</button>`).join('')}</div>`;
  const pts = all.slice(-20);
  const W = 320, H = 170, L = 34, R = 20, Tp = 12, B = 28;
  const X = i => L + (pts.length === 1 ? 0 : (i * (W - L - R)) / (pts.length - 1));
  const Y = r => Tp + (1 - r) * (H - Tp - B);
  const pc = e => e.correct / e.total;
  let g = [0, 0.5, 0.8, 1].map(v => `<line x1="${L}" y1="${Y(v).toFixed(1)}" x2="${W - R}" y2="${Y(v).toFixed(1)}" stroke="${v === 0.8 ? '#86efac' : '#e4e7f4'}" ${v === 0.8 ? 'stroke-dasharray="4 3"' : ''}/><text x="${L - 4}" y="${(Y(v) + 3).toFixed(1)}" text-anchor="end" font-size="9.5" fill="#8a90b0">${Math.round(v * 100)}</text>`).join('');
  g += `<polyline points="${pts.map((e, i) => `${X(i).toFixed(1)},${Y(pc(e)).toFixed(1)}`).join(' ')}" fill="none" stroke="#a5b4fc" stroke-width="2" stroke-linejoin="round"/>`;
  g += pts.map((e, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(pc(e)).toFixed(1)}" r="4.2" fill="${SCORE_KIND[e.kind][1]}" stroke="#fff" stroke-width="1.5"><title>${esc(SCORE_KIND[e.kind][0])} ${e.correct}/${e.total}（${Math.round(pc(e) * 100)}%）${fmtDate(e.at)}</title></circle>`).join('');
  const step = Math.ceil(pts.length / 6);
  g += pts.map((e, i) => (i % step === 0 || i === pts.length - 1) ? `<text x="${X(i).toFixed(1)}" y="${H - B + 13}" text-anchor="middle" font-size="9.5" fill="#4b5070">${fmtDate(e.at)}</text>` : '').join('');
  const kinds = [...new Set(pts.map(e => e.kind))];
  const avg = Math.round((pts.reduce((s, e) => s + pc(e), 0) / pts.length) * 100);
  const last = Math.round(pc(pts[pts.length - 1]) * 100), first = Math.round(pc(pts[0]) * 100);
  const key = 'score-' + c.id;
  return `<section class="card score-card foldable ${UIPrefs.folds[key] ? 'folded' : ''}">
    <div class="cal-title">${ic('award')}<b>正答率の推移</b><span class="muted small">直近${pts.length}回 · 平均 ${avg}% · 最新 ${last}%（${last >= first ? '+' : ''}${last - first}pt）</span>${foldBtn(key)}</div>
    <div class="fold-body">${chips}<svg class="fg-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="正答率の推移">${g}</svg>
      <div class="score-legend">${kinds.map(k => `<span><i style="background:${SCORE_KIND[k][1]}"></i>${SCORE_KIND[k][0]}</span>`).join('')}<span class="muted">点線＝80%</span></div></div>
  </section>`;
}
function bookCardHTML(c) {
  const n = c.cours.reduce((m, k) => m + (k.in1 ? 1 : 0) + (k.in2 ? 1 : 0), 0);
  if (!n) return '';
  return `<button class="book-card" data-go="/c/${c.id}/all">
    <span class="bk-ic">${ic('book')}</span>
    <span class="bk-tx"><b>全資料をA4でまとめて読む</b><small>これまでに作成した Input ${n}件を1冊に統合（2段組み・図表つき）</small></span>
    ${ic('chevR')}</button>`;
}
function weakCourseHTML(c) {
  const w = weakPoints(c);
  if (!w.length) return '';
  const fkey = 'weak-' + c.id;
  return `<section class="weak-card foldable ${UIPrefs.folds[fkey] ? 'folded' : ''}">
    <div class="due-head">${ic('alert')}<b>苦手ポイント ${w.length}件</b><button class="btn white sm" data-go="/c/${c.id}/drill">${ic('refresh')} 解き直す</button>${foldBtn(fkey)}</div>
    <div class="fold-body"><ul class="weak-list">${w.slice(0, 12).map(x => `<li style="--c:${x.cour.color}">
      <span class="wk">第${x.k + 1}</span><span class="wt">${mdInline(esc(x.text))}</span>${x.n > 1 ? `<span class="wn">×${x.n}</span>` : ''}</li>`).join('')}
      ${w.length > 12 ? `<li class="more">ほか ${w.length - 12}件</li>` : ''}</ul></div>
  </section>`;
}
function courCard(c, k, i) {
  const pr = k.progress;
  const unlocked = isCourUnlocked(c, i);
  const finished = pr.step >= 4;
  const isDue = k.review?.due && k.review.due < startOfDay(Date.now()) + DAY;
  const steps = STEPS.map((s, j) => {
    const state = !unlocked ? 'lock' : j < pr.step ? 'done' : j === pr.step ? 'cur' : 'lock';
    const res = s.key === 'mini' ? pr.mini : s.key === 'main' ? pr.main : null;
    const can = unlocked && j <= pr.step;
    return `<button class="step ${state}" ${can ? `data-go="/c/${c.id}/k/${i}/${s.key}"` : 'disabled'}>
      <span class="dot">${state === 'done' ? ic('check') : ic(s.icon)}</span><span class="sl">${s.label}</span>
      ${res ? `<span class="sc">${res.correct}/${res.total}</span>` : ''}</button>`;
  }).join('<i class="step-line"></i>');
  let go2, label;
  if (!unlocked) { go2 = ''; label = ic('lock'); }
  else if (!finished) { go2 = `/c/${c.id}/k/${i}/${STEPS[pr.step].key}`; label = pr.step === 0 && !Object.keys(pr.points).length ? 'はじめる' : 'つづける'; }
  else { go2 = `/c/${c.id}/k/${i}/review`; label = isDue ? '復習する' : '復習'; }
  const rv = finished && k.review?.due
    ? `<span class="rbadge ${isDue ? 'due' : ''}">${ic('clock')} 復習 ${isDue ? dueLabel(k.review.due) : fmtDate(k.review.due)}</span>` : '';
  return `<div class="cour ${unlocked ? '' : 'locked'} ${finished ? 'finished' : ''}" style="--c:${k.color}">
    <button class="cour-head" ${go2 ? `data-go="${go2}"` : 'disabled'}>
      <div class="cour-num">${finished ? ic('check') : i + 1}</div>
      <div class="cour-info"><div class="cour-title">${esc(k.title)}</div>
        <div class="cour-meta"><span class="tag">${esc(k.domain)}</span><span class="stars">${stars(k.difficulty)}</span>${rv}</div></div>
      <div class="cour-go ${isDue ? 'hot' : ''}">${label}</div>
    </button>
    <div class="steps">${steps}</div>
  </div>`;
}

/* ================= 学習テキスト（A4リーダー） ================= */
const PAGE_W = 794, PAGE_H = 1123;   // A4 (96dpi)
/** ページの大きさ。a4＝紙の実寸（iPad・PC）。phone＝A4と同じ縦横比で縮めた「小さな紙」（iPhoneなど狭い画面）。
    どちらも2段組みで、1行の文字数は固定（phoneは1段あたり13文字前後）。画面には拡縮して見せるだけで組み直さない。 */
const PAGES = { a4: { kind: 'a4', w: PAGE_W, h: PAGE_H }, phone: { kind: 'phone', w: 380, h: 537 } };
let PAGE = PAGES.a4;
if (UIPrefs.readerV !== 2) { UIPrefs.readerV = 2; UIPrefs.readerMode = 'auto'; UIPrefs.zoom = {}; saveUI(); }   // 表示方式を変えたので、以前の表示設定は一度だけ初期化する

function ptRow(p, pr, k = 0) {
  const st = pr.points[p.id] || 0;
  const weak = pr.weak[p.id];
  return `<div class="pt ${weak ? 'weak' : ''}" data-pid="${p.id}" data-k="${k}" data-st="${st}">
    <div class="pt-text">${mdInline(esc(p.text))}${weak ? '<span class="tag-weak">テストで誤答</span>' : ''}</div>
    <div class="pt-btns"><button data-v="3" class="ok" aria-label="理解した">○</button><button data-v="2" class="mid" aria-label="あいまい">△</button><button data-v="1" class="ng" aria-label="まだ">×</button></div>
  </div>`;
}

/** 学習テキストを「ブロック」に分解する。A4ではブロック単位でページに詰め、画面幅モードでは連続表示する。
    data-a はブロックの位置ID（読書位置の保存・復元に使う） */
function docBlocks(d, di, key, k, cour, extraHead = '', opt = {}) {
  const pr = cour.progress, out = [], st = `style="--c:${cour.color}"`;
  out.push({ di, keep: true, span: !opt.book, newPage: di > 0 && !opt.book, html: `<header class="paper-head blk ${opt.book ? 'inbook' : ''}" data-a="d${di}h" ${st}>
      <div class="paper-kicker">COUR ${k + 1} · ${key === 'in1' ? 'INPUT① 基礎' : 'INPUT② 発展'}</div>
      <h1>${esc(d.title || cour.title)}</h1>
      ${d.lead ? `<p class="lead">${esc(d.lead)}</p>` : ''}${extraHead}
    </header>` });
  d.sections.forEach((s, si) => {
    out.push({ di, keep: true, sec: true, sid: `${di}-${si}`, html: `<div class="psec blk" data-a="d${di}s${si}" ${st}><h2 id="sec-${di}-${si}"><span class="num">${si + 1}</span><span>${esc(s.heading)}</span></h2></div>` });
    renderMD(s.body, true).forEach((h, bi) => out.push({ di, sid: `${di}-${si}`, keep: /^<h4/.test(h) || /[：:]\s*<\/p>\s*$/.test(h), html: `<div class="md blk" data-a="d${di}s${si}b${bi}" ${st}>${h}</div>` }));
    const fg = s.figure ? Figure.html(s.figure) : '';
    if (fg) out.push({ di, sid: `${di}-${si}`, html: `<div class="fig-wrap blk" data-a="d${di}s${si}f" ${st}>${fg}</div>` });
    if (s.points.length) {
      out.push({ di, sid: `${di}-${si}`, html: `<div class="psec blk" data-a="d${di}s${si}c" ${st}><div class="checks"><div class="checks-title">${ic('check')} チェックポイント<small>○理解 △あいまい ×まだ</small></div>
        ${s.points.map(p => ptRow(p, pr, k)).join('')}</div></div>` });
    }
  });
  return out;
}

/** ブロックをA4ページ（794×1123px・2段組み）に詰める。画面外で高さを測ってから、できあがったページを返す。
    タイトル（span）はページ上部に全幅で置き、本文は左段→右段→次のページの順に流す */
function paginate(blocks, labels, color) {
  const host = document.createElement('div');
  host.className = `papers paginate-host pg-${PAGE.kind}`;
  host.style.cssText = `position:absolute;left:-12000px;top:0;visibility:hidden;pointer-events:none;width:${PAGE.w}px;--pw:${PAGE.w}px;--c:${color}`;
  document.body.appendChild(host);
  const sheets = [];
  let sheet = null, ci = 0;
  const newSheet = di => {
    const sh = document.createElement('article');
    sh.className = 'paper sheet';
    sh.dataset.di = di;
    sh.innerHTML = '<div class="sheet-body"><div class="sheet-top"></div><div class="cols"><div class="col"></div><div class="col"></div></div></div>';
    host.appendChild(sh);
    sheets.push(sh);
    sheet = sh; ci = 0;
  };
  const colOf = () => sheet.querySelectorAll('.col')[ci];
  const nextCol = di => { if (ci === 0) ci = 1; else newSheet(di); };
  const over = el => el.scrollHeight > el.clientHeight + 1;
  const tmp = document.createElement('div');
  let forceNew = false;
  /** はみ出す表・箇条書きは、行（項目）の途中で次の段へ分ける（表は見出し行をくり返す）。分けた残りのHTMLを返す */
  const splitBlock = (el, col) => {
    const host = el.querySelector(':scope > .md-table > table > tbody') || el.querySelector(':scope > ul, :scope > ol');
    if (!host || host.children.length < 4) return null;
    const items = [...host.children];
    const full = el.cloneNode(true);   // 分ける前の複製（残り側の元になる）
    let k = items.length;
    while (k > 2 && over(col)) items[--k].remove();
    if (over(col) || k >= items.length) { items.slice(k).forEach(x => host.appendChild(x)); return null; }
    if (items.length - k === 1 && k > 2) host.removeChild(items[--k]);   // 最後の1行だけが次に送られるのを避ける
    const rest = full;
    const rh = rest.querySelector(':scope > .md-table > table > tbody') || rest.querySelector(':scope > ul, :scope > ol');
    [...rh.children].slice(0, k).forEach(x => x.remove());
    if (rh.localName === 'ol') rh.setAttribute('start', String((parseInt(host.getAttribute('start'), 10) || 1) + k));
    rest.dataset.a = (el.dataset.a || '') + '~';
    delete rest.dataset.keep;
    return rest.outerHTML;
  };
  /* 区切りは「意味のあるところ」で: 1つの節が1段に収まるのに、今の段の残りに入らない（残りが段の45%未満）なら、
     節の途中で切らずに節ごと次の段（ページ）へ送る。長い節は、見出し＋最初のまとまりを残して後ろから流す */
  const groups = new Map();
  blocks.forEach(b => { if (b.sid) { if (!groups.has(b.sid)) groups.set(b.sid, []); groups.get(b.sid).push(b); } });
  const measure = grp => {
    const probe = document.createElement('div');
    probe.className = 'col';
    probe.style.cssText = `position:absolute;left:0;top:0;width:${colOf().getBoundingClientRect().width}px;flex:none;height:auto;overflow:visible;visibility:hidden`;
    probe.innerHTML = grp.map(b => b.html).join('');
    sheet.appendChild(probe);
    const h = probe.scrollHeight;
    probe.remove();
    return h;
  };
  const usedOf = col => { const l = col.lastElementChild; return l ? l.getBoundingClientRect().bottom - col.getBoundingClientRect().top : 0; };
  const queue = blocks.slice();
  while (queue.length) {
    const blk = queue.shift();
    tmp.innerHTML = blk.html;
    const el = tmp.firstElementChild;
    if (blk.keep) el.dataset.keep = '1';
    if (!sheet || blk.newPage || forceNew) { newSheet(blk.di); forceNew = false; }
    else if (blk.sec) {
      const c0 = colOf();
      if (c0.children.length) {
        const full = c0.clientHeight, rem = full - usedOf(c0), H = measure(groups.get(blk.sid) || [blk]) + 12;
        if (H <= full && H > rem && rem < full * 0.45) {
          const move = [];   // 直前の見出し類（資料の見出しなど）も一緒に送る
          for (let l = c0.lastElementChild; l && l.dataset.keep === '1' && l !== c0.firstElementChild; l = l.previousElementSibling) move.unshift(l);
          nextCol(blk.di);
          move.forEach(m => colOf().appendChild(m));
        }
      }
    }
    if (blk.span && ci === 0 && !colOf().children.length) { sheet.querySelector('.sheet-top').appendChild(el); continue; }
    let col = colOf();
    col.appendChild(el);
    if (over(col)) {
      const restHtml = splitBlock(el, col);
      if (restHtml) { queue.unshift({ ...blk, html: restHtml, keep: false, span: false }); nextCol(blk.di); continue; }
    }
    if (over(col) && col.children.length > 1) {
      // 入りきらない → 次の段（次のページ）へ。見出しだけが段末に残らないよう、直前の見出しも一緒に送る
      const move = [el];
      let prev = el.previousElementSibling;
      while (prev && prev.dataset.keep === '1' && prev !== col.firstElementChild) { move.unshift(prev); prev = prev.previousElementSibling; }
      nextCol(blk.di);
      col = colOf();
      move.forEach(m => col.appendChild(m));
      if (over(col)) {   // 次の段でもはみ出す長い表・箇条書きは、そこで行ごとに分ける
        const restHtml = splitBlock(el, col);
        if (restHtml) { queue.unshift({ ...blk, html: restHtml, keep: false, span: false }); nextCol(blk.di); continue; }
      }
    }
    if (over(col)) { col.closest('.sheet').classList.add('tall'); forceNew = true; }   // 1ブロックで段を超える（長い表など）は、そのページだけ縦に伸ばす
  }
  sheets.forEach((sh, i) => {
    const f = document.createElement('footer');
    f.className = 'sheet-foot';
    f.innerHTML = `<span>${esc(labels[sh.dataset.di] || '')}</span><span>${i + 1} / ${sheets.length}</span>`;
    sh.appendChild(f);
  });
  return { sheets, host };
}

async function viewInput(c, k, kind) {
  const rid = App.routeId;
  const cour = c.cours[k], pr = cour.progress;
  const base = `/c/${c.id}`;
  if (!isCourUnlocked(c, k)) return go(base);
  if (kind === 'in1' && !cour.in1) {
    const ok = await runGen(`第${k + 1}クール「${cour.title}」の学習テキストを作成中…`, s => genPartA(c, k, s));
    if (rid !== App.routeId) return;
    if (!ok) return go(base);
    await saveCourse(c);
  }
  if (kind === 'in2') {
    if (pr.step < 2) return go(`${base}/k/${k}/${pr.step < 1 ? 'in1' : 'mini'}`);
    if (!cour.in2) {
      const ok = await runGen(`ミニテストの結果をふまえて Input② を作成中…`, s => genPartB(c, k, s));
      if (rid !== App.routeId) return;
      if (!ok) return go(base);
      await saveCourse(c);
    }
  }
  if (kind === 'review' && (pr.step < 4 || !cour.in2)) return go(base);
  if (rid !== App.routeId) return;

  const docsSel = kind === 'in1' ? [['in1', cour.in1]] : kind === 'in2' ? [['in2', cour.in2]] : [['in1', cour.in1], ['in2', cour.in2]];
  const label = { in1: 'Input① 基礎', in2: 'Input② 発展', review: '復習（Input①＋②）' }[kind];
  const nextLabel = { in1: 'ミニテストへ', in2: '本テストへ', review: '復習テストへ' }[kind];
  const weakN = Object.keys(pr.weak).length;
  const last = pr.lastReview || pr.main;
  const rv = cour.review;
  const reviewHead = kind === 'review' ? `<div class="review-note">${ic('refresh')}
    前回 ${last ? `${last.correct}/${last.total}問正解` : '-'} · 要復習ポイント <b>${weakN}</b>件
    ${weakN ? '（<span class="tag-weak">テストで誤答</span> を重点的に）' : ''}
    ${rv?.due ? `<span class="rv-due">${ic('clock')} 次回 ${fmtDate(rv.due)}（${dueLabel(rv.due)}）<button class="btn sm" data-resched>日程変更</button></span>` : ''}</div>` : '';

  return mountDocs(c, {
    items: docsSel.map(([key, d]) => ({ key, d, k, cour })),
    kind, pr, color: cour.color, reviewHead, nextLabel, confirmRest: true,
    bar: { title: `第${k + 1}クール ${cour.title}`, sub: label, back: base },
    getPos: () => pr.pos?.[kind],
    setPos: p => { (pr.pos ||= {})[kind] = p; },
    legacyScroll: () => pr.scroll?.[kind],
    async onNext() {
      if (kind === 'in1') { pr.step = Math.max(pr.step, 1); await saveCourse(c); go(`${base}/k/${k}/mini`); }
      else if (kind === 'in2') { pr.step = Math.max(pr.step, 3); await saveCourse(c); go(`${base}/k/${k}/main`); }
      else go(`${base}/k/${k}/rtest`);
    },
    async onResched(savePos) {
      const days = await modal({
        title: '次回の復習日を変更',
        body: `<p class="muted small">現在の予定: ${rv?.due ? `${fmtDate(rv.due)}（${dueLabel(rv.due)}）` : '未設定'}</p>`,
        buttons: [...[['今日', 0], ['明日', 1], ['3日後', 3], ['1週間後', 7], ['2週間後', 14], ['1か月後', 30]].map(([l, d]) => ({ label: l, value: d })), { label: 'キャンセル', value: null }],
      });
      if (days == null) return;
      setReviewIn(cour, days);
      savePos();
      await saveCourse(c);
      toast(`次回の復習を ${fmtDate(cour.review.due)}（${dueLabel(cour.review.due)}）にしました`);
      route();
    },
  });
}

/** コースの Input 資料を「全部まとめて」A4で読む */
function viewBook(c) {
  const items = [];
  c.cours.forEach((cour, k) => {
    if (cour.in1) items.push({ key: 'in1', d: cour.in1, k, cour });
    if (cour.in2) items.push({ key: 'in2', d: cour.in2, k, cour });
  });
  if (!items.length) { toast('まだ学習テキストがありません。クールを進めると追加されます'); return go('/c/' + c.id); }
  const secN = items.reduce((n, it) => n + it.d.sections.length, 0);
  const ptN = items.reduce((n, it) => n + it.d.sections.reduce((m, s) => m + s.points.length, 0), 0);
  const color = c.cours[items[0].k].color;
  const cover = { di: 0, keep: true, span: true, html: `<header class="paper-head blk" data-a="d0cover" style="--c:${color}">
      <div class="paper-kicker">全資料まとめ</div>
      <h1>${esc(c.title)}</h1>
      ${c.goal ? `<p class="lead">${esc(c.goal)}</p>` : ''}
      <div class="book-meta">${new Set(items.map(it => it.k)).size}クール ／ ${secN}セクション ／ チェックポイント${ptN}個</div>
    </header>` };
  return mountDocs(c, {
    items, kind: 'book', book: true, cover, color, confirmRest: false, nextLabel: 'コースに戻る',
    bar: { title: '全資料まとめ', sub: c.title, back: '/c/' + c.id },
    labels: items.map(() => `${c.title}（全資料）`),
    tocLabels: items.map(it => `第${it.k + 1}クール ${it.cour.title} ・ ${it.key === 'in1' ? 'Input①' : 'Input②'}`),
    getPos: () => c.bookPos,
    setPos: p => { c.bookPos = p; },
    onNext: async () => go('/c/' + c.id),
  });
}

/** 学習テキストのリーダー本体（クール単位・全資料まとめ 共通） */
function mountDocs(c, cfg) {
  const { items, kind } = cfg;
  const docs = items.map(it => [it.key, it.d]);
  const labels = cfg.labels || items.map(it => `COUR ${it.k + 1} · ${it.key === 'in1' ? 'INPUT① 基礎' : 'INPUT② 発展'}`);
  const tocLabels = cfg.tocLabels || labels;
  setBar({ ...cfg.bar, actions: [
    { icon: 'download', label: '印刷・PDF保存', onClick: () => printSheets() },
    { icon: 'list', label: '目次', onClick: () => openToc() },
  ] });
  /** A4の用紙をそのまま印刷（ブラウザの印刷画面で「PDFに保存」を選べばPDFになる） */
  function printSheets() {
    if (!$('.sheet', reader())) return toast('A4表示にすると、紙のレイアウトのまま印刷・PDF保存できます（下のバーの「全幅/A4」ボタン）', 4500);
    toast('印刷画面で「PDFに保存」を選ぶとPDFにできます', 2500);
    setTimeout(() => window.print(), 400);
  }
  const blocks = (cfg.cover ? [cfg.cover] : []).concat(items.flatMap((it, di) => docBlocks(it.d, di, it.key, it.k, it.cour, di === 0 ? (cfg.reviewHead || '') : '', { book: !!cfg.book })));
  const progOf = k => c.cours[k].progress;

  const v = $('#view');
  v.className = 'v-reader';
  v.innerHTML = `<div class="reader" id="reader"><div class="papers-outer"><div class="papers-fit"><div class="papers" id="papers" style="--c:${cfg.color}"></div></div></div></div>
    <div class="pos-pill" id="posPill">
      <button data-nav="prev" aria-label="前へ">${ic('chevL')}</button>
      <button class="pp-main" data-nav="toc" aria-label="目次を開く"><span id="ppPos"></span><small id="ppSec"></small></button>
      <button data-nav="next" aria-label="次へ">${ic('chevR')}</button>
    </div>
    <div class="readbar">
      ${zoomGroup()}
      <span class="rb-prog" id="rbProg"></span>
      <button class="btn primary rb-next" id="rbNext">${cfg.nextLabel}${ic('chevR')}</button>
    </div>`;

  const allPts = items.flatMap(it => it.d.sections.flatMap(s => s.points.map(p => ({ p, pr: it.cour.progress }))));
  const updateProg = () => {
    const ok = allPts.filter(x => x.pr.points[x.p.id] === 3).length;
    const set = allPts.filter(x => x.pr.points[x.p.id] > 0).length;
    $('#rbProg').innerHTML = `<span><b>○ ${ok}</b>/${allPts.length}</span><small>${set < allPts.length ? `未確認 ${allPts.length - set}` : '確認済'}</small>`;
  };
  updateProg();

  /* ---------- 位置（ブロックIDと、その中の相対位置で記録するので、A4/画面幅を切り替えても保てる） ---------- */
  const reader = () => $('#reader');
  const rTop = () => reader().getBoundingClientRect().top;
  function capture() {
    if (!reader()) return null;   // 画面を離れた後に遅れて呼ばれても落ちないように
    const top = rTop();
    for (const el of $$('[data-a]', reader())) {
      const b = el.getBoundingClientRect();
      if (b.bottom > top + 4) return { a: el.dataset.a, f: clamp((top - b.top) / Math.max(1, b.height), 0, 1) };
    }
    return null;
  }
  function restore(p) {
    const el = p && $(`[data-a="${p.a}"]`, reader());
    if (!el) return false;
    const b = el.getBoundingClientRect();
    reader().scrollTop += b.top - rTop() + p.f * b.height;
    return true;
  }
  const scrollToEl = (el, smooth = true) => {
    if (!el) return;
    reader().scrollTo({ top: reader().scrollTop + el.getBoundingClientRect().top - rTop() - 6, behavior: smooth ? 'smooth' : 'auto' });
  };
  const secOf = a => { const m = /^d(\d+)(?:s(\d+))?/.exec(a || ''); return m ? { di: +m[1], si: m[2] == null ? -1 : +m[2] } : { di: 0, si: -1 }; };
  const sheets = () => $$('.sheet', reader());

  function doSavePos() {
    const p = capture();
    if (!p) return;
    const r = reader(), max = r.scrollHeight - r.clientHeight;
    cfg.setPos({ ...p, pct: max > 0 ? r.scrollTop / max : 0, at: Date.now() });
    saveCourse(c);
  }
  const savePosSoon = debounce(doSavePos, 700);
  App.cleanups.push(() => { try { if (reader()) doSavePos(); } catch {} });
  // タブを隠す・閉じる時も、読んでいた位置を待たずに保存する
  const flushPos = () => { try { if (reader()) doSavePos(); } catch {} };
  const onHide = () => { if (document.hidden) flushPos(); };
  window.addEventListener('pagehide', flushPos);
  document.addEventListener('visibilitychange', onHide);
  App.cleanups.push(() => { window.removeEventListener('pagehide', flushPos); document.removeEventListener('visibilitychange', onHide); });

  /* ---------- 現在位置の表示（ページ/セクション） ---------- */
  function updatePill() {
    const p = capture();
    if (!p) return;
    const { di, si } = secOf(p.a);
    const d = docs[di][1];
    const sec = d.sections[Math.max(0, si)];
    const sh = sheets();
    if (sh.length) {
      const pg = sh.indexOf($(`[data-a="${p.a}"]`, reader())?.closest('.sheet')) + 1;
      $('#ppPos').textContent = `p.${pg}/${sh.length}`;
    } else {
      const total = docs.reduce((n, [, x]) => n + x.sections.length, 0);
      const no = docs.slice(0, di).reduce((n, [, x]) => n + x.sections.length, 0) + Math.max(0, si) + 1;
      $('#ppPos').textContent = `${no}/${total}`;
    }
    $('#ppSec').textContent = si < 0 ? (cfg.book && di === 0 ? '表紙' : 'はじめに') : sec.heading;
  }
  let pillRaf = 0;
  const onScroll = () => { savePosSoon(); cancelAnimationFrame(pillRaf); pillRaf = requestAnimationFrame(updatePill); };

  /* ---------- 前へ／次へ（A4=ページ、画面幅=セクション） ---------- */
  function step(dir) {
    const r = reader(), top = rTop();
    const sh = sheets();
    const targets = sh.length ? sh : $$('h2[id^="sec-"]', r);
    if (!targets.length) return;
    const pos = targets.map(t => t.getBoundingClientRect().top - top);
    if (dir > 0) { const i = pos.findIndex(y => y > 24); scrollToEl(i >= 0 ? targets[i] : targets[targets.length - 1]); }
    else { let i = -1; pos.forEach((y, j) => { if (y < -24) i = j; }); scrollToEl(targets[Math.max(0, i)]); }
  }

  /* ---------- 目次 ---------- */
  function openToc() {
    const sh = sheets();
    const cur = secOf(capture()?.a);
    const rows = items.map((it, di) => `<div class="toc-doc">${items.length > 1 ? `<div class="toc-dh">${esc(tocLabels[di])}</div>` : ''}
      ${it.d.sections.map((s, si) => {
        const pr = it.cour.progress;
        const ok = s.points.filter(p => pr.points[p.id] === 3).length;
        const set = s.points.filter(p => pr.points[p.id] > 0).length;
        const pg = sh.length ? sh.indexOf(document.getElementById(`sec-${di}-${si}`)?.closest('.sheet')) + 1 : 0;
        return `<button class="toc-item ${cur.di === di && cur.si === si ? 'cur' : ''}" data-sec="${di}-${si}">
          <span class="num">${si + 1}</span><span class="tt">${esc(s.heading)}</span>
          ${pg > 0 ? `<span class="pg">p.${pg}</span>` : ''}
          ${s.points.length ? `<span class="tp ${ok === s.points.length ? 'all' : set ? 'some' : ''}">○${ok}/${s.points.length}</span>` : ''}</button>`;
      }).join('')}</div>`).join('');
    const m = $('#modal');
    m.innerHTML = `<div class="modal-card toc-card"><h3>${ic('list')} 目次${sh.length ? `<small>全${sh.length}ページ</small>` : ''}</h3>
      <div class="modal-body toc-body"><button class="toc-item top" data-top>${ic('up')}<span class="tt">いちばん上へ</span></button>${rows}</div>
      <div class="modal-btns"><button class="btn" data-x>閉じる</button></div></div>`;
    m.hidden = false;
    m.onclick = e => {
      const b = e.target.closest('[data-sec]');
      if (b) { m.hidden = true; scrollToEl(document.getElementById('sec-' + b.dataset.sec)); }
      else if (e.target.closest('[data-top]')) { m.hidden = true; reader().scrollTo({ top: 0, behavior: 'smooth' }); }
      else if (e.target.closest('[data-x]') || e.target === m) m.hidden = true;
    };
    const curBtn = $('.toc-item.cur', m);
    if (curBtn) curBtn.scrollIntoView({ block: 'center' });
  }

  v.onclick = async e => {
    const b = e.target.closest('.pt-btns button');
    if (b) {
      const row = b.closest('.pt');
      const pr = progOf(+row.dataset.k || 0);
      const val = +b.dataset.v;
      const nv = (pr.points[row.dataset.pid] || 0) === val ? 0 : val;
      pr.points[row.dataset.pid] = nv;
      row.dataset.st = nv;
      updateProg();
      saveSoon(c);
      return;
    }
    const nav = e.target.closest('[data-nav]');
    if (nav) {
      if (nav.dataset.nav === 'toc') openToc(); else step(nav.dataset.nav === 'next' ? 1 : -1);
      return;
    }
    if (e.target.closest('[data-resched]')) await cfg.onResched?.(doSavePos);
  };
  $('#rbNext').onclick = async () => {
    if (cfg.confirmRest) {
      const rest = allPts.filter(x => !(x.pr.points[x.p.id] > 0)).length;
      if (rest && !(await confirmBox('未確認のポイントがあります', `${rest}個のポイントの理解度が未チェックです。このままテストへ進みますか？`, '進む'))) return;
    }
    await cfg.onNext();
  };

  mountReader(c, cfg.pr || null, kind, {
    capture, restore, onScroll,
    render(kd) {
      const papers = $('#papers');
      if (kd !== 'flow') {
        const { sheets: sh, host } = paginate(blocks, labels, cfg.color);
        papers.replaceChildren(...sh);
        host.remove();
      } else {
        papers.innerHTML = docs.map((_, di) => `<article class="paper">${blocks.filter(b => b.di === di).map(b => b.html).join('')}</article>`).join('');
      }
    },
    onReady() {
      const sp = cfg.getPos?.();
      let resumed = false;
      const ls = cfg.legacyScroll?.();
      if (sp && sp.pct > 0.02) resumed = restore(sp);
      else if (!sp && ls > 0.02) {
        const r = reader();
        r.scrollTop = ls * (r.scrollHeight - r.clientHeight);
        resumed = true;
      }
      updatePill();
      if (resumed) toast('前回の続きから再開しました（目次から移動できます）');
    },
  });
}

function mountReader(c, pr, kind, opts = {}) {
  const reader = $('#reader'), papers = $('#papers');
  const paged = !!opts.render || !!opts.twoCol;   // 学習テキストはページ（2段組み）に組む。答案用紙は1枚の紙をCSSで2段組みにする（twoCol）
  /** 表示の種類: a4（紙の実寸）／phone（縮めた紙。狭い画面）／flow（画面幅・1段） */
  const modeKey = () => {
    const m = UIPrefs.readerMode;
    if (m === 'flow') return 'flow';
    if (m === 'a4') return 'a4';
    return reader.clientWidth >= 700 ? 'a4' : (paged ? 'phone' : 'flow');
  };
  const fit = () => { const k = modeKey(); return k === 'flow' ? 1 : Math.min(1.3, (reader.clientWidth - 20) / PAGES[k].w); };
  let scale = 1, layoutAt = 0, rendered = null;
  const fitBox = papers.parentElement;
  /** A4(transform)のとき、スクロール領域の大きさを拡大後の寸法に合わせる */
  let baseW = PAGE_W;
  function sizeFit() {
    if (rendered !== null) {
      fitBox.style.width = (baseW * scale).toFixed(1) + 'px';
      fitBox.style.height = (papers.offsetHeight * scale).toFixed(1) + 'px';
    } else { fitBox.style.width = ''; fitBox.style.height = ''; }
  }
  let ro = null;
  if (window.ResizeObserver) {
    ro = new ResizeObserver(() => { if (rendered !== null) { sizeFit(); } });
    ro.observe(papers);
    App.cleanups.push(() => ro.disconnect());
  }
  function layout(s, fx = 0, fy = 0) {
    layoutAt = Date.now();
    s = clamp(s, 0.3, 3);
    const kd = modeKey();
    const changed = rendered !== kd;
    const pos = changed && rendered !== null ? opts.capture?.() : null;
    const cx = (reader.scrollLeft + fx) / scale, cy = (reader.scrollTop + fy) / scale;
    scale = s;
    if (PAGES[kd]) PAGE = PAGES[kd];
    papers.classList.toggle('flow', kd === 'flow');
    papers.classList.toggle('pg-phone', kd === 'phone');
    papers.classList.toggle('pg-a4', kd === 'a4');
    // 「基準の幅で組んだものを拡大縮小して見せる」。A4は紙の実寸(794px)、画面幅表示は画面の幅。
    // CSS zoomやピンチのたびの再組版だと拡大率ごとに文字の折り返しが変わる（特にiOS/WebKit）ため、
    // transformで見た目だけを拡縮し、1行の文字数・段組み・改ページをどの倍率でも同じにする。
    baseW = PAGES[kd] ? PAGES[kd].w : Math.max(240, reader.clientWidth - 16);
    papers.style.setProperty('--pw', baseW + 'px');
    papers.style.zoom = '';
    papers.style.transform = `scale(${s})`;
    if (changed) { opts.render?.(kd); rendered = kd; }
    sizeFit();
    if (changed && pos) { reader.scrollLeft = 0; opts.restore?.(pos); }
    else if (!changed) { reader.scrollLeft = cx * s - fx; reader.scrollTop = cy * s - fy; }
    $('#zLbl').textContent = Math.round(s * 100) + '%';
    $('#zMode').innerHTML = kd === 'flow' ? `${ic('phone')}<span>全幅</span>` : `${ic('file')}<span>${kd === 'phone' ? '2段' : 'A4'}</span>`;
  }
  const saveZoom = debounce(() => { UIPrefs.zoom[modeKey()] = scale; saveUI(); }, 300);
  const zoomBy = (f, fx = reader.clientWidth / 2, fy = reader.clientHeight / 2) => { layout(scale * f, fx, fy); saveZoom(); };

  layout(UIPrefs.zoom[modeKey()] || fit());
  if (opts.onReady) requestAnimationFrame(() => opts.onReady());
  else {
    const ratio = pr?.scroll?.[kind];
    if (ratio) requestAnimationFrame(() => { reader.scrollTop = ratio * (reader.scrollHeight - reader.clientHeight); });
  }

  $('#zIn').onclick = () => zoomBy(1.15);
  $('#zOut').onclick = () => zoomBy(1 / 1.15);
  $('#zLbl').onclick = () => { layout(fit(), 0, 0); saveZoom(); };
  $('#zMode').onclick = () => {
    UIPrefs.readerMode = modeKey() === 'flow' ? 'auto' : 'flow';
    saveUI();
    scale = 1;
    layout(UIPrefs.zoom[modeKey()] || fit());
  };

  let pinch = null, raf = 0;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  reader.addEventListener('touchstart', e => {
    if (e.touches.length === 2) pinch = { d: dist(e.touches), s: scale };
  }, { passive: true });
  reader.addEventListener('touchmove', e => {
    if (!pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const r = reader.getBoundingClientRect();
    const t = e.touches;
    const fx = (t[0].clientX + t[1].clientX) / 2 - r.left, fy = (t[0].clientY + t[1].clientY) / 2 - r.top;
    const ns = pinch.s * (dist(t) / pinch.d);
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => layout(ns, fx, fy));
  }, { passive: false });
  reader.addEventListener('touchend', e => { if (pinch && e.touches.length < 2) { pinch = null; saveZoom(); } });
  ['gesturestart', 'gesturechange'].forEach(t => reader.addEventListener(t, e => e.preventDefault()));
  reader.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const r = reader.getBoundingClientRect();
    zoomBy(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  let lastY = reader.scrollTop;
  const saveScroll = debounce(() => {
    if (!pr || opts.onScroll) return;
    const max = reader.scrollHeight - reader.clientHeight;
    pr.scroll = pr.scroll || {};
    pr.scroll[kind] = max > 0 ? reader.scrollTop / max : 0;
    saveCourse(c);
  }, 800);
  reader.addEventListener('scroll', () => {
    const y = reader.scrollTop, dy = y - lastY;
    if (pinch || Date.now() - layoutAt < 250) lastY = y;
    else if (Math.abs(dy) > 12) {
      document.body.classList.toggle('immersive', dy > 0 && y > 80);
      lastY = y;
    }
    saveScroll();
    opts.onScroll?.();
  }, { passive: true });

  const onResize = debounce(() => { const k = modeKey(); layout(k !== rendered ? (UIPrefs.zoom[k] || fit()) : scale); }, 150);
  window.addEventListener('resize', onResize);
  App.cleanups.push(() => window.removeEventListener('resize', onResize));
}

/* ================= テスト（A4答案用紙：一括回答 → 採点 → 解説） ================= */
const TYPE_LABEL = { single: '4択', multi: '複数選択', tf: '正誤', cloze: '穴埋め' };
const normAns = s => Quality.fold(s);   // 全角半角・カナ/ひらがな・長音・記号の揺れを吸収して比較
const clozeParts = q => q.q.split(/\{\{.+?\}\}/);

function isAnswered(q, a) {
  if (!a) return false;
  const t = qType(q);
  if (t === 'cloze') return q.blanks.every((_, i) => String(a.text?.[i] || '').trim());
  if (t === 'multi') return arr(a.choice).length > 0;
  return a.choice != null;
}
function blankOk(q, a, j) {
  if (a?.override) return true;
  const x = normAns(a?.text?.[j]);
  return !!x && q.blanks[j].some(y => normAns(y) === x);
}
function gradeQ(q, a) {
  if (!a) return false;
  const t = qType(q);
  if (t === 'cloze') return q.blanks.every((_, j) => blankOk(q, a, j));
  if (t === 'multi') { const s = new Set(arr(a.choice)); return s.size === q.answers.length && q.answers.every(i => s.has(i)); }
  return a.choice === q.answer;
}

function getPool(c, kind, k) {
  if (kind === 'final') return c.final?.test || [];
  const cour = c.cours[k];
  if (kind === 'mini') return cour.in1?.test || [];
  if (kind === 'main') return cour.in2?.test || [];
  return cour.reviewTest?.length ? cour.reviewTest : [...(cour.in1?.test || []), ...(cour.in2?.test || [])];
}
function newOrder(c, kind, k, pool) {
  const idx = pool.map((_, i) => i);
  if (kind === 'mini' || kind === 'main') return idx;
  if (kind === 'final') return shuffle(idx);
  const pr = c.cours[k].progress;
  const weak = idx.filter(i => pr.weak[pool[i].point]);
  const rest = shuffle(idx.filter(i => !pr.weak[pool[i].point]));
  const n = Math.max(INTENSITY[c.intensity].main, weak.length);
  return shuffle([...weak, ...rest].slice(0, n));
}
const GRADED = new Set();   // 採点済みの答案ID（再採点で統計を二重に数えないため）
function applyResults(c, kind, k, qs, oks, attempt) {
  const correct = oks.filter(Boolean).length;
  const total = qs.length;
  const res = { at: Date.now(), attempt, correct, total, wrongIds: qs.filter((q, i) => !oks[i]).map(q => q.id) };
  if (total) {   // 正答率の推移用の記録（同じ答案の再採点は上書き）
    const log = (c.scoreLog ||= []);
    const entry = { key: attempt || `${kind}${k}${res.at}`, at: res.at, kind, k: kind === 'final' || kind === 'drill' ? null : k, correct, total };
    const ix = log.findIndex(e => e.key === entry.key);
    if (ix >= 0) log[ix] = entry; else log.push(entry);
    if (log.length > 200) log.splice(0, log.length - 200);
  }
  const byPoint = new Map();
  qs.forEach((q, i) => {
    const ref = pointRef(kind, k, q.point);
    if (!ref || !c.cours[ref.k]) return;
    const key = ref.k + '|' + ref.pid;
    const prev = byPoint.get(key);
    byPoint.set(key, { ...ref, ok: (prev ? prev.ok : true) && !!oks[i] });
  });
  const firstTime = !GRADED.has(attempt);
  GRADED.add(attempt);
  for (const r of byPoint.values()) {
    const pr = c.cours[r.k].progress;
    const w = (pr.weak ||= {});
    const st = ((pr.pstat ||= {})[r.pid] ||= { n: 0, ok: 0 });
    if (r.ok) {
      delete w[r.pid];
      if (firstTime) st.ok++;
    } else {
      if (firstTime) st.n++;
      w[r.pid] = weakCount(w[r.pid]) + (firstTime ? 1 : 0) || 1;   // 間違えた回数（再採点では増やさない）
    }
    if (firstTime) st.at = Date.now();
    const q = qs.find(x => pointRef(kind, k, x.point)?.pid === r.pid && pointRef(kind, k, x.point)?.k === r.k);
    if (q) { st.lastQ = q.id; st.lastType = qType(q); }
  }
  if (kind === 'drill') {
    const d = (c.drill ||= { session: null, results: [] });
    const rs = (d.results ||= []);
    const ix = rs.findIndex(r => r.attempt === attempt);
    if (ix >= 0) rs[ix] = res; else rs.push(res);
    if (rs.length > 40) rs.splice(0, rs.length - 40);
    return res;
  }
  if (kind === 'final') {
    const rs = (c.finalProgress.results ||= []);
    const ix = rs.findIndex(r => r.attempt === attempt);
    if (ix >= 0) rs[ix] = res; else rs.push(res);
    return res;
  }
  const cour = c.cours[k], pr = cour.progress;
  if (kind === 'mini') { pr.mini = res; pr.step = Math.max(pr.step, 2); }
  if (kind === 'main') { pr.main = res; pr.step = Math.max(pr.step, 4); schedule(cour, correct / total, attempt); }
  if (kind === 'rtest') { pr.lastReview = res; schedule(cour, correct / total, attempt); }
  return res;
}
function ringSVG(p, color) {
  const r = 62, C = 2 * Math.PI * r;
  return `<svg class="ring" viewBox="0 0 160 160"><circle cx="80" cy="80" r="${r}" stroke="#e5e8f5" stroke-width="16" fill="none"/>
    ${p > 0 ? `<circle cx="80" cy="80" r="${r}" stroke="${color}" stroke-width="16" fill="none" stroke-linecap="round" stroke-dasharray="${C * p} ${C}" transform="rotate(-90 80 80)"/>` : ''}
    <text x="80" y="92" text-anchor="middle" font-size="36" font-weight="900" fill="${color}">${Math.round(p * 100)}%</text></svg>`;
}

const qLine = s => mdInline(esc(s)).replace(/\n/g, '<br>');
const letter = (t, j) => (t === 'tf' ? (j === 0 ? '○' : '×') : 'ABCDEFGH'[j]);

function qHead(q, i, extra = '') {
  return `<div class="tq-head"><span class="qn">${i + 1}</span><span class="qtype t-${qType(q)}">${TYPE_LABEL[qType(q)]}</span>${extra}</div>`;
}
function qAnswerHTML(q, i, a, qColor) {
  const t = qType(q);
  let body;
  if (t === 'cloze') {
    body = `<div class="tq-text cloze">` + clozeParts(q).map((p, j) => {
      const w = j < q.blanks.length ? clamp(Math.max(...q.blanks[j].map(x => x.length)) * 1.15 + 2, 6, 16) : 0;
      const cur = String(a?.text?.[j] || '');
      return qLine(p) + (j < q.blanks.length
        ? (arr(q.bank).length   // 語群から選ぶ穴埋め（紛らわしい語がある問題）
          ? `<select class="blank" data-q="${i}" data-b="${j}" aria-label="空欄${j + 1}"><option value="">（${j + 1}）選択</option>${q.bank.map(ch => `<option value="${esc(ch)}" ${ch === cur ? 'selected' : ''}>${esc(ch)}</option>`).join('')}</select>`
          : `<input class="blank" type="text" data-q="${i}" data-b="${j}" value="${esc(cur)}" style="--bw:${w}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="（${j + 1}）">`) : '');
    }).join('') + `</div>` + (q.hint ? `<div class="tq-hint">ヒント：${esc(q.hint)}</div>` : '');
  } else {
    const sel = t === 'multi' ? arr(a?.choice) : [a?.choice];
    body = `<div class="tq-text">${qLine(q.q)}</div>` + (t === 'multi' ? '<div class="tq-hint">当てはまるものをすべて選択</div>' : '') +
      `<div class="choices ${t}">` + q.choices.map((ch, j) =>
        `<button class="choice ${t === 'multi' ? 'multi' : ''} ${sel.includes(j) ? 'sel' : ''}" data-q="${i}" data-ch="${j}"><span class="lt">${letter(t, j)}</span><span>${qLine(ch)}</span></button>`).join('') + `</div>`;
  }
  return `<section class="tq" data-i="${i}" style="--c:${qColor}">${qHead(q, i)}${body}</section>`;
}
function qResultHTML(q, i, a, ok, qColor, pt) {
  const t = qType(q);
  let body;
  if (t === 'cloze') {
    body = `<div class="tq-text cloze">` + clozeParts(q).map((p, j) => {
      let s = qLine(p);
      if (j < q.blanks.length) {
        const u = String(a?.text?.[j] || '').trim();
        s += blankOk(q, a, j)
          ? `<span class="bl ok">${esc(u && !a?.override ? u : q.blanks[j][0])}</span>`
          : `<span class="bl ng"><s>${esc(u || '未入力')}</s><b>${esc(q.blanks[j].join(' / '))}</b></span>`;
      }
      return s;
    }).join('') + `</div>`;
  } else {
    const sel = t === 'multi' ? arr(a?.choice) : [a?.choice];
    const cor = t === 'multi' ? q.answers : [q.answer];
    body = `<div class="tq-text">${qLine(q.q)}</div><div class="choices ${t}">` + q.choices.map((ch, j) => {
      const isC = cor.includes(j), isS = sel.includes(j);
      const cls = isC ? (isS ? 'correct' : 'correct missed') : isS ? 'wrong' : 'dim';
      const tag = isC ? (isS ? '<em class="who ok">あなたの解答・正解</em>' : '<em class="who ok">正解</em>') : isS ? '<em class="who ng">あなたの解答</em>' : '';
      return `<div class="choice ${t === 'multi' ? 'multi' : ''} ${cls}"><span class="lt">${letter(t, j)}</span><span class="ctext">${qLine(ch)}</span>${tag}</div>`;
    }).join('') + `</div>`;
  }
  const ov = t === 'cloze' && (!ok || a?.override)
    ? `<button class="btn sm" data-override="${i}">${a?.override ? '自己採点を取り消す' : '自分の答えも正解にする'}</button>` : '';
  return `<section class="tq res ${ok ? 'ok' : 'ng'}" data-i="${i}" style="--c:${qColor}">
    ${qHead(q, i, `<span class="mark ${ok ? 'ok' : 'ng'}">${ok ? '○ 正解' : '× 不正解'}</span>`)}
    ${body}
    ${q.explanation || pt || ov ? `<div class="fb ${ok ? 'ok' : 'ng'}">
      ${q.explanation ? `<div class="fb-exp"><b>解説</b>　${qLine(q.explanation)}</div>` : ''}
      ${pt ? `<div class="fb-point">${ic('check')} チェックポイント: ${qLine(pt)}</div>` : ''}
      ${ov}</div>` : ''}
  </section>`;
}

const zoomGroup = () => `<div class="zoom-grp">
  <button class="zbtn" id="zOut" aria-label="縮小">${ic('minus')}</button>
  <button class="zlbl" id="zLbl" title="タップで幅に合わせる">100%</button>
  <button class="zbtn" id="zIn" aria-label="拡大">${ic('plus')}</button>
  <button class="zbtn mode" id="zMode" title="A4 / 画面幅 切替"></button>
</div>`;

async function viewTest(c, k, kind) {
  const rid = App.routeId;
  const base = `/c/${c.id}`;
  const cour = k == null ? null : c.cours[k];
  if (kind === 'final') {
    if (!allCoursDone(c)) return go(base);
    if (!c.final) {
      const ok = await runGen('総まとめテストを作成中…', async s => { c.final = await genFinal(c, s); });
      if (rid !== App.routeId) return;
      if (!ok) return go(base);
      await saveCourse(c);
    }
  } else if (kind === 'drill') {
    if (!weakPoints(c).length) { toast('苦手ポイントはありません。よくできています！'); return go(base); }
  } else {
    if (!isCourUnlocked(c, k)) return go(base);
    const pr = cour.progress;
    if (kind === 'mini' && (pr.step < 1 || !cour.in1)) return go(`${base}/k/${k}/in1`);
    if (kind === 'main' && (pr.step < 3 || !cour.in2)) return go(`${base}/k/${k}/${pr.step < 2 ? 'in1' : 'in2'}`);
    if (kind === 'rtest' && pr.step < 4) return go(base);
  }
  if (rid !== App.routeId) return;

  const holder = kind === 'final' ? (c.finalProgress ||= { session: null, results: [] })
    : kind === 'drill' ? (c.drill ||= { session: null, results: [] }) : cour.progress;
  const color = cour?.color || '#7c3aed';
  const global = kind === 'final' || kind === 'drill';   // 複数クールにまたがる（pointが "クール番号:ID" 形式）
  const kindLabel = { mini: 'ミニテスト', main: '本テスト', rtest: '復習テスト', final: '総まとめテスト', drill: '苦手ポイント再出題' }[kind];
  const actions = kind === 'drill' ? [{
    icon: 'refresh', label: 'AIで苦手ポイントの新しい問題を作る', onClick: async () => {
      if (!hasKey()) return toast('新しい問題の作成にはAPIキーが必要です');
      const list = weakPoints(c).slice(0, 12);
      if (!(await confirmBox('新しい問題を作成', `苦手ポイント ${list.length}件について、これまでと違う角度の問題をAIが追加します。`, '作成する'))) return;
      let n = 0;
      const ok = await runGen('苦手ポイントの新しい問題を作成中…', async s => { n = await genPointQuestions(c, list, s); });
      if (!ok) return;
      holder.session = null;
      await saveCourse(c);
      toast(`${n}問を追加しました`);
      route();
    },
  }] : kind === 'rtest' ? [{
    icon: 'refresh', label: 'AIで新しい問題を作る', onClick: async () => {
      if (!hasKey()) return toast('新しい問題の作成にはAPIキーが必要です');
      if (!(await confirmBox('新しい問題を作成', '苦手なポイントを中心に、AIが復習用の新しい問題を作ります。', '作成する'))) return;
      const ok = await runGen('復習用の新しい問題を作成中…', async s => { cour.reviewTest = await genReviewTest(c, k, s); });
      if (!ok) return;
      holder.session = null;
      await saveCourse(c);
      route();
    },
  }] : [];
  const printAct = { icon: 'download', label: '印刷・PDF保存（答案／解説）', onClick: () => { toast('印刷画面で「PDFに保存」を選ぶとPDFにできます', 2500); setTimeout(() => window.print(), 400); } };
  setBar({ title: cour ? `第${k + 1}クール ${cour.title}` : c.title, sub: kindLabel, back: base, actions: [...actions, printAct] });

  let sess = holder.session, pool;
  if (kind === 'drill') {
    // 苦手ポイントの問題は開始時に確定してセッションに保存する（採点で苦手が減っても出題内容が変わらないように）
    if (!sess || sess.v !== 2 || sess.kind !== 'drill' || !arr(sess.pool).length) {
      const built = buildDrill(c);
      if (!built.length) {
        const miss = missingQuestionPoints(c);
        if (miss.length && hasKey() && await confirmBox('問題がありません', `苦手ポイント${miss.length}件に対応する問題が見つかりません。AIに新しい問題を作らせますか？`, '作成する')) {
          const ok = await runGen('苦手ポイントの新しい問題を作成中…', s => genPointQuestions(c, miss.slice(0, 12), s));
          if (rid !== App.routeId) return;
          if (ok) { await saveCourse(c); return route(); }
        } else toast('出題できる問題がありません');
        return go(base);
      }
      sess = holder.session = { v: 2, kind, pool: built, order: built.map((_, i) => i), answers: [], poolLen: built.length };
    }
    pool = sess.pool;
  } else {
    pool = getPool(c, kind, k);
    if (!sess || sess.v !== 2 || sess.kind !== kind || sess.poolLen !== pool.length || sess.order.some(i => !pool[i])) {
      sess = holder.session = { v: 2, kind, order: newOrder(c, kind, k, pool), answers: [], poolLen: pool.length };
    }
  }
  const qs = sess.order.map(i => pool[i]);
  const qColorOf = q => (global ? (c.cours[pointRef(kind, k, q.point)?.k]?.color || color) : color);
  const pointText = q => {
    const ref = pointRef(kind, k, q.point);
    const p = ref && findPoint(c, ref.k, ref.pid);
    return p ? (global ? `第${ref.k + 1}クール · ` : '') + p.text : '';
  };
  const qaOf = kind === 'mini' ? cour?.qa?.mini : kind === 'main' ? cour?.qa?.main : kind === 'final' ? c.final?.qa : kind === 'rtest' ? cour?.qa?.rtest : null;

  const v = $('#view');
  v.className = 'v-reader';
  v.innerHTML = `<div class="reader" id="reader"><div class="papers-outer"><div class="papers-fit"><div class="papers tp" id="papers" style="--c:${color}">
      <article class="paper test-paper" id="tpaper"></article></div></div></div></div>
    <div class="readbar">${zoomGroup()}<span class="rb-prog" id="rbProg"></span>
      <button class="btn primary rb-next" id="rbNext"></button></div>`;
  mountReader(c, null, kind, { twoCol: true });
  const reader = $('#reader'), paper = $('#tpaper');

  const headHTML = (sub, lead) => `<header class="paper-head">
    <div class="paper-kicker">${cour ? `COUR ${k + 1} · ${esc(cour.title)}` : esc(c.title)}</div>
    <h1>${kindLabel}${sub}</h1><p class="lead">${lead}</p></header>`;

  let phase = 'ans', nb = null, res = null, attempt = null;
  const qaNote = () => {
    const a = qaOf;
    if (!a) return '';
    const parts = [];
    if (a.points?.total) parts.push(a.points.missing ? `チェックポイント ${a.points.total - a.points.missing}/${a.points.total} を網羅` : `全${a.points.total}チェックポイントを網羅`);
    if (a.terms?.total) parts.push(`重要語の穴埋め ${Math.round((1 - a.terms.missing / a.terms.total) * 100)}%`);
    return parts.length ? `<br><span class="qa-note">${ic('check')} ${parts.join(' ／ ')}</span>` : '';
  };

  function answeredCount() { return qs.filter((q, i) => isAnswered(q, sess.answers[i])).length; }
  function updateProg() {
    if (phase !== 'ans') return;
    const n = answeredCount();
    $('#rbProg').innerHTML = `<span><b>${n}</b>/${qs.length}</span><small>回答済</small>`;
  }

  function renderAnswering() {
    phase = 'ans';
    paper.innerHTML = headHTML(`（全${qs.length}問）`,
      (kind === 'drill' ? `これまでに間違えたチェックポイントを、別の問題で解き直します。正解すると苦手リストから外れます。<br>` : '') +
      'すべての問題に解答してから、一番下の「採点して解説を見る」を押してください。<br>形式：4択 ／ 複数選択（当てはまるものをすべて） ／ 正誤 ／ 穴埋め（語句を入力）。途中でやめても解答は自動保存されます。' + qaNote()) +
      qs.map((q, i) => qAnswerHTML(q, i, sess.answers[i], qColorOf(q))).join('') +
      `<div class="submit-box"><button class="btn primary big" id="btnSubmit">${ic('check')} 採点して解説を見る</button></div>`;
    $('#rbNext').innerHTML = `採点する${ic('chevR')}`;
    updateProg();
  }

  function grade() { return qs.map((q, i) => gradeQ(q, sess.answers[i])); }

  function renderResult() {
    phase = 'res';
    const oks = grade();
    res = applyResults(c, kind, k, qs, oks, attempt);
    saveCourse(c);
    const p = res.total ? res.correct / res.total : 0;
    const rc = p >= 0.8 ? '#16a34a' : p >= 0.6 ? '#f59e0b' : '#e11d48';
    const msg = p === 1 ? 'パーフェクト！' : p >= 0.8 ? 'よくできました！' : p >= 0.6 ? 'あと一息！' : '復習してから再挑戦しよう';

    nb = { label: 'コースに戻る', go: base };
    if (kind === 'mini') nb = { label: 'Input② へ進む', go: `${base}/k/${k}/in2` };
    if (kind === 'main') {
      if (c.cours[k + 1]) nb = { label: `第${k + 2}クールへ進む`, go: `${base}/k/${k + 1}/in1` };
      else if (allCoursDone(c)) nb = { label: '総まとめテストへ', go: `${base}/final` };
    }
    if (kind === 'drill') {
      const left = weakPoints(c).length;
      nb = left ? { label: `残りの苦手 ${left}件を解き直す`, go: `${base}/drill`, retry: true } : { label: 'コースに戻る', go: base };
    }
    const rv = cour?.review?.due && (kind === 'main' || kind === 'rtest')
      ? `<div class="next-review">${ic('clock')} 次回の復習：<b>${fmtDate(cour.review.due)}（${dueLabel(cour.review.due)}）</b>
          <span class="adj"><button class="btn sm" data-adj="0.5">${ic('chevL')} 早める</button><button class="btn sm" data-adj="1.6">遅らせる ${ic('chevR')}</button></span></div>` : '';
    const drillNote = kind === 'drill' ? `<div class="next-review">${ic('check')} 苦手ポイントが <b>${weakPoints(c).length}件</b> 残っています</div>` : '';
    const btns = `<div class="res-actions">
      <button class="btn primary big ${nb.retry ? 'js-retry' : ''}" ${nb.retry ? '' : `data-go="${nb.go}"`}>${esc(nb.label)}${ic('chevR')}</button>
      <div class="row-btns">${nb.retry ? '' : `<button class="btn js-retry">${ic('refresh')} もう一度解く</button>`}${nb.go !== base ? `<button class="btn" data-go="${base}">コースに戻る</button>` : ''}</div></div>`;
    const wrongN = res.total - res.correct;

    paper.innerHTML = headHTML('の結果', `全${res.total}問の採点結果と解説です。`) +
      `<div class="res-sum">${ringSVG(p, rc)}<div class="res-side">
        <div class="res-msg" style="color:${rc}">${msg}</div>
        <div class="res-score">${res.total}問中 <b>${res.correct}</b>問正解</div>${rv}${drillNote}</div></div>
      ${btns}
      <label class="only-wrong"><input type="checkbox" id="onlyWrong" ${wrongN ? '' : 'disabled'} ${paper.classList.contains('hide-ok') && wrongN ? 'checked' : ''}> 間違えた問題だけ表示（${wrongN}問）</label>` +
      qs.map((q, i) => qResultHTML(q, i, sess.answers[i], oks[i], qColorOf(q), pointText(q))).join('') +
      btns;
    $('#rbProg').innerHTML = `<span><b>${res.correct}</b>/${res.total}</span><small>正解</small>`;
    $('#rbNext').innerHTML = `${esc(nb.label)}${ic('chevR')}`;
  }

  async function submit() {
    const un = qs.length - answeredCount();
    if (un && !(await confirmBox('未回答があります', `${un}問がまだ未回答です（誤答として採点されます）。採点しますか？`, '採点する'))) return;
    attempt = uid();
    holder.session = null;
    renderResult();
    reader.scrollTop = 0;
  }

  function refreshChoices(i) {
    const q = qs[i], a = sess.answers[i];
    const sel = qType(q) === 'multi' ? arr(a?.choice) : [a?.choice];
    $$(`.choice[data-q="${i}"]`, paper).forEach(b => b.classList.toggle('sel', sel.includes(+b.dataset.ch)));
  }

  v.onclick = e => {
    if (phase === 'ans') {
      const ch = e.target.closest('.choice[data-ch]');
      if (ch) {
        const i = +ch.dataset.q, j = +ch.dataset.ch, q = qs[i];
        const a = (sess.answers[i] ||= {});
        if (qType(q) === 'multi') {
          const s = new Set(arr(a.choice));
          s.has(j) ? s.delete(j) : s.add(j);
          a.choice = [...s].sort((x, y) => x - y);
        } else a.choice = a.choice === j ? null : j;
        refreshChoices(i);
        updateProg();
        saveSoon(c);
        return;
      }
      if (e.target.closest('#btnSubmit, #rbNext')) return submit();
    } else {
      if (e.target.closest('#rbNext')) return nb.retry ? (holder.session = null, route()) : go(nb.go);
      const adj = e.target.closest('[data-adj]');
      if (adj && cour) {
        adjustReview(cour, +adj.dataset.adj);
        saveCourse(c);
        const y = reader.scrollTop;
        renderResult();
        reader.scrollTop = y;
        return;
      }
      const ov = e.target.closest('[data-override]');
      if (ov) {
        const i = +ov.dataset.override;
        const a = (sess.answers[i] ||= {});
        a.override = !a.override;
        const y = reader.scrollTop;
        renderResult();
        reader.scrollTop = y;
        return;
      }
      if (e.target.closest('.js-retry')) { holder.session = null; route(); }
    }
  };
  v.oninput = e => {
    const b = e.target.closest('.blank');
    if (!b || phase !== 'ans') return;
    const a = (sess.answers[+b.dataset.q] ||= {});
    (a.text ||= [])[+b.dataset.b] = b.value;
    updateProg();
    saveSoon(c);
  };
  v.onchange = e => {
    if (e.target.id === 'onlyWrong') paper.classList.toggle('hide-ok', e.target.checked);
  };
  v.onkeydown = e => {
    if (e.key !== 'Enter' || !e.target.matches('.blank') || e.isComposing) return;
    e.preventDefault();
    const all = $$('.blank', paper), i = all.indexOf(e.target);
    (all[i + 1] || e.target).focus();
  };
  renderAnswering();
}

/* ================= 設定 ================= */
function viewSettings() {
  setBar({ title: '設定', back: '/' });
  const p = Settings.provider, P = PROVIDERS[p];
  const v = $('#view');
  v.innerHTML = `<div class="page narrow">
    <section class="card">
      <h3>${ic('zap')} AI（教材作成エンジン）</h3>
      <div class="prov-grid">${Object.entries(PROVIDERS).map(([id, x]) =>
        `<button class="prov ${id === p ? 'sel' : ''}" data-prov="${id}"><b>${x.label}</b><small>${x.note}</small></button>`).join('')}</div>
      ${P.noKey ? `<p class="muted small" style="line-height:1.7">${P.help || ''}</p>` : `<label class="fld">APIキー <a href="${P.keyUrl}" target="_blank" rel="noopener">キーを取得 ›</a>
        <div class="pw-row"><input type="password" id="sKey" autocomplete="off" spellcheck="false" value="${esc(Settings.keys[p] || '')}" placeholder="ここに貼り付け"><button class="btn" id="sShow">表示</button></div></label>
      <label class="fld">モデル名（空欄なら既定）<input type="text" id="sModel" spellcheck="false" value="${esc(Settings.models[p] || '')}" placeholder="${P.defaultModel}"></label>`}
      <div class="row-btns"><button class="btn primary" id="sTest">接続テスト</button><span id="sTestRes" class="test-res"></span></div>
      <p class="muted small">APIキーはこの端末のブラウザ内にだけ保存され、選んだAI提供元へ直接送信されます。</p>
    </section>
    <section class="card">
      <h3>${ic('book')} 表示</h3>
      <label class="fld">学習テキストの表示形式
        <select id="sMode"><option value="auto">自動（2段組みの紙面。iPad・PCはA4、iPhoneは縮めた紙面）</option><option value="a4">常にA4（実寸）</option><option value="flow">常に画面幅（1段）</option></select></label>
    </section>
    <section class="card">
      <h3>${ic('clock')} 復習の間隔</h3>
      <label class="fld">間隔の長さ
        <select id="sSpeed"><option value="0.7">こまめに（短め）</option><option value="1">標準</option><option value="1.5">ゆったり（長め）</option></select></label>
      <label class="fld">最長の間隔
        <select id="sMax"><option value="30">30日</option><option value="60">60日</option><option value="120">120日</option><option value="180">180日</option></select></label>
      <p class="muted small">本テスト・復習テストの得点に応じて次回の復習日を自動で決めます（高得点ほど間隔が広がり、低いと翌日に戻ります）。結果画面の「早める／遅らせる」や、復習画面の「日程変更」で個別にも調整できます。</p>
    </section>
    <section class="card">
      <h3>${ic('phone')} アプリとして使う（ホーム画面に追加）</h3>
      <div id="pwaBox"></div>
    </section>
    <section class="card">
      <h3>${ic('check')} AI生成の品質</h3>
      <label class="chk"><input type="checkbox" id="sVerify"> 穴埋めの答えが一意か、AIにもう一度確認させる<small>（呼び出しが少し増えますが、あいまいな穴埋めや別解の取りこぼしを減らせます）</small></label>
      <div class="row-btns"><button class="btn" data-go="/diag">${ic('target')} AI品質診断を実行する</button></div>
      <p class="muted small">PDF・写真・Wordなどを実際のAIに通し、JSONの崩れ・途中切れ・網羅漏れ・重複などを一覧で確認できます。</p>
    </section>
    <section class="card">
      <h3>${ic('download')} データ</h3>
      <div class="stack-btns">
        <button class="btn" id="sDemo">${ic('plus')} デモコースを追加</button>
        <button class="btn" id="sExport">${ic('download')} バックアップを書き出す</button>
        <button class="btn" id="sImport">${ic('upload')} バックアップを読み込む</button>
        <button class="btn danger" id="sWipe">${ic('trash')} すべての学習データを削除</button>
      </div>
      <input type="file" id="sImportFile" accept=".json,application/json" hidden>
      <p class="muted small" id="lastBackup">${UIPrefs.lastBackup ? `最終バックアップ: ${fmtDate(UIPrefs.lastBackup)}` : 'まだバックアップを書き出していません'}</p>
      <p class="muted small">学習データはこの端末のブラウザに保存されます。機種変更や別端末で使う場合はバックアップを使ってください。</p>
    </section>
  </div>`;
  $('#sSpeed').value = String(reviewCfg().speed);
  $('#sMax').value = String(reviewCfg().max);
  $('#sSpeed').onchange = e => { Settings.review = { ...reviewCfg(), speed: +e.target.value }; saveSettings(); toast('次回以降の復習間隔に反映されます'); };
  $('#sMax').onchange = e => { Settings.review = { ...reviewCfg(), max: +e.target.value }; saveSettings(); toast('保存しました'); };
  $('#sVerify').checked = Settings.verifyCloze !== false;
  $('#sVerify').onchange = e => { Settings.verifyCloze = e.target.checked; saveSettings(); };
  PWA.render($('#pwaBox'));
  $('#sMode').value = UIPrefs.readerMode;
  $('#sMode').onchange = e => { UIPrefs.readerMode = e.target.value; UIPrefs.zoom = {}; saveUI(); toast('保存しました'); };
  v.onclick = e => {
    const b = e.target.closest('[data-prov]');
    if (b) { Settings.provider = b.dataset.prov; saveSettings(); viewSettings(); }
  };
  if (!P.noKey) {
    $('#sKey').oninput = e => { Settings.keys[p] = e.target.value.trim(); saveSettings(); };
    $('#sModel').oninput = e => { Settings.models[p] = e.target.value.trim(); saveSettings(); };
    $('#sShow').onclick = () => { const i = $('#sKey'); i.type = i.type === 'password' ? 'text' : 'password'; };
  }
  $('#sTest').onclick = async () => {
    const out = $('#sTestRes');
    out.className = 'test-res';
    out.textContent = '接続中…';
    try {
      const j = await AI.json({ system: 'You reply only with JSON.', prompt: '{"ok":true} というJSONだけを返してください。', maxTokens: 200 });
      out.textContent = j ? `OK（${currentModel()}）` : '応答が不正です';
      out.classList.add('ok');
    } catch (e) {
      out.textContent = e.message;
      out.classList.add('ng');
    }
  };
  $('#sDemo').onclick = addDemo;
  $('#sExport').onclick = async () => {
    const data = { app: APP_NAME, version: 1, exportedAt: new Date().toISOString(), courses: await DB.all('courses'), sources: await DB.all('sources'), events: userEvents() };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `manaloop-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    UIPrefs.lastBackup = Date.now(); UIPrefs.backupSnooze = 0; saveUI();
    const lb = $('#lastBackup'); if (lb) lb.textContent = `最終バックアップ: ${fmtDate(UIPrefs.lastBackup)}`;
    toast('バックアップを書き出しました');
  };
  $('#sImport').onclick = () => $('#sImportFile').click();
  $('#sImportFile').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.courses)) throw new Error('形式が違います');
      for (const c of data.courses) { await DB.put('courses', c); App.courses.set(c.id, c); }
      for (const s of arr(data.sources)) await DB.put('sources', s);
      if (arr(data.events).length) {   // 自分の予定は、同じidを重複させずに取り込む
        const have = new Set(userEvents().map(x => x.id));
        UIPrefs.events = [...userEvents(), ...data.events.filter(x => x && x.id && !have.has(x.id) && x.at && x.text)].slice(-300);
        saveUI();
      }
      toast(`${data.courses.length}件のコースを読み込みました`);
    } catch (err) { toast('読み込みに失敗しました: ' + err.message, 4000); }
    e.target.value = '';
  };
  $('#sWipe').onclick = async () => {
    if (!(await confirmBox('すべて削除', 'すべてのコースと学習記録を削除します。元に戻せません。', '削除する', 'danger'))) return;
    await DB.clear('courses');
    await DB.clear('sources');
    App.courses.clear();
    toast('削除しました');
    go('/');
  };
}

/* ================= AI品質診断（実AIで生成の崩れ・網羅・重複を点検） ================= */
const DIAG_SAMPLE = `心理統計の基礎。平均値・中央値・最頻値などの代表値、分散・標準偏差などの散布度、正規分布、標本と母集団、信頼区間、p値と有意水準、効果量について、初学者向けに学びたい。`;
const DIAG_MOVEMENT = `不随意運動（振戦・舞踏運動・アテトーゼ・バリズム・ジストニア・チック・ミオクローヌス・ジスキネジア・アカシジア）について学びたい。定義と分類、責任病巣（大脳基底核の直接路・間接路など）、特徴的な症状の見分け方、代表的な疾患（パーキンソン病・ハンチントン病・ウィルソン病など）、薬剤性（抗精神病薬による遅発性ジスキネジア・アカシジアなど）と対応を、精神科・神経内科の初学者向けに。`;
function viewDiag() {
  setBar({ title: 'AI品質診断', sub: '実際のAIで生成の崩れ・網羅・重複を点検', back: '/settings' });
  const st = { files: [], report: '' };
  const v = $('#view');
  v.innerHTML = `<div class="page narrow">
    <section class="card">
      <h3><span class="step-n">1</span>診断に使う入力</h3>
      <p class="muted small">実際に使う資料（PDF・写真・Word）を入れると、本番と同じ条件で確認できます。診断用のコースは、保存しない限り学習データに追加されません。</p>
      <div class="row-btns"><button class="btn sm" data-preset="stat">例：心理統計</button><button class="btn sm" data-preset="movement">例：不随意運動</button></div>
      <textarea id="dText">${esc(DIAG_SAMPLE)}</textarea>
      <div class="drop" id="dDrop" role="button" tabindex="0">${ic('upload')}<div><b>ファイルを追加</b><small>写真・PDF・Word(.docx)・テキスト</small></div></div>
      <input type="file" id="dFile" multiple accept="image/*,.pdf,.docx,.txt,.md,.csv" hidden>
      <ul class="file-list" id="dFiles"></ul>
      <label class="fld">学習強度<select id="dInt"><option value="light">ライト（呼び出し少なめ）</option><option value="standard">スタンダード</option><option value="hard">しっかり</option><option value="exam">試験対策</option></select></label>
      <label class="chk"><input type="checkbox" id="dFull" checked> 第1クールを最後まで通す（Input①→ミニ→Input②→本テスト→総まとめ→復習テスト）<small>OFFならコース設計とInput①・ミニテストまで</small></label>
    </section>
    ${hasKey() ? '' : `<div class="warn">${ic('lock')} APIキーが未設定です。<a href="#/settings">設定でキーを入力 ›</a></div>`}
    <button class="btn primary big" id="dRun">${ic('zap')} 診断を実行</button>
    <div id="dOut"></div>
  </div>`;
  const renderFiles = () => {
    $('#dFiles').innerHTML = st.files.map((f, i) => `<li class="file-item">${f.thumb ? `<img src="${f.thumb}" alt="">` : `<span class="fi-ic txt">${esc((f.name.split('.').pop() || '').toUpperCase().slice(0, 4))}</span>`}
      <span class="fi-name">${esc(f.name)}<small>${fmtSize(f.size)}</small></span><button class="icon-btn sm" data-rm="${i}" aria-label="削除">${ic('x')}</button></li>`).join('');
  };
  $('#dDrop').onclick = () => $('#dFile').click();
  $('#dFile').onchange = async e => {
    for (const f of [...e.target.files]) { try { st.files.push(await readFileItem(f)); renderFiles(); } catch (err) { toast(`${f.name}: ${err.message}`, 4000); } }
    e.target.value = '';
  };
  $('#dInt').value = 'light';

  const ms = t => (t / 1000).toFixed(1) + '秒';
  function report(c, ev, wall, errMsg) {
    const rows = [];       // [label, text, level]  level: ok|warn|ng
    const add = (label, text, lv = 'ok') => rows.push([label, text, lv]);
    const n = type => ev.filter(e => e.type === type).length;
    const calls = ev.filter(e => e.type === 'call');
    add('所要時間', `${ms(wall)}（AI呼び出し ${calls.length}回）`);
    add('途中で切れた出力', `${calls.filter(e => e.truncated).length}回`, calls.some(e => e.truncated) ? 'warn' : 'ok');
    add('JSONが壊れていた（作り直し）', `${n('badjson')}回`, n('badjson') ? 'warn' : 'ok');
    add('通信の再試行（混雑・制限）', `${n('retry')}回`, n('retry') > 2 ? 'warn' : 'ok');
    add('学習テキストを分割生成', `${n('doc-split')}回`, n('doc-split') ? 'warn' : 'ok');
    add('問題生成を分割し直し', `${n('split-test')}回`, n('split-test') ? 'warn' : 'ok');
    const lines = [];
    const k = c?.cours?.[0];
    for (const [key, d] of [['Input①', k?.in1], ['Input②', k?.in2]]) {
      if (!d) continue;
      const bolds = d.sections.map(s => Quality.extractTerms(s.body).length);
      const pts = d.sections.map(s => s.points.length);
      const lowTerms = bolds.filter(x => x < 3).length;
      add(`${key} の構成`, `${d.sections.length}セクション／チェックポイント計 ${pts.reduce((a, b) => a + b, 0)}／本文 平均${Math.round(d.sections.reduce((a, s) => a + s.body.length, 0) / d.sections.length)}字／重要語(太字) 平均 ${(bolds.reduce((a, b) => a + b, 0) / bolds.length).toFixed(1)}個`, lowTerms ? 'warn' : 'ok');
      const keiTai = d.sections.reduce((n, s) => n + (`${s.body}\n${s.points.map(p => p.text).join('\n')}`.match(/(です|ます|ました|でした|でしょう|ください|ましょう)(?=[。！？\n]|$)/g) || []).length, 0);
      add(`${key} の文体`, keiTai ? `敬体（です・ます）が ${keiTai}か所残っている（目標は「である調」）` : 'である調で統一', keiTai > 3 ? 'warn' : 'ok');
      if (lowTerms) add(`${key} の注意`, `重要語（太字）が3個未満のセクションが${lowTerms}つ`, 'warn');
    }
    // 図表: 提案数・採用数・不採用の理由・svgの質
    const rejRaw = [];
    for (const [key, f] of [['Input①', k?.qa?.figA], ['Input②', k?.qa?.figB]]) {
      if (!f) continue;
      const kinds = {}; f.accepts.forEach(a => { kinds[a.type] = (kinds[a.type] || 0) + 1; });
      const rate = f.proposed ? Math.round((f.accepted / f.proposed) * 100) : null;
      add(`図表 ${key}`, `${f.sections}節中 ${f.proposed}節で提案 → 採用 ${f.accepted}（${Object.entries(kinds).map(([t, x]) => `${t}×${x}`).join('・') || 'なし'}）／不採用 ${f.rejected.length}${rate != null ? `／採用率 ${rate}%` : ''}／上限 ${f.cap}個`,
        f.proposed === 0 ? 'warn' : (rate != null && rate < 60) ? 'warn' : 'ok');
      f.rejected.forEach(r => { add(`図表 ${key} 不採用 第${r.sec}節`, `${r.type || '?'}: ${r.why}`, 'warn'); if (r.raw) rejRaw.push(`[${key} 第${r.sec}節 ${r.type || '?'}] ${r.why}\n${r.raw}`); });
      f.accepts.filter(a => a.svg).forEach(a => add(`図表 ${key} svg 第${a.sec}節`, `長さ${a.svg.len}字／文字${a.svg.texts}・図形${a.svg.shapes}${a.svg.grew ? '／はみ出しで表示範囲を拡大' : ''}${a.svg.overlaps ? `／文字の重なり${a.svg.overlaps}` : ''}${a.svg.lenient ? '／構文を自動修復' : ''}`, a.svg.overlaps || a.svg.grew ? 'warn' : 'ok'));
      f.warns.forEach(w => add(`図表 ${key} 注意`, w, 'warn'));
    }
    st.figRaw = rejRaw.join('\n\n');
    const qas = [['ミニテスト', k?.qa?.mini], ['本テスト', k?.qa?.main], ['総まとめ', c?.final?.qa], ['復習テスト', k?.qa?.rtest]];
    for (const [name, a] of qas) {
      if (!a) continue;
      const cov = a.points.total ? Math.round((1 - a.points.missing / a.points.total) * 100) : 100;
      const tcov = a.terms.total ? Math.round((1 - a.terms.missing / a.terms.total) * 100) : null;
      const drops = Object.entries(a.dropped || {}).map(([w, x]) => `${w}×${x}`).join('、') || 'なし';
      const vf = a.verify ? `検証 ${a.verify.checked}問 / あいまい ${a.verify.ambiguous}（修正${a.verify.fixed}・除外${a.verify.dropped}）/ 別解追加 ${a.verify.alts}${a.verify.failed ? ` / 検証失敗${a.verify.failed}` : ''}` : '検証なし';
      add(`${name}`, `${a.got}問（目標${a.requested}）／網羅 ${cov}%（${a.points.total - a.points.missing}/${a.points.total}）${tcov != null ? `／重要語の穴埋め ${tcov}%` : ''}／形式 ${Object.entries(a.types).map(([t, x]) => `${TYPE_LABEL[t] || t}${x}`).join('・')}`, cov < 100 || (tcov != null && tcov < 100) ? 'ng' : 'ok');
      add(`${name}：除去・補正`, `重複除去 ${a.dup}／不正問題 ${drops}／出力途切れ ${a.partial}／ID不明 ${a.unresolved}／${vf}／AI呼び出し ${a.calls}回`, a.unresolved || (a.verify?.failed) ? 'warn' : 'ok');
      if (a.points.missingIds?.length) add(`${name}：未出題`, a.points.missingIds.join(', '), 'ng');
      if (a.terms.missingList?.length) add(`${name}：穴埋めになっていない重要語`, a.terms.missingList.join('、'), 'warn');
    }
    const sample = (k?.in1?.test || []).filter(q => q.type === 'cloze').slice(0, 6)
      .map(q => `・${q.q.replace(/\{\{(.+?)\}\}/g, (_, x) => `【${x}】`)}${q.hint ? `（ヒント: ${q.hint}）` : ''}`).join('\n');
    if (errMsg) add('エラー', errMsg, 'ng');
    const figs = ['Input①', 'Input②'].map((key, i) => ({ key, d: i ? k?.in2 : k?.in1 })).filter(x => x.d)
      .map(x => `[${x.key}] ` + x.d.sections.map((s, j) => `${j + 1}:${s.figure ? s.figure.type : '-'}`).join(' ')).join('\n');
    st.report = rows.map(r => `${r[2] === 'ok' ? '○' : r[2] === 'warn' ? '△' : '×'} ${r[0]}: ${r[1]}`).join('\n')
      + (figs ? `\n\n【各節の図の種類（-は図なし）】\n${figs}` : '')
      + (st.figRaw ? `\n\n【図表の不採用ケース（AIの生の出力）】\n${st.figRaw}` : '')
      + (sample ? `\n\n【穴埋めのサンプル（答えが一意か目視確認）】\n${sample}` : '');
    return `<section class="card"><h3>${ic('check')} 診断結果</h3>
      <div class="diag-rows">${rows.map(([l, t, lv]) => `<div class="diag-row ${lv}"><span class="dl">${esc(l)}</span><span class="dt">${esc(t)}</span></div>`).join('')}</div>
      ${sample ? `<h4 class="diag-h">穴埋めのサンプル（答えが一意か確認してください）</h4><pre class="diag-pre">${esc(sample)}</pre>` : ''}
      <div class="row-btns"><button class="btn" id="dCopy">${ic('file')} 結果をコピー</button>${c?.cours?.[0]?.in1 ? `<button class="btn" id="dSave">${ic('download')} このコースを保存</button>` : ''}</div></section>`;
  }

  v.onclick = e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { st.files.splice(+rm.dataset.rm, 1); renderFiles(); }
    const pre = e.target.closest('[data-preset]');
    if (pre) { $('#dText').value = pre.dataset.preset === 'movement' ? DIAG_MOVEMENT : DIAG_SAMPLE; $('#dInt').value = pre.dataset.preset === 'movement' ? 'standard' : 'light'; }
  };
  $('#dRun').onclick = async () => {
    if (!hasKey()) return toast('APIキーが未設定です');
    const text = $('#dText').value.trim();
    if (!text && !st.files.length) return toast('入力を入れてください');
    const intensity = $('#dInt').value, full = $('#dFull').checked;
    const sources = st.files.map(({ thumb, size, ...f }) => f);
    if (text) sources.unshift({ kind: 'text', name: '診断用の入力テキスト', text });
    const c = { id: uid(), intensity, userGoal: '', sourceNames: st.files.map(f => f.name), createdAt: Date.now(), updatedAt: Date.now(), final: null, finalProgress: { session: null, results: [] } };
    GEN.events.length = 0;
    const t0 = Date.now();
    let errMsg = '';
    const ok = await runGen('AI品質診断を実行中…', async sig => {
      try {
        Object.assign(c, await genPlan({ goal: '', intensity, sources, signal: sig }));
        await DB.put('sources', { id: c.id, items: sources });
        await genPartA(c, 0, sig);
        if (full) {
          const k = c.cours[0];
          k.progress.step = 2;
          k.progress.mini = { correct: 0, total: k.in1.test.length, wrongIds: k.in1.test.slice(0, 3).map(q => q.id) };
          await genPartB(c, 0, sig);
          const pts = k.in1.sections.flatMap(s => s.points).slice(0, 3);
          pts.forEach(p => { k.progress.weak[p.id] = 1; });
          c.final = await genFinal(c, sig);
          k.reviewTest = await genReviewTest(c, 0, sig);
        }
      } catch (e) { if (e.name === 'AbortError') throw e; errMsg = e.message; }
    });
    await DB.del('sources', c.id).catch(() => {});
    if (!ok) return;
    $('#dOut').innerHTML = report(c, GEN.events.filter(e => e.t >= t0), Date.now() - t0, errMsg);
    $('#dCopy').onclick = async () => { try { await navigator.clipboard.writeText(st.report); toast('結果をコピーしました'); } catch { toast('コピーできませんでした'); } };
    const sv = $('#dSave');
    if (sv) sv.onclick = async () => {
      if (!c.cours?.length) return;
      await DB.put('sources', { id: c.id, items: sources });
      await saveCourse(c);
      toast('コースとして保存しました');
      go('/c/' + c.id);
    };
    $('#dOut').scrollIntoView({ behavior: 'smooth' });
  };
}

/* ================= 起動 ================= */
async function init() {
  if (typeof Boot !== 'undefined' && Boot.ready) { try { await Boot.ready; } catch (e) { console.error(e); } }   // アーティファクト版: 保存先の準備
  try { (await DB.all('courses')).forEach(c => App.courses.set(c.id, c)); }
  catch (e) { console.error(e); toast('データベースを開けませんでした'); }
  $('#btnCollapse').onclick = () => setBarHidden(true);
  $('#btnExpand').onclick = () => { document.body.classList.remove('immersive'); setBarHidden(false); };
  setBarHidden(UIPrefs.barHidden);
  document.addEventListener('click', e => {
    const g = e.target.closest('[data-go]');
    if (g && !g.disabled) { e.preventDefault(); go(g.dataset.go); }
  });
  window.addEventListener('hashchange', route);
  route();
  PWA.init();
}
init();

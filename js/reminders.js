/* =========================================================
   StudyHub — reminders.js
   期限のお知らせ
   - ダッシュボードの「期限が近いもの」（期限切れ・今日・明日のToDo、今日の計画、3日以内のテスト）
   - 設定した時刻になったら、1日1回だけ通知
     ※ サーバーを使わないため、StudyHub を開いている間（別のタブ・バックグラウンドを含む）だけ届く
   ========================================================= */
(() => {
  'use strict';

  const SH = window.StudyHub;
  const { Store, dateKey, daysUntil, escapeHTML, getSubject } = SH;
  const $ = (sel, root = document) => root.querySelector(sel);

  const SENT_KEY = 'studyhub:remind'; // 最後にお知らせした日（端末ごと）
  const TEST_DAYS = 3;
  const MAX_ROWS = 6;

  /** 期限が近いものを、急ぐ順に集める */
  function collect() {
    const d = Store.data;
    const today = dateKey();
    const items = [];
    d.tasks.forEach((t) => {
      if (t.done || !t.due) return;
      const n = daysUntil(t.due);
      if (n > 1) return;
      items.push({
        kind: 'task', rank: n < 0 ? 0 : n === 0 ? 1 : 3, href: '#todo', title: t.title, subjectId: t.subjectId,
        label: n < 0 ? `期限切れ（${-n}日）` : n === 0 ? '今日まで' : '明日まで', level: n <= 0 ? 'hot' : 'warm',
      });
    });
    d.plans.forEach((p) => {
      if (p.done || p.date !== today) return;
      items.push({ kind: 'plan', rank: 2, href: '#plan', title: p.title, subjectId: p.subjectId, label: '今日の計画', level: 'warm' });
    });
    d.tests.forEach((t) => {
      const n = daysUntil(t.date);
      if (n < 0 || n > TEST_DAYS) return;
      items.push({
        kind: 'test', rank: n === 0 ? 1 : 2 + n, href: '#tests', title: t.name,
        label: n === 0 ? 'テスト当日' : `テストまであと${n}日`, level: n <= 1 ? 'hot' : 'warm',
      });
    });
    return items.sort((a, b) => a.rank - b.rank);
  }

  /* ---------------------------------------------------------
     ダッシュボード
     --------------------------------------------------------- */
  const KIND_ICON = { task: 'i-check', plan: 'i-calendar', test: 'i-flag' };

  function renderCard() {
    const card = $('#due-card');
    if (!card) return;
    const items = collect();
    card.hidden = items.length === 0;
    if (!items.length) return;
    const rows = items.slice(0, MAX_ROWS).map((it) => {
      const subject = it.subjectId ? getSubject(it.subjectId) : null;
      return `<li><a class="due-item" href="${it.href}">
        <svg class="icon"><use href="#${KIND_ICON[it.kind]}"/></svg>
        <span class="due-title">${escapeHTML(it.title)}${subject && it.subjectId ? `<small>${escapeHTML(subject.name)}</small>` : ''}</span>
        <span class="due-label ${it.level}">${escapeHTML(it.label)}</span>
      </a></li>`;
    });
    if (items.length > MAX_ROWS) rows.push(`<li class="due-more">ほか ${items.length - MAX_ROWS} 件</li>`);
    $('#due-list').innerHTML = rows.join('');
    $('#due-settings-link').textContent = Store.data.settings.remind ? `${Store.data.settings.remindTime} にお知らせ` : 'お知らせ設定';
  }

  /* ---------------------------------------------------------
     通知
     --------------------------------------------------------- */
  function summary(items) {
    const lines = items.slice(0, 4).map((it) => `・${it.title}（${it.label}）`);
    if (items.length > 4) lines.push(`ほか ${items.length - 4} 件`);
    return lines.join('\n');
  }

  const sentToday = () => { try { return localStorage.getItem(SENT_KEY) === dateKey(); } catch (_) { return false; } };
  const markSent = () => { try { localStorage.setItem(SENT_KEY, dateKey()); } catch (_) { /* noop */ } };
  const nowHM = () => { const n = new Date(); return `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`; };

  /** 時刻を過ぎていて、今日まだ知らせておらず、画面を見ていないときに通知する */
  async function check() {
    const s = Store.data.settings;
    if (!s.remind || !SH.notifySupported() || Notification.permission !== 'granted') return;
    if (sentToday() || nowHM() < s.remindTime) return;
    if (!document.hidden) return; // 画面を見ているときはダッシュボードのカードで十分
    const items = collect();
    if (!items.length) return;
    markSent(); // 先に記録して、複数タブからの重複通知を防ぐ
    await SH.showNotification(`StudyHub：期限が近いものが${items.length}件あります`, {
      body: summary(items), tag: 'studyhub-remind', url: '#dashboard',
    });
  }

  /* ---------------------------------------------------------
     設定
     --------------------------------------------------------- */
  function timeOptions(selected) {
    const out = [];
    for (let h = 6; h <= 23; h++) {
      for (const m of ['00', '30']) {
        const v = `${String(h).padStart(2, '0')}:${m}`;
        out.push(`<option value="${v}"${v === selected ? ' selected' : ''}>${v}</option>`);
      }
    }
    if (!out.some((o) => o.includes(`"${selected}"`))) out.unshift(`<option value="${selected}" selected>${selected}</option>`);
    return out.join('');
  }

  function renderSettings() {
    const s = Store.data.settings;
    const toggle = $('#remind-toggle');
    if (!toggle) return;
    const perm = SH.notifySupported() ? Notification.permission : 'unsupported';
    toggle.checked = s.remind && perm === 'granted';
    $('#remind-time').innerHTML = timeOptions(s.remindTime);
    $('#remind-time').disabled = !toggle.checked;
    $('#remind-test').hidden = !toggle.checked;
    const note = $('#remind-note');
    if (perm === 'unsupported') {
      note.textContent = 'このブラウザは通知に対応していません。期限が近いものはダッシュボードに表示されます。iPhoneでは、ホーム画面に追加したStudyHubから通知を使えます。';
    } else if (perm === 'denied') {
      note.textContent = '通知がブロックされています。ブラウザのサイト設定で通知を許可すると使えます。';
    } else {
      note.textContent = 'StudyHubを開いている間（別のタブやバックグラウンドを含む）に、1日1回お知らせします。アプリを完全に閉じているときは届かないため、そのときは次に開いたときにダッシュボードで確認できます。';
    }
  }

  function bind() {
    $('#remind-toggle').addEventListener('change', async (e) => {
      let on = e.target.checked;
      if (on) on = await SH.requestNotify();
      Store.update((d) => { d.settings.remind = on; });
      if (on) SH.toast(`毎日 ${Store.data.settings.remindTime} に期限をお知らせします`);
    });
    $('#remind-time').addEventListener('change', (e) => {
      const v = e.target.value;
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) return;
      Store.update((d) => { d.settings.remindTime = v; });
      // 今日の時刻をあとに変えたら、今日もう一度お知らせできるように
      if (nowHM() < v) { try { localStorage.removeItem(SENT_KEY); } catch (_) { /* noop */ } }
    });
    $('#remind-test').addEventListener('click', async () => {
      const items = collect();
      const ok = await SH.showNotification('StudyHub：テスト通知', {
        body: items.length ? summary(items) : '期限が近いものはありません。この形でお知らせが届きます。',
        tag: 'studyhub-remind-test', url: '#dashboard',
      });
      SH.toast(ok ? 'テスト通知を送りました' : '通知を送れませんでした（通知の許可を確認してください）');
    });

    Store.subscribe(() => { renderCard(); renderSettings(); });
    document.addEventListener('studyhub:route', renderCard);
    document.addEventListener('visibilitychange', check);
    setInterval(() => { renderCard(); check(); }, 30000); // 日付の切り替わり・時刻の到来に追従
    // 通知タップ時、Service Worker から画面の切り替えを頼まれた場合
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (e.data && e.data.type === 'open' && typeof e.data.hash === 'string' && /^#[a-z]+$/.test(e.data.hash)) location.hash = e.data.hash;
      });
    }
  }

  function init() {
    bind();
    renderCard();
    renderSettings();
    check();
  }

  SH.Reminders = { collect, check };
  document.addEventListener('DOMContentLoaded', init);
})();

/* =========================================================
   マナビヨリ — tests.js
   STEP 6: テスト管理
   - テスト日の登録・編集・削除（元に戻す付き）
   - 残り日数の自動計算（日付が変わると自動更新）
   - テスト別の学習計画（plans の testId で紐づけ。学習計画カレンダーにも表示）
   - 教科ごとの計画進捗と、登録日からの勉強時間
   ========================================================= */
(() => {
  'use strict';

  const SH = window.StudyHub;
  const { Store, dateKey, daysUntil, parseDateKey, uid, escapeHTML, toast, getSubject, formatMinutes } = SH;
  const $ = (sel, root = document) => root.querySelector(sel);

  const WEEK = '日月火水木金土';
  const MAX_TESTS = 100;
  let selectedId = null;
  let editingId = null;

  /* ---------------------------------------------------------
     ヘルパー
     --------------------------------------------------------- */
  const today = () => dateKey();
  const clean = (t, max) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(parseDateKey(d).getTime());
  const validMin = (v) => { const n = Math.round(Number(v)); return n >= 1 && n <= 600 ? n : null; };
  const labelDate = (key) => { const d = parseDateKey(key); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${WEEK[d.getDay()]}）`; };
  const shortDate = (key) => { const d = parseDateKey(key); return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）`; };
  const minText = (m) => { const f = formatMinutes(m); return `${f.value}${f.unit}`; };
  const subjectExists = (id) => Store.data.subjects.some((s) => s.id === id);

  const getTest = (id) => Store.data.tests.find((t) => t.id === id);
  const testSubjects = (t) => (Array.isArray(t.subjectIds) ? t.subjectIds.filter(subjectExists) : []);
  const testPlans = (id) => Store.data.plans.filter((p) => p.testId === id);

  const upcoming = () => Store.data.tests
    .filter((t) => validDate(t.date) && daysUntil(t.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const past = () => Store.data.tests
    .filter((t) => validDate(t.date) && daysUntil(t.date) < 0)
    .sort((a, b) => b.date.localeCompare(a.date));

  function urgency(n) {
    if (n < 0) return 'past';
    if (n <= 3) return 'urgent';
    if (n <= 7) return 'near';
    return 'normal';
  }

  /* ---------------------------------------------------------
     教科選択チップ
     --------------------------------------------------------- */
  function renderPicker(el, selectedIds) {
    const set = new Set(selectedIds);
    el.innerHTML = Store.data.subjects.length
      ? Store.data.subjects.map((s) => `<button type="button" class="filter-chip" data-color="${s.color}"
          data-id="${escapeHTML(s.id)}" aria-pressed="${set.has(s.id)}">${escapeHTML(s.name)}</button>`).join('')
      : '<span class="muted">設定で教科を追加してください</span>';
  }
  const pickedIds = (el) => [...el.querySelectorAll('[aria-pressed="true"]')].map((b) => b.dataset.id);
  function bindPicker(el) {
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-id]');
      if (b) b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
    });
  }

  /* ---------------------------------------------------------
     テスト一覧
     --------------------------------------------------------- */
  function cardHTML(t) {
    const n = daysUntil(t.date);
    const plans = testPlans(t.id);
    const done = plans.filter((p) => p.done).length;
    const subs = testSubjects(t).map((id) => getSubject(id));
    const cd = n < 0 ? '<span class="cd-text">終了</span>'
      : n === 0 ? '<span class="cd-text">今日</span>'
      : `<span class="cd-pre">あと</span><span class="cd-num">${n}</span><span class="cd-unit">日</span>`;
    return `<button type="button" class="card test-card ${urgency(n)}${t.id === selectedId ? ' selected' : ''}"
        data-id="${escapeHTML(t.id)}" aria-pressed="${t.id === selectedId}">
      <span class="countdown">${cd}</span>
      <span class="test-info">
        <span class="test-name">${escapeHTML(t.name)}</span>
        <span class="test-date">${labelDate(t.date)}</span>
        ${subs.length ? `<span class="task-meta">${subs.map((s) => `<span class="chip" data-color="${s.color}">${escapeHTML(s.name)}</span>`).join('')}</span>` : ''}
        <span class="test-plan-meta">${plans.length
          ? `<span class="mini-bar" style="--p:${(done / plans.length) * 100}%"></span>計画 ${done}/${plans.length}`
          : '学習計画はまだありません'}</span>
      </span>
      <svg class="icon arrow"><use href="#i-arrow"/></svg>
    </button>`;
  }

  function renderList() {
    const up = upcoming();
    const ps = past();
    $('#test-list').innerHTML = up.length
      ? up.map(cardHTML).join('')
      : `<div class="card empty small"><svg class="icon xl"><use href="#i-flag"/></svg>
          <h2>予定されているテストはありません</h2><p>「テストを登録」から追加すると、残り日数が自動で表示されます。</p></div>`;
    $('#past-wrap').hidden = !ps.length;
    $('#past-count').textContent = ps.length;
    $('#past-list').innerHTML = ps.map(cardHTML).join('');
  }

  /* ---------------------------------------------------------
     テスト詳細（テスト別の学習計画）
     --------------------------------------------------------- */
  function renderDetail() {
    const t = selectedId && getTest(selectedId);
    const panel = $('#test-detail');
    if (!t) { panel.hidden = true; return; }
    panel.hidden = false;

    const n = daysUntil(t.date);
    panel.dataset.urgency = urgency(n);
    $('#td-name').textContent = t.name;
    $('#td-date').textContent = `${labelDate(t.date)}・${n < 0 ? '終了' : n === 0 ? '今日' : `あと${n}日`}`;
    $('#td-memo').textContent = t.memo || '';
    $('#td-memo').hidden = !t.memo;

    const plans = testPlans(t.id).sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));
    const done = plans.filter((p) => p.done).length;
    const pct = plans.length ? Math.round((done / plans.length) * 100) : 0;
    $('#td-pct').textContent = plans.length ? `${pct}%（${done}/${plans.length}）` : '—';
    $('#td-bar').style.width = `${pct}%`;

    // 教科ごと：計画の進捗と、テスト登録日〜テスト日の勉強時間
    const from = dateKey(new Date(t.createdAt || Date.now()));
    const subIds = [...new Set([...testSubjects(t), ...plans.map((p) => (subjectExists(p.subjectId) ? p.subjectId : ''))])];
    const rows = subIds.map((id) => {
      const ps = plans.filter((p) => (subjectExists(p.subjectId) ? p.subjectId : '') === id);
      const studied = Store.data.sessions
        .filter((s) => (subjectExists(s.subjectId) ? s.subjectId : '') === id && s.date >= from && s.date <= t.date)
        .reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);
      const s = id ? getSubject(id) : { name: '未分類', color: 'slate' };
      return `<li data-color="${s.color}">
        <span class="chip" data-color="${s.color}">${escapeHTML(s.name)}</span>
        <span class="td-sub-meta">計画 ${ps.filter((p) => p.done).length}/${ps.length}・勉強 ${minText(studied)}</span>
      </li>`;
    });
    $('#td-subjects').innerHTML = rows.join('');
    $('#td-subjects').hidden = !rows.length;

    if (SH.renderTestScores) SH.renderTestScores(t);

    // 遅れている予定（前日までに終わっていない）があれば、組み直しを案内
    const late = plans.filter((p) => !p.done && p.date < today()).length;
    $('#td-late').hidden = !(late && n > 0);
    $('#td-late-text').textContent = `遅れている予定が ${late}件あります`;

    // 日付ごとの計画
    if (!plans.length) {
      $('#td-plans').innerHTML = '<p class="list-empty">このテストに向けた予定を追加しましょう。<br>追加した予定は「学習計画」のカレンダーにも表示されます。</p>';
    } else {
      const groups = new Map();
      plans.forEach((p) => { if (!groups.has(p.date)) groups.set(p.date, []); groups.get(p.date).push(p); });
      const t0 = today();
      $('#td-plans').innerHTML = [...groups.entries()].map(([date, list]) => `
        <div class="td-day${date === t0 ? ' is-today' : ''}${date < t0 ? ' is-past' : ''}">
          <h4 class="td-day-head">${shortDate(date)}${date === t0 ? '<span class="today-tag">今日</span>' : ''}</h4>
          <ul class="list">${list.map((p) => {
            const s = getSubject(p.subjectId);
            const late = !p.done && date < t0;
            return `<li class="list-item plan-item${p.done ? ' done' : ''}" data-id="${escapeHTML(p.id)}">
              <input class="check" type="checkbox" ${p.done ? 'checked' : ''} aria-label="「${escapeHTML(p.title)}」を完了にする">
              <div class="grow task-body">
                <span class="task-title">${escapeHTML(p.title)}</span>
                <span class="task-meta">
                  <span class="chip" data-color="${s.color}">${escapeHTML(s.name)}</span>
                  ${p.minutes ? `<span class="due"><svg class="icon"><use href="#i-clock"/></svg>${minText(p.minutes)}</span>` : ''}
                  ${late ? '<span class="due overdue">未完了</span>' : ''}
                </span>
              </div>
              <button class="icon-btn sm danger" type="button" data-action="delete" aria-label="削除"><svg class="icon"><use href="#i-trash"/></svg></button>
            </li>`;
          }).join('')}</ul>
        </div>`).join('');
    }

    // 追加フォーム
    const dateInput = $('#td-plan-date');
    dateInput.max = t.date;
    if (!dateInput.value || dateInput.value > t.date || dateInput.dataset.test !== t.id) {
      dateInput.value = today() <= t.date ? today() : t.date;
      dateInput.dataset.test = t.id;
    }
    const sel = $('#td-subject');
    const keep = sel.dataset.test === t.id ? sel.value : null;
    const first = testSubjects(t);
    const others = Store.data.subjects.filter((s) => !first.includes(s.id)).map((s) => s.id);
    sel.innerHTML = [...first, ...others]
      .map((id) => `<option value="${escapeHTML(id)}">${escapeHTML(getSubject(id).name)}</option>`).join('')
      + '<option value="">未分類</option>';
    if (keep !== null && [...sel.options].some((o) => o.value === keep)) sel.value = keep; else sel.selectedIndex = 0;
    sel.dataset.test = t.id;
  }

  function render() {
    // 選択中のテストが消えたら、直近のテストを選ぶ
    if (!selectedId || !getTest(selectedId)) selectedId = upcoming()[0]?.id || null;
    renderList();
    renderDetail();
  }

  /* ---------------------------------------------------------
     操作
     --------------------------------------------------------- */
  function addTest() {
    const name = clean($('#test-name').value, 40);
    const date = $('#test-date').value;
    if (!name) { toast('テスト名を入力してください'); return; }
    if (!validDate(date)) { toast('日付を選んでください'); return; }
    if (Store.data.tests.length >= MAX_TESTS) { toast('テストが多すぎます。終了したテストを削除してください'); return; }
    const id = uid();
    Store.update((d) => {
      d.tests.push({
        id, name, date, subjectIds: pickedIds($('#test-subjects')),
        memo: clean($('#test-memo').value, 200), createdAt: Date.now(),
      });
    });
    selectedId = id;
    $('#test-form').reset();
    renderPicker($('#test-subjects'), []);
    $('#test-add').open = false;
    render();
    const n = daysUntil(date);
    toast(n < 0 ? `「${name}」を登録しました（終了済み）` : `「${name}」を登録しました。${n === 0 ? '今日が本番です！' : `あと${n}日`}`);
    if (window.matchMedia('(max-width: 1000px)').matches) $('#test-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function deleteTest(id) {
    const t = getTest(id);
    if (!t) return;
    const linked = testPlans(id).map((p) => p.id);
    const msg = linked.length
      ? `「${t.name}」を削除しますか？\n関連する予定 ${linked.length} 件は学習計画に残ります。`
      : `「${t.name}」を削除しますか？`;
    if (!confirm(msg)) return;
    Store.update((d) => {
      d.tests = d.tests.filter((x) => x.id !== id);
      d.plans.forEach((p) => { if (p.testId === id) p.testId = ''; });
    });
    toast(`「${t.name}」を削除しました`, {
      action: '元に戻す',
      onAction: () => {
        const set = new Set(linked);
        Store.update((d) => {
          if (!d.tests.some((x) => x.id === id)) d.tests.push(t);
          d.plans.forEach((p) => { if (set.has(p.id)) p.testId = id; });
        });
        selectedId = id;
        render();
        toast('元に戻しました');
      },
    });
  }

  function addTestPlan() {
    const t = getTest(selectedId);
    if (!t) return;
    const title = clean($('#td-title').value, 100);
    const date = $('#td-plan-date').value;
    if (!title) { toast('予定の内容を入力してください'); return; }
    if (!validDate(date)) { toast('日付を選んでください'); return; }
    if (date > t.date) { toast('テスト日より後の日付は選べません'); return; }
    Store.update((d) => {
      d.plans.push({
        id: uid(), date, subjectId: $('#td-subject').value, title, minutes: validMin($('#td-min').value),
        done: false, testId: t.id, createdAt: Date.now(),
      });
    });
    $('#td-title').value = '';
    $('#td-min').value = '';
    $('#td-title').focus();
  }

  /* ---------------------------------------------------------
     編集ダイアログ
     --------------------------------------------------------- */
  function openEdit() {
    const t = getTest(selectedId);
    if (!t) return;
    editingId = t.id;
    $('#tedit-name').value = t.name;
    $('#tedit-date').value = t.date;
    $('#tedit-memo').value = t.memo || '';
    renderPicker($('#tedit-subjects'), testSubjects(t));
    const dialog = $('#test-dialog');
    dialog.returnValue = '';
    dialog.showModal();
  }

  function initDialog() {
    const dialog = $('#test-dialog');
    bindPicker($('#tedit-subjects'));
    dialog.addEventListener('close', () => {
      const id = editingId;
      editingId = null;
      if (dialog.returnValue !== 'ok' || !id) return;
      const name = clean($('#tedit-name').value, 40);
      const date = $('#tedit-date').value;
      if (!name || !validDate(date)) { toast('テスト名と日付を入力してください'); return; }
      Store.update((d) => {
        const t = d.tests.find((x) => x.id === id);
        if (!t) return;
        t.name = name;
        t.date = date;
        t.subjectIds = pickedIds($('#tedit-subjects'));
        t.memo = clean($('#tedit-memo').value, 200);
      });
      const late = testPlans(id).filter((p) => p.date > date).length;
      toast(late ? `更新しました（テスト日より後の予定が ${late} 件あります）` : 'テストを更新しました');
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close('cancel'); });
  }

  /* ---------------------------------------------------------
     イベント
     --------------------------------------------------------- */
  function bind() {
    bindPicker($('#test-subjects'));
    $('#test-form').addEventListener('submit', (e) => { e.preventDefault(); addTest(); });

    const onCard = (e) => {
      const card = e.target.closest('.test-card');
      if (!card) return;
      selectedId = card.dataset.id;
      render();
      if (window.matchMedia('(max-width: 1000px)').matches) $('#test-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $('#test-list').addEventListener('click', onCard);
    $('#past-list').addEventListener('click', onCard);

    $('#td-edit').addEventListener('click', openEdit);
    $('#td-delete').addEventListener('click', () => deleteTest(selectedId));
    $('#td-form').addEventListener('submit', (e) => { e.preventDefault(); addTestPlan(); });

    const plans = $('#td-plans');
    plans.addEventListener('change', (e) => {
      if (!e.target.classList.contains('check')) return;
      const id = e.target.closest('[data-id]').dataset.id;
      const done = e.target.checked;
      Store.update((d) => { const p = d.plans.find((x) => x.id === id); if (p) p.done = done; });
    });
    plans.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="delete"]');
      if (!btn) return;
      const id = btn.closest('[data-id]').dataset.id;
      const p = Store.data.plans.find((x) => x.id === id);
      if (!p) return;
      Store.update((d) => { d.plans = d.plans.filter((x) => x.id !== id); });
      toast(`「${p.title.slice(0, 20)}」を削除しました`, {
        action: '元に戻す',
        onAction: () => Store.update((d) => { if (!d.plans.some((x) => x.id === p.id)) d.plans.push(p); }),
      });
    });

    initDialog();
    Store.subscribe(() => {
      render();
      // 教科が追加・削除されたら登録フォームのチップも更新（選択は維持）
      renderPicker($('#test-subjects'), pickedIds($('#test-subjects')));
    });

    // 日付が変わったら残り日数を更新
    let lastDay = today();
    setInterval(() => { if (today() !== lastDay) { lastDay = today(); render(); } }, 60 * 1000);
  }

  function init() {
    renderPicker($('#test-subjects'), []);
    bind();
    render();
  }

  // 学習計画画面などから参照できるように公開
  SH.getTest = getTest;
  SH.currentTestId = () => selectedId;

  document.addEventListener('DOMContentLoaded', init);
})();

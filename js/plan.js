/* =========================================================
   StudyHub — plan.js
   STEP 5: 学習計画
   - 月カレンダーで日付別の予定を管理（色ドット＝教科）
   - 選択日の予定：追加・完了チェック・編集・削除（元に戻す付き）
   - 予定時間と実績（タイマー記録）の比較、教科別の週間進捗
   - 過去の未完了予定を今日へ移動
   ========================================================= */
(() => {
  'use strict';

  const SH = window.StudyHub;
  const { Store, dateKey, parseDateKey, uid, escapeHTML, toast, getSubject, formatMinutes } = SH;
  const $ = (sel, root = document) => root.querySelector(sel);

  const WEEK = '日月火水木金土';
  const MAX_PLANS = 3000;
  const MAX_TITLE = 100;

  const today = () => dateKey();
  let selected = today();                   // 選択中の日付
  let month = parseDateKey(selected);       // 表示中の月（1日）
  month.setDate(1);
  let editingId = null;

  /* ---------------------------------------------------------
     ヘルパー
     --------------------------------------------------------- */
  const cleanTitle = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
  const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(parseDateKey(d).getTime());
  const validMin = (v) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= 1 && n <= 600 ? n : null;
  };
  const addDays = (key, n) => { const d = parseDateKey(key); d.setDate(d.getDate() + n); return dateKey(d); };
  const labelDate = (key) => {
    const d = parseDateKey(key);
    return `${d.getMonth() + 1}月${d.getDate()}日（${WEEK[d.getDay()]}）`;
  };
  const shortDate = (key) => { const d = parseDateKey(key); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const minText = (m) => { const f = formatMinutes(m); return `${f.value}${f.unit}`; };
  /** テスト別の学習計画として登録された予定にはテスト名のタグを付ける（tests.js が提供） */
  const testTag = (testId) => {
    const t = testId && SH.getTest ? SH.getTest(testId) : null;
    return t ? `<a class="test-tag" href="#tests" title="テスト別の学習計画"><svg class="icon"><use href="#i-flag"/></svg>${escapeHTML(t.name)}</a>` : '';
  };

  /** 日付 → 予定一覧 */
  function plansByDate() {
    const map = new Map();
    for (const p of Store.data.plans) {
      if (!map.has(p.date)) map.set(p.date, []);
      map.get(p.date).push(p);
    }
    return map;
  }

  /** 日付 → 勉強時間（分） */
  function studyByDate() {
    const map = new Map();
    for (const s of Store.data.sessions) map.set(s.date, (map.get(s.date) || 0) + (Number(s.minutes) || 0));
    return map;
  }

  const sortPlans = (list) => [...list].sort((a, b) => Number(a.done) - Number(b.done) || (a.createdAt || 0) - (b.createdAt || 0));

  /* ---------------------------------------------------------
     データ操作
     --------------------------------------------------------- */
  function addPlan({ title, subjectId, minutes, date }) {
    title = cleanTitle(title);
    if (!title) { toast('予定の内容を入力してください'); return false; }
    if (!validDate(date)) { toast('日付が正しくありません'); return false; }
    if (Store.data.plans.length >= MAX_PLANS) { toast('予定が多すぎます。古い予定を削除してください'); return false; }
    Store.update((d) => {
      d.plans.push({
        id: uid(), date, subjectId: subjectId || '', title, minutes: validMin(minutes),
        done: false, testId: '', createdAt: Date.now(),
      });
    });
    return true;
  }

  function removePlan(id) {
    const p = Store.data.plans.find((x) => x.id === id);
    if (!p) return;
    Store.update((d) => { d.plans = d.plans.filter((x) => x.id !== id); });
    toast(`「${p.title.slice(0, 20)}」を削除しました`, {
      action: '元に戻す',
      onAction: () => {
        Store.update((d) => { if (!d.plans.some((x) => x.id === p.id)) d.plans.push(p); });
        toast('元に戻しました');
      },
    });
  }

  /* ---------------------------------------------------------
     カレンダー
     --------------------------------------------------------- */
  function renderCalendar() {
    const y = month.getFullYear();
    const m = month.getMonth();
    $('#cal-title').textContent = `${y}年${m + 1}月`;

    const first = new Date(y, m, 1);
    const start = new Date(y, m, 1 - first.getDay()); // 表示開始（日曜）
    const weeks = Math.ceil((first.getDay() + new Date(y, m + 1, 0).getDate()) / 7);
    const byDate = plansByDate();
    const t = today();

    const cells = [];
    for (let i = 0; i < weeks * 7; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = dateKey(d);
      const plans = byDate.get(key) || [];
      const done = plans.filter((p) => p.done).length;
      const colors = [...new Set(plans.map((p) => getSubject(p.subjectId).color))].slice(0, 4);
      const cls = ['cal-day'];
      if (d.getMonth() !== m) cls.push('out');
      if (key === t) cls.push('today');
      if (key === selected) cls.push('selected');
      if (plans.length && done === plans.length) cls.push('all-done');
      if (plans.length && done < plans.length && key < t) cls.push('overdue');
      if (d.getDay() === 0) cls.push('sun');
      if (d.getDay() === 6) cls.push('sat');

      const label = `${d.getMonth() + 1}月${d.getDate()}日 ${plans.length ? `予定${plans.length}件・完了${done}件` : '予定なし'}`;
      cells.push(`<button type="button" class="${cls.join(' ')}" data-date="${key}" role="gridcell"
        aria-label="${label}" aria-selected="${key === selected}">
        <span class="cal-num">${d.getDate()}</span>
        <span class="cal-dots">${colors.map((c) => `<i data-color="${c}"></i>`).join('')}</span>
        ${plans.length ? `<span class="cal-count">${done}/${plans.length}</span>` : ''}
      </button>`);
    }
    $('#cal-grid').innerHTML = cells.join('');
  }

  function shiftMonth(n) {
    month = new Date(month.getFullYear(), month.getMonth() + n, 1);
    renderCalendar();
  }

  function selectDate(key) {
    selected = key;
    const d = parseDateKey(key);
    if (d.getFullYear() !== month.getFullYear() || d.getMonth() !== month.getMonth()) {
      month = new Date(d.getFullYear(), d.getMonth(), 1);
    }
    render();
  }

  /* ---------------------------------------------------------
     選択日の予定
     --------------------------------------------------------- */
  function renderDay() {
    const t = today();
    const plans = sortPlans(Store.data.plans.filter((p) => p.date === selected));
    const done = plans.filter((p) => p.done).length;

    $('#day-title').textContent = selected === t ? `今日の予定・${labelDate(selected)}` : labelDate(selected);
    $('#day-progress').textContent = plans.length ? `${done} / ${plans.length} 完了` : '';

    // 予定時間と実績
    const planned = plans.reduce((s, p) => s + (p.minutes || 0), 0);
    const actual = studyByDate().get(selected) || 0;
    const stats = [];
    if (planned) stats.push(`<span>予定 <strong>${minText(planned)}</strong></span>`);
    if (selected <= t) stats.push(`<span>実績 <strong>${minText(actual)}</strong></span>`);
    if (plans.length) stats.push(`<span class="mini-bar" style="--p:${(done / plans.length) * 100}%"></span>`);
    $('#day-stats').innerHTML = stats.join('');
    $('#day-stats').hidden = !stats.length;

    // 過去の未完了（今日を表示しているときのみ）
    const overdue = Store.data.plans.filter((p) => !p.done && p.date < t);
    const carry = $('#carry');
    carry.hidden = selected !== t || !overdue.length;
    if (!carry.hidden) $('#carry-text').textContent = `過去の未完了の予定が ${overdue.length} 件あります`;

    $('#day-plans').innerHTML = plans.length
      ? plans.map((p) => {
        const s = getSubject(p.subjectId);
        return `<li class="list-item plan-item${p.done ? ' done' : ''}" data-id="${escapeHTML(p.id)}">
          <input class="check" type="checkbox" ${p.done ? 'checked' : ''} aria-label="「${escapeHTML(p.title)}」を完了にする">
          <div class="grow task-body">
            <span class="task-title">${escapeHTML(p.title)}</span>
            <span class="task-meta">
              <span class="chip" data-color="${s.color}">${escapeHTML(s.name)}</span>
              ${p.minutes ? `<span class="due"><svg class="icon"><use href="#i-clock"/></svg>${minText(p.minutes)}</span>` : ''}
              ${testTag(p.testId)}
            </span>
          </div>
          <button class="icon-btn sm" type="button" data-action="edit" aria-label="編集"><svg class="icon"><use href="#i-edit"/></svg></button>
          <button class="icon-btn sm danger" type="button" data-action="delete" aria-label="削除"><svg class="icon"><use href="#i-trash"/></svg></button>
        </li>`;
      }).join('')
      : `<li class="list-empty">${selected < t ? 'この日の予定はありませんでした' : '予定はまだありません。下から追加しましょう'}</li>`;
  }

  /* ---------------------------------------------------------
     教科別の進捗（選択日を含む週：日〜土）
     --------------------------------------------------------- */
  function renderSubjects() {
    const sd = parseDateKey(selected);
    const from = addDays(selected, -sd.getDay());
    const to = addDays(from, 6);
    $('#week-range').textContent = `${shortDate(from)}〜${shortDate(to)}`;

    const inWeek = (d) => d >= from && d <= to;
    const rows = new Map();
    const row = (id) => {
      if (!rows.has(id)) rows.set(id, { total: 0, done: 0, planned: 0, actual: 0 });
      return rows.get(id);
    };
    const key = (id) => (Store.data.subjects.some((s) => s.id === id) ? id : '');

    Store.data.plans.filter((p) => inWeek(p.date)).forEach((p) => {
      const r = row(key(p.subjectId));
      r.total++; if (p.done) r.done++;
      r.planned += p.minutes || 0;
    });
    Store.data.sessions.filter((s) => inWeek(s.date)).forEach((s) => {
      row(key(s.subjectId)).actual += Number(s.minutes) || 0;
    });

    const list = [...rows.entries()]
      .map(([id, r]) => ({ s: id ? getSubject(id) : { name: '未分類', color: 'slate' }, ...r }))
      .sort((a, b) => b.total - a.total || b.actual - a.actual);

    $('#plan-subjects').innerHTML = list.length
      ? list.map((r) => {
        const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;
        const meta = [
          r.total ? `予定 ${r.done}/${r.total}` : '予定なし',
          r.planned ? `目安 ${minText(r.planned)}` : '',
          `実績 ${minText(r.actual)}`,
        ].filter(Boolean).join('・');
        return `<li class="sp-row" data-color="${r.s.color}">
          <div class="sp-head"><span class="chip" data-color="${r.s.color}">${escapeHTML(r.s.name)}</span>
            <span class="sp-pct">${r.total ? `${pct}%` : ''}</span></div>
          <div class="bar sp-bar"><span style="width:${pct}%"></span></div>
          <span class="sp-meta">${meta}</span>
        </li>`;
      }).join('')
      : '<li class="list-empty">この週の予定・記録はまだありません</li>';
  }

  function renderForm() {
    const sel = $('#plan-subject');
    const hadOptions = sel.options.length > 0;
    const keep = sel.value;
    const opts = Store.data.subjects.map((s) => `<option value="${escapeHTML(s.id)}">${escapeHTML(s.name)}</option>`);
    opts.push('<option value="">未分類</option>');
    sel.innerHTML = opts.join('');
    // 初回は先頭の教科、以降は選択を維持（削除された教科なら先頭へ）
    if (hadOptions && [...sel.options].some((o) => o.value === keep)) sel.value = keep;
    else sel.selectedIndex = 0;
  }

  function render() {
    renderCalendar();
    renderDay();
    renderSubjects();
    renderForm();
  }

  /* ---------------------------------------------------------
     編集ダイアログ
     --------------------------------------------------------- */
  function openEdit(id) {
    const p = Store.data.plans.find((x) => x.id === id);
    if (!p) return;
    editingId = id;
    $('#pedit-title').value = p.title;
    const sid = Store.data.subjects.some((s) => s.id === p.subjectId) ? p.subjectId : '';
    $('#pedit-subject').innerHTML = Store.data.subjects
      .map((s) => `<option value="${escapeHTML(s.id)}"${s.id === sid ? ' selected' : ''}>${escapeHTML(s.name)}</option>`)
      .join('') + `<option value=""${sid === '' ? ' selected' : ''}>未分類</option>`;
    $('#pedit-min').value = p.minutes || '';
    $('#pedit-date').value = p.date;
    const dialog = $('#plan-dialog');
    dialog.returnValue = '';
    dialog.showModal();
  }

  function initDialog() {
    const dialog = $('#plan-dialog');
    dialog.addEventListener('close', () => {
      const id = editingId;
      editingId = null;
      if (dialog.returnValue !== 'ok' || !id) return;
      const title = cleanTitle($('#pedit-title').value);
      const date = $('#pedit-date').value;
      if (!title) { toast('内容を入力してください'); return; }
      if (!validDate(date)) { toast('日付が正しくありません'); return; }
      let moved = false;
      Store.update((d) => {
        const p = d.plans.find((x) => x.id === id);
        if (!p) return;
        moved = p.date !== date;
        p.title = title;
        p.subjectId = $('#pedit-subject').value;
        p.minutes = validMin($('#pedit-min').value);
        p.date = date;
      });
      toast(moved ? `${labelDate(date)}に移動しました` : '予定を更新しました');
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close('cancel'); });
  }

  /* ---------------------------------------------------------
     イベント
     --------------------------------------------------------- */
  function bind() {
    $('#cal-prev').addEventListener('click', () => shiftMonth(-1));
    $('#cal-next').addEventListener('click', () => shiftMonth(1));
    $('#cal-today').addEventListener('click', () => selectDate(today()));
    $('#cal-grid').addEventListener('click', (e) => {
      const cell = e.target.closest('[data-date]');
      if (cell) selectDate(cell.dataset.date);
    });

    $('#plan-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const ok = addPlan({
        title: $('#plan-title').value,
        subjectId: $('#plan-subject').value,
        minutes: $('#plan-min').value,
        date: selected,
      });
      if (ok) {
        $('#plan-title').value = '';
        $('#plan-min').value = '';
        $('#plan-title').focus();
      }
    });

    const ul = $('#day-plans');
    ul.addEventListener('change', (e) => {
      if (!e.target.classList.contains('check')) return;
      const id = e.target.closest('[data-id]').dataset.id;
      const done = e.target.checked;
      Store.update((d) => { const p = d.plans.find((x) => x.id === id); if (p) p.done = done; });
      if (done) {
        const rest = Store.data.plans.filter((p) => p.date === selected && !p.done).length;
        toast(rest ? `完了！残り ${rest} 件` : 'この日の予定をすべて完了しました 🎉');
      }
    });
    ul.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const id = btn.closest('[data-id]').dataset.id;
      if (btn.dataset.action === 'edit') openEdit(id);
      if (btn.dataset.action === 'delete') removePlan(id);
    });
    ul.addEventListener('dblclick', (e) => {
      const t = e.target.closest('.task-title');
      if (t) openEdit(t.closest('[data-id]').dataset.id);
    });

    $('#carry-btn').addEventListener('click', () => {
      const t = today();
      const ids = Store.data.plans.filter((p) => !p.done && p.date < t).map((p) => p.id);
      if (!ids.length) return;
      const before = new Map(Store.data.plans.filter((p) => ids.includes(p.id)).map((p) => [p.id, p.date]));
      Store.update((d) => { d.plans.forEach((p) => { if (before.has(p.id)) p.date = t; }); });
      toast(`${ids.length}件を今日に移動しました`, {
        action: '元に戻す',
        onAction: () => {
          Store.update((d) => { d.plans.forEach((p) => { if (before.has(p.id)) p.date = before.get(p.id); }); });
          toast('元に戻しました');
        },
      });
    });

    initDialog();
    Store.subscribe(render);

    // 日付が変わったら「今日」の表示を更新
    let lastDay = today();
    setInterval(() => {
      if (today() !== lastDay) {
        if (selected === lastDay) selected = today();
        lastDay = today();
        render();
      }
    }, 60 * 1000);
  }

  function init() {
    bind();
    render();
  }

  document.addEventListener('DOMContentLoaded', init);
})();

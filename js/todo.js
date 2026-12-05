/* =========================================================
   StudyHub — todo.js
   STEP 4: ToDoリスト
   - 追加・編集・削除（元に戻す付き）・完了チェック
   - 優先度（高・中・低）・教科別分類・期限（任意）
   - 状態／教科での絞り込み、並び替え
   ========================================================= */
(() => {
  'use strict';

  const SH = window.StudyHub;
  const { Store, dateKey, daysUntil, parseDateKey, uid, escapeHTML, toast, getSubject } = SH;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const PRIORITY = {
    high: { label: '高', rank: 0 },
    mid: { label: '中', rank: 1 },
    low: { label: '低', rank: 2 },
  };
  const MAX_TITLE = 100;
  const MAX_TASKS = 1000;

  // 表示条件（画面内だけで保持）
  const view = { status: 'active', subject: 'all', sort: 'priority' };
  let editingId = null;

  /* ---------------------------------------------------------
     データ操作
     --------------------------------------------------------- */
  const validPriority = (p) => (PRIORITY[p] ? p : 'mid');
  const validDue = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : '');
  const cleanTitle = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);

  function addTask({ title, subjectId, priority, due }) {
    title = cleanTitle(title);
    if (!title) { toast('タスク名を入力してください'); return false; }
    if (Store.data.tasks.length >= MAX_TASKS) { toast(`タスクは${MAX_TASKS}件までです。完了済みを削除してください`); return false; }
    Store.update((d) => {
      d.tasks.push({
        id: uid(), title, subjectId: subjectId || '', priority: validPriority(priority),
        due: validDue(due), done: false, createdAt: Date.now(), doneAt: null,
      });
    });
    return true;
  }

  function toggleTask(id, done) {
    Store.update((d) => {
      const t = d.tasks.find((x) => x.id === id);
      if (t) { t.done = done; t.doneAt = done ? Date.now() : null; }
    });
  }

  /** 削除（5秒間「元に戻す」可能） */
  function removeTasks(ids, message) {
    const set = new Set(ids);
    const removed = Store.data.tasks.filter((t) => set.has(t.id));
    if (!removed.length) return;
    Store.update((d) => { d.tasks = d.tasks.filter((t) => !set.has(t.id)); });
    toast(message, {
      action: '元に戻す',
      onAction: () => {
        Store.update((d) => {
          const existing = new Set(d.tasks.map((t) => t.id));
          d.tasks.push(...removed.filter((t) => !existing.has(t.id)));
        });
        toast('元に戻しました');
      },
    });
  }

  /* ---------------------------------------------------------
     並び替え・絞り込み
     --------------------------------------------------------- */
  const dueRank = (t) => (t.due ? t.due : '9999-99-99'); // 期限なしは最後

  const SORTERS = {
    priority: (a, b) => PRIORITY[a.priority].rank - PRIORITY[b.priority].rank
      || dueRank(a).localeCompare(dueRank(b)) || b.createdAt - a.createdAt,
    due: (a, b) => dueRank(a).localeCompare(dueRank(b))
      || PRIORITY[a.priority].rank - PRIORITY[b.priority].rank || b.createdAt - a.createdAt,
    new: (a, b) => b.createdAt - a.createdAt,
  };

  /** 削除済み教科のタスクは「未分類」('') として扱う */
  const subjectKey = (t) => (Store.data.subjects.some((s) => s.id === t.subjectId) ? t.subjectId : '');

  function visibleTasks() {
    let list = Store.data.tasks.map((t) => ({ ...t, priority: validPriority(t.priority) }));
    if (view.subject !== 'all') list = list.filter((t) => subjectKey(t) === view.subject);
    if (view.status === 'active') list = list.filter((t) => !t.done);
    if (view.status === 'done') list = list.filter((t) => t.done);
    const sorter = SORTERS[view.sort];
    // 「すべて」表示では未完了を上に
    return list.sort((a, b) => (view.status === 'all' ? Number(a.done) - Number(b.done) : 0) || sorter(a, b));
  }

  /* ---------------------------------------------------------
     描画
     --------------------------------------------------------- */
  function dueLabel(due, done) {
    if (!due) return '';
    const n = daysUntil(due);
    const d = parseDateKey(due);
    const md = `${d.getMonth() + 1}/${d.getDate()}`;
    let cls = '';
    let text = `${md}まで`;
    if (!done) {
      if (n < 0) { cls = 'overdue'; text = `期限切れ（${md}）`; }
      else if (n === 0) { cls = 'soon'; text = '今日まで'; }
      else if (n === 1) { cls = 'soon'; text = '明日まで'; }
    }
    return `<span class="due ${cls}"><svg class="icon"><use href="#i-clock"/></svg>${text}</span>`;
  }

  function subjectOptions(selected, withAll = false) {
    const opts = Store.data.subjects.map((s) =>
      `<option value="${escapeHTML(s.id)}"${s.id === selected ? ' selected' : ''}>${escapeHTML(s.name)}</option>`);
    opts.push(`<option value=""${selected === '' ? ' selected' : ''}>未分類</option>`);
    return (withAll ? '<option value="all">すべての教科</option>' : '') + opts.join('');
  }

  function renderForm() {
    const sel = $('#todo-subject');
    const keep = sel.value;
    const valid = keep === '' || Store.data.subjects.some((s) => s.id === keep);
    sel.innerHTML = subjectOptions(valid && sel.options.length ? keep : (Store.data.subjects[0]?.id || ''));
  }

  function renderFilter() {
    const tasks = Store.data.tasks;
    const counts = new Map();
    tasks.forEach((t) => { if (!t.done) counts.set(subjectKey(t), (counts.get(subjectKey(t)) || 0) + 1); });
    const used = new Set(tasks.map(subjectKey));

    // 絞り込み中の教科が消えたら「すべて」に戻す
    if (view.subject !== 'all' && !used.has(view.subject)) view.subject = 'all';

    const chips = [{ id: 'all', name: 'すべて', color: '' }]
      .concat(Store.data.subjects.filter((s) => used.has(s.id)))
      .concat(used.has('') ? [{ id: '', name: '未分類', color: 'slate' }] : []);

    $('#todo-subject-filter').hidden = chips.length <= 2; // 教科が1種類なら不要
    $('#todo-subject-filter').innerHTML = chips.map((s) => {
      const n = s.id === 'all' ? tasks.filter((t) => !t.done).length : (counts.get(s.id) || 0);
      return `<button type="button" class="filter-chip" data-subject="${escapeHTML(s.id)}"
        ${s.color ? `data-color="${s.color}"` : ''} aria-pressed="${view.subject === s.id}">
        ${escapeHTML(s.name)}<span class="count">${n}</span></button>`;
    }).join('');
  }

  function renderList() {
    const tasks = Store.data.tasks;
    const done = tasks.filter((t) => t.done).length;
    $('#count-active').textContent = tasks.length - done;
    $('#count-done').textContent = done;
    $$('[data-status]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.status === view.status)));
    $('#todo-sort').value = view.sort;
    $('#todo-bar').style.width = tasks.length ? `${(done / tasks.length) * 100}%` : '0';
    $('#todo-summary').textContent = tasks.length
      ? `${tasks.length}件中 ${done}件完了（${Math.round((done / tasks.length) * 100)}%）`
      : '';
    $('#todo-clear-done').hidden = done === 0;

    const list = visibleTasks();
    const ul = $('#todo-list');
    if (!list.length) {
      const msg = !tasks.length ? 'タスクはまだありません。上の入力欄から追加しましょう'
        : view.status === 'active' ? '未完了のタスクはありません 🎉'
        : view.status === 'done' ? '完了したタスクはありません'
        : '該当するタスクはありません';
      ul.innerHTML = `<li class="list-empty">${msg}</li>`;
      return;
    }

    ul.innerHTML = list.map((t) => {
      const s = getSubject(t.subjectId);
      return `<li class="list-item task${t.done ? ' done' : ''}" data-id="${escapeHTML(t.id)}">
        <input class="check" type="checkbox" ${t.done ? 'checked' : ''} aria-label="「${escapeHTML(t.title)}」を完了にする">
        <div class="grow task-body">
          <span class="task-title">${escapeHTML(t.title)}</span>
          <span class="task-meta">
            <span class="chip" data-color="${s.color}">${escapeHTML(s.name)}</span>
            <span class="badge ${t.priority}">${PRIORITY[t.priority].label}</span>
            ${dueLabel(t.due, t.done)}
          </span>
        </div>
        <button class="icon-btn sm" type="button" data-action="edit" aria-label="編集"><svg class="icon"><use href="#i-edit"/></svg></button>
        <button class="icon-btn sm danger" type="button" data-action="delete" aria-label="削除"><svg class="icon"><use href="#i-trash"/></svg></button>
      </li>`;
    }).join('');
  }

  function render() {
    renderForm();
    renderFilter();
    renderList();
  }

  /* ---------------------------------------------------------
     編集ダイアログ
     --------------------------------------------------------- */
  function openEdit(id) {
    const t = Store.data.tasks.find((x) => x.id === id);
    if (!t) return;
    editingId = id;
    $('#edit-title').value = t.title;
    $('#edit-subject').innerHTML = subjectOptions(subjectKey(t));
    $('#edit-priority').value = validPriority(t.priority);
    $('#edit-due').value = t.due || '';
    const dialog = $('#task-dialog');
    dialog.returnValue = '';
    dialog.showModal();
  }

  function initEditDialog() {
    const dialog = $('#task-dialog');
    dialog.addEventListener('close', () => {
      const id = editingId;
      editingId = null;
      if (dialog.returnValue !== 'ok' || !id) return;
      const title = cleanTitle($('#edit-title').value);
      if (!title) { toast('タスク名を入力してください'); return; }
      Store.update((d) => {
        const t = d.tasks.find((x) => x.id === id);
        if (!t) return;
        t.title = title;
        t.subjectId = $('#edit-subject').value;
        t.priority = validPriority($('#edit-priority').value);
        t.due = validDue($('#edit-due').value);
      });
      toast('タスクを更新しました');
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close('cancel'); });
  }

  /* ---------------------------------------------------------
     イベント
     --------------------------------------------------------- */
  function bind() {
    $('#todo-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const ok = addTask({
        title: $('#todo-title').value,
        subjectId: $('#todo-subject').value,
        priority: $('#todo-priority').value,
        due: $('#todo-due').value,
      });
      if (ok) {
        $('#todo-title').value = '';
        $('#todo-due').value = '';
        $('#todo-title').focus();
        if (view.status === 'done') { view.status = 'active'; renderList(); }
      }
    });

    $$('[data-status]').forEach((b) => b.addEventListener('click', () => { view.status = b.dataset.status; renderList(); }));
    $('#todo-sort').addEventListener('change', (e) => { view.sort = e.target.value; renderList(); });
    $('#todo-subject-filter').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-subject]');
      if (!chip) return;
      view.subject = chip.dataset.subject;
      renderFilter();
      renderList();
    });

    const ul = $('#todo-list');
    ul.addEventListener('change', (e) => {
      if (!e.target.classList.contains('check')) return;
      const li = e.target.closest('[data-id]');
      const done = e.target.checked;
      // 絞り込みで消える場合は、チェックのアニメーションを見せてから更新
      const willHide = (view.status === 'active' && done) || (view.status === 'done' && !done);
      if (willHide) {
        li.classList.add('leaving');
        setTimeout(() => toggleTask(li.dataset.id, done), 320);
      } else {
        toggleTask(li.dataset.id, done);
      }
      if (done) toast('完了しました。おつかれさま！');
    });

    ul.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const id = btn.closest('[data-id]').dataset.id;
      if (btn.dataset.action === 'edit') openEdit(id);
      if (btn.dataset.action === 'delete') {
        const t = Store.data.tasks.find((x) => x.id === id);
        removeTasks([id], `「${t ? t.title.slice(0, 20) : 'タスク'}」を削除しました`);
      }
    });

    // タイトルのダブルクリックでも編集
    ul.addEventListener('dblclick', (e) => {
      const title = e.target.closest('.task-title');
      if (title) openEdit(title.closest('[data-id]').dataset.id);
    });

    $('#todo-clear-done').addEventListener('click', () => {
      const ids = Store.data.tasks.filter((t) => t.done).map((t) => t.id);
      if (!ids.length) return;
      if (!confirm(`完了済みのタスク ${ids.length} 件を削除しますか？`)) return;
      removeTasks(ids, `${ids.length}件のタスクを削除しました`);
    });

    initEditDialog();
    Store.subscribe(render);
  }

  function init() {
    bind();
    render();
  }

  document.addEventListener('DOMContentLoaded', init);
})();

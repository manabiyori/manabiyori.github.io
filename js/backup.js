/* =========================================================
   マナビヨリ — backup.js
   STEP 8: データ保存・復元
   - バックアップ（JSON）の保存と復元（統合／置き換え）
   - 読み込むファイルは信頼せず、項目ごとに型・長さを検証して再構築
   - 復元・全削除の前に自動スナップショット → 「直前の状態に戻す」
   - 勉強記録の CSV 出力、使用容量、バックアップのお知らせ、永続化リクエスト
   ========================================================= */
(() => {
  'use strict';

  const SH = window.StudyHub;
  const { Store, dateKey, parseDateKey, escapeHTML, toast, getSubject, SUBJECT_COLORS, STORAGE_KEY, defaultData } = SH;
  const $ = (sel, root = document) => root.querySelector(sel);

  const SNAPSHOT_KEY = `${STORAGE_KEY}:snapshot`;
  const TIMER_KEY = 'studyhub:timer';
  const FORMAT = 1;
  const MAX_FILE = 10 * 1024 * 1024; // 10MB
  const MAX_SUBJECTS = 20;
  const LIMITS = { subjects: 50, sessions: 200000, tasks: 5000, plans: 20000, tests: 500, decks: 200, cards: 20000 };
  const DAY = 86400000;

  let pending = null; // 確認待ちのインポートデータ

  /* ---------------------------------------------------------
     検証（読み込むデータは信頼しない）
     --------------------------------------------------------- */
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
  const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 64;
  const refId = (v) => (typeof v === 'string' && v.length <= 64 ? v : '');
  const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(parseDateKey(v).getTime());
  const num = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
  const time = (v) => num(v, 0, 8.64e15);
  const bool = (v) => v === true;

  /** テストの点数 [{ subjectId, score, max, avg }]。不正な項目は読み込まない */
  function cleanScores(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const s of list.slice(0, 50)) {
      if (!isObj(s) || !isId(s.subjectId) || seen.has(s.subjectId)) continue;
      const max = num(s.max, 1, 1000);
      const score = max === null ? null : num(s.score, 0, max);
      if (score === null) continue;
      const avg = num(s.avg, 0, max);
      seen.add(s.subjectId);
      out.push({ subjectId: s.subjectId, score, max: Math.round(max), avg });
    }
    return out;
  }

  /** 配列を検証しながら作り直す。不正な項目は捨てて数を数える */
  function cleanList(list, max, fn, dropped, key) {
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    const out = [];
    for (const item of list.slice(0, max)) {
      const v = isObj(item) ? fn(item) : null;
      if (v && !seen.has(v.id)) { seen.add(v.id); out.push(v); } else dropped[key] = (dropped[key] || 0) + 1;
    }
    if (list.length > max) dropped[key] = (dropped[key] || 0) + (list.length - max);
    return out;
  }

  function sanitize(raw) {
    // マナビヨリ（旧StudyHub）のバックアップ形式 or データ本体のどちらでも受け付ける
    const body = isObj(raw) && ['Manabiyori', 'StudyHub'].includes(raw.app) && isObj(raw.data) ? raw.data : raw;
    if (!isObj(body) || !['sessions', 'tasks', 'plans', 'tests', 'subjects'].some((k) => Array.isArray(body[k]))) {
      throw new Error('マナビヨリ（旧StudyHub）のバックアップファイルではありません');
    }
    const dropped = {};

    const subjects = cleanList(body.subjects, LIMITS.subjects, (s) => {
      const name = str(s.name, 20);
      if (!isId(s.id) || !name) return null;
      return { id: s.id, name, color: SUBJECT_COLORS.includes(s.color) ? s.color : null };
    }, dropped, '教科');
    // 不正な色は、まだ使われていない色を割り当てる
    const usedInFile = new Set(subjects.map((x) => x.color).filter(Boolean));
    subjects.forEach((x, i) => {
      if (x.color) return;
      x.color = SUBJECT_COLORS.find((c) => !usedInFile.has(c)) || SUBJECT_COLORS[i % SUBJECT_COLORS.length];
      usedInFile.add(x.color);
    });

    const sessions = cleanList(body.sessions, LIMITS.sessions, (s) => {
      const minutes = num(s.minutes, 0.01, 1440);
      if (!isId(s.id) || !isDate(s.date) || minutes === null) return null;
      return {
        id: s.id, runId: isId(s.runId) ? s.runId : null, date: s.date, subjectId: refId(s.subjectId),
        minutes, endedAt: time(s.endedAt), source: s.source === 'manual' ? 'manual' : 'timer',
      };
    }, dropped, '勉強記録');

    const tasks = cleanList(body.tasks, LIMITS.tasks, (t) => {
      const title = str(t.title, 100);
      if (!isId(t.id) || !title) return null;
      return {
        id: t.id, title, subjectId: refId(t.subjectId),
        priority: ['high', 'mid', 'low'].includes(t.priority) ? t.priority : 'mid',
        due: isDate(t.due) ? t.due : '', done: bool(t.done),
        createdAt: time(t.createdAt) ?? Date.now(), doneAt: time(t.doneAt),
      };
    }, dropped, 'タスク');

    const plans = cleanList(body.plans, LIMITS.plans, (p) => {
      const title = str(p.title, 100);
      if (!isId(p.id) || !isDate(p.date) || !title) return null;
      const m = num(p.minutes, 1, 600);
      return {
        id: p.id, date: p.date, subjectId: refId(p.subjectId), title, minutes: m === null ? null : Math.round(m),
        done: bool(p.done), testId: refId(p.testId), createdAt: time(p.createdAt) ?? Date.now(),
      };
    }, dropped, '予定');

    const tests = cleanList(body.tests, LIMITS.tests, (t) => {
      const name = str(t.name, 40);
      if (!isId(t.id) || !isDate(t.date) || !name) return null;
      return {
        id: t.id, name, date: t.date,
        subjectIds: Array.isArray(t.subjectIds) ? [...new Set(t.subjectIds.filter(isId))].slice(0, 50) : [],
        memo: str(t.memo, 200), createdAt: time(t.createdAt) ?? Date.now(),
        scores: cleanScores(t.scores),
      };
    }, dropped, 'テスト');

    const decks = cleanList(body.decks, LIMITS.decks, (d) => {
      const name = str(d.name, 40);
      if (!isId(d.id) || !name) return null;
      return { id: d.id, name, subjectId: refId(d.subjectId), createdAt: time(d.createdAt) ?? Date.now() };
    }, dropped, '単語帳');
    const deckIds = new Set(decks.map((d) => d.id));
    const cards = cleanList(body.cards, LIMITS.cards, (c) => {
      const front = str(c.front, 200);
      const back = str(c.back, 200);
      if (!isId(c.id) || !deckIds.has(c.deckId) || !front || !back) return null;
      const level = num(c.level, 0, 7);
      return {
        id: c.id, deckId: c.deckId, front, back, level: level === null ? 0 : Math.round(level),
        due: isDate(c.due) ? c.due : dateKey(), createdAt: time(c.createdAt) ?? Date.now(), reviewedAt: time(c.reviewedAt),
      };
    }, dropped, 'カード');

    // 設定は既知の項目だけ、型と範囲を確認して取り込む
    const s = isObj(body.settings) ? body.settings : {};
    const base = defaultData().settings;
    const pickNum = (k, min, max) => { const v = num(s[k], min, max); return v === null ? base[k] : Math.round(v); };
    const settings = {
      ...base,
      theme: ['light', 'dark', 'system'].includes(s.theme) ? s.theme : base.theme,
      dailyGoal: pickNum('dailyGoal', 10, 1440),
      focusMin: pickNum('focusMin', 1, 180),
      breakMin: pickNum('breakMin', 1, 60),
      longBreakMin: pickNum('longBreakMin', 1, 90),
      longEvery: pickNum('longEvery', 2, 10),
      autoStart: bool(s.autoStart),
      sound: s.sound === undefined ? base.sound : bool(s.sound),
      notify: false, // 通知の許可は端末ごとに必要なので引き継がない
      remind: false,
      remindTime: typeof s.remindTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.remindTime) ? s.remindTime : base.remindTime,
      welcomeDismissed: bool(s.welcomeDismissed),
      lastBackupAt: time(s.lastBackupAt),
      backupSnoozeUntil: time(s.backupSnoozeUntil),
    };

    return {
      data: { version: 1, settings, subjects: subjects.length ? subjects : defaultData().subjects, sessions, tasks, plans, tests, decks, cards },
      dropped,
      exportedAt: isObj(raw) ? time(raw.exportedAt) : null,
    };
  }

  /* ---------------------------------------------------------
     統合（今のデータを優先し、無いものだけ追加）
     --------------------------------------------------------- */
  function merge(cur, inc) {
    const out = JSON.parse(JSON.stringify(cur));
    const added = { subjects: 0, sessions: 0, tasks: 0, plans: 0, tests: 0, decks: 0, cards: 0 };

    // 教科：同じ名前の教科があればそれに付け替える
    const remap = new Map();
    for (const s of inc.subjects) {
      if (out.subjects.some((x) => x.id === s.id)) continue;
      const same = out.subjects.find((x) => x.name === s.name);
      if (same) { remap.set(s.id, same.id); continue; }
      if (out.subjects.length >= MAX_SUBJECTS) { remap.set(s.id, ''); continue; }
      // 今の教科と色が重なる場合は、空いている色に変える（グラフで見分けられるように）
      const used = new Set(out.subjects.map((x) => x.color));
      const color = used.has(s.color) ? (SUBJECT_COLORS.find((c) => !used.has(c)) || s.color) : s.color;
      out.subjects.push({ ...s, color });
      added.subjects++;
    }
    const fix = (id) => (remap.has(id) ? remap.get(id) : id);

    const addAll = (key, extraDup) => {
      const ids = new Set(out[key].map((x) => x.id));
      for (const item of inc[key]) {
        if (ids.has(item.id) || (extraDup && extraDup(item))) continue;
        const copy = { ...item };
        if ('subjectId' in copy) copy.subjectId = fix(copy.subjectId);
        if (Array.isArray(copy.subjectIds)) copy.subjectIds = copy.subjectIds.map(fix).filter(Boolean);
        if (Array.isArray(copy.scores)) copy.scores = copy.scores.map((s) => ({ ...s, subjectId: fix(s.subjectId) })).filter((s) => s.subjectId);
        out[key].push(copy);
        ids.add(item.id);
        added[key]++;
      }
    };
    const runIds = new Set(out.sessions.map((s) => s.runId).filter(Boolean));
    addAll('sessions', (s) => s.runId && runIds.has(s.runId)); // 同じタイマー記録の二重取り込みを防ぐ
    addAll('tasks');
    addAll('plans');
    addAll('tests');
    addAll('decks');
    addAll('cards');
    return { data: out, added };
  }

  /* ---------------------------------------------------------
     スナップショット（直前の状態）
     --------------------------------------------------------- */
  function saveSnapshot(reason) {
    try {
      localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ at: Date.now(), reason, data: Store.data }));
      return true;
    } catch (e) {
      return false;
    }
  }

  function readSnapshot() {
    try {
      const s = JSON.parse(localStorage.getItem(SNAPSHOT_KEY));
      return isObj(s) && isObj(s.data) ? s : null;
    } catch (_) { return null; }
  }

  function restoreSnapshot({ ask = true } = {}) {
    const snap = readSnapshot();
    if (!snap) { toast('戻せる状態がありません'); return; }
    if (ask && !confirm(`${new Date(snap.at).toLocaleString('ja-JP')}（${snap.reason}の前）の状態に戻しますか？\n今のデータはこの状態で置き換えられます。`)) return;
    if (Store.replace(snap.data)) {
      localStorage.removeItem(SNAPSHOT_KEY);
      toast('直前の状態に戻しました');
      render();
    }
  }

  /** スナップショットを取れなかった場合は、続けるか確認する */
  function ensureSnapshot(reason) {
    if (saveSnapshot(reason)) return true;
    return confirm('容量不足のため、元に戻すための控えを保存できませんでした。\n先に「バックアップを保存」することをおすすめします。\nこのまま続けますか？');
  }

  /* ---------------------------------------------------------
     エクスポート
     --------------------------------------------------------- */
  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportJSON() {
    const now = Date.now();
    Store.update((d) => { d.settings.lastBackupAt = now; });
    const payload = { app: 'Manabiyori', format: FORMAT, exportedAt: now, data: Store.data };
    download(`manabiyori-backup-${dateKey()}.json`, JSON.stringify(payload, null, 2), 'application/json');
    requestPersist();
    toast('バックアップを保存しました。ファイルは安全な場所に保管してください');
  }

  /** CSV：Excel で文字化けしないよう BOM 付き。数式として実行されないよう先頭記号を無効化 */
  const csvCell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  function exportCSV() {
    const rows = [...Store.data.sessions]
      .sort((a, b) => a.date.localeCompare(b.date) || (a.endedAt || 0) - (b.endedAt || 0))
      .map((s) => [
        s.date,
        getSubject(s.subjectId).name,
        Math.round(s.minutes * 10) / 10,
        s.source === 'manual' ? '手動' : 'タイマー',
        s.endedAt ? new Date(s.endedAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : '',
      ]);
    if (!rows.length) { toast('勉強記録がまだありません'); return; }
    const csv = [['日付', '教科', '勉強時間（分）', '記録方法', '終了時刻'], ...rows]
      .map((r) => r.map(csvCell).join(',')).join('\r\n');
    download(`manabiyori-records-${dateKey()}.csv`, `﻿${csv}`, 'text/csv;charset=utf-8');
    toast(`${rows.length}件の記録をCSVで保存しました`);
  }

  /** ブラウザの自動削除からデータを守るよう依頼（対応ブラウザのみ） */
  async function requestPersist() {
    try {
      if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) {
        await navigator.storage.persist();
      }
    } catch (_) { /* 非対応 */ }
    render();
  }

  /* ---------------------------------------------------------
     インポート
     --------------------------------------------------------- */
  async function onFile(e) {
    const input = e.target;
    const file = input.files && input.files[0];
    input.value = ''; // 同じファイルを再度選べるように
    if (!file) return;
    if (file.size > MAX_FILE) { toast('ファイルが大きすぎます（10MBまで）'); return; }

    let parsed;
    try {
      parsed = sanitize(JSON.parse(await file.text()));
    } catch (err) {
      toast(err instanceof SyntaxError ? 'ファイルを読み込めませんでした（JSON形式ではありません）' : err.message);
      return;
    }
    pending = parsed;

    const d = parsed.data;
    $('#import-meta').textContent = parsed.exportedAt
      ? `${new Date(parsed.exportedAt).toLocaleString('ja-JP')} に保存されたバックアップ（${file.name}）`
      : `ファイル：${file.name}`;
    const items = [['勉強記録', d.sessions.length], ['タスク', d.tasks.length], ['予定', d.plans.length], ['テスト', d.tests.length], ['単語帳', (d.decks || []).length], ['カード', (d.cards || []).length], ['教科', d.subjects.length]];
    $('#import-counts').innerHTML = items.map(([k, n]) => `<li><span>${k}</span><strong>${n.toLocaleString()}件</strong></li>`).join('');
    const droppedTotal = Object.values(parsed.dropped).reduce((a, b) => a + b, 0);
    $('#import-warn').hidden = !droppedTotal;
    $('#import-warn').textContent = droppedTotal
      ? `形式が正しくない ${droppedTotal} 件は読み込みません（${Object.entries(parsed.dropped).map(([k, n]) => `${k} ${n}件`).join('、')}）`
      : '';
    $('#import-dialog').querySelector('input[value="merge"]').checked = true;
    $('#import-dialog').returnValue = '';
    $('#import-dialog').showModal();
  }

  function applyImport() {
    if (!pending) return;
    const mode = $('#import-dialog').querySelector('input[name="import-mode"]:checked').value;
    const inc = pending.data;
    pending = null;
    if (!ensureSnapshot(mode === 'replace' ? '置き換え' : '統合')) return;

    let ok;
    let msg;
    if (mode === 'replace') {
      ok = Store.replace(inc);
      msg = 'バックアップの内容に置き換えました';
    } else {
      const { data, added } = merge(Store.data, inc);
      ok = Store.replace(data);
      const total = Object.values(added).reduce((a, b) => a + b, 0);
      msg = total ? `統合しました（${total}件を追加）` : '新しく追加するデータはありませんでした';
    }
    if (!ok) return;
    render();
    toast(msg, { action: '元に戻す', onAction: () => restoreSnapshot({ ask: false }), duration: 8000 });
  }

  /* ---------------------------------------------------------
     全削除
     --------------------------------------------------------- */
  function deleteAll() {
    const d = Store.data;
    const n = d.sessions.length + d.tasks.length + d.plans.length + d.tests.length + d.cards.length;
    if (!confirm(`すべてのデータ（${n}件の記録・タスク・予定・テストと設定）を削除しますか？`)) return;
    if (!confirm('本当に削除しますか？\n（直後なら「直前の状態に戻す」で復元できます）')) return;
    if (!ensureSnapshot('全削除')) return;
    try { localStorage.removeItem(TIMER_KEY); } catch (_) { /* noop */ }
    if (Store.replace(defaultData())) {
      render();
      toast('すべてのデータを削除しました', { action: '元に戻す', onAction: () => restoreSnapshot({ ask: false }), duration: 8000 });
    }
  }

  /* ---------------------------------------------------------
     表示：バックアップ状況・使用容量・お知らせ
     --------------------------------------------------------- */
  function usageBytes() {
    let total = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('studyhub')) total += (k.length + (localStorage.getItem(k) || '').length) * 2; // UTF-16
    }
    return total;
  }
  const fmtBytes = (b) => (b < 1024 ? `${b}B` : b < 1048576 ? `${(b / 1024).toFixed(1)}KB` : `${(b / 1048576).toFixed(2)}MB`);

  const hasData = () => {
    const d = Store.data;
    return d.sessions.length + d.tasks.length + d.plans.length + d.tests.length + d.decks.length > 0;
  };

  /** いちばん古い記録の時刻 */
  function firstRecordAt() {
    const d = Store.data;
    const times = [
      ...d.sessions.map((s) => parseDateKey(s.date).getTime()),
      ...d.tasks.map((t) => t.createdAt), ...d.plans.map((p) => p.createdAt), ...d.tests.map((t) => t.createdAt),
    ].filter((t) => Number.isFinite(t));
    return times.length ? Math.min(...times) : null;
  }

  function daysAgo(t) {
    const n = Math.floor((parseDateKey(dateKey()).getTime() - parseDateKey(dateKey(new Date(t))).getTime()) / DAY);
    return n <= 0 ? '今日' : `${n}日前`;
  }

  async function render() {
    const s = Store.data.settings;
    $('#storage-usage').textContent = `使用量 ${fmtBytes(usageBytes())}`;

    let persisted = null;
    try { persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch (_) { /* noop */ }
    const last = s.lastBackupAt
      ? `最終バックアップ：${new Date(s.lastBackupAt).toLocaleDateString('ja-JP')}（${daysAgo(s.lastBackupAt)}）`
      : 'まだバックアップしていません';
    $('#backup-status').innerHTML = `
      <span class="status-item ${s.lastBackupAt ? 'ok' : 'warn'}"><svg class="icon"><use href="#i-download"/></svg>${escapeHTML(last)}</span>
      ${persisted === null ? '' : `<span class="status-item ${persisted ? 'ok' : ''}"><svg class="icon"><use href="#i-shield"/></svg>${persisted ? 'ブラウザの自動削除から保護されています' : '自動削除からの保護：未設定（バックアップ保存時に依頼します）'}</span>`}`;

    const snap = readSnapshot();
    $('#restore-row').hidden = !snap;
    if (snap) $('#restore-text').textContent = `${new Date(snap.at).toLocaleString('ja-JP')}（${snap.reason}の前）の状態`;

    // ダッシュボードのお知らせ：未バックアップで記録が7日以上前から／前回から30日以上
    const now = Date.now();
    const first = firstRecordAt();
    const due = hasData() && (
      (!s.lastBackupAt && first !== null && now - first >= 7 * DAY)
      || (s.lastBackupAt && now - s.lastBackupAt >= 30 * DAY));
    const snoozed = s.backupSnoozeUntil && now < s.backupSnoozeUntil;
    $('#backup-notice').hidden = !due || snoozed;
    $('#backup-notice-text').textContent = s.lastBackupAt
      ? `前回のバックアップから${daysAgo(s.lastBackupAt).replace('前', '')}経ちました。データを守るために保存しましょう`
      : '大切な記録を守るために、バックアップを保存しておきましょう';
  }

  /* ---------------------------------------------------------
     起動
     --------------------------------------------------------- */
  function init() {
    $('#export-json').addEventListener('click', exportJSON);
    $('#export-csv').addEventListener('click', exportCSV);
    $('#import-file').addEventListener('change', onFile);
    $('#restore-snapshot').addEventListener('click', () => restoreSnapshot());
    $('#delete-all').addEventListener('click', deleteAll);
    $('#import-dialog').addEventListener('close', () => {
      if ($('#import-dialog').returnValue === 'ok') applyImport(); else pending = null;
    });
    $('#backup-notice-close').addEventListener('click', () => {
      $('#backup-notice').hidden = true;
      Store.update((d) => { d.settings.backupSnoozeUntil = Date.now() + 7 * DAY; });
    });
    Store.subscribe(render);
    render();
  }

  // テスト・将来の機能から使えるように公開
  SH.Backup = { sanitize, merge };

  document.addEventListener('DOMContentLoaded', init);
})();

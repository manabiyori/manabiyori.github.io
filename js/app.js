/* =========================================================
   マナビヨリ — app.js
   STEP 1: アプリの骨組み（データ保存・画面切替・テーマ・ダッシュボード）
   ========================================================= */
(() => {
  'use strict';

  /* ---------------------------------------------------------
     ユーティリティ
     --------------------------------------------------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  /** ローカル時刻の日付キー（YYYY-MM-DD）。toISOString は UTC になるため使わない */
  const dateKey = (d = new Date()) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  /** 'YYYY-MM-DD' をローカル時刻の 0:00 として解釈 */
  const parseDateKey = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  };

  /** 今日から指定日までの日数（今日 = 0） */
  const daysUntil = (key) => {
    const ms = parseDateKey(key) - parseDateKey(dateKey());
    return Math.round(ms / 86400000);
  };

  const uid = () =>
    (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  const formatMinutes = (min) => {
    const h = Math.floor(min / 60);
    const m = Math.round(min % 60);
    return h > 0 ? { value: `${h}`, unit: `時間${m}分` } : { value: `${m}`, unit: '分' };
  };

  /** HTML エスケープ（ユーザー入力を表示するときは必ず通す） */
  const escapeHTML = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------------------------------------------------
     データストア（LocalStorage）
     --------------------------------------------------------- */
  const STORAGE_KEY = 'studyhub:v1';
  // 検証済みのカテゴリカル順（グラフの積み上げもこの順。'slate' は未分類用で選択肢には含めない）
  const SUBJECT_COLORS = ['blue', 'orange', 'cyan', 'amber', 'rose', 'green', 'violet', 'red'];
  const DEFAULT_SUBJECTS = [['国語', 'rose'], ['数学', 'blue'], ['英語', 'violet'], ['理科', 'green'], ['社会', 'amber']];
  const MAX_SUBJECTS = 20;

  const defaultData = () => ({
    version: 1,
    settings: {
      theme: 'system',     // 'light' | 'dark' | 'system'
      dailyGoal: 120,      // 分
      focusMin: 25,
      breakMin: 5,
      longBreakMin: 15,
      longEvery: 4,        // 何回の集中ごとに長い休憩を入れるか
      autoStart: false,
      sound: true,
      notify: false,
      remind: false,       // 期限のお知らせ
      remindTime: '18:00', // 期限のお知らせを出す時刻
      welcomeDismissed: false,
      lastBackupAt: null,  // 最後にバックアップ（エクスポート）した時刻
      backupSnoozeUntil: null, // バックアップのお知らせを閉じた期限
    },
    subjects: DEFAULT_SUBJECTS.map(([name, color], i) => ({ id: `s${i + 1}`, name, color })),
    sessions: [],          // { id, date, subjectId, minutes, endedAt }
    tasks: [],             // { id, title, subjectId, priority('high'|'mid'|'low'), done, createdAt }
    plans: [],             // { id, date, subjectId, title, done, testId }
    tests: [],             // { id, name, date, scores }
    decks: [],             // { id, name, subjectId, createdAt }（暗記カードの単語帳）
    cards: [],             // { id, deckId, front, back, level, due, createdAt, reviewedAt }
  });

  /** 教科データを {id,name,color} の形にそろえる（文字列だけの旧形式も変換） */
  const normalizeSubjects = (list) => {
    if (!Array.isArray(list)) return null;
    return list
      .map((s, i) => (typeof s === 'string'
        ? { id: uid(), name: s, color: SUBJECT_COLORS[i % SUBJECT_COLORS.length] }
        : s))
      .filter((s) => s && s.id && typeof s.name === 'string')
      .map((s, i) => ({ ...s, color: SUBJECT_COLORS.includes(s.color) ? s.color : SUBJECT_COLORS[i % SUBJECT_COLORS.length] }));
  };

  /** 保存データを既定値とマージ（項目の追加に強くする） */
  const normalize = (raw) => {
    const base = defaultData();
    if (!raw || typeof raw !== 'object') return base;
    return {
      ...base,
      ...raw,
      settings: { ...base.settings, ...(raw.settings || {}) },
      subjects: normalizeSubjects(raw.subjects) || base.subjects,
      sessions: Array.isArray(raw.sessions) ? raw.sessions : [],
      tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
      plans: Array.isArray(raw.plans) ? raw.plans : [],
      tests: Array.isArray(raw.tests) ? raw.tests : [],
      decks: Array.isArray(raw.decks) ? raw.decks : [],
      cards: Array.isArray(raw.cards) ? raw.cards : [],
    };
  };

  const Store = {
    data: null,
    listeners: new Set(),

    load() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        this.data = normalize(raw ? JSON.parse(raw) : null);
      } catch (e) {
        // 破損データは上書きせず退避してから初期化
        console.error('[マナビヨリ] 読み込み失敗', e);
        try {
          const broken = localStorage.getItem(STORAGE_KEY);
          if (broken) localStorage.setItem(`${STORAGE_KEY}:broken:${Date.now()}`, broken);
        } catch (_) { /* noop */ }
        this.data = defaultData();
        toast('保存データを読み込めなかったため初期化しました');
      }
      return this.data;
    },

    save() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
        return true;
      } catch (e) {
        console.error('[マナビヨリ] 保存失敗', e);
        toast('保存に失敗しました（ストレージ容量またはプライベートモードを確認してください）');
        return false;
      }
    },

    /** データを変更して自動保存し、画面へ通知する */
    update(mutator) {
      mutator(this.data);
      this.save();
      this.emit();
    },

    /** データ全体を置き換える（インポート・復元用）。保存に失敗したら元に戻して false */
    replace(next) {
      const prev = this.data;
      this.data = normalize(next);
      if (!this.save()) { this.data = prev; return false; }
      this.emit();
      return true;
    },

    subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
    emit() { this.listeners.forEach((fn) => fn(this.data)); },
  };

  // 他のタブで変更されたら同期
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) { Store.load(); Store.emit(); applyTheme(); }
  });

  /* ---------------------------------------------------------
     トースト通知
     --------------------------------------------------------- */
  let toastTimer;
  /**
   * @param {string} msg
   * @param {{ action?: string, onAction?: () => void, duration?: number }} [opts]
   *   action を指定すると「元に戻す」などのボタンを表示
   */
  function toast(msg, opts = {}) {
    const el = $('#toast');
    if (!el) return;
    el.replaceChildren(document.createTextNode(msg));
    if (opts.action && typeof opts.onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-action';
      btn.textContent = opts.action;
      btn.addEventListener('click', () => {
        el.classList.remove('show');
        opts.onAction();
      }, { once: true });
      el.appendChild(btn);
    }
    el.classList.toggle('has-action', !!opts.action);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), opts.duration || (opts.action ? 5000 : 2600));
  }

  /* ---------------------------------------------------------
     テーマ（ライト / ダーク / 自動）
     --------------------------------------------------------- */
  const darkQuery = matchMedia('(prefers-color-scheme: dark)');

  function resolvedTheme() {
    const t = Store.data.settings.theme;
    return t === 'system' ? (darkQuery.matches ? 'dark' : 'light') : t;
  }

  function applyTheme() {
    const theme = resolvedTheme();
    document.documentElement.dataset.theme = theme;
    $('meta[name="theme-color"]').setAttribute('content', theme === 'dark' ? '#0b0f1a' : '#f4f6fb');
    $$('[data-theme-opt]').forEach((b) =>
      b.setAttribute('aria-checked', String(b.dataset.themeOpt === Store.data.settings.theme)));
  }

  function setTheme(theme) {
    Store.update((d) => { d.settings.theme = theme; });
    applyTheme();
  }

  darkQuery.addEventListener('change', () => { if (Store.data.settings.theme === 'system') applyTheme(); });

  /* ---------------------------------------------------------
     ルーター（#hash で画面を切り替え）
     --------------------------------------------------------- */
  const ROUTES = {
    dashboard: 'ダッシュボード',
    timer: 'ポモドーロタイマー',
    todo: 'ToDoリスト',
    plan: '学習計画',
    tests: 'テスト管理',
    cards: '暗記カード',
    analytics: '学習分析',
    settings: '設定',
  };

  let currentRoute = 'dashboard';
  const pageTitle = () =>
    (currentRoute === 'dashboard' ? 'マナビヨリ — 勉強を、もっとシンプルに。' : `${ROUTES[currentRoute]} | マナビヨリ`);

  function route() {
    const name = location.hash.slice(1);
    const current = ROUTES[name] ? name : 'dashboard';
    currentRoute = current;

    $$('.page').forEach((p) => { p.hidden = p.dataset.page !== current; });
    $$('.nav-item').forEach((a) => {
      const on = a.dataset.route === current;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    $('#page-title').textContent = ROUTES[current];
    document.title = pageTitle();
    window.scrollTo({ top: 0 });

    if (current === 'dashboard') renderDashboard();
    // 各機能モジュール（timer.js など）へ画面切替を通知
    document.dispatchEvent(new CustomEvent('studyhub:route', { detail: { route: current } }));
  }

  /* ---------------------------------------------------------
     ダッシュボード
     --------------------------------------------------------- */
  const RING_LEN = 2 * Math.PI * 52; // circle r=52

  // 今日の勉強のコツ（articles/ の記事を日替わりで紹介）
  // TIPS:BEGIN（tools/build_articles.py が自動で書き換えます）
  const TIPS = [
    ["pomodoro", "ポモドーロ・テクニックのやり方", "25分集中＋5分休憩で勉強がはかどる"],
    ["test-plan", "テスト2週間前からの勉強計画", "テスト日から逆算するスケジュールのコツ"],
    ["motivation", "やる気が出ないときの対処法", "「まず5分」で始めるための7つの工夫"],
    ["focus", "集中力を続ける方法", "スマホ対策と環境づくり"],
    ["memorize", "効率のいい暗記のコツ", "思い出す練習と間隔をあけた復習"],
    ["record", "勉強時間を記録するメリット", "記録をつけると勉強が続く理由"],
    ["todo", "ToDoリストで勉強を管理する方法", "やることを「見える化」するコツ"],
    ["review", "定期テストの振り返り方", "次のテストで点数を上げる見直し"],
    ["habit", "勉強習慣を続けるコツ", "三日坊主にならない5つの工夫"],
    ["break", "休憩の上手な取り方", "時間の目安とおすすめの過ごし方"],
    ["sleep", "勉強と睡眠の関係", "テスト前の徹夜がおすすめできない理由"],
    ["morning-night", "朝勉強と夜勉強はどっちがいい？", "自分に合う時間帯の見つけ方"],
    ["english-words", "英単語の覚え方", "忘れにくくする覚え方と復習のタイミング"],
    ["math", "数学の勉強法", "解き直しで「できる」を増やす"],
    ["note", "勉強ノートのまとめ方", "まとめすぎないノートのコツ"],
    ["summer-plan", "長期休みの勉強計画の立て方", "夏休み・冬休みを有効に使う"],
    ["music", "勉強中に音楽を聴いてもいい？", "集中しやすい音・しにくい音"],
    ["exam-start", "受験勉強はいつから始める？", "いつから・何から始める？"],
    ["sukima", "スキマ時間の勉強法", "5分を勉強に変えるアイデア"],
    ["test-day", "テスト前日・当日の過ごし方", "前日と当日にやること・やめること"],
  ];
  // TIPS:END
  function renderTip(today) {
    const card = $('#tip-card');
    if (!card) return;
    const day = Math.floor(new Date(today + 'T00:00:00').getTime() / 86400000);
    const [slug, title, desc] = TIPS[((day % TIPS.length) + TIPS.length) % TIPS.length];
    card.href = `articles/${slug}.html`;
    $('#tip-title').textContent = title;
    $('#tip-desc').textContent = desc;
  }

  function renderDashboard() {
    const d = Store.data;
    const today = dateKey();
    renderTip(today);

    // 今日の勉強時間
    const todayMin = d.sessions
      .filter((s) => s.date === today)
      .reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);
    const t = formatMinutes(todayMin);
    $('#stat-today').innerHTML = `${t.value}<small>${t.unit}</small>`;
    const count = d.sessions.filter((s) => s.date === today).length;
    $('#stat-today-note').textContent = count > 0
      ? `${count}セッション記録済み`
      : 'タイマーで自動記録されます';

    // 今日の目標
    const goal = d.settings.dailyGoal;
    const pct = goal > 0 ? Math.min(100, Math.round((todayMin / goal) * 100)) : 0;
    $('#goal-pct').textContent = `${pct}%`;
    $('#goal-text').textContent = `/ ${goal}分`;
    const ring = $('#goal-ring');
    ring.style.strokeDasharray = RING_LEN;
    requestAnimationFrame(() => { ring.style.strokeDashoffset = RING_LEN * (1 - pct / 100); });

    // タスクの進捗
    const total = d.tasks.length;
    const done = d.tasks.filter((x) => x.done).length;
    $('#stat-tasks').innerHTML = `${done}<small>/ ${total}</small>`;
    requestAnimationFrame(() => { $('#task-bar').style.width = total ? `${(done / total) * 100}%` : '0'; });
    $('#stat-tasks-note').textContent = total
      ? (done === total ? 'すべて完了！' : `残り ${total - done} 件`)
      : 'タスクはまだありません';

    // 次のテストまで
    const upcoming = d.tests
      .filter((x) => x.date && daysUntil(x.date) >= 0)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (upcoming) {
      const n = daysUntil(upcoming.date);
      $('#stat-test').innerHTML = n === 0 ? '今日' : `${n}<small>日</small>`;
      $('#stat-test-note').innerHTML = `${escapeHTML(upcoming.name)}（${upcoming.date.replace(/-/g, '/')}）`;
    } else {
      $('#stat-test').textContent = '—';
      $('#stat-test-note').textContent = 'テストを登録すると表示されます';
    }

    renderWeek();
    renderStreak();
    renderTodayPlans();
    renderWelcome();
  }

  /** 日付ごとの勉強時間（分）を集計 */
  function minutesByDate() {
    const map = new Map();
    for (const s of Store.data.sessions) {
      map.set(s.date, (map.get(s.date) || 0) + (Number(s.minutes) || 0));
    }
    return map;
  }

  const shiftDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };

  // 今週（直近7日）の棒グラフ
  function renderWeek() {
    const byDate = minutesByDate();
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = shiftDays(i - 6);
      return { key: dateKey(d), label: '日月火水木金土'[d.getDay()], min: byDate.get(dateKey(d)) || 0 };
    });
    const max = Math.max(60, ...days.map((x) => x.min)); // 目盛りの最小は60分
    const total = days.reduce((s, x) => s + x.min, 0);
    const ft = formatMinutes(total);
    $('#week-total').textContent = `合計 ${ft.value}${ft.unit}`;

    const chart = $('#week-chart');
    chart.setAttribute('aria-label', `直近7日間の勉強時間 合計${ft.value}${ft.unit}`);
    chart.innerHTML = days.map((x, i) => `
      <div class="week-col${i === 6 ? ' today' : ''}">
        <span class="week-min">${x.min ? Math.round(x.min) : ''}</span>
        <div class="week-bar-wrap"><div class="week-bar" data-h="${(x.min / max) * 100}"></div></div>
        <span class="week-label">${i === 6 ? '今日' : x.label}</span>
      </div>`).join('');
    requestAnimationFrame(() => {
      $$('.week-bar', chart).forEach((b) => { b.style.height = `${b.dataset.h}%`; });
    });
  }

  // 連続学習日数（今日まだ勉強していなくても、昨日まで続いていれば継続中とみなす）
  function calcStreak() {
    const byDate = minutesByDate();
    const studied = (n) => (byDate.get(dateKey(shiftDays(n))) || 0) > 0;
    const start = studied(0) ? 0 : -1;
    let n = 0;
    while (studied(start - n)) n++;
    return { days: n, todayDone: studied(0) };
  }

  function renderStreak() {
    const { days, todayDone } = calcStreak();
    $('#streak').innerHTML = `${days}<small>日</small>`;
    const on = Math.min(7, days);
    $('#streak-dots').innerHTML = Array.from({ length: 7 }, (_, i) => `<span class="${i < on ? 'on' : ''}"></span>`).join('');
    $('#streak-note').textContent =
      days === 0 ? '今日勉強すると記録がスタート'
      : todayDone ? '今日も達成！この調子で'
      : '今日勉強して記録を伸ばそう';
  }

  // 今日の予定（学習計画から）
  function renderTodayPlans() {
    const today = dateKey();
    // 未完了を上に
    const plans = Store.data.plans
      .filter((p) => p.date === today)
      .sort((a, b) => Number(a.done) - Number(b.done) || (a.createdAt || 0) - (b.createdAt || 0));
    const ul = $('#today-plans');
    if (!plans.length) {
      ul.innerHTML = '<li class="list-empty">今日の予定はありません<br><a class="link" href="#plan">学習計画で追加する</a></li>';
      return;
    }
    ul.innerHTML = plans.slice(0, 5).map((p) => {
      const s = getSubject(p.subjectId);
      return `<li class="list-item${p.done ? ' done' : ''}" data-id="${escapeHTML(p.id)}">
        <input class="check" type="checkbox" ${p.done ? 'checked' : ''} aria-label="「${escapeHTML(p.title)}」を完了にする">
        <span class="chip" data-color="${s.color}">${escapeHTML(s.name)}</span>
        <span class="grow">${escapeHTML(p.title)}</span>
      </li>`;
    }).join('') + (plans.length > 5 ? `<li class="list-empty">ほか ${plans.length - 5} 件</li>` : '');
  }

  // 初回ガイド：まだ何も記録がなく、閉じていない場合のみ表示
  function renderWelcome() {
    const d = Store.data;
    const empty = !d.sessions.length && !d.tasks.length && !d.plans.length && !d.tests.length;
    $('#welcome').hidden = d.settings.welcomeDismissed || !empty;
  }

  /* ---------------------------------------------------------
     教科
     --------------------------------------------------------- */
  const UNCATEGORIZED = { id: '', name: '未分類', color: 'slate' };
  const getSubject = (id) => Store.data.subjects.find((s) => s.id === id) || UNCATEGORIZED;

  function renderSubjects() {
    const list = Store.data.subjects;
    $('#subject-count').textContent = `${list.length} / ${MAX_SUBJECTS}`;
    $('#subject-list').innerHTML = list.length
      ? list.map((s) => `
        <li class="list-item" data-id="${escapeHTML(s.id)}">
          <button class="icon-btn sm swatch-btn" type="button" data-action="color" aria-label="${escapeHTML(s.name)}の色を変更" title="色を変更">
            <span class="swatch" data-color="${s.color}"></span>
          </button>
          <span class="grow">${escapeHTML(s.name)}</span>
          <button class="icon-btn sm danger" type="button" data-action="delete" aria-label="${escapeHTML(s.name)}を削除"><svg class="icon"><use href="#i-trash"/></svg></button>
        </li>`).join('')
      : '<li class="list-empty">教科がありません</li>';
  }

  function initSubjects() {
    $('#subject-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('#subject-name');
      const name = input.value.trim();
      if (!name) return;
      const list = Store.data.subjects;
      if (list.length >= MAX_SUBJECTS) { toast(`教科は${MAX_SUBJECTS}個までです`); return; }
      if (list.some((s) => s.name === name)) { toast('同じ名前の教科があります'); return; }
      // まだ使われていない色を優先（全色使用済みなら順番に再利用）
      const used = new Set(list.map((x) => x.color));
      const color = SUBJECT_COLORS.find((c) => !used.has(c)) || SUBJECT_COLORS[list.length % SUBJECT_COLORS.length];
      Store.update((d) => { d.subjects.push({ id: uid(), name, color }); });
      input.value = '';
      toast(`「${name}」を追加しました`);
    });

    $('#subject-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const id = btn.closest('[data-id]').dataset.id;
      const s = Store.data.subjects.find((x) => x.id === id);
      if (!s) return;

      if (btn.dataset.action === 'color') {
        const next = SUBJECT_COLORS[(SUBJECT_COLORS.indexOf(s.color) + 1) % SUBJECT_COLORS.length];
        Store.update(() => { s.color = next; });
      } else if (btn.dataset.action === 'delete') {
        if (!confirm(`「${s.name}」を削除しますか？\nこの教科の記録は「未分類」として残ります。`)) return;
        Store.update((d) => { d.subjects = d.subjects.filter((x) => x.id !== id); });
        toast(`「${s.name}」を削除しました`);
      }
    });
  }

  function renderHeader() {
    const now = new Date();
    const w = '日月火水木金土'[now.getDay()];
    $('#today-label').textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日（${w}）`;
    const h = now.getHours();
    $('#greet').textContent = h < 5 ? '夜遅くまでおつかれさま' : h < 11 ? 'おはようございます' : h < 18 ? 'こんにちは' : 'こんばんは';
  }

  /* ---------------------------------------------------------
     目標設定ダイアログ
     --------------------------------------------------------- */
  function initGoalDialog() {
    const dialog = $('#goal-dialog');
    const input = $('#goal-input');

    $('#goal-edit').addEventListener('click', () => {
      input.value = Store.data.settings.dailyGoal;
      dialog.showModal();
      input.select();
    });

    dialog.addEventListener('close', () => {
      if (dialog.returnValue !== 'ok') return;
      const v = Math.round(Number(input.value));
      if (!Number.isFinite(v) || v < 10 || v > 1440) { toast('10〜1440分で入力してください'); return; }
      Store.update((d) => { d.settings.dailyGoal = v; });
      toast(`目標を ${v} 分に設定しました`);
    });

    // 背景クリックで閉じる
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close('cancel'); });
  }

  /* ---------------------------------------------------------
     起動
     --------------------------------------------------------- */
  function init() {
    Store.load();
    applyTheme();
    renderHeader();

    $('#theme-toggle').addEventListener('click', () => setTheme(resolvedTheme() === 'dark' ? 'light' : 'dark'));
    $$('[data-theme-opt]').forEach((b) => b.addEventListener('click', () => setTheme(b.dataset.themeOpt)));
    initGoalDialog();
    initSubjects();
    // ダッシュボードの「今日の予定」から完了チェック
    $('#today-plans').addEventListener('change', (e) => {
      if (!e.target.classList.contains('check')) return;
      const id = e.target.closest('[data-id]').dataset.id;
      const done = e.target.checked;
      Store.update((d) => { const p = d.plans.find((x) => x.id === id); if (p) p.done = done; });
    });
    $('#welcome-close').addEventListener('click', () => {
      Store.update((d) => { d.settings.welcomeDismissed = true; });
    });

    renderSubjects();
    Store.subscribe(() => {
      applyTheme(); // インポートでテーマが変わる場合に備える
      renderSubjects();
      if (!$('[data-page="dashboard"]').hidden) renderDashboard();
    });
    window.addEventListener('hashchange', route);

    // 日付が変わったら表示を更新
    let lastDay = dateKey();
    setInterval(() => {
      if (dateKey() !== lastDay) { lastDay = dateKey(); renderHeader(); renderDashboard(); }
    }, 60 * 1000);

    route();
  }

  // 後続STEPで使う共通APIを公開
  /* ---------------------------------------------------------
     通知（タイマー終了・期限のお知らせで共通）
     Android の Chrome や iPhone（ホーム画面に追加したアプリ）は
     new Notification() が使えないため、Service Worker 経由で表示する
     --------------------------------------------------------- */
  const notifySupported = () => 'Notification' in window;

  async function requestNotify() {
    if (!notifySupported()) { toast('このブラウザは通知に対応していません'); return false; }
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') {
      toast('通知がブロックされています（ブラウザのサイト設定から許可できます）');
      return false;
    }
    const p = await Notification.requestPermission();
    if (p !== 'granted') toast('通知が許可されませんでした（ブラウザの設定から許可できます）');
    return p === 'granted';
  }

  async function swRegistration() {
    if (!('serviceWorker' in navigator)) return null;
    try {
      return await Promise.race([
        navigator.serviceWorker.getRegistration(),
        new Promise((r) => setTimeout(() => r(null), 1500)),
      ]) || null;
    } catch (_) { return null; }
  }

  /** 通知を表示（許可済みのときだけ）。url はクリック時に開く画面（例：'#dashboard'） */
  async function showNotification(title, { body = '', tag, url = '#dashboard', silent = false, renotify = false } = {}) {
    if (!notifySupported() || Notification.permission !== 'granted') return false;
    const opts = {
      body, tag, silent, renotify: Boolean(tag && renotify),
      icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url },
    };
    const reg = await swRegistration();
    try {
      if (reg) { await reg.showNotification(title, opts); return true; }
      const n = new Notification(title, opts);
      n.onclick = () => { window.focus(); location.hash = url; n.close(); };
      return true;
    } catch (_) { return false; }
  }

  async function closeNotifications(tag) {
    const reg = await swRegistration();
    if (!reg || !reg.getNotifications) return;
    try { (await reg.getNotifications({ tag })).forEach((n) => n.close()); } catch (_) { /* noop */ }
  }

  window.StudyHub = {
    Store, dateKey, parseDateKey, daysUntil, uid, escapeHTML, formatMinutes, toast, getSubject, SUBJECT_COLORS,
    pageTitle, currentRoute: () => currentRoute,
    STORAGE_KEY, normalize, defaultData,
    notifySupported, requestNotify, showNotification, closeNotifications,
  };

  document.addEventListener('DOMContentLoaded', init);
})();

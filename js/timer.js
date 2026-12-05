/* =========================================================
   StudyHub — timer.js
   STEP 3: ポモドーロタイマー
   - 終了予定時刻（endAt）基準で計測：バックグラウンドやスリープでもズレない
   - タイマー状態を LocalStorage に保存：再読み込み後も継続
   - 集中が終わると勉強時間を自動記録（sessions）
   ========================================================= */
(() => {
  'use strict';

  const SH = window.StudyHub;
  const { Store, dateKey, uid, escapeHTML, formatMinutes, toast, getSubject } = SH;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const TIMER_KEY = 'studyhub:timer';
  const RING_LEN = 2 * Math.PI * 108;
  const MODES = {
    focus: { label: '集中', setting: 'focusMin' },
    short: { label: '休憩', setting: 'breakMin' },
    long: { label: '長い休憩', setting: 'longBreakMin' },
  };
  // 設定値の許容範囲
  const LIMITS = { focusMin: [1, 180], breakMin: [1, 60], longBreakMin: [1, 90], longEvery: [2, 10] };

  let state;            // タイマー状態
  let ticker = null;    // 表示更新用 interval
  let endTimer = null;  // 終了時刻ちょうどに発火する timeout
  let audioCtx = null;

  /* ---------------------------------------------------------
     状態
     --------------------------------------------------------- */
  const durationFor = (mode) => Store.data.settings[MODES[mode].setting] * 60000;

  function freshState(mode = 'focus', keep = {}) {
    const d = durationFor(mode);
    return {
      mode,
      status: 'idle',            // 'idle' | 'running' | 'paused'
      durationMs: d,
      remainingMs: d,
      endAt: null,
      runId: null,               // 1回の集中を識別（重複記録の防止）
      completed: keep.completed || 0,
      subjectId: keep.subjectId ?? (Store.data.subjects[0]?.id || ''),
    };
  }

  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(TIMER_KEY));
      if (s && MODES[s.mode] && ['idle', 'running', 'paused'].includes(s.status)
        && Number.isFinite(s.durationMs) && Number.isFinite(s.remainingMs)) return s;
    } catch (_) { /* 破損時は作り直す */ }
    return freshState();
  }

  function saveState() {
    try { localStorage.setItem(TIMER_KEY, JSON.stringify(state)); } catch (_) { /* noop */ }
  }

  const remaining = () => (state.status === 'running' ? Math.max(0, state.endAt - Date.now()) : state.remainingMs);
  const elapsed = () => Math.max(0, state.durationMs - remaining());

  /* ---------------------------------------------------------
     操作
     --------------------------------------------------------- */
  function start() {
    if (state.status === 'running') return;
    unlockAudio();
    if (!state.runId) state.runId = uid();
    state.endAt = Date.now() + state.remainingMs;
    state.status = 'running';
    saveState();
    startTicker();
    render();
  }

  function pause() {
    if (state.status !== 'running') return;
    state.remainingMs = remaining();
    state.endAt = null;
    state.status = 'paused';
    saveState();
    stopTicker();
    render();
  }

  /** 現在のモードを指定モードの初期状態にする（教科・セット数は引き継ぐ） */
  function setPhase(mode) {
    stopTicker();
    state = freshState(mode, state);
    saveState();
  }

  const nextAfterFocus = () =>
    (state.completed % Store.data.settings.longEvery === 0 ? 'long' : 'short');

  /** 勉強時間を記録（同じ集中を二重に記録しない） */
  function recordSession(minutes, endedAt = Date.now()) {
    if (!(minutes > 0)) return false;
    if (state.runId && Store.data.sessions.some((s) => s.runId === state.runId)) return false;
    const subjectId = Store.data.subjects.some((s) => s.id === state.subjectId) ? state.subjectId : '';
    Store.update((d) => {
      d.sessions.push({
        id: uid(), runId: state.runId, date: dateKey(new Date(endedAt)),
        subjectId, minutes, endedAt, source: 'timer',
      });
    });
    return true;
  }

  /** タイマー終了時の処理 */
  function complete(endedAt = Date.now(), { silent = false, allowAuto = true } = {}) {
    const wasFocus = state.mode === 'focus';
    let next = 'focus';
    if (wasFocus) {
      recordSession(Math.round(state.durationMs / 60000), endedAt);
      state.completed++;
      next = nextAfterFocus();
    }
    const msg = wasFocus
      ? `集中おつかれさま！${MODES[next].label}しましょう`
      : '休憩終了。次の集中をはじめましょう';
    if (!silent) notify(msg);
    setPhase(next);
    if (allowAuto && Store.data.settings.autoStart) start(); else render();
    return wasFocus;
  }

  /** 集中の途中で止めるとき、経過時間を記録するか確認する。false なら操作を中止 */
  function askPartial(actionLabel) {
    return new Promise((resolve) => {
      const min = Math.floor(elapsed() / 60000);
      if (state.mode !== 'focus' || min < 1) { resolve(true); return; }
      const wasRunning = state.status === 'running';
      if (wasRunning) pause();

      const dialog = $('#partial-dialog');
      $('#partial-text').textContent = `集中した ${min} 分を記録してから${actionLabel}しますか？`;
      dialog.returnValue = '';
      dialog.addEventListener('close', () => {
        const v = dialog.returnValue;
        if (v === 'save') {
          if (recordSession(min)) toast(`${min}分を記録しました`);
          resolve(true);
        } else if (v === 'discard') {
          resolve(true);
        } else {
          if (wasRunning) start();
          resolve(false);
        }
      }, { once: true });
      dialog.showModal();
    });
  }

  async function reset() {
    if (state.status === 'idle') return;
    if (!(await askPartial('リセット'))) return;
    setPhase(state.mode);
    render();
  }

  async function skip() {
    if (!(await askPartial('スキップ'))) return;
    if (state.mode === 'focus') {
      state.completed++;
      setPhase(nextAfterFocus());
    } else {
      setPhase('focus');
    }
    render();
  }

  async function switchMode(mode) {
    if (mode === state.mode && state.status === 'idle') return;
    if (state.status !== 'idle' && !(await askPartial('切り替え'))) return;
    setPhase(mode);
    render();
  }

  /* ---------------------------------------------------------
     ループ
     --------------------------------------------------------- */
  function tick() {
    if (state.status !== 'running') return;
    if (remaining() <= 0) { complete(state.endAt); return; }
    renderTime();
  }

  function startTicker() {
    stopTicker();
    ticker = setInterval(tick, 250);
    // 非表示タブではintervalが間引かれるため、終了時刻ちょうどの単発timeoutも予約
    endTimer = setTimeout(tick, remaining() + 30);
    tick();
  }

  function stopTicker() {
    clearInterval(ticker); ticker = null;
    clearTimeout(endTimer); endTimer = null;
  }

  /* ---------------------------------------------------------
     通知（サウンド・バイブ・デスクトップ通知・トースト）
     --------------------------------------------------------- */
  function unlockAudio() {
    // ブラウザの自動再生制限のため、ユーザー操作時に AudioContext を準備する
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (_) { audioCtx = null; }
  }

  function beep() {
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime + 0.05;
    [0, 0.28, 0.56].forEach((delay, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = i === 2 ? 1046.5 : 880;
      gain.gain.setValueAtTime(0.0001, t0 + delay);
      gain.gain.exponentialRampToValueAtTime(0.3, t0 + delay + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + 0.24);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0 + delay);
      osc.stop(t0 + delay + 0.26);
    });
  }

  function notify(msg) {
    const s = Store.data.settings;
    if (s.sound) beep();
    if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    toast(msg);
    if (s.notify && 'Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try { new Notification('StudyHub', { body: msg, tag: 'studyhub-timer' }); } catch (_) { /* Android等は非対応 */ }
    }
  }

  /* ---------------------------------------------------------
     描画
     --------------------------------------------------------- */
  const fmt = (ms) => {
    const total = Math.ceil(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  function renderTime() {
    const rem = remaining();
    const text = fmt(rem);
    $('#timer-time').textContent = text;
    const ratio = state.durationMs > 0 ? rem / state.durationMs : 0;
    $('#timer-ring').style.strokeDashoffset = RING_LEN * (1 - ratio);

    const active = state.status !== 'idle';
    const onTimerPage = SH.currentRoute() === 'timer';
    const pill = $('#timer-pill');
    pill.hidden = !active || onTimerPage;
    pill.dataset.mode = state.mode;
    pill.classList.toggle('paused', state.status === 'paused');
    $('#timer-pill-text').textContent = `${MODES[state.mode].label} ${text}`;

    document.title = state.status === 'running'
      ? `${text} ${MODES[state.mode].label} | StudyHub`
      : SH.pageTitle();
  }

  function render() {
    const card = $('#timer-card');
    card.dataset.mode = state.mode;
    card.dataset.status = state.status;
    $$('.mode-tabs [data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === state.mode)));
    $('#timer-mode-label').textContent = MODES[state.mode].label;

    const every = Store.data.settings.longEvery;
    $('#timer-cycle').textContent = state.mode === 'focus'
      ? `${(state.completed % every) + 1} / ${every} セット`
      : `完了 ${state.completed} 回`;

    $('#timer-toggle-label').textContent =
      state.status === 'running' ? '一時停止' : state.status === 'paused' ? '再開' : '開始';
    $('#timer-reset').disabled = state.status === 'idle';

    renderSubjectSelects();
    renderTime();
  }

  function subjectOptions(selected) {
    const opts = Store.data.subjects.map((s) =>
      `<option value="${escapeHTML(s.id)}"${s.id === selected ? ' selected' : ''}>${escapeHTML(s.name)}</option>`);
    opts.push(`<option value=""${selected === '' ? ' selected' : ''}>未分類</option>`);
    return opts.join('');
  }

  function renderSubjectSelects() {
    if (state.subjectId && !Store.data.subjects.some((s) => s.id === state.subjectId)) {
      state.subjectId = Store.data.subjects[0]?.id || '';
      saveState();
    }
    $('#timer-subject').innerHTML = subjectOptions(state.subjectId);
    const manual = $('#manual-subject');
    // 初回（option未生成）だけタイマーの教科を初期値にし、以降はユーザーの選択（未分類''を含む）を保つ
    const keep = manual.options.length ? manual.value : state.subjectId;
    const valid = keep === '' || Store.data.subjects.some((s) => s.id === keep);
    manual.innerHTML = subjectOptions(valid ? keep : state.subjectId);
  }

  function renderLog() {
    const today = dateKey();
    const list = Store.data.sessions
      .filter((s) => s.date === today)
      .sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0));
    const total = list.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0);
    const ft = formatMinutes(total);
    $('#log-total').textContent = `合計 ${ft.value}${ft.unit}`;

    $('#session-log').innerHTML = list.length
      ? list.map((s) => {
        const sub = getSubject(s.subjectId);
        const time = s.endedAt
          ? new Date(s.endedAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })
          : '';
        return `<li class="list-item" data-id="${escapeHTML(s.id)}">
          <span class="chip" data-color="${sub.color}">${escapeHTML(sub.name)}</span>
          <span class="grow"><strong>${Math.round(s.minutes)}分</strong>
            <small class="muted">${time}${s.source === 'manual' ? '・手動' : ''}</small></span>
          <button class="icon-btn sm danger" type="button" data-action="delete" aria-label="この記録を削除"><svg class="icon"><use href="#i-trash"/></svg></button>
        </li>`;
      }).join('')
      : '<li class="list-empty">まだ記録はありません。タイマーを開始しましょう</li>';
  }

  function renderSettings() {
    const s = Store.data.settings;
    $$('[data-setting]').forEach((inp) => { if (document.activeElement !== inp) inp.value = s[inp.dataset.setting]; });
    $$('[data-toggle]').forEach((inp) => { inp.checked = !!s[inp.dataset.toggle]; });
  }

  /* ---------------------------------------------------------
     イベント
     --------------------------------------------------------- */
  function bind() {
    $('#timer-toggle').addEventListener('click', () => (state.status === 'running' ? pause() : start()));
    $('#timer-reset').addEventListener('click', reset);
    $('#timer-skip').addEventListener('click', skip);
    $$('.mode-tabs [data-mode]').forEach((b) => b.addEventListener('click', () => switchMode(b.dataset.mode)));

    $('#timer-subject').addEventListener('change', (e) => { state.subjectId = e.target.value; saveState(); });

    // スペースキーで開始／一時停止（入力中・ダイアログ表示中は除く）
    document.addEventListener('keydown', (e) => {
      if (e.code !== 'Space' || SH.currentRoute() !== 'timer') return;
      if (e.target.closest('input, select, textarea, button, a, [contenteditable]') || $('dialog[open]')) return;
      e.preventDefault();
      if (state.status === 'running') pause(); else start();
    });

    // 設定：数値
    $$('[data-setting]').forEach((inp) => inp.addEventListener('change', () => {
      const key = inp.dataset.setting;
      const [min, max] = LIMITS[key];
      let v = Math.round(Number(inp.value));
      if (!Number.isFinite(v)) v = Store.data.settings[key];
      v = Math.min(max, Math.max(min, v));
      inp.value = v;
      Store.update((d) => { d.settings[key] = v; });
      // 待機中なら新しい時間をすぐ反映
      if (state.status === 'idle') { state = freshState(state.mode, state); saveState(); }
      render();
    }));

    // 設定：スイッチ
    $$('[data-toggle]').forEach((inp) => inp.addEventListener('change', async () => {
      const key = inp.dataset.toggle;
      let on = inp.checked;
      if (key === 'notify' && on) {
        if (!('Notification' in window)) {
          toast('このブラウザは通知に対応していません'); on = false;
        } else if (Notification.permission !== 'granted') {
          const p = await Notification.requestPermission();
          if (p !== 'granted') { toast('通知が許可されませんでした（ブラウザの設定から許可できます）'); on = false; }
        }
      }
      if (key === 'sound' && on) { unlockAudio(); beep(); }
      inp.checked = on;
      Store.update((d) => { d.settings[key] = on; });
    }));

    // 手動記録
    const dateInput = $('#manual-date');
    $('.manual summary').addEventListener('click', () => {
      dateInput.value = dateInput.value || dateKey();
      dateInput.max = dateKey();
    });
    $('#manual-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const minutes = Math.round(Number($('#manual-min').value));
      const date = dateInput.value;
      if (!(minutes >= 1 && minutes <= 600)) { toast('1〜600分で入力してください'); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > dateKey()) { toast('今日までの日付を選んでください'); return; }
      const subjectId = $('#manual-subject').value;
      Store.update((d) => {
        d.sessions.push({ id: uid(), date, subjectId, minutes, endedAt: Date.now(), source: 'manual' });
      });
      $('#manual-min').value = '';
      toast(`${getSubject(subjectId).name} ${minutes}分を記録しました`);
    });

    // 記録の削除
    $('#session-log').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="delete"]');
      if (!btn) return;
      const id = btn.closest('[data-id]').dataset.id;
      if (!confirm('この記録を削除しますか？')) return;
      Store.update((d) => { d.sessions = d.sessions.filter((s) => s.id !== id); });
      toast('記録を削除しました');
    });

    // 画面切替・データ変更・他タブでのタイマー操作に追従
    document.addEventListener('studyhub:route', () => renderTime());
    Store.subscribe(() => { renderLog(); renderSettings(); renderSubjectSelects(); });
    window.addEventListener('storage', (e) => {
      if (e.key !== TIMER_KEY) return;
      state = loadState();
      if (state.status === 'running') startTicker(); else stopTicker();
      render();
    });
    // タブ復帰時に即座に表示を更新（終了していれば記録）
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  }

  /* ---------------------------------------------------------
     起動
     --------------------------------------------------------- */
  function init() {
    state = loadState();
    $('#timer-ring').style.strokeDasharray = RING_LEN;

    // ページを閉じている間に終了していた場合
    if (state.status === 'running' && state.endAt <= Date.now()) {
      const wasFocus = complete(state.endAt, { silent: true, allowAuto: false });
      toast(wasFocus ? '前回の集中は終了済みです（記録しました）' : '前回の休憩は終了しています');
    } else if (state.status === 'running') {
      startTicker();
    }

    bind();
    render();
    renderLog();
    renderSettings();
  }

  document.addEventListener('DOMContentLoaded', init);
})();

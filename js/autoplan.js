/* =========================================================
   マナビヨリ — autoplan.js
   テストまでの勉強計画を自動で作る
   - 入力：開始日・1日の勉強時間・休む曜日・総復習の日数・教科ごとの範囲
   - 範囲（p.20〜60 など）を勉強日に分けて、教科が偏らないように並べる
   - 最後の数日は「総復習」にする
   - 作った予定はプレビューで確認してから追加（テスト別の学習計画＋カレンダー）
   - 計画の組み直し：遅れた予定を、今日からテスト前日までに順番を保って並べ直す
   ========================================================= */
(() => {
  'use strict';

  const MAX_GENERATED = 500;
  const KINDS = {
    none: { label: '範囲なし' },
    page: { label: 'ページ', one: (a) => `p.${a}`, many: (a, b) => `p.${a}〜${b}` },
    unit: { label: 'Unit', one: (a) => `Unit ${a}`, many: (a, b) => `Unit ${a}〜${b}` },
    chapter: { label: '章', one: (a) => `第${a}章`, many: (a, b) => `第${a}〜${b}章` },
    problem: { label: '問題', one: (a) => `問${a}`, many: (a, b) => `問${a}〜${b}` },
  };

  /* ---------------------------------------------------------
     日付（YYYY-MM-DD 文字列で扱う）
     --------------------------------------------------------- */
  const toKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return toKey(d); };
  const isKey = (k) => /^\d{4}-\d{2}-\d{2}$/.test(k || '') && !Number.isNaN(fromKey(k).getTime());

  const rangeText = (kind, a, b) => {
    const k = KINDS[kind];
    if (!k || !k.one) return '';
    return a === b ? k.one(a) : k.many(a, b);
  };
  const roundMin = (m) => Math.min(600, Math.max(5, Math.round(m / 5) * 5));

  /** 範囲の入力を整える。数字が無い・逆順などは「範囲なし」として扱う */
  function normalizeRange(s) {
    const from = Math.round(Number(s.from));
    const to = Math.round(Number(s.to));
    const ok = s.kind && s.kind !== 'none' && KINDS[s.kind]
      && Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to >= from && to - from < 10000;
    return ok ? { kind: s.kind, from, to } : { kind: 'none', from: null, to: null };
  }

  /** total を weights に比例して整数で分ける（最大剰余法）。total >= 要素数 なら全員1以上 */
  function allocate(total, weights) {
    const n = weights.length;
    const base = total >= n ? 1 : 0;
    const rest = total - base * n;
    const sum = weights.reduce((a, w) => a + w, 0);
    const raw = weights.map((w) => (rest * w) / sum);
    const out = raw.map((r) => base + Math.floor(r));
    let left = total - out.reduce((a, c) => a + c, 0);
    const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let j = 0; left > 0; j = (j + 1) % n, left--) out[order[j][1]]++;
    return out;
  }

  /**
   * 計画を作る（画面に依存しない純粋な関数）
   * @param {object} o
   *   start, testDate : 'YYYY-MM-DD'（予定はテスト前日まで）
   *   dailyMin        : 1日の勉強時間（分）
   *   restDays        : 休む曜日の配列（0=日〜6=土）
   *   reviewDays      : 最後の総復習の日数
   *   subjects        : [{ id, name, material, kind, from, to, weight? }]（weight：割り振りの重み。既定1）
   * @returns {{ ok: true, plans: [{date, subjectId, title, minutes}], studyDays, reviewDays, days }
   *          | { ok: false, error: string }}
   */
  function buildPlan(o) {
    const subjects = (o.subjects || []).map((s) => ({
      id: s.id || '', name: String(s.name || '').trim() || '未分類',
      weight: Number(s.weight) > 0 && Number(s.weight) <= 10 ? Number(s.weight) : 1,
      material: String(s.material || '').replace(/\s+/g, ' ').trim().slice(0, 30), ...normalizeRange(s),
    }));
    if (!subjects.length) return { ok: false, error: '教科を1つ以上選んでください' };
    if (!isKey(o.start) || !isKey(o.testDate)) return { ok: false, error: '日付が正しくありません' };
    const dailyMin = Math.round(Number(o.dailyMin));
    if (!(dailyMin >= 10 && dailyMin <= 600)) return { ok: false, error: '1日の勉強時間は10〜600分にしてください' };
    const last = addDays(o.testDate, -1);
    if (o.start > last) return { ok: false, error: 'テストの前日までに勉強できる日がありません' };

    const rest = new Set((o.restDays || []).map(Number));
    const days = [];
    for (let k = o.start; k <= last && days.length < 400; k = addDays(k, 1)) {
      if (!rest.has(fromKey(k).getDay())) days.push(k);
    }
    if (!days.length) return { ok: false, error: '勉強できる日がありません（休む曜日を減らしてください）' };

    // 総復習は勉強日の1/3まで。日数が少ないときは範囲の勉強を優先
    const wantReview = Math.max(0, Math.min(7, Math.round(Number(o.reviewDays) || 0)));
    const reviewCount = Math.min(wantReview, Math.floor(days.length / 3));
    const studyDays = days.slice(0, days.length - reviewCount);
    const reviewDays = days.slice(days.length - reviewCount);

    // 1日に扱う教科の数：時間が長いほど多く（1コマ30分以上が目安）。全教科に最低1コマ
    const S = subjects.length;
    let perDay = Math.min(S, dailyMin >= 120 ? 3 : dailyMin >= 60 ? 2 : 1);
    if (studyDays.length * perDay < S) perDay = Math.min(S, Math.ceil(S / studyDays.length));
    const total = studyDays.length * perDay;

    // コマを教科の重み（点数が低い教科ほど大きい。既定は均等）に比例して配分。全教科に最低1コマ
    const counts = allocate(total, subjects.map((s) => s.weight));

    // 日ごとに、残りコマが多い教科から順に入れる（同じ日に同じ教科は入れない）
    const remaining = counts.slice();
    const lastUsed = subjects.map(() => -1);
    const schedule = studyDays.map((date, di) => {
      const picked = [];
      for (let slot = 0; slot < perDay; slot++) {
        let best = -1;
        for (let i = 0; i < S; i++) {
          if (!remaining[i] || picked.includes(i)) continue;
          if (best < 0 || remaining[i] > remaining[best]
            || (remaining[i] === remaining[best] && lastUsed[i] < lastUsed[best])) best = i;
        }
        if (best < 0) break;
        picked.push(best);
        remaining[best]--;
        lastUsed[best] = di;
      }
      return { date, picked };
    });

    // 教科ごとの範囲を、その教科のコマ数で分ける
    const pieces = subjects.map((s, i) => {
      const k = counts[i];
      if (s.kind === 'none') return Array.from({ length: k }, () => '');
      const amount = s.to - s.from + 1;
      const list = [];
      let cur = s.from; // amount >= k のときだけ使う
      for (let j = 0; j < k; j++) {
        if (amount >= k) {
          const size = Math.floor(amount / k) + (j < amount % k ? 1 : 0);
          list.push(rangeText(s.kind, cur, cur + size - 1));
          cur += size;
        } else {
          // 範囲よりコマが多いときは、1つの単元を何日かに分けて「2回目」「3回目」とする
          const item = s.from + Math.floor((j * amount) / k);
          const nth = j - Math.ceil(((item - s.from) * k) / amount) + 1;
          list.push(nth > 1 ? `${rangeText(s.kind, item, item)}（${nth}回目）` : rangeText(s.kind, item, item));
        }
      }
      return list;
    });

    const titleOf = (s, piece) => {
      const t = [s.name, s.material, piece].filter(Boolean).join(' ');
      return (piece || s.material ? t : `${s.name}の勉強`).slice(0, 100);
    };

    const plans = [];
    const used = subjects.map(() => 0);
    for (const { date, picked } of schedule) {
      const min = roundMin(dailyMin / picked.length);
      for (const i of picked) {
        const s = subjects[i];
        plans.push({ date, subjectId: s.id, title: titleOf(s, pieces[i][used[i]++]), minutes: min });
      }
    }

    // 総復習：全教科を順番に回す（1日に最大 max(perDay, 2) 教科）
    const perReview = Math.min(S, Math.max(perDay, 2));
    let turn = 0;
    for (const date of reviewDays) {
      const min = roundMin(dailyMin / perReview);
      for (let j = 0; j < perReview; j++) {
        const s = subjects[turn++ % S];
        const whole = s.kind === 'none' ? '' : `（${rangeText(s.kind, s.from, s.to)}）`;
        plans.push({ date, subjectId: s.id, title: `${s.name} 総復習${whole}`.slice(0, 100), minutes: min });
      }
    }

    if (plans.length > MAX_GENERATED) return { ok: false, error: '予定が多すぎます。期間を短くするか、教科を減らしてください' };
    return { ok: true, plans, days: days.length, studyDays: studyDays.length, reviewDays: reviewDays.length };
  }

  /**
   * 計画の組み直し：終わっていない予定を、順番を変えずに start〜テスト前日の勉強日へ均等に並べ直す
   * @param {Array<{id, date, createdAt}>} plans 終わっていない予定
   * @returns {{ ok: true, moves: Array<{id, from, to}>, days: string[] } | { ok: false, error }}
   */
  function replan(plans, { start, testDate, restDays = [] }) {
    if (!isKey(start) || !isKey(testDate)) return { ok: false, error: '日付が正しくありません' };
    if (!plans.length) return { ok: false, error: '組み直す予定がありません' };
    const last = addDays(testDate, -1);
    if (start > last) return { ok: false, error: 'テストの前日までに勉強できる日がありません' };
    const rest = new Set(restDays.map(Number));
    const days = [];
    for (let k = start; k <= last && days.length < 400; k = addDays(k, 1)) {
      if (!rest.has(fromKey(k).getDay())) days.push(k);
    }
    if (!days.length) return { ok: false, error: '勉強できる日がありません（休む曜日を減らしてください）' };
    const sorted = [...plans].sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));
    const L = sorted.length;
    const D = days.length;
    // 予定が日数以下なら、最初の予定を初日・最後の予定をテスト前日に置いて間を均等にあける（総復習は最後に残る）
    // 予定の方が多ければ、どの日にも予定が入るように均等に詰める
    const at = (i) => (L <= D ? (L === 1 ? 0 : Math.round((i * (D - 1)) / (L - 1))) : Math.floor((i * D) / L));
    const moves = sorted.map((p, i) => ({ id: p.id, from: p.date, to: days[at(i)] }));
    return { ok: true, moves, days };
  }

  // テスト（Node）から使えるように
  if (typeof module !== 'undefined' && module.exports) { module.exports = { buildPlan, replan, KINDS }; return; }

  /* =========================================================
     画面
     ========================================================= */
  const SH = window.StudyHub;
  const { Store, dateKey, parseDateKey, uid, escapeHTML, toast, getSubject, formatMinutes } = SH;
  const $ = (sel, root = document) => root.querySelector(sel);
  const WEEK = '日月火水木金土';
  const minText = (m) => { const f = formatMinutes(m); return `${f.value}${f.unit}`; };
  const shortDate = (key) => { const d = parseDateKey(key); return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）`; };
  const subjectExists = (id) => Store.data.subjects.some((s) => s.id === id);

  let testId = null;
  let result = null;
  const rangeInputs = new Map(); // 教科id → 入力中の範囲（ダイアログを開き直しても残す）

  const oldPlans = (t) => Store.data.plans.filter((p) => p.testId === t.id && !p.done && p.date >= dateKey());

  // 休む曜日は次回も使えるように覚えておく（端末の設定扱い。バックアップの対象外）
  const PREF_KEY = 'studyhub:autoplan';
  const loadRest = () => {
    try { const v = JSON.parse(localStorage.getItem(PREF_KEY) || '{}').restDays; return Array.isArray(v) ? v.filter((n) => n >= 0 && n <= 6) : []; } catch (_) { return []; }
  };
  const saveRest = (days) => { try { localStorage.setItem(PREF_KEY, JSON.stringify({ restDays: days })); } catch (_) { /* noop */ } };
  const restChips = (el) => {
    const rest = new Set(loadRest());
    el.innerHTML = [...WEEK].map((w, i) =>
      `<button type="button" class="filter-chip" data-day="${i}" aria-pressed="${rest.has(i)}" aria-label="${w}曜日を休む">${w}</button>`).join('');
  };
  const pickedRest = (el) => [...el.querySelectorAll('[aria-pressed="true"]')].map((b) => Number(b.dataset.day));

  /** 日付ごとにまとめたプレビュー（moved=true の予定には「移動」印） */
  function previewHTML(list) {
    const groups = new Map();
    list.forEach((p) => { if (!groups.has(p.date)) groups.set(p.date, []); groups.get(p.date).push(p); });
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, items]) => `
      <div class="ap-day">
        <h4>${shortDate(date)}</h4>
        <ul>${items.map((p) => {
          const s = getSubject(p.subjectId);
          return `<li><span class="dot" data-color="${s.color}" aria-hidden="true"></span><span class="grow">${escapeHTML(p.title)}${p.moved ? ' <span class="ap-moved">移動</span>' : ''}</span><span class="muted">${p.minutes ? minText(p.minutes) : ''}</span></li>`;
        }).join('')}</ul>
      </div>`).join('');
  }

  function renderRows() {
    const ids = [...$('#ap-subjects').querySelectorAll('[aria-pressed="true"]')].map((b) => b.dataset.id);
    const latest = SH.latestScores ? SH.latestScores() : new Map();
    $('#ap-weak-row').hidden = !ids.some((id) => latest.has(id));
    $('#ap-ranges').innerHTML = ids.map((id) => {
      const s = getSubject(id);
      const r = rangeInputs.get(id) || { material: '', kind: 'page', from: '', to: '' };
      const sc = latest.get(id);
      return `<div class="ap-row" data-id="${escapeHTML(id)}">
        <span class="ap-sub"><span class="chip" data-color="${s.color}">${escapeHTML(s.name)}</span>${sc ? `<small class="muted" title="${escapeHTML(sc.testName)}">前回 ${sc.pct}%</small>` : ''}</span>
        <input class="input" data-k="material" type="text" maxlength="30" value="${escapeHTML(r.material)}" placeholder="教材（例：ワーク）" aria-label="${escapeHTML(s.name)}の教材">
        <select class="select" data-k="kind" aria-label="${escapeHTML(s.name)}の範囲の種類">
          ${Object.entries(KINDS).map(([k, v]) => `<option value="${k}"${k === r.kind ? ' selected' : ''}>${v.label}</option>`).join('')}
        </select>
        <span class="ap-range"${r.kind === 'none' ? ' hidden' : ''}>
          <input class="input" data-k="from" type="number" min="0" max="9999" inputmode="numeric" value="${escapeHTML(String(r.from))}" placeholder="から" aria-label="${escapeHTML(s.name)}の範囲（最初）">
          <span aria-hidden="true">〜</span>
          <input class="input" data-k="to" type="number" min="0" max="9999" inputmode="numeric" value="${escapeHTML(String(r.to))}" placeholder="まで" aria-label="${escapeHTML(s.name)}の範囲（最後）">
        </span>
      </div>`;
    }).join('') || '<p class="muted small-text">教科を選んでください</p>';
  }

  function readOptions() {
    const t = SH.getTest(testId);
    const latest = SH.latestScores ? SH.latestScores() : new Map();
    const useWeak = !$('#ap-weak-row').hidden && $('#ap-weak').checked;
    const subjects = [...$('#ap-ranges').querySelectorAll('.ap-row')].map((row) => {
      const v = (k) => row.querySelector(`[data-k="${k}"]`).value;
      const id = row.dataset.id;
      const r = { material: v('material'), kind: v('kind'), from: v('from'), to: v('to') };
      rangeInputs.set(id, r);
      return { id, name: getSubject(id).name, ...r, weight: 1 };
    });
    // 点数の低い教科を多めに：選んだ教科の平均得点率との差で重みをつける（平均より25%低い→2倍、高い教科は最小0.5倍）
    const scored = subjects.map((x) => latest.get(x.id)).filter(Boolean);
    if (useWeak && scored.length) {
      const mean = scored.reduce((a, x) => a + x.pct, 0) / scored.length;
      subjects.forEach((x) => {
        const sc = latest.get(x.id);
        if (sc) x.weight = Math.min(2, Math.max(0.5, 1 + (mean - sc.pct) / 25));
      });
    }
    const restDays = pickedRest($('#ap-rest'));
    return {
      start: $('#ap-start').value, testDate: t.date, dailyMin: $('#ap-min').value,
      restDays, reviewDays: $('#ap-review').value, subjects,
    };
  }

  function renderPreview() {
    const t = SH.getTest(testId);
    if (!t) return;
    result = buildPlan(readOptions());
    const box = $('#ap-preview');
    const ok = $('#ap-ok');
    if (!result.ok) {
      $('#ap-summary').textContent = result.error;
      $('#ap-summary').classList.add('is-error');
      box.innerHTML = '';
      ok.disabled = true;
      return;
    }
    $('#ap-summary').classList.remove('is-error');
    const total = result.plans.reduce((s, p) => s + p.minutes, 0);
    $('#ap-summary').textContent = `勉強する日 ${result.studyDays}日${result.reviewDays ? `＋総復習 ${result.reviewDays}日` : ''}・予定 ${result.plans.length}件・合計 ${minText(total)}`;
    box.innerHTML = previewHTML(result.plans);
    ok.disabled = false;
  }

  function open() {
    const t = SH.getTest(SH.currentTestId && SH.currentTestId());
    if (!t) return;
    if (t.date <= dateKey()) { toast('テストの前日までに勉強できる日がありません'); return; }
    testId = t.id;
    $('#ap-title').textContent = `「${t.name}」までの計画を自動で作る`;
    const start = $('#ap-start');
    start.value = dateKey();
    start.min = dateKey();
    start.max = addDays(t.date, -1);
    if (!$('#ap-min').value) $('#ap-min').value = Math.min(600, Math.max(10, Number(Store.data.settings.dailyGoal) || 90));

    const picked = new Set((t.subjectIds || []).filter(subjectExists));
    $('#ap-subjects').innerHTML = Store.data.subjects.length
      ? Store.data.subjects.map((s) => `<button type="button" class="filter-chip" data-color="${s.color}"
          data-id="${escapeHTML(s.id)}" aria-pressed="${picked.has(s.id)}">${escapeHTML(s.name)}</button>`).join('')
      : '<span class="muted">設定で教科を追加してください</span>';
    renderRows();
    restChips($('#ap-rest'));

    const old = oldPlans(t).length;
    $('#ap-replace-row').hidden = !old;
    $('#ap-replace').checked = false;
    $('#ap-replace-text').textContent = `このテストの今日以降の未完了の予定（${old}件）を消して作り直す`;

    renderPreview();
    const dialog = $('#autoplan-dialog');
    dialog.returnValue = '';
    dialog.showModal();
  }

  function apply() {
    const t = SH.getTest(testId);
    if (!t || !result || !result.ok) return;
    const replace = $('#ap-replace').checked;
    const removed = replace ? oldPlans(t) : [];
    const removedIds = new Set(removed.map((p) => p.id));
    if (Store.data.plans.length - removed.length + result.plans.length > 3000) {
      toast('予定が多すぎます。古い予定を削除してください');
      return;
    }
    const now = Date.now();
    const added = result.plans.map((p, i) => ({
      id: uid(), date: p.date, subjectId: subjectExists(p.subjectId) ? p.subjectId : '', title: p.title,
      minutes: p.minutes, done: false, testId: t.id, createdAt: now + i,
    }));
    const addedIds = new Set(added.map((p) => p.id));
    saveRest(pickedRest($('#ap-rest')));
    Store.update((d) => {
      d.plans = d.plans.filter((p) => !removedIds.has(p.id));
      d.plans.push(...added);
    });
    toast(`${added.length}件の予定を追加しました${removed.length ? `（${removed.length}件を作り直し）` : ''}`, {
      action: '元に戻す',
      onAction: () => {
        Store.update((d) => {
          d.plans = d.plans.filter((p) => !addedIds.has(p.id));
          for (const p of removed) if (!d.plans.some((x) => x.id === p.id)) d.plans.push(p);
        });
        toast('元に戻しました');
      },
    });
  }

  function init() {
    const dialog = $('#autoplan-dialog');
    if (!dialog) return;
    $('#td-auto').addEventListener('click', open);

    const toggle = (e) => {
      const b = e.target.closest('[aria-pressed]');
      if (!b) return;
      b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
      if (e.currentTarget.id === 'ap-subjects') { readOptions(); renderRows(); }
      renderPreview();
    };
    $('#ap-subjects').addEventListener('click', toggle);
    $('#ap-rest').addEventListener('click', toggle);

    $('#ap-ranges').addEventListener('change', (e) => {
      if (e.target.dataset.k === 'kind') {
        e.target.closest('.ap-row').querySelector('.ap-range').hidden = e.target.value === 'none';
      }
    });
    dialog.addEventListener('input', (e) => { if (!e.target.closest('#ap-preview')) renderPreview(); });

    dialog.addEventListener('close', () => {
      if (dialog.returnValue === 'ok') apply();
      testId = null;
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close('cancel'); });
    initReplan();
  }

  /* ---------------------------------------------------------
     計画の組み直し（遅れた予定を、今日からテスト前日までに並べ直す）
     --------------------------------------------------------- */
  let replanTest = null;
  let replanResult = null;
  const undonePlans = (t) => Store.data.plans.filter((p) => p.testId === t.id && !p.done);

  function renderReplan() {
    const t = SH.getTest(replanTest);
    if (!t) return;
    const plans = undonePlans(t);
    replanResult = replan(plans, { start: dateKey(), testDate: t.date, restDays: pickedRest($('#rp-rest')) });
    const ok = $('#rp-ok');
    if (!replanResult.ok) {
      $('#rp-summary').textContent = replanResult.error;
      $('#rp-summary').classList.add('is-error');
      $('#rp-preview').innerHTML = '';
      ok.disabled = true;
      return;
    }
    $('#rp-summary').classList.remove('is-error');
    const to = new Map(replanResult.moves.map((m) => [m.id, m.to]));
    const moved = replanResult.moves.filter((m) => m.from !== m.to).length;
    const days = replanResult.days;
    $('#rp-summary').textContent = `終わっていない予定 ${plans.length}件を、${shortDate(days[0])}〜${shortDate(days[days.length - 1])} の ${days.length}日に並べ直します（${moved}件を移動）`;
    $('#rp-preview').innerHTML = previewHTML(plans.map((p) => ({ ...p, date: to.get(p.id), moved: to.get(p.id) !== p.date })));
    ok.disabled = moved === 0;
  }

  function openReplan() {
    const t = SH.getTest(SH.currentTestId && SH.currentTestId());
    if (!t) return;
    if (t.date <= dateKey()) { toast('テストの前日までに勉強できる日がありません'); return; }
    replanTest = t.id;
    $('#rp-title').textContent = `「${t.name}」の計画を組み直す`;
    restChips($('#rp-rest'));
    renderReplan();
    const dialog = $('#replan-dialog');
    dialog.returnValue = '';
    dialog.showModal();
  }

  function applyReplan() {
    if (!replanResult || !replanResult.ok) return;
    const moves = replanResult.moves.filter((m) => m.from !== m.to);
    if (!moves.length) return;
    saveRest(pickedRest($('#rp-rest')));
    const apply = (key) => Store.update((d) => {
      const map = new Map(moves.map((m) => [m.id, m[key]]));
      d.plans.forEach((p) => { if (map.has(p.id)) p.date = map.get(p.id); });
    });
    apply('to');
    toast(`${moves.length}件の予定を組み直しました`, {
      action: '元に戻す',
      onAction: () => { apply('from'); toast('元に戻しました'); },
    });
  }

  function initReplan() {
    const dialog = $('#replan-dialog');
    if (!dialog) return;
    document.addEventListener('click', (e) => { if (e.target.closest('#td-replan')) openReplan(); });
    $('#rp-rest').addEventListener('click', (e) => {
      const b = e.target.closest('[aria-pressed]');
      if (!b) return;
      b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
      renderReplan();
    });
    dialog.addEventListener('close', () => {
      if (dialog.returnValue === 'ok') applyReplan();
      replanTest = null;
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close('cancel'); });
  }

  document.addEventListener('DOMContentLoaded', init);
})();

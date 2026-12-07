/* =========================================================
   マナビヨリ — scores.js
   テストの点数記録
   - 実施日を過ぎたテストに、教科ごとの点数・満点・平均点（任意）を記録
   - 前回のテストからの伸び（＋○点）と、合計・得点率を表示
   - 「成績の推移」グラフ（教科ごとの得点率の折れ線。SVG・ライブラリ不使用）
   - 自動計画で、点数が低かった教科に多く時間を割り振るための値を提供
   データ：tests[].scores = [{ subjectId, score, max, avg }]（avg は null 可）
   ========================================================= */
(() => {
  'use strict';

  const SH = window.StudyHub;
  const { Store, dateKey, parseDateKey, escapeHTML, getSubject } = SH;
  const $ = (sel, root = document) => root.querySelector(sel);
  const MAX_POINTS = 8; // グラフに出すテストの数（新しい順）

  const subjectExists = (id) => Store.data.subjects.some((s) => s.id === id);
  const scoresOf = (t) => (Array.isArray(t.scores) ? t.scores.filter((s) => Number.isFinite(s.score)) : []);
  const pct = (s) => (s.max > 0 ? Math.round((s.score / s.max) * 100) : 0);
  const shortDate = (key) => { const d = parseDateKey(key); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const scoredTests = () => Store.data.tests
    .filter((t) => scoresOf(t).length)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt || 0) - (b.createdAt || 0));

  /** 指定したテストより前で、同じ教科の点数が記録されている直近のテスト */
  function previousScore(t, subjectId) {
    const list = scoredTests().filter((x) => x.id !== t.id && (x.date < t.date || (x.date === t.date && (x.createdAt || 0) < (t.createdAt || 0))));
    for (let i = list.length - 1; i >= 0; i--) {
      const s = scoresOf(list[i]).find((x) => x.subjectId === subjectId);
      if (s) return { test: list[i], score: s };
    }
    return null;
  }

  /** 教科ごとの直近の得点率（自動計画で使う） subjectId → { pct, testName } */
  function latestScores() {
    const map = new Map();
    for (const t of scoredTests()) for (const s of scoresOf(t)) map.set(s.subjectId, { pct: pct(s), testName: t.name });
    return map;
  }

  /* ---------------------------------------------------------
     テスト詳細：点数の入力
     --------------------------------------------------------- */
  function renderDetail(t) {
    const box = $('#td-scores');
    if (!box) return;
    const taken = t.date <= dateKey();
    box.hidden = !taken;
    if (!taken) return;

    const saved = new Map(scoresOf(t).map((s) => [s.subjectId, s]));
    const ids = [...new Set([...(t.subjectIds || []).filter(subjectExists), ...saved.keys()])];
    if (!ids.length) {
      $('#td-score-rows').innerHTML = '<p class="muted small-text">テストを編集して教科を選ぶと、点数を記録できます。</p>';
      $('#td-score-total').textContent = '';
      return;
    }
    // 入力中の欄にフォーカスがあるときは作り直さない（入力が消えないように）
    if (box.contains(document.activeElement) && box.dataset.test === t.id) { renderTotal(t); return; }
    box.dataset.test = t.id;

    $('#td-score-rows').innerHTML = ids.map((id) => {
      const sub = getSubject(id);
      const s = saved.get(id);
      const prev = s ? previousScore(t, id) : null;
      let diff = '';
      if (s && prev) {
        // 満点が同じなら点数の差、違うなら得点率の差で比べる
        const same = s.max === prev.score.max;
        const d = same ? Math.round((s.score - prev.score.score) * 10) / 10 : pct(s) - pct(prev.score);
        const cls = d > 0 ? 'up' : d < 0 ? 'down' : 'same';
        diff = `<span class="score-diff ${cls}" title="前回（${escapeHTML(prev.test.name)}）との差">${d > 0 ? '+' : ''}${d}${same ? '点' : '%'}</span>`;
      }
      const name = escapeHTML(sub.name);
      return `<div class="score-row" data-id="${escapeHTML(id)}">
        <span class="chip" data-color="${sub.color}">${name}</span>
        <span class="score-inputs">
          <input class="input" data-k="score" type="number" min="0" max="1000" step="1" inputmode="numeric" value="${s ? s.score : ''}" placeholder="点数" aria-label="${name}の点数">
          <span class="muted">/</span>
          <input class="input" data-k="max" type="number" min="1" max="1000" step="1" inputmode="numeric" value="${s ? s.max : 100}" aria-label="${name}の満点">
        </span>
        <input class="input score-avg" data-k="avg" type="number" min="0" max="1000" step="0.1" inputmode="decimal" value="${s && s.avg !== null && s.avg !== undefined ? s.avg : ''}" placeholder="平均" aria-label="${name}の平均点（任意）">
        ${diff}
      </div>`;
    }).join('');
    renderTotal(t);
  }

  function renderTotal(t) {
    const list = scoresOf(t);
    if (!list.length) { $('#td-score-total').textContent = '点数を入れると、合計と前回からの伸びが出ます'; return; }
    const score = list.reduce((a, s) => a + s.score, 0);
    const max = list.reduce((a, s) => a + s.max, 0);
    const avgs = list.filter((s) => Number.isFinite(s.avg));
    const over = avgs.filter((s) => s.score >= s.avg).length;
    $('#td-score-total').textContent = `合計 ${score} / ${max}点（${max ? Math.round((score / max) * 100) : 0}%）`
      + (avgs.length ? `・平均点以上 ${over}/${avgs.length}教科` : '');
  }

  /** 入力欄の値を読み取り、その教科の点数を保存する */
  function saveRow(row) {
    const t = SH.getTest(SH.currentTestId());
    if (!t) return;
    const v = (k) => row.querySelector(`[data-k="${k}"]`).value.trim();
    const id = row.dataset.id;
    const max = Math.round(Number(v('max')));
    const score = v('score') === '' ? null : Number(v('score'));
    const avg = v('avg') === '' ? null : Math.round(Number(v('avg')) * 10) / 10;
    const okMax = max >= 1 && max <= 1000;
    Store.update((d) => {
      const test = d.tests.find((x) => x.id === t.id);
      if (!test) return;
      const list = Array.isArray(test.scores) ? test.scores.filter((s) => s.subjectId !== id) : [];
      if (score !== null && okMax && Number.isFinite(score) && score >= 0 && score <= max) {
        list.push({ subjectId: id, score: Math.round(score * 10) / 10, max, avg: Number.isFinite(avg) && avg >= 0 && avg <= max ? avg : null });
      }
      test.scores = list;
    });
  }

  /* ---------------------------------------------------------
     成績の推移（テストごとの得点率の折れ線）
     --------------------------------------------------------- */
  function renderChart() {
    const card = $('#score-chart-card');
    if (!card) return;
    const tests = scoredTests().slice(-MAX_POINTS);
    card.hidden = !tests.length;
    if (!tests.length) return;

    const subIds = [...new Set(tests.flatMap((t) => scoresOf(t).map((s) => s.subjectId)))];
    // 表示幅に合わせて描く（縮小して文字が小さくならないように）
    const W = Math.max(280, Math.round($('#score-chart').clientWidth) || 320), H = 210, L = 32, R = 14, T = 12, B = 34;
    const x = (i) => (tests.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (tests.length - 1));
    const y = (p) => T + ((100 - p) * (H - T - B)) / 100;

    const grid = [0, 25, 50, 75, 100].map((p) => `
      <line x1="${L}" x2="${W - R}" y1="${y(p)}" y2="${y(p)}" class="sc-grid"/>
      <text x="${L - 6}" y="${y(p) + 4}" class="sc-axis" text-anchor="end">${p}</text>`).join('');
    const n = tests.length;
    const anchor = (i) => (n > 1 && i === 0 ? 'start' : n > 1 && i === n - 1 ? 'end' : 'middle'); // 端の文字が切れないように
    const labels = tests.map((t, i) => `
      <text x="${x(i)}" y="${H - 18}" class="sc-axis" text-anchor="${anchor(i)}">${shortDate(t.date)}</text>
      <text x="${x(i)}" y="${H - 4}" class="sc-axis sc-name" text-anchor="${anchor(i)}">${escapeHTML(t.name.slice(0, 8))}</text>`).join('');
    const lines = subIds.map((id) => {
      const sub = getSubject(id);
      const pts = tests.map((t, i) => {
        const s = scoresOf(t).find((v) => v.subjectId === id);
        return s ? { i, p: pct(s), t, s } : null;
      }).filter(Boolean);
      const path = pts.map((q, j) => `${j ? 'L' : 'M'}${x(q.i).toFixed(1)},${y(q.p).toFixed(1)}`).join(' ');
      return `<g data-color="${sub.color}">
        ${pts.length > 1 ? `<path d="${path}" class="sc-line"/>` : ''}
        ${pts.map((q) => `<circle cx="${x(q.i).toFixed(1)}" cy="${y(q.p).toFixed(1)}" r="4" class="sc-dot"><title>${escapeHTML(sub.name)}・${escapeHTML(q.t.name)}：${q.s.score}/${q.s.max}点（${q.p}%）</title></circle>`).join('')}
      </g>`;
    }).join('');

    $('#score-chart').innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="テストごとの教科別の得点率">${grid}${labels}${lines}</svg>`;
    $('#score-legend').innerHTML = subIds.map((id) => {
      const s = getSubject(id);
      return `<span class="chip" data-color="${s.color}">${escapeHTML(s.name)}</span>`;
    }).join('');
    // 表（色が見分けにくい場合や数値を確かめたいとき）
    $('#score-table').innerHTML = `<table class="data-table"><thead><tr><th>テスト</th>${subIds.map((id) => `<th>${escapeHTML(getSubject(id).name)}</th>`).join('')}</tr></thead><tbody>${
      tests.map((t) => `<tr><th>${escapeHTML(t.name)}<small>${shortDate(t.date)}</small></th>${subIds.map((id) => {
        const s = scoresOf(t).find((v) => v.subjectId === id);
        return `<td>${s ? `${s.score}/${s.max}` : '—'}</td>`;
      }).join('')}</tr>`).join('')}</tbody></table>`;
  }

  function init() {
    const rows = $('#td-score-rows');
    if (!rows) return;
    rows.addEventListener('change', (e) => { const row = e.target.closest('.score-row'); if (row) saveRow(row); });
    // 点数欄から離れたら、前回からの伸びを表示し直す
    $('#td-scores').addEventListener('focusout', (e) => {
      if ($('#td-scores').contains(e.relatedTarget)) return;
      setTimeout(() => { const t = SH.getTest(SH.currentTestId()); if (t) renderDetail(t); });
    });
    Store.subscribe(renderChart);
    renderChart();
    let lastW = 0;
    window.addEventListener('resize', () => {
      const w = $('#score-chart').clientWidth;
      if (w && Math.abs(w - lastW) > 20) { lastW = w; renderChart(); }
    });
    // テスト画面を開いたとき（非表示の間は幅が測れないため）
    document.addEventListener('studyhub:route', (e) => { if (e.detail.route === 'tests') renderChart(); });
  }

  SH.renderTestScores = renderDetail;
  SH.latestScores = latestScores;
  document.addEventListener('DOMContentLoaded', init);
})();

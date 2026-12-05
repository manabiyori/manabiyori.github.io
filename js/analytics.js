/* =========================================================
   StudyHub — analytics.js
   STEP 7: 学習分析
   - 週間／月間の集計（前の期間との比較つき）
   - 日別の勉強時間：教科別の積み上げ棒グラフ（SVG・ライブラリ不使用）
   - 教科別の勉強時間：横棒グラフ（直接ラベル）
   - アクセシビリティ：凡例・ホバー／タップのツールチップ・表で見る
   ========================================================= */
(() => {
  'use strict';

  const SH = window.StudyHub;
  const { Store, dateKey, parseDateKey, escapeHTML, formatMinutes, getSubject, SUBJECT_COLORS } = SH;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const WEEK = '日月火水木金土';
  const MAX_SERIES = 8;           // これを超える教科は「その他」にまとめる
  const OTHER = { id: '__other', name: 'その他', color: 'slate' };
  const NONE = { id: '', name: '未分類', color: 'slate' };

  const view = { range: 'week', anchor: dateKey() };

  /* ---------------------------------------------------------
     日付・書式
     --------------------------------------------------------- */
  const addDays = (key, n) => { const d = parseDateKey(key); d.setDate(d.getDate() + n); return dateKey(d); };
  const minText = (m) => { const f = formatMinutes(m); return `${f.value}${f.unit}`; };
  const md = (key) => { const d = parseDateKey(key); return `${d.getMonth() + 1}/${d.getDate()}`; };
  const mdw = (key) => { const d = parseDateKey(key); return `${d.getMonth() + 1}月${d.getDate()}日（${WEEK[d.getDay()]}）`; };

  function period(range, anchor) {
    const d = parseDateKey(anchor);
    if (range === 'week') {
      const start = addDays(anchor, -d.getDay());
      return { start, end: addDays(start, 6) };
    }
    return {
      start: dateKey(new Date(d.getFullYear(), d.getMonth(), 1)),
      end: dateKey(new Date(d.getFullYear(), d.getMonth() + 1, 0)),
    };
  }

  function daysOf({ start, end }) {
    const out = [];
    for (let k = start; k <= end; k = addDays(k, 1)) out.push(k);
    return out;
  }

  function shiftAnchor(n) {
    const d = parseDateKey(view.anchor);
    if (view.range === 'week') d.setDate(d.getDate() + 7 * n);
    else { d.setDate(1); d.setMonth(d.getMonth() + n); }
    view.anchor = dateKey(d);
  }

  /* ---------------------------------------------------------
     集計
     --------------------------------------------------------- */
  const subjectOf = (id) => (Store.data.subjects.some((s) => s.id === id) ? getSubject(id) : NONE);

  function aggregate({ start, end }) {
    const byDay = new Map();      // date -> Map(seriesId -> 分)
    const bySubject = new Map();  // seriesId -> 分
    let total = 0;
    for (const s of Store.data.sessions) {
      if (s.date < start || s.date > end) continue;
      const m = Number(s.minutes) || 0;
      if (m <= 0) continue;
      const id = subjectOf(s.subjectId).id;
      if (!byDay.has(s.date)) byDay.set(s.date, new Map());
      const day = byDay.get(s.date);
      day.set(id, (day.get(id) || 0) + m);
      bySubject.set(id, (bySubject.get(id) || 0) + m);
      total += m;
    }
    return { byDay, bySubject, total };
  }

  /**
   * 系列（教科）を決める：
   * 並び順は検証済みのカテゴリカル順（色のスロット順）→ 積み上げの隣接色が見分けやすい。
   * 8系列を超える場合は、少ない教科を「その他」にまとめる（色を自動生成しない）。
   */
  function buildSeries(bySubject) {
    let ids = [...bySubject.keys()];
    const fold = new Map(ids.map((id) => [id, id]));
    if (ids.length > MAX_SERIES) {
      const keep = new Set([...ids].filter((id) => id !== '')
        .sort((a, b) => bySubject.get(b) - bySubject.get(a)).slice(0, MAX_SERIES - 1));
      ids.forEach((id) => { if (!keep.has(id)) fold.set(id, OTHER.id); });
      ids = [...keep, OTHER.id];
    }
    const meta = (id) => (id === OTHER.id ? OTHER : id === '' ? NONE : getSubject(id));
    const slot = (id) => {
      if (id === '' || id === OTHER.id) return 99; // 未分類・その他は最後（一番上）
      const i = SUBJECT_COLORS.indexOf(meta(id).color);
      return i < 0 ? 98 : i;
    };
    const order = Store.data.subjects.map((s) => s.id);
    ids.sort((a, b) => slot(a) - slot(b) || order.indexOf(a) - order.indexOf(b));
    return { series: ids.map(meta), fold };
  }

  /** 折りたたみ後の日別データ */
  const foldDay = (dayMap, fold) => {
    const out = new Map();
    if (!dayMap) return out;
    dayMap.forEach((m, id) => { const k = fold.get(id) ?? OTHER.id; out.set(k, (out.get(k) || 0) + m); });
    return out;
  };

  /* ---------------------------------------------------------
     要約（KPI）
     --------------------------------------------------------- */
  function renderKpis(p, agg, days) {
    const today = dateKey();
    const prevAnchor = (() => {
      const d = parseDateKey(p.start);
      if (view.range === 'week') d.setDate(d.getDate() - 7); else d.setMonth(d.getMonth() - 1);
      return dateKey(d);
    })();
    const prev = aggregate(period(view.range, prevAnchor));
    const unit = view.range === 'week' ? '先週' : '先月';

    $('#kpi-total').textContent = minText(agg.total);
    if (prev.total > 0) {
      const diff = agg.total - prev.total;
      const pct = Math.round((diff / prev.total) * 100);
      const sign = diff > 0 ? '▲' : diff < 0 ? '▼' : '±';
      $('#kpi-delta').innerHTML = `<span class="delta ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${sign} ${minText(Math.abs(diff))}（${pct > 0 ? '+' : ''}${pct}%）</span> ${unit}比`;
    } else {
      $('#kpi-delta').textContent = `${unit}の記録はありません`;
    }

    // 平均は「今日までの日数」で割る（未来の日は含めない）
    const elapsed = days.filter((k) => k <= today).length;
    const studied = days.filter((k) => agg.byDay.has(k)).length;
    $('#kpi-avg').textContent = elapsed ? minText(Math.round(agg.total / elapsed)) : '—';
    const goal = Store.data.settings.dailyGoal;
    const achieved = days.filter((k) => {
      const m = agg.byDay.get(k);
      return m && [...m.values()].reduce((a, b) => a + b, 0) >= goal;
    }).length;
    $('#kpi-avg-sub').textContent = `目標 ${goal}分／日・達成 ${achieved}日`;

    $('#kpi-days').textContent = `${studied}日`;
    $('#kpi-days-sub').textContent = elapsed ? `${elapsed}日中（${Math.round((studied / elapsed) * 100)}%）` : 'まだ始まっていません';

    let best = null;
    agg.byDay.forEach((m, k) => {
      const t = [...m.values()].reduce((a, b) => a + b, 0);
      if (!best || t > best.t) best = { k, t };
    });
    $('#kpi-best').textContent = best ? minText(best.t) : '—';
    $('#kpi-best-sub').textContent = best ? mdw(best.k) : '記録はまだありません';
  }

  /* ---------------------------------------------------------
     日別：積み上げ棒グラフ
     --------------------------------------------------------- */
  function niceStep(max) {
    const steps = [15, 30, 60, 90, 120, 180, 240, 360, 480, 720];
    return steps.find((s) => max / s <= 4) || 720;
  }
  const tickLabel = (m) => (m < 60 ? `${m}分` : `${+(m / 60).toFixed(1)}h`);

  function el(name, attrs = {}, parent) {
    const node = document.createElementNS(SVG_NS, name);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    if (parent) parent.appendChild(node);
    return node;
  }

  /** 上側の角だけ丸めた長方形 */
  function topRoundedPath(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h));
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }

  let chartState = null; // ツールチップ用

  function renderDaily(p, agg, days, series, fold) {
    const wrap = $('#daily-chart-wrap');
    const svg = $('#daily-chart');
    const width = Math.max(280, Math.round(wrap.clientWidth));
    if (!wrap.clientWidth) return; // 非表示中は描画しない（表示時に再描画）
    const height = 240;
    const m = { top: 14, right: 12, bottom: 28, left: 42 };
    const pw = width - m.left - m.right;
    const ph = height - m.top - m.bottom;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    svg.replaceChildren();

    const today = dateKey();
    const goal = Store.data.settings.dailyGoal;
    const totals = days.map((k) => {
      const map = foldDay(agg.byDay.get(k), fold);
      return { k, map, total: [...map.values()].reduce((a, b) => a + b, 0) };
    });
    const dataMax = Math.max(0, ...totals.map((t) => t.total));
    const step = niceStep(Math.max(dataMax, goal, 30));
    const yMax = Math.ceil(Math.max(dataMax, goal, 30) / step) * step;
    const y = (v) => m.top + ph - (v / yMax) * ph;

    // グリッド（控えめ）と目盛り
    const grid = el('g', { class: 'grid' }, svg);
    for (let v = 0; v <= yMax; v += step) {
      el('line', { x1: m.left, x2: width - m.right, y1: y(v), y2: y(v), class: v === 0 ? 'baseline' : '' }, grid);
      const t = el('text', { x: m.left - 8, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, grid);
      t.textContent = tickLabel(v);
    }

    const band = pw / days.length;
    const barW = Math.max(3, Math.min(band * (days.length > 10 ? 0.66 : 0.5), 34));
    const GAP = 2;
    const bars = el('g', { class: 'bars' }, svg);
    const hover = el('rect', { class: 'col-hover', y: m.top, height: ph, width: band, x: -999, rx: 6 }, svg);
    svg.insertBefore(hover, bars);

    totals.forEach((t, i) => {
      const cx = m.left + band * i + band / 2;
      const x = cx - barW / 2;
      let cursor = 0;
      const present = series.filter((s) => (t.map.get(s.id) || 0) > 0);
      present.forEach((s, j) => {
        const v = t.map.get(s.id);
        const y0 = y(cursor + v);
        const isTop = j === present.length - 1;
        // セグメント間に2pxの隙間（背景色）を空ける
        const hgt = Math.max(1, y(cursor) - y0 - (j > 0 ? GAP : 0));
        const yTop = y0;
        if (isTop) el('path', { d: topRoundedPath(x, yTop, barW, hgt, 4), class: 'seg', 'data-color': s.color }, bars);
        else el('rect', { x, y: yTop, width: barW, height: hgt, class: 'seg', 'data-color': s.color }, bars);
        cursor += v;
      });

      // X軸ラベル（月間は間引いて重なりを防ぐ）
      const d = parseDateKey(t.k);
      const dayNum = d.getDate();
      const lastDay = i === days.length - 1;
      const show = view.range === 'week' || dayNum === 1 || dayNum % 5 === 0 || (lastDay && dayNum % 5 > 2);
      if (show) {
        const label = el('text', {
          x: cx, y: height - 8, 'text-anchor': 'middle',
          class: `tick x${t.k === today ? ' today' : ''}${t.k > today ? ' future' : ''}`,
        }, svg);
        label.textContent = view.range === 'week' ? `${WEEK[d.getDay()]} ${dayNum}` : `${dayNum}`;
      }
    });

    // 目標ライン（同じ軸・同じ単位なので二重軸にはならない）
    if (goal > 0) {
      const gy = y(goal);
      el('line', { x1: m.left, x2: width - m.right, y1: gy, y2: gy, class: 'goal-line' }, svg);
      const gl = el('text', { x: width - m.right, y: gy - 5, 'text-anchor': 'end', class: 'goal-label' }, svg);
      gl.textContent = `目標 ${goal}分`;
    }

    // ヒット領域（棒より広い：列全体）
    const hits = el('g', { class: 'hits' }, svg);
    totals.forEach((t, i) => {
      el('rect', { x: m.left + band * i, y: m.top, width: band, height: ph, fill: 'transparent', 'data-i': i }, hits);
    });

    chartState = { totals, series, band, m, width };

    // 読み上げ用の説明
    const best = totals.reduce((a, b) => (b.total > a.total ? b : a), totals[0]);
    $('#daily-chart-desc').textContent = agg.total
      ? `${md(p.start)}から${md(p.end)}の日別勉強時間。合計${minText(agg.total)}。最も多い日は${mdw(best.k)}の${minText(best.total)}。`
      : `${md(p.start)}から${md(p.end)}の勉強記録はありません。`;
  }

  function showTip(i) {
    if (!chartState) return;
    const { totals, series, band, m } = chartState;
    const t = totals[i];
    if (!t) return;
    const tip = $('#daily-tip');
    const rows = [...series].reverse() // 積み上げの上から順に
      .filter((s) => (t.map.get(s.id) || 0) > 0)
      .map((s) => `<li><span class="swatch" data-color="${s.color}"></span><span class="tip-name">${escapeHTML(s.name)}</span><span class="tip-val">${minText(t.map.get(s.id))}</span></li>`)
      .join('');
    tip.innerHTML = `<strong>${mdw(t.k)}</strong><span class="tip-total">${t.total ? `合計 ${minText(t.total)}` : t.k > dateKey() ? 'これからの日' : '記録なし'}</span>${rows ? `<ul>${rows}</ul>` : ''}`;
    tip.hidden = false;

    const hover = $('#daily-chart .col-hover');
    hover.setAttribute('x', m.left + band * i);

    // 位置：列の横（右に入らなければ左）。凡例や上のカードに重ならないようグラフ内に置く
    const wrap = $('#daily-chart-wrap');
    const wrapRect = wrap.getBoundingClientRect();
    const svgRect = $('#daily-chart').getBoundingClientRect();
    const scale = svgRect.width / chartState.width;
    const offset = svgRect.left - wrapRect.left;
    const colLeft = (m.left + band * i) * scale + offset;
    const colRight = (m.left + band * (i + 1)) * scale + offset;
    const tw = tip.offsetWidth;
    let left = colRight + 6;
    if (left + tw > wrapRect.width) left = colLeft - tw - 6;
    if (left < 0) left = Math.max(0, Math.min(wrapRect.width - tw, (colLeft + colRight) / 2 - tw / 2));
    tip.style.left = `${left}px`;
    tip.style.top = `${m.top * scale}px`;
  }

  function hideTip() {
    $('#daily-tip').hidden = true;
    const hover = $('#daily-chart .col-hover');
    if (hover) hover.setAttribute('x', -999);
  }

  /* ---------------------------------------------------------
     凡例・教科別の横棒・表
     --------------------------------------------------------- */
  function renderLegend(series) {
    // 1系列なら凡例は不要（タイトルで分かる）
    $('#an-legend').innerHTML = series.length >= 2
      ? series.map((s) => `<span class="legend-item"><span class="swatch" data-color="${s.color}"></span>${escapeHTML(s.name)}</span>`).join('')
      : '';
    $('#an-legend').hidden = series.length < 2;
  }

  function renderSubjectBars(agg, series, fold) {
    const totals = new Map();
    agg.bySubject.forEach((m, id) => { const k = fold.get(id) ?? OTHER.id; totals.set(k, (totals.get(k) || 0) + m); });
    const list = series.map((s) => ({ s, m: totals.get(s.id) || 0 })).sort((a, b) => b.m - a.m);
    const max = Math.max(1, ...list.map((x) => x.m));
    $('#an-subject-total').textContent = agg.total ? `合計 ${minText(agg.total)}` : '';
    $('#subject-bars').innerHTML = list.length
      ? list.map(({ s, m }) => {
        const pct = Math.round((m / agg.total) * 100);
        return `<li class="hbar" title="${escapeHTML(s.name)} ${minText(m)}（${pct}%）">
          <span class="hbar-name"><span class="swatch" data-color="${s.color}"></span>${escapeHTML(s.name)}</span>
          <span class="hbar-track"><span class="hbar-fill" data-color="${s.color}" style="width:${(m / max) * 100}%"></span></span>
          <span class="hbar-val">${minText(m)}<small>${pct}%</small></span>
        </li>`;
      }).join('')
      : '<li class="list-empty">この期間の記録はありません。<br><a class="link" href="#timer">タイマーで勉強をはじめる</a></li>';
  }

  function renderTable(days, agg, series, fold) {
    const head = `<thead><tr><th scope="col">日付</th>${series.map((s) => `<th scope="col">${escapeHTML(s.name)}</th>`).join('')}<th scope="col">合計</th></tr></thead>`;
    const colTotals = new Map();
    const rows = days.map((k) => {
      const map = foldDay(agg.byDay.get(k), fold);
      const total = [...map.values()].reduce((a, b) => a + b, 0);
      series.forEach((s) => colTotals.set(s.id, (colTotals.get(s.id) || 0) + (map.get(s.id) || 0)));
      return `<tr${total ? '' : ' class="zero"'}><th scope="row">${mdw(k)}</th>${series.map((s) => `<td>${map.get(s.id) ? minText(map.get(s.id)) : '—'}</td>`).join('')}<td><strong>${total ? minText(total) : '—'}</strong></td></tr>`;
    }).join('');
    const foot = `<tfoot><tr><th scope="row">合計</th>${series.map((s) => `<td>${minText(colTotals.get(s.id) || 0)}</td>`).join('')}<td><strong>${minText(agg.total)}</strong></td></tr></tfoot>`;
    $('#an-table').innerHTML = `<caption class="sr-only">日別・教科別の勉強時間</caption>${head}<tbody>${rows}</tbody>${foot}`;
  }

  /* ---------------------------------------------------------
     全体
     --------------------------------------------------------- */
  function render() {
    const p = period(view.range, view.anchor);
    const days = daysOf(p);
    const agg = aggregate(p);
    const { series, fold } = buildSeries(agg.bySubject);
    const today = dateKey();

    $$('[data-range]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.range === view.range)));
    const s = parseDateKey(p.start);
    $('#an-label').textContent = view.range === 'week'
      ? `${s.getFullYear()}年 ${md(p.start)}〜${md(p.end)}`
      : `${s.getFullYear()}年${s.getMonth() + 1}月`;
    $('#an-next').disabled = p.end >= today;

    renderKpis(p, agg, days);
    renderLegend(series);
    renderDaily(p, agg, days, series, fold);
    renderSubjectBars(agg, series, fold);
    renderTable(days, agg, series, fold);
    hideTip();
  }

  const isVisible = () => SH.currentRoute() === 'analytics';

  function bind() {
    $$('[data-range]').forEach((b) => b.addEventListener('click', () => {
      view.range = b.dataset.range;
      view.anchor = dateKey();
      render();
    }));
    $('#an-prev').addEventListener('click', () => { shiftAnchor(-1); render(); });
    $('#an-next').addEventListener('click', () => { shiftAnchor(1); render(); });

    // ツールチップ（マウス・タッチ・ペン共通）
    const svg = $('#daily-chart');
    svg.addEventListener('pointermove', (e) => {
      const r = e.target.closest('[data-i]');
      if (r) showTip(Number(r.dataset.i)); else hideTip();
    });
    svg.addEventListener('pointerdown', (e) => {
      const r = e.target.closest('[data-i]');
      if (r) showTip(Number(r.dataset.i));
    });
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hideTip(); });
    document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#daily-chart-wrap')) hideTip(); });

    document.addEventListener('studyhub:route', (e) => { if (e.detail.route === 'analytics') render(); });
    Store.subscribe(() => { if (isVisible()) render(); });

    // 幅が変わったら描き直す
    let w = 0;
    new ResizeObserver(([entry]) => {
      const nw = Math.round(entry.contentRect.width);
      if (nw && nw !== w) { w = nw; if (isVisible()) render(); }
    }).observe($('#daily-chart-wrap'));
  }

  function init() {
    bind();
    if (isVisible()) render();
  }

  document.addEventListener('DOMContentLoaded', init);
})();

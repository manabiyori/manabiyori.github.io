/* =========================================================
   マナビヨリ — cards.js
   暗記カード
   - 単語帳（デッキ）ごとにカード（表・裏）を登録。1枚ずつ／まとめて貼り付けで追加
   - 間隔をあけた復習：「覚えた」で次に出すまでの間を 1→2→4→7→15→30→60日 と広げ、
     「まだ」はその日のうちにもう一度出す
   - 今日の復習（期限が来たカード）をめくって学習。裏から出す（逆向き）にも対応
   データ：decks [{ id, name, subjectId, createdAt }]
          cards [{ id, deckId, front, back, level(0〜7), due(YYYY-MM-DD), createdAt, reviewedAt }]
   ========================================================= */
(() => {
  'use strict';

  const INTERVALS = [0, 1, 2, 4, 7, 15, 30, 60]; // level → 次に出すまでの日数
  const MASTERED = 4;                            // この段階以上（次は7日後以降）を「覚えた」とする
  const MAX_DECKS = 200;
  const MAX_CARDS = 20000;
  const MAX_TEXT = 200;
  const MAX_BULK = 500;
  const RETRY_GAP = 3;                           // 「まだ」のカードは3枚後にもう一度

  const addDays = (k, n) => {
    const [y, m, d] = k.split('-').map(Number);
    const t = new Date(y, m - 1, d + n);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  };
  const clean = (t, max = MAX_TEXT) => String(t || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

  /** 答えたあとのカードの状態（純粋な関数）。「まだ」は最初の段階に戻し、その日はその場でくり返すので次は明日 */
  function grade(card, ok, today) {
    const level = ok ? Math.min((card.level || 0) + 1, INTERVALS.length - 1) : 0;
    return { level, due: addDays(today, ok ? INTERVALS[level] : 1) };
  }

  /** まとめて追加：1行に1枚。表と裏はタブ・「：」・カンマのどれかで区切る */
  function parseBulk(text) {
    const cards = [];
    let bad = 0;
    const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
    for (const line of lines.slice(0, MAX_BULK)) {
      const sep = ['\t', '：', ',', '，', '、'].find((s) => line.includes(s));
      if (!sep) { bad++; continue; }
      const i = line.indexOf(sep);
      const front = clean(line.slice(0, i));
      const back = clean(line.slice(i + sep.length));
      if (front && back) cards.push({ front, back }); else bad++;
    }
    return { cards, bad, over: Math.max(0, lines.length - MAX_BULK) };
  }

  if (typeof module !== 'undefined' && module.exports) { module.exports = { grade, parseBulk, INTERVALS }; return; }

  /* =========================================================
     画面
     ========================================================= */
  const SH = window.StudyHub;
  const { Store, dateKey, uid, escapeHTML, toast, getSubject } = SH;
  const $ = (sel, root = document) => root.querySelector(sel);

  let selectedId = null;
  let editingCard = null;
  let session = null; // { deckIds, queue, current, flipped, reverse, practice, seen:Set, ok, ng, total }

  const today = () => dateKey();
  const subjectExists = (id) => Store.data.subjects.some((s) => s.id === id);
  const getDeck = (id) => Store.data.decks.find((d) => d.id === id);
  const deckCards = (id) => Store.data.cards.filter((c) => c.deckId === id);
  const isDue = (c) => !c.due || c.due <= today();
  const dueCount = (ids) => Store.data.cards.filter((c) => (!ids || ids.includes(c.deckId)) && isDue(c)).length;

  function subjectOptions(sel, value) {
    sel.innerHTML = '<option value="">教科なし</option>'
      + Store.data.subjects.map((s) => `<option value="${escapeHTML(s.id)}">${escapeHTML(s.name)}</option>`).join('');
    sel.value = value && subjectExists(value) ? value : '';
  }

  /* ---------------------------------------------------------
     一覧と詳細
     --------------------------------------------------------- */
  function renderList() {
    const decks = [...Store.data.decks].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    const total = dueCount();
    $('#cards-due-all').textContent = total ? `今日の復習 ${total}枚` : '今日の復習はありません';
    $('#cards-study-all').disabled = !total;
    $('#cards-summary').hidden = !decks.length;

    $('#deck-list').innerHTML = decks.length ? decks.map((d) => {
      const cs = deckCards(d.id);
      const due = cs.filter(isDue).length;
      const mastered = cs.filter((c) => (c.level || 0) >= MASTERED).length;
      const s = d.subjectId && subjectExists(d.subjectId) ? getSubject(d.subjectId) : null;
      const pct = cs.length ? Math.round((mastered / cs.length) * 100) : 0;
      return `<button type="button" class="card deck-card${d.id === selectedId ? ' is-selected' : ''}" data-id="${escapeHTML(d.id)}">
        <span class="deck-due${due ? '' : ' is-zero'}"><strong>${due}</strong><small>今日</small></span>
        <span class="deck-body">
          <span class="deck-name">${escapeHTML(d.name)}</span>
          <span class="deck-meta">${s ? `<span class="chip" data-color="${s.color}">${escapeHTML(s.name)}</span>` : ''}<span>${cs.length}枚・覚えた ${mastered}枚</span></span>
          <span class="bar deck-bar"><span style="width:${pct}%"></span></span>
        </span>
        <svg class="icon arrow"><use href="#i-arrow"/></svg>
      </button>`;
    }).join('') : `<div class="card empty small"><p><strong>単語帳を作りましょう</strong></p><p class="muted small-text">英単語・用語・年号など、覚えたいことをカードにして、くり返し復習できます。</p></div>`;
  }

  function renderDetail() {
    const d = selectedId && getDeck(selectedId);
    const panel = $('#deck-detail');
    if (!d) { panel.hidden = true; return; }
    panel.hidden = false;
    const cs = deckCards(d.id).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const due = cs.filter(isDue).length;
    const mastered = cs.filter((c) => (c.level || 0) >= MASTERED).length;
    const s = d.subjectId && subjectExists(d.subjectId) ? getSubject(d.subjectId) : null;
    $('#dd-name').textContent = d.name;
    $('#dd-meta').innerHTML = `${s ? `<span class="chip" data-color="${s.color}">${escapeHTML(s.name)}</span>` : ''}<span>${cs.length}枚・覚えた ${mastered}枚・今日の復習 ${due}枚</span>`;
    $('#dd-study').textContent = due ? `学習する（${due}枚）` : '今日の復習は終わり';
    $('#dd-study').disabled = !due;
    $('#dd-practice').hidden = !cs.length;

    $('#dd-cards').innerHTML = cs.length ? cs.map((c) => {
      const lv = c.level || 0;
      const next = isDue(c) ? '今日' : `${Number(c.due.slice(5, 7))}/${Number(c.due.slice(8))}`;
      return `<li class="list-item flash-item" data-id="${escapeHTML(c.id)}">
        <div class="grow flash-body">
          <span class="flash-front">${escapeHTML(c.front)}</span>
          <span class="flash-back">${escapeHTML(c.back)}</span>
        </div>
        <span class="flash-level" title="覚えた段階 ${lv}/${INTERVALS.length - 1}・次は${next}">${'<i class="on"></i>'.repeat(lv)}${'<i></i>'.repeat(INTERVALS.length - 1 - lv)}<small>${next}</small></span>
        <button class="icon-btn sm" type="button" data-action="edit" aria-label="「${escapeHTML(c.front)}」を編集"><svg class="icon"><use href="#i-edit"/></svg></button>
        <button class="icon-btn sm danger" type="button" data-action="delete" aria-label="「${escapeHTML(c.front)}」を削除"><svg class="icon"><use href="#i-trash"/></svg></button>
      </li>`;
    }).join('') : '<p class="list-empty">カードを追加しましょう。<br>表に問題（例：apple）、裏に答え（例：りんご）を書きます。</p>';
  }

  function render() {
    if (selectedId && !getDeck(selectedId)) selectedId = null;
    renderList();
    renderDetail();
    renderBadges();
  }

  /** メニューとダッシュボードに、今日の復習の枚数を出す */
  function renderBadges() {
    const n = dueCount();
    document.querySelectorAll('[data-cards-badge]').forEach((el) => { el.textContent = n > 99 ? '99+' : String(n); el.hidden = !n; });
    const q = $('#quick-cards-desc');
    if (q) q.textContent = n ? `今日の復習 ${n}枚` : '覚えたいことをカードで復習';
  }

  /* ---------------------------------------------------------
     単語帳・カードの操作
     --------------------------------------------------------- */
  function addDeck() {
    const name = clean($('#deck-name').value, 40);
    if (!name) { toast('単語帳の名前を入力してください'); return; }
    if (Store.data.decks.length >= MAX_DECKS) { toast('単語帳が多すぎます'); return; }
    const id = uid();
    Store.update((d) => { d.decks.push({ id, name, subjectId: $('#deck-subject').value, createdAt: Date.now() }); });
    selectedId = id;
    $('#deck-form').reset();
    $('#deck-add').open = false;
    render();
    toast(`「${name}」を作りました。カードを追加しましょう`);
    if (window.matchMedia('(max-width: 1000px)').matches) $('#deck-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#card-front').focus({ preventScroll: true });
  }

  function addCards(list) {
    const d = getDeck(selectedId);
    if (!d || !list.length) return 0;
    const room = MAX_CARDS - Store.data.cards.length;
    if (room <= 0) { toast('カードが多すぎます。使わない単語帳を削除してください'); return 0; }
    const now = Date.now();
    const items = list.slice(0, room).map((c, i) => ({
      id: uid(), deckId: d.id, front: c.front, back: c.back, level: 0, due: today(), createdAt: now + i, reviewedAt: null,
    }));
    Store.update((data) => { data.cards.push(...items); });
    return items.length;
  }

  function addOne() {
    const front = clean($('#card-front').value);
    const back = clean($('#card-back').value);
    if (!front || !back) { toast('表と裏の両方を入力してください'); return; }
    if (addCards([{ front, back }])) {
      $('#card-front').value = '';
      $('#card-back').value = '';
      $('#card-front').focus();
    }
  }

  function addBulk() {
    const { cards, bad, over } = parseBulk($('#card-bulk').value);
    if (!cards.length) { toast('「表,裏」の形で1行に1枚ずつ入力してください'); return; }
    const n = addCards(cards);
    if (!n) return;
    $('#card-bulk').value = '';
    $('#card-bulk-wrap').open = false;
    toast(`${n}枚を追加しました${bad ? `（区切りがない ${bad}行は追加していません）` : ''}${over ? `（${MAX_BULK}行をこえた分は追加していません）` : ''}`);
  }

  function deleteDeck() {
    const d = getDeck(selectedId);
    if (!d) return;
    const cs = deckCards(d.id);
    if (!confirm(`「${d.name}」を削除しますか？\nカード ${cs.length}枚も削除されます。`)) return;
    Store.update((data) => {
      data.decks = data.decks.filter((x) => x.id !== d.id);
      data.cards = data.cards.filter((c) => c.deckId !== d.id);
    });
    toast(`「${d.name}」を削除しました`, {
      action: '元に戻す',
      onAction: () => {
        Store.update((data) => {
          if (!data.decks.some((x) => x.id === d.id)) data.decks.push(d);
          const ids = new Set(data.cards.map((c) => c.id));
          data.cards.push(...cs.filter((c) => !ids.has(c.id)));
        });
        selectedId = d.id;
        render();
        toast('元に戻しました');
      },
    });
  }

  /* ---------------------------------------------------------
     編集ダイアログ（単語帳・カード）
     --------------------------------------------------------- */
  function openDeckEdit() {
    const d = getDeck(selectedId);
    if (!d) return;
    $('#dedit-name').value = d.name;
    subjectOptions($('#dedit-subject'), d.subjectId);
    const dlg = $('#deck-dialog');
    dlg.returnValue = '';
    dlg.showModal();
  }

  function openCardEdit(id) {
    const c = Store.data.cards.find((x) => x.id === id);
    if (!c) return;
    editingCard = id;
    $('#cedit-front').value = c.front;
    $('#cedit-back').value = c.back;
    const dlg = $('#card-dialog');
    dlg.returnValue = '';
    dlg.showModal();
  }

  /* ---------------------------------------------------------
     学習（カードをめくる）
     --------------------------------------------------------- */
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function startStudy(deckIds, { practice = false } = {}) {
    const pool = Store.data.cards.filter((c) => deckIds.includes(c.deckId) && (practice || isDue(c)));
    if (!pool.length) { toast(practice ? 'カードがありません' : '今日の復習はありません'); return; }
    session = {
      deckIds, practice, reverse: $('#study-reverse').checked,
      queue: shuffle(pool.map((c) => c.id)), current: null, flipped: false, seen: new Set(), ok: 0, ng: 0, total: pool.length,
    };
    const names = deckIds.length === 1 ? getDeck(deckIds[0]).name : 'すべての単語帳';
    $('#study-title').textContent = `${names}${practice ? '（練習）' : ''}`;
    $('#study-done').hidden = true;
    $('#study-run').hidden = false;
    const dlg = $('#study-dialog');
    if (!dlg.open) dlg.showModal();
    next();
  }

  function next() {
    const s = session;
    let card = null;
    while (s.queue.length && !card) {
      const id = s.queue.shift();
      card = Store.data.cards.find((c) => c.id === id) || null; // 学習中に削除されたカードは飛ばす
    }
    if (!card) { finish(); return; }
    s.current = card.id;
    s.flipped = false;
    const [q, a] = s.reverse ? [card.back, card.front] : [card.front, card.back];
    $('#study-q').textContent = q;
    $('#study-a').textContent = a;
    $('#study-a').hidden = true;
    $('#study-flip-hint').hidden = false;
    $('#study-reveal').hidden = false;
    $('#study-answer').hidden = true;
    const done = s.seen.size;
    $('#study-progress').textContent = `${Math.min(done + 1, s.total)} / ${s.total}`;
    $('#study-bar').style.width = `${Math.round((done / s.total) * 100)}%`;
    $('#study-reveal').focus({ preventScroll: true });
  }

  function flip() {
    if (!session || session.flipped || !session.current) return;
    session.flipped = true;
    $('#study-a').hidden = false;
    $('#study-flip-hint').hidden = true;
    $('#study-reveal').hidden = true;
    $('#study-answer').hidden = false;
    $('#study-ok').focus({ preventScroll: true });
  }

  function answer(ok) {
    const s = session;
    if (!s || !s.flipped || !s.current) return;
    const id = s.current;
    const first = !s.seen.has(id);
    if (first) { s.seen.add(id); if (ok) s.ok++; else s.ng++; }
    // 練習モードでは予定（次に出す日）を変えない。今日の復習では最初の答えだけで決める
    if (!s.practice && first) {
      Store.update((d) => {
        const c = d.cards.find((x) => x.id === id);
        if (!c) return;
        Object.assign(c, grade(c, ok, today()), { reviewedAt: Date.now() });
      });
    }
    if (!ok) s.queue.splice(Math.min(RETRY_GAP, s.queue.length), 0, id); // 「まだ」は少しあとにもう一度
    next();
  }

  function finish() {
    const s = session;
    $('#study-run').hidden = true;
    $('#study-done').hidden = false;
    $('#study-bar').style.width = '100%';
    $('#study-progress').textContent = `${s.total} / ${s.total}`;
    $('#study-result').textContent = `${s.total}枚のうち、1回で覚えていたのは ${s.ok}枚でした。`
      + (s.ng ? `「まだ」だった ${s.ng}枚は、明日また出します。` : 'すばらしい！');
    $('#study-done-next').textContent = s.practice ? '' : (() => {
      const left = dueCount(s.deckIds);
      return left ? `今日の復習があと ${left}枚あります。` : '今日の復習はすべて終わりました。';
    })();
    $('#study-again').hidden = !s.practice && !dueCount(s.deckIds);
  }

  function closeStudy() {
    session = null;
    const dlg = $('#study-dialog');
    if (dlg.open) dlg.close();
  }

  /* ---------------------------------------------------------
     イベント
     --------------------------------------------------------- */
  function bind() {
    subjectOptions($('#deck-subject'), '');
    $('#deck-form').addEventListener('submit', (e) => { e.preventDefault(); addDeck(); });
    $('#deck-list').addEventListener('click', (e) => {
      const card = e.target.closest('.deck-card');
      if (!card) return;
      selectedId = card.dataset.id;
      render();
      if (window.matchMedia('(max-width: 1000px)').matches) $('#deck-detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('#cards-study-all').addEventListener('click', () => startStudy(Store.data.decks.map((d) => d.id)));
    $('#dd-study').addEventListener('click', () => startStudy([selectedId]));
    $('#dd-practice').addEventListener('click', () => startStudy([selectedId], { practice: true }));
    $('#dd-edit').addEventListener('click', openDeckEdit);
    $('#dd-delete').addEventListener('click', deleteDeck);
    $('#card-form').addEventListener('submit', (e) => { e.preventDefault(); addOne(); });
    $('#card-bulk-add').addEventListener('click', addBulk);

    $('#dd-cards').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const id = btn.closest('[data-id]').dataset.id;
      if (btn.dataset.action === 'edit') { openCardEdit(id); return; }
      const c = Store.data.cards.find((x) => x.id === id);
      if (!c) return;
      Store.update((d) => { d.cards = d.cards.filter((x) => x.id !== id); });
      toast(`「${c.front.slice(0, 20)}」を削除しました`, {
        action: '元に戻す',
        onAction: () => Store.update((d) => { if (!d.cards.some((x) => x.id === c.id)) d.cards.push(c); }),
      });
    });

    // 編集ダイアログ
    const deckDlg = $('#deck-dialog');
    deckDlg.addEventListener('close', () => {
      if (deckDlg.returnValue !== 'ok') return;
      const name = clean($('#dedit-name').value, 40);
      if (!name) { toast('単語帳の名前を入力してください'); return; }
      Store.update((d) => { const x = d.decks.find((v) => v.id === selectedId); if (x) { x.name = name; x.subjectId = $('#dedit-subject').value; } });
    });
    const cardDlg = $('#card-dialog');
    cardDlg.addEventListener('close', () => {
      const id = editingCard;
      editingCard = null;
      if (cardDlg.returnValue !== 'ok' || !id) return;
      const front = clean($('#cedit-front').value);
      const back = clean($('#cedit-back').value);
      if (!front || !back) { toast('表と裏の両方を入力してください'); return; }
      Store.update((d) => { const c = d.cards.find((v) => v.id === id); if (c) { c.front = front; c.back = back; } });
    });
    [deckDlg, cardDlg].forEach((dlg) => dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close('cancel'); }));

    // 学習
    const study = $('#study-dialog');
    $('#study-card').addEventListener('click', flip);
    $('#study-reveal').addEventListener('click', flip);
    $('#study-ok').addEventListener('click', () => answer(true));
    $('#study-ng').addEventListener('click', () => answer(false));
    $('#study-close').addEventListener('click', closeStudy);
    $('#study-back').addEventListener('click', closeStudy);
    $('#study-again').addEventListener('click', () => { const s = session; startStudy(s.deckIds, { practice: s.practice }); });
    study.addEventListener('close', () => { session = null; render(); });
    study.addEventListener('keydown', (e) => {
      if (!session || $('#study-run').hidden) return;
      if (e.key === ' ' || e.key === 'Enter') { if (!session.flipped) { e.preventDefault(); flip(); } }
      else if (session.flipped && (e.key === 'ArrowRight' || e.key === '2')) { e.preventDefault(); answer(true); }
      else if (session.flipped && (e.key === 'ArrowLeft' || e.key === '1')) { e.preventDefault(); answer(false); }
    });

    Store.subscribe(() => {
      if (session) return; // 学習中は画面を作り直さない（終了時にまとめて更新）
      subjectOptions($('#deck-subject'), $('#deck-subject').value);
      render();
    });
    // 日付が変わったら今日の復習を数え直す
    let lastDay = today();
    setInterval(() => { if (today() !== lastDay) { lastDay = today(); render(); } }, 60 * 1000);
  }

  function init() {
    if (!$('#deck-list')) return;
    bind();
    render();
  }

  document.addEventListener('DOMContentLoaded', init);
})();

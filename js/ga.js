/* マナビヨリ — ga.js
   Google アナリティクス（アクセス数の計測）
   ・公開URL（manabiyori.github.io）で開いたときだけ読み込む（手元での確認は数えない）
   ・送るのは閲覧ページ・端末の種類などのアクセス状況だけ。学習データ（勉強時間・ToDoなど）は送らない */
(() => {
  'use strict';
  const ID = 'G-7BYLK8MVZM';
  if (location.hostname !== 'manabiyori.github.io') return;

  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', ID);

  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${ID}`;
  document.head.appendChild(s);
})();

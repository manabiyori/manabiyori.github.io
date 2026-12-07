# -*- coding: utf-8 -*-
"""勉強のコツ記事（articles/）を生成するスクリプト。

使い方：プロジェクトのフォルダで  python tools/build_articles.py
- 本文は tools/articles_content.py を編集する
- 生成されるもの：articles/*.html、articles/index.html、sitemap.xml
"""
import html
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from articles_content import ARTICLES  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://manabiyori.github.io/"
CSS_VER = "26"
PUBLISHED = "2026-12-05"
BY_SLUG = {a["slug"]: a for a in ARTICLES}
TAG_ORDER = ["集中", "計画", "勉強法", "習慣", "教科別", "テスト"]

THEME_SCRIPT = """  <script>
    (function () {
      try {
        var d = JSON.parse(localStorage.getItem('studyhub:v1') || '{}');
        var t = (d.settings && d.settings.theme) || 'system';
        if (t === 'system') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        document.documentElement.dataset.theme = t;
        var m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = t === 'dark' ? '#0b0f1a' : '#f4f6fb';
      } catch (e) {}
    })();
  </script>"""


def head(title, desc, url, og_type="article", extra=""):
    e = html.escape
    return f"""<!DOCTYPE html>
<html lang="ja" data-theme="light">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="description" content="{e(desc)}">
  <meta name="theme-color" content="#0b0f1a">
  <link rel="canonical" href="{url}">
  <meta property="og:type" content="{og_type}">
  <meta property="og:site_name" content="マナビヨリ">
  <meta property="og:locale" content="ja_JP">
  <meta property="og:title" content="{e(title)}">
  <meta property="og:description" content="{e(desc)}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{SITE}icons/og-image.png">
  <meta name="twitter:card" content="summary_large_image">
  <title>{e(title)} | マナビヨリ</title>
  <link rel="icon" href="../icons/icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="../icons/apple-touch-icon.png">
  <link rel="stylesheet" href="../css/style.css?v={CSS_VER}">
{THEME_SCRIPT}
{extra}  <script src="../js/ga.js?v=1" async></script>
</head>
<body class="doc-page">
  <header class="doc-header">
    <a class="brand" href="../" aria-label="マナビヨリトップへ">
      <span class="brand-mark" aria-hidden="true"></span>
      <span class="brand-name">マナビヨリ</span>
    </a>
    <nav class="doc-nav" aria-label="メニュー">
      <a href="./">勉強のコツ</a>
      <a class="btn btn-primary btn-sm" href="../#dashboard">アプリを開く</a>
    </nav>
  </header>
"""


FOOT = """  <footer class="footer doc-footer">
    <span>© マナビヨリ</span>
    <nav class="footer-links" aria-label="サイト情報">
      <a href="../">ホーム</a>
      <a href="./">勉強のコツ</a>
      <a href="../privacy.html">プライバシーポリシー</a>
      <a href="../terms.html">利用規約</a>
      <a href="../contact.html">お問い合わせ</a>
    </nav>
  </footer>
</body>
</html>
"""


def card(a):
    e = html.escape
    return (f'      <a class="article-card" href="{a["slug"]}.html">\n'
            f'        <span class="article-tag">{e(a["tag"])}</span>\n'
            f'        <strong>{e(a["short"])}</strong>\n'
            f'        <span class="article-card-desc">{e(a["desc"])}</span>\n'
            f'        <span class="article-card-meta">約{a["min"]}分で読めます</span>\n'
            f'      </a>\n')


def build_article(a):
    e = html.escape
    url = f'{SITE}articles/{a["slug"]}.html'
    ld = {
        "@context": "https://schema.org",
        "@graph": [
            {"@type": "Article", "headline": a["title"], "description": a["desc"],
             "datePublished": PUBLISHED, "dateModified": PUBLISHED, "inLanguage": "ja",
             "image": SITE + "icons/og-image.png", "mainEntityOfPage": url,
             "author": {"@type": "Organization", "name": "マナビヨリ編集部"},
             "publisher": {"@type": "Organization", "name": "マナビヨリ", "logo": {"@type": "ImageObject", "url": SITE + "icons/icon-512.png"}}},
            {"@type": "BreadcrumbList", "itemListElement": [
                {"@type": "ListItem", "position": 1, "name": "マナビヨリ", "item": SITE},
                {"@type": "ListItem", "position": 2, "name": "勉強のコツ", "item": SITE + "articles/"},
                {"@type": "ListItem", "position": 3, "name": a["short"], "item": url}]},
        ],
    }
    extra = f'  <script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>\n'
    h, d, link, btn = a["cta"]
    related = "".join(card(BY_SLUG[s]) for s in a["related"])
    y, m, dd = PUBLISHED.split("-")
    return head(a["title"], a["desc"], url, "article", extra) + f"""  <main class="doc article">
    <nav class="breadcrumb" aria-label="現在の位置"><a href="../">ホーム</a><span aria-hidden="true">›</span><a href="./">勉強のコツ</a><span aria-hidden="true">›</span><span>{e(a["short"])}</span></nav>
    <span class="article-tag">{e(a["tag"])}</span>
    <h1>{e(a["title"])}</h1>
    <p class="doc-meta">{int(y)}年{int(m)}月{int(dd)}日 ・ 約{a["min"]}分で読めます ・ マナビヨリ編集部</p>
{a["body"].strip()}

    <aside class="article-cta">
      <strong>{e(h)}</strong>
      <p>{e(d)}</p>
      <a class="btn btn-primary" href="{link}">{e(btn)}</a>
    </aside>

    <section class="related">
      <h2>あわせて読みたい</h2>
      <div class="article-grid">
{related}      </div>
    </section>
  </main>
""" + FOOT


def build_index():
    url = SITE + "articles/"
    title = "勉強のコツ｜集中・計画・暗記・習慣の方法をわかりやすく解説"
    desc = "ポモドーロ・テクニック、テスト勉強の計画、暗記のコツ、勉強習慣の続け方など、中高生にも役立つ勉強法をわかりやすくまとめました。"
    tags = [t for t in TAG_ORDER if any(a["tag"] == t for a in ARTICLES)]
    tags += sorted({a["tag"] for a in ARTICLES} - set(tags))
    chips = "".join(f'<a href="#tag-{i}">{html.escape(t)}</a>' for i, t in enumerate(tags))
    sections = ""
    for i, t in enumerate(tags):
        cards = "".join(card(a) for a in ARTICLES if a["tag"] == t)
        sections += (f'    <section class="article-section" id="tag-{i}">\n'
                     f'      <h2>{html.escape(t)}</h2>\n'
                     f'      <div class="article-grid">\n{cards}      </div>\n'
                     f'    </section>\n')
    return head(title, desc, url, "website") + f"""  <main class="doc article">
    <nav class="breadcrumb" aria-label="現在の位置"><a href="../">ホーム</a><span aria-hidden="true">›</span><span>勉強のコツ</span></nav>
    <h1>勉強のコツ</h1>
    <p class="doc-meta">集中・計画・勉強法・習慣づくりに役立つ方法を{len(ARTICLES)}本まとめました。読んだらすぐにマナビヨリで試せます。</p>
    <nav class="tag-chips" aria-label="カテゴリ">{chips}</nav>
{sections}  </main>
""" + FOOT


def build_sitemap():
    urls = [(SITE, "weekly", "1.0"), (SITE + "articles/", "weekly", "0.8")]
    urls += [(f'{SITE}articles/{a["slug"]}.html', "monthly", "0.7") for a in ARTICLES]
    urls += [(SITE + "privacy.html", "yearly", "0.3"), (SITE + "terms.html", "yearly", "0.3"), (SITE + "contact.html", "yearly", "0.4")]
    body = "\n".join(f"  <url><loc>{u}</loc><changefreq>{c}</changefreq><priority>{p}</priority></url>" for u, c, p in urls)
    return f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{body}\n</urlset>\n'


def update_tips():
    """js/app.js のダッシュボード「今日の勉強のコツ」の一覧を書き換える"""
    import re
    path = os.path.join(ROOT, "js", "app.js")
    src = open(path, encoding="utf-8").read()
    rows = ",\n".join("    " + json.dumps([a["slug"], a["short"], a["sub"]], ensure_ascii=False) for a in ARTICLES)
    new = f"  const TIPS = [\n{rows},\n  ];\n"
    src, n = re.subn(r"(// TIPS:BEGIN[^\n]*\n).*?(  // TIPS:END)", lambda m: m.group(1) + new + m.group(2), src, flags=re.S)
    assert n == 1, "app.js に TIPS:BEGIN/END が見つかりません"
    open(path, "w", encoding="utf-8", newline="\n").write(src)


def write(path, text):
    with open(os.path.join(ROOT, path), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


if __name__ == "__main__":
    assert len(BY_SLUG) == len(ARTICLES), "slug が重複しています"
    for a in ARTICLES:
        for key in ("slug", "sub", "title", "short", "desc", "tag", "min", "body", "cta", "related"):
            assert key in a, f'{a.get("slug")}: {key} がありません'
    for s in (s for a in ARTICLES for s in a["related"]):
        assert s in BY_SLUG, f"related に存在しない記事: {s}"
    os.makedirs(os.path.join(ROOT, "articles"), exist_ok=True)
    for a in ARTICLES:
        write(f'articles/{a["slug"]}.html', build_article(a))
    write("articles/index.html", build_index())
    write("sitemap.xml", build_sitemap())
    update_tips()
    print(f"生成しました：記事 {len(ARTICLES)} 本 + 一覧 + sitemap.xml")

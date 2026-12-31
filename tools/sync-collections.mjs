// node tools/sync-collections.mjs --write で特集を再生成。引数なしでは差分を検査する。
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { directory, sections, collections, screenshot, demos } from './collections.mjs';
import published from '../スクリプト/published-questions.js';

const root = new URL('../', import.meta.url);
const origin = 'https://omoi.viuk-light.org';
const read = path => readFileSync(new URL(path, root), 'utf8');
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const patches = published.changes(JSON.parse(read('データ/質問/workspace.json')));
const questions = new Map();
for (const level of [2, 3]) {
  const rows = JSON.parse(read(`データ/質問/level${level}.json`));
  for (const q of published.applyLevel(rows, level, patches).questions) questions.set(q.id, q);
}
// 本編のブラウザ用データは変更せずに読む。
const cards = runInNewContext(read('kids/cards.js') + '\nkidsDecks.flat()');
for (const card of cards) questions.set(card.number, card);

const existing = [
  { path: '/education/', title: '道徳の授業で使える問いと15分の話し合い例' },
  { path: '/topics/philosophy/', title: '哲学対話のお題20選' },
  { path: '/topics/social-issues/', title: '社会問題を話し合うディスカッションテーマ20選' },
];
const groupOf = page => sections.find(s => page.path.startsWith('/' + s.id + '/'));
const inGroup = group => [...collections, ...existing].filter(page => groupOf(page) === group);
const arrow = '<span aria-hidden="true">→</span>';
const number = i => String(i + 1).padStart(2, '0');

function head(page, items) {
  const url = origin + page.path;
  const title = escape(page.title) + '｜Omoi';
  const intro = escape(page.intro);
  const image = new URL(screenshot(page), origin).href;
  const alt = escape(page.caption);
  const crumbs = [{ path: '/', title: 'Omoi' }, directory];
  if (page !== directory) crumbs.push(page);
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', '@id': url + '#page', url, name: page.title, description: page.intro,
        inLanguage: 'ja', image, breadcrumb: { '@id': url + '#breadcrumb' }, mainEntity: { '@id': url + '#list' } },
      { '@type': 'BreadcrumbList', '@id': url + '#breadcrumb',
        itemListElement: crumbs.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title, item: origin + p.path })) },
      { '@type': 'ItemList', '@id': url + '#list', name: page.title, numberOfItems: items.length,
        itemListElement: items.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title, url: origin + p.path })) },
    ],
  };
  return `<!doctype html>
<!-- tools/collections.mjs を編集し、node tools/sync-collections.mjs --write で更新 -->
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <meta name="description" content="${intro}">
  <link rel="canonical" href="${url}">
  <link rel="icon" href="/画像/omoi-icon.svg" type="image/svg+xml">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Omoi">
  <meta property="og:locale" content="ja_JP">
  <meta property="og:url" content="${url}">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${intro}">
  <meta property="og:image" content="${image}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${alt}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${title}">
  <meta name="twitter:description" content="${intro}">
  <meta name="twitter:image" content="${image}">
  <meta name="twitter:image:alt" content="${alt}">
  <script type="application/ld+json">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>
  <link rel="stylesheet" href="/スタイル/collections.css">
</head>
<body>
<a class="skip" href="#main">本文へ移動</a>
<header>
  <a class="brand" href="/topics/"><img src="/画像/omoi-icon.svg" width="34" height="34" alt="">Omoi <span>特集一覧</span></a>
  <a href="/">Omoiを開く ${arrow}</a>
</header>
<main id="main">`;
}

const end = `</main>
<footer><a href="/topics/">特集一覧</a><a href="/画面/案内/guide.html">使い方</a><a href="/画面/案内/terms.html">利用規約</a><a href="https://viuk-light.org/">VIUK-Light</a></footer>
</body>
</html>
`;

function figure(page, lazy = false, src = '/' + screenshot(page), width = 1200, height = 630) {
  return `<figure>
  <a href="${src}" aria-label="${escape(page.caption)}を拡大"><img src="${src}" width="${width}" height="${height}" alt="${escape(page.caption)}"${lazy ? ' loading="lazy"' : ''}></a>
  <figcaption>${escape(page.caption)}</figcaption>
</figure>`;
}

function links(pages) {
  return '<ul class="links">\n' + pages.map(p =>
    `  <li><a href="${p.path}">${escape(p.title)} ${arrow}</a></li>`).join('\n') + '\n</ul>';
}

function closing(demo, src = demo.src) {
  const [width, height] = src.startsWith('/資料/') ? [1280, 800] : [1200, 760];
  return `<section class="closing">
    <div>
      <h2>このようなことが<span>Omoiでできます</span></h2>
      <p>${escape(demo.text)}</p>
      <a class="action primary" href="${demo.href}">${demo.label} ${arrow}</a>
    </div>
    ${figure(demo, true, src, width, height)}
  </section>`;
}

function index() {
  return `${head(directory, sections.flatMap(inGroup))}
<div class="intro">
  <h1>${directory.title}</h1>
  <p>${directory.intro}</p>
  <nav aria-label="場面から選ぶ">${sections.map(s => `<a href="#${s.id}">${s.label} <span aria-hidden="true">↓</span></a>`).join('')}</nav>
</div>
${sections.map((s, i) => {
    const pages = inGroup(s);
    return `<section id="${s.id}" class="group ${s.id}">
  <h2><span class="index">${number(i)}</span>${s.label}</h2>
  ${figure(i === 0 ? directory : pages[0], i > 0)}
  ${links(pages)}
</section>`;
  }).join('\n')}
${closing(demos.start)}
${end}`;
}

function action(page, group) {
  if (page.cards) {
    return group.id === 'kids'
      ? '<a class="action" href="/kids/">Omoi Kids で遊ぶ</a>'
      : '<a class="action" href="/school/kids/?teacher">授業のカードを選ぶ</a>';
  }
  if (group.id === 'education') {
    const ids = page.items.map(([id]) => id).join(',');
    return `<a class="action" href="/画面/対話/worksheet.html?heavy=1&amp;ids=${ids}">${page.items.length}問のワークシートを開く</a>`;
  }
  return '';
}

function article(page) {
  const group = groupOf(page);
  const demo = group.id === 'education'
    ? page.cards ? demos.elementary : demos.worksheet
    : demos[group.id];
  const entries = page.items.map(([id, label, note]) => {
    const q = questions.get(id);
    assert(q && Boolean(q.number) === Boolean(page.cards) && q.sensitivity !== 4, '掲載する問いを確認してください: ' + id);
    const url = page.cards ? '/school/kids/?cards=' + id : `/画面/対話/question.html?level=${q.level}&id=${id}`;
    return { id, label: label ?? q.topic, note, url, scene: q.scenario ?? q.scene, more: q.more,
      title: q.question, path: page.path + '#q-' + id };
  });
  assert.equal(new Set(entries.map(q => q.id)).size, entries.length);
  assert(page.title.startsWith(page.split) && page.title.endsWith(entries.length + '選'), page.title);
  return `${head(page, entries)}
<article class="${group.id}">
  <div class="hero">
    <div>
      <a class="category" href="/topics/#${group.id}">${group.label}</a>
      <h1><span>${page.split}</span><span>${page.title.slice(page.split.length)}</span></h1>
      <p>${page.intro}</p>
      <div class="actions"><a class="action primary" href="#questions">${entries.length}問を見る <span aria-hidden="true">↓</span></a>${action(page, group)}</div>
    </div>
    ${figure(page)}
  </div>
  <section class="method">
    <h2>${page.method}</h2>
    <dl>
${page.steps.map(([label, text]) => `      <div><dt>${label}</dt><dd>${text}</dd></div>`).join('\n')}
    </dl>
  </section>
  <div class="reading" id="questions">
    <nav aria-label="問いの目次">
      <h2>問いを選ぶ</h2>
      <ol>
${entries.map((q, i) => `        <li><a href="#q-${q.id}"><span>${number(i)}</span>${escape(q.label)}</a></li>`).join('\n')}
      </ol>
    </nav>
    <ol class="questions">
${entries.map((q, i) => `      <li id="q-${q.id}" data-id="${q.id}">
        <h2><span class="index">${number(i)}</span>${escape(q.label)}</h2>
        ${q.scene ? `<p class="scene">${escape(q.scene)}</p>` : ''}
        <p class="question">${escape(q.title)}</p>
        ${q.more ? `<p class="more">${escape(q.more)}</p>` : ''}
        <p class="note"><strong>${page.prompt}</strong>${escape(q.note)}</p>
        <a class="open" href="${escape(q.url)}">${page.cards ? '学校用の画面でこのカードを開く' : 'Omoiでこの問いを開く'} ${arrow}</a>
      </li>`).join('\n')}
    </ol>
  </div>
  <aside>
    <h2>ほかの特集</h2>
    ${links(inGroup(group).filter(p => p !== page))}
    <div class="actions"><a class="action" href="/topics/">特集一覧へ</a></div>
  </aside>
  ${closing(demo, demo.src ?? '/' + screenshot(page).replace('.png', '-sheet.png'))}
</article>
${end}`;
}

export function syncCollections(write = false) {
  for (const page of [directory, ...collections]) {
    const file = new URL(page.path.slice(1) + 'index.html', root);
    const html = page === directory ? index() : article(page).replace(/^ +\n/gm, '');
    if (write) {
      mkdirSync(new URL('.', file), { recursive: true });
      writeFileSync(file, html);
    } else {
      assert(readFileSync(file, 'utf8') === html, page.path + ' を node tools/sync-collections.mjs --write で更新してください');
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  syncCollections(process.argv.includes('--write'));
}

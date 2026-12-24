// 特集ページに載せる問いを、製品の質問データから静的なHTMLへ書き出す。
//   node tools/sync-reading.mjs          データとページの差を確認する
//   node tools/sync-reading.mjs --write  ページを更新する
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;').replaceAll('\n', '');
const openUrl = q => escape(`/画面/対話/question.html?level=${q.level}&id=${q.id}`);

// 場面と問いが一文に続く質問は、「」の外にある最後の句点で見た目だけを分ける。
function split(q) {
  const text = q.question.replaceAll('\n', '');
  if (q.scenario) return { scene: q.scenario, question: text };
  let depth = 0;
  let end = 0;
  text.split('').forEach((char, i) => {
    if (char === '「') depth++;
    else if (char === '」') depth--;
    else if (char === '。' && !depth && i < text.length - 1) end = i + 1;
  });
  return { scene: text.slice(0, end), question: text.slice(end) };
}

function background(q) {
  const parts = [`<div><h4>考えるヒント</h4>${q.hints.map(hint => `<p>${escape(hint)}</p>`).join('')}</div>`];
  if (q.detail) parts.push(`<div><h4>この問いの背景</h4>${q.detail.text.split(/\n+/).map(p => `<p>${escape(p)}</p>`).join('')}</div>`);
  if (q.terms) parts.push(`<div><h4>言葉の意味</h4><dl>${q.terms.map(({ term, definition }) => `<dt>${escape(term)}</dt><dd>${escape(definition)}</dd>`).join('')}</dl></div>`);
  return `<details><summary>考えるヒントと背景</summary><div>${parts.join('')}</div></details>`;
}

const pages = [
  {
    path: 'topics/philosophy/index.html', dataset: 'データ/質問/level2.json',
    item(q) {
      const { scene, question } = split(q);
      return `${scene ? `<span class="setting" data-scene>${escape(scene)}</span>` : ''}<h3>${escape(question)}</h3>`;
    },
  },
  {
    path: 'topics/social-issues/index.html', dataset: 'データ/質問/level3.json',
    item(q, number) {
      const { scene, question } = split(q);
      return `<a class="number" href="#q-${q.id}" aria-label="問い${number}へのリンク">${number}</a><div>
      <p class="scene"><b>場面</b><span data-scene>${escape(scene)}</span></p>
      <h3>${escape(question)}</h3>
      <div class="item-foot">${background(q)}<button type="button" class="text-button" data-js data-share>共有</button></div>
    </div>`;
    },
  },
];

const plain = html => html.replaceAll('&lt;', '<').replaceAll('&gt;', '>')
  .replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&');

// 一覧の構造化データは、書き出したあとの本文から作る。本文と別に質問を持たない。
function withItemList(html) {
  const url = html.match(/<link rel="canonical" href="([^"]+)"/)[1];
  const entries = [...html.matchAll(/^  <li id="(q-[^"]+)"[\s\S]*?<h3>([^<]+)<\/h3>/gm)];
  const slot = /(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/;
  const data = JSON.parse(html.match(slot)[2]);
  const page = data['@graph'].find(node => node['@type'] === 'WebPage');
  const list = {
    '@type': 'ItemList',
    '@id': `${url}#list`,
    name: data['@graph'].find(node => node['@type'] === 'BreadcrumbList').itemListElement.at(-1).name,
    numberOfItems: entries.length,
    itemListElement: entries.map(([, id, name], i) => ({ '@type': 'ListItem', position: i + 1, name: plain(name), url: `${url}#${id}` })),
  };
  page.mainEntity = { '@id': list['@id'] };
  data['@graph'] = [...data['@graph'].filter(node => node['@type'] !== 'ItemList'), list];
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  return html.replace(slot, (_, open, _old, close) => open + json + close);
}

for (const { path, dataset, item } of pages) {
  const source = JSON.parse(read(dataset));
  const questions = new Map((source.questions ?? source).map(q => [q.id, q]));
  const html = read(path);
  const seen = [];
  const find = id => {
    const q = questions.get(id);
    assert(q, '掲載する質問を確認してください: ' + id);
    return q;
  };
  const updated = withItemList(html.replace(/^  <li [^>]*data-id="([^"]+)"[^>]*>[\s\S]*?^  <\/li>$/gm, (_, id) => {
    assert(!seen.includes(id), '重複した質問: ' + id);
    seen.push(id);
    const q = find(id);
    return `  <li id="q-${id}" data-id="${id}" data-open="${openUrl(q)}">\n    ${item(q, seen.length)}\n  </li>`;
  }));
  assert.equal(seen.length, 20, path);

  if (process.argv.includes('--write')) writeFileSync(new URL(path, root), updated);
  else assert(updated === html, path + ' の質問を --write で更新してください');
  console.log(path, seen.length);
}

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
      return `<a href="#q-${q.id}">${scene ? `<span class="setting" data-scene>${escape(scene)}</span>` : ''}<h3>${escape(question)}</h3></a>`;
    },
  },
  {
    path: 'topics/social-issues/index.html', dataset: 'データ/質問/level3.json',
    item(q, number) {
      const { scene, question } = split(q);
      return `<a class="number" href="#q-${q.id}" aria-label="問い${number}へのリンク">${number}</a><div>
      <p class="scene"><b>場面</b><span data-scene>${escape(scene)}</span></p>
      <h3>${escape(question)}</h3>
      <div class="item-foot">${background(q)}<a class="text-button open" href="${openUrl(q)}">Omoiで開く</a><button type="button" class="text-button" data-js data-share>共有</button></div>
    </div>`;
    },
  },
];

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
  let updated = html.replace(/^  <li [^>]*data-id="([^"]+)"[^>]*>[\s\S]*?^  <\/li>$/gm, (_, id) => {
    assert(!seen.includes(id), '重複した質問: ' + id);
    seen.push(id);
    const q = find(id);
    return `  <li id="q-${id}" data-id="${id}" data-open="${openUrl(q)}">\n    ${item(q, seen.length)}\n  </li>`;
  });
  assert.equal(seen.length, 20, path);

  // 最初に見せる1問もHTMLに入れておき、読み込み直後から読めるようにする。
  const id = html.match(/data-stage="\w+" data-id="([^"]+)"/)?.[1];
  assert(seen.includes(id), `${path}: 最初の問いを一覧から選んでください`);
  const { scene, question } = split(find(id));
  const group = html.match(/<section id="group-\d+"[\s\S]*?<\/section>/g).find(section => section.includes(`data-id="${id}"`));
  const field = group.match(/<h2>([^<]+)<\/h2>/)[1];
  const deeper = group.match(/class="aside"[\s\S]*?<span>([^<]+)<\/span>/)?.[1] ?? '';
  for (const [name, text] of [['field', field], ['deeper-text', deeper], ['setting', scene], ['question', question], ['number', `${seen.indexOf(id) + 1} / 20`]]) {
    updated = updated.replace(new RegExp(`(data-part="${name}"[^>]*>)[^<]*`), (_, open) => open + escape(text));
  }
  updated = updated.replace(/(data-part="open" href=")[^"]*/, (_, open) => open + openUrl(find(id)));

  if (process.argv.includes('--write')) writeFileSync(new URL(path, root), updated);
  else assert(updated === html, path + ' の質問を --write で更新してください');
  console.log(path, seen.length);
}

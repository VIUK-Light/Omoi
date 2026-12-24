import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const pages = [
  ['topics/philosophy/index.html', 'データ/質問/level2.json'],
  ['topics/social-issues/index.html', 'データ/質問/level3.json']
];

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;');

for (const [path, dataset] of pages) {
  const source = JSON.parse(readFileSync(dataset, 'utf8'));
  const questions = new Map((source.questions ?? source).map(q => [q.id, q]));
  const html = readFileSync(path, 'utf8');
  const seen = new Set();
  const updated = html.replace(/<li data-id="([^"]+)">[\s\S]*?<\/li>/g, (_, id) => {
    assert(!seen.has(id), '重複した質問: ' + id);
    seen.add(id);
    const q = questions.get(id);
    assert(q, '掲載する質問を確認してください: ' + id);
    const scene = q.scenario ? '<span>' + escape(q.scenario) + '</span>' : '';
    const text = escape((q.question ?? q.text).replaceAll('\n', ''));
    return '<li data-id="' + id + '">' + scene + text + '</li>';
  });
  assert.equal(seen.size, 20, path);
  if (process.argv.includes('--write')) writeFileSync(path, updated);
  else assert(updated === html, path + ' の質問を --write で更新してください');
  console.log(path, seen.size);
}

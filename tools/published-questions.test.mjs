import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { validateLabelList } from './question-labels.mjs';

const require = createRequire(import.meta.url);
const { changes, applyLevel, applyIndex } = require('../スクリプト/published-questions.js');
const original = { id: 'one', level: 2, question: '元の文章', category: 'self_and_values',
    sensitivity: 1, labels: ['values'], topic: 'values' };
const edited = { ...original, question: '公開後の文章' };
const addition = { ...original, id: 'two', question: '新しい問い' };
const edit = { id: original.id, base: original, card: edited };
const add = { id: addition.id, base: null, index: 1024, addedDate: '2026-12-01', card: addition };
const index = { questions: [{ ...original, index: 5, reading: 'もとのぶんしょう' }] };

test('an edit preserves help, replaces stale readings and does not mutate sources', () => {
    const source = { ...original, hints: ['ヒント'] };
    const readings = { one: { question: [{ text: '元の文章' }], 'hints.0': [{ text: 'ヒント' }] } };
    const patches = changes({ version: 1, changes: [edit, add] });
    const result = applyLevel([source], 2, patches, readings);
    assert.deepEqual(result.questions, [{ ...edited, hints: source.hints }, addition]);
    assert.deepEqual(result.furigana.one, { 'hints.0': readings.one['hints.0'] });
    assert.equal(readings.one.question[0].text, source.question);
    assert.equal(source.question, original.question);
    assert.deepEqual(applyLevel([], 3, patches).questions, []);
    const published = applyIndex(index, patches, new Map([['one', source]]));
    assert.equal(published.questions[0].reading, '');
    assert.deepEqual(published.questions.map(q => [q.index, q.question]), [[5, edited.question], [1024, addition.question]]);
});

test('a later GitHub edit wins, hiding a question leaves every other share index intact', () => {
    const newer = { ...original, question: 'GitHubで修正' };
    const hide = { ...edit, card: null };
    assert.deepEqual(applyLevel([newer], 2, [edit]).questions, [newer]);
    assert.deepEqual(applyLevel([newer], 2, [hide]).questions, [newer]);
    assert.deepEqual(applyLevel([original], 2, [hide]).questions, []);
    assert.deepEqual(applyIndex(index, [edit], new Map([['one', newer]])), index);
    const kept = applyIndex(index, [hide, add], new Map([['one', original]]));
    assert.deepEqual(kept.questions.map(q => q.index), [1024]);
});

test('invalid overlays are discarded as a unit', () => {
    for (const rows of [[edit, edit], [{ ...edit, card: { ...edited, id: 'wrong' } }],
        [{ ...add, index: -1 }], [{ ...add, index: 2048 }], [{ ...edit, card: { ...edited, level: 4 } }],
        [add, { ...add, id: 'reuse', card: null }]]) {
        assert.throws(() => changes({ version: 1, changes: rows }));
    }
});

test('the checked-in publication keeps decks, share indices, labels and featured cards in sync', () => {
    const patches = changes(require('../データ/質問/workspace.json'));
    const originals = new Map();
    const published = new Map();
    const featured = require('../データ/ピックアップ/questions.json').levels;
    for (const level of [2, 3, 4]) {
        const rows = require('../データ/質問/level' + level + '.json');
        rows.forEach(q => originals.set(q.id, q));
        for (const q of applyLevel(rows, level, patches).questions) {
            assert.ok(!published.has(q.id), q.id);
            assert.deepEqual(validateLabelList(q.labels), [], q.id);
            published.set(q.id, q);
        }
        for (const id of featured[level]) assert.equal(published.get(id)?.level, level, id);
    }
    for (const file of ['questions-index', 'question-filter-index']) {
        const doc = require('../データ/索引/' + file + '.json');
        const reserved = new Set(doc.questions.map(q => q.index));
        for (const patch of patches.filter(p => !p.base)) assert.ok(!reserved.has(patch.index), patch.id);
        const view = applyIndex(doc, patches, originals);
        assert.equal(view.questions.length, published.size);
        assert.equal(new Set(view.questions.map(q => q.index)).size, published.size);
        for (const q of view.questions) assert.equal(q.question, published.get(q.id)?.question, q.id);
    }
});

test('published readings match exact text, replace only targeted fields and reach kana search', () => {
    const base = { ...original, level: 3, scenario: '学校にいる。' };
    const source = { one: {
        question: [{ruby:'元', reading:'もと'}, {text:'の'}, {ruby:'文章',reading:'ぶんしょう'}],
        scenario: [{ruby:'学校',reading:'がっこう'}, {text:'にいる。'}],
        'hints.0': [{text:'ヒント'}]
    }};
    const question = [{ruby:'明日',reading:'あす'}, {text:'はどうする？'}];
    const card = { ...base, question:'明日はどうする？', furigana: { question } };
    const patch = { id: base.id, base, card };
    const valid = candidate => changes({ version: 1, changes: [candidate] });
    const result = applyLevel([base], 3, valid(patch), source);
    assert.deepEqual(result.furigana.one, { ...source.one, question });
    assert.equal(source.one.question[0].reading, 'もと');
    assert.equal(result.questions[0].furigana, undefined);
    const view = applyIndex(index, [patch], new Map([['one', base]]));
    assert.equal(view.questions[0].reading, 'あすはどうする？');
    const spaced = { ...base, question: '元の 文章' };
    const doc = { questions: [{ ...spaced, index: 5, reading: 'もとの ぶんしょう がっこうにいる。 ひんと' }] };
    const editedIndex = applyIndex(doc, [{ ...patch, base: spaced }], new Map([['one', spaced]]));
    assert.equal(editedIndex.questions[0].reading, 'あすはどうする？ がっこうにいる。 ひんと');
    const corrected = { ...card, scenario:'教室にいる。', furigana: {
        question, scenario:[{ruby:'教室',reading:'きょうしつ'},{text:'にいる。'}]
    }};
    assert.deepEqual(applyLevel([], 3, valid({ id: 'one', base:null, card:corrected, index:1030 })).furigana.one,
        corrected.furigana);
    for (const invalid of [{question:[{text:card.question}]}, {question:[{ruby:'昨日',reading:'きのう'},question[1]]},
        {question:[{ruby:'明日',reading:'abc'},question[1]]}, {question:[{ruby:'明日',reading:''},question[1]]},
        {scenario:corrected.furigana.scenario}, {'hints.0': question}]) {
        assert.throws(() => valid({ ...patch, card:{ ...card, furigana: invalid } }));
    }
});

const { test, expect } = require('@playwright/test');
const { finishCategoryGuide } = require('./welcome-guide');
const rows = require('../データ/質問/level2.json');
const base = rows.find(q => q.id === 'support-001');
const card = { ...base, question: '明日、誰かの力になれるとしたら？' };
const added = { ...base, id: 'published-sample', question: 'あしたやってみたいことは？' };
const updates = { version: 1, changes: [
    { id: base.id, base, card },
    { id: added.id, base: null, index: 2047, addedDate: '2026-12-01', card: added }
] };

test('the public deck and the picker show the same static Workspace edits and additions', async ({ page }) => {
    await page.route('**/workspace.json', route => route.fulfill({ json: updates }));
    await page.goto('/画面/対話/question.html?mode=student&ids=support-001,published-sample');
    await expect(page.locator('#questionText')).toHaveText(card.question);
    await page.locator('#nextQuestionButton').click();
    await expect(page.locator('#questionText')).toHaveText(added.question);
    await page.goto('/画面/選択/custom-select.html');
    await finishCategoryGuide(page);
    await page.locator('#tabQuestions').click();
    await page.locator('#questionSearch').fill('誰かの力になれるとしたら');
    await expect(page.locator('#questionPicker .question-pick')).toContainText([card.question]);
    await page.locator('#questionSearch').fill(added.question);
    await expect(page.locator('#questionPicker .question-pick')).toContainText([added.question]);
});

test('an unavailable publication file still serves the original deck', async ({ page }) => {
    await page.route('**/workspace.json', route => route.abort());
    await page.goto('/画面/対話/question.html?mode=student&ids=support-001');
    await expect(page.locator('#questionText')).toHaveText(base.question);
});

test('a shared selection keeps its original indices after a removal and an addition', async ({ page }) => {
    const hidden = rows[0];
    const doc = { version: 1, changes: [{ id: hidden.id, base: hidden, card: null }, ...updates.changes] };
    await page.route('**/workspace.json', route => route.fulfill({ json: doc }));
    const bits = Buffer.alloc(256);
    bits[0] = 3; // shared numbers 0 (now hidden) and 1
    bits[255] = 128; // shared number 2047
    const query = '?mode=student&role=teacher&purpose=worksheet&sel=' + bits.toString('base64url');
    await page.goto('/画面/選択/student-preview.html' + query);
    await expect(page.locator('.student-preview-question')).toHaveText([card.question, added.question]);
    await page.goto('/画面/対話/worksheet.html' + query);
    await expect(page.locator('.worksheet-question')).toHaveText([card.question, added.question]);
});

test('approved question and scenario readings render in a deck and match kana searches', async ({page}) => {
    const source = require('../データ/質問/level3.json')[0];
    const keys = ['id','level','category','question','scenario','sensitivity','topic','labels','perspective'];
    const base = Object.fromEntries(keys.filter(k => source[k] != null).map(k => [k, source[k]]));
    const card = { ...base, question:'明日はどうする？', scenario:'教室にいる。', furigana:{
        question:[{ruby:'明日',reading:'あす'},{text:'はどうする？'}],
        scenario:[{ruby:'教室',reading:'きょうしつ'},{text:'にいる。'}]
    }};
    await page.route('**/workspace.json', route => route.fulfill({json:{version:1,changes:[{id:card.id,base,card}]}}));
    await page.goto('/画面/対話/question.html?level=3&id=' + card.id);
    await expect(page.locator('#questionText')).toHaveText(card.question);
    await page.locator('.furigana-settings > summary').click();
    await page.locator('#furiganaToggle').click();
    await expect(page.locator('#questionText rt')).toHaveText('あす');
    await expect(page.locator('#scenarioText rt')).toHaveText('きょうしつ');
    await page.locator('#furiganaToggle').click();
    await expect(page.locator('#questionText')).toHaveText(card.question);
    await expect(page.locator('#scenarioText')).toHaveText(card.scenario);
    await page.goto('/画面/選択/custom-select.html');
    await finishCategoryGuide(page);
    await page.locator('#tabQuestions').click();
    await page.locator('#questionSearch').fill('あすはどうする');
    await expect(page.locator('#questionPicker .question-pick')).toContainText([card.question]);
});

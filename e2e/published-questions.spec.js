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

const fixedIds = ['support-001', 'support-002'];

async function openSavedDeck(page, query) {
    let removed = [];
    await page.route('**/workspace.json', route => route.fulfill({
        json: { version: 1, changes: removed.map(base => ({ id: base.id, base, card: null })) }
    }));
    await page.goto('/画面/対話/question.html?mode=student&classroom=1&' + query);
    await page.locator('#nextQuestionButton').click();
    const saved = await page.evaluate(() => localStorage.getItem('omoi-progress'));
    await page.goto('/画面/選択/select.html');
    return {
        saved,
        remove(ids) {
            removed = ids.map(id => rows.find(q => q.id === id));
        },
        resume: () => page.locator('#resumeNoticeLink').click()
    };
}

for (const heavy of [false, true]) {
    test('an entirely removed fixed classroom deck asks for reselection (avoid heavy: ' + heavy + ')', async ({ page }) => {
        const deck = await openSavedDeck(page, 'ids=' + fixedIds.join(',') + (heavy ? '&heavy=1' : ''));
        deck.remove(fixedIds);
        await deck.resume();
        await expect(page.locator('#questionText')).toContainText('選び直してください');
        await expect(page.locator('#nextQuestionButton')).toBeDisabled();
        await expect(page.locator('#questionProgress')).toBeHidden();
        expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBe(deck.saved);
        await page.getByRole('link', { name: '設定を変える', exact: false }).click();
        await page.locator('#confirmOkButton').click();
        await expect(page).toHaveURL(/student-select\.html\?edit=1/);
        expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBe(deck.saved);
    });
}

test('a token-only resume URL from an earlier version also fails closed', async ({ page }) => {
    const deck = await openSavedDeck(page, 'ids=' + fixedIds.join(','));
    deck.remove(fixedIds);
    const url = new URL(await page.locator('#resumeNoticeLink').getAttribute('href'));
    url.searchParams.delete('ids');
    url.hash = '';
    await page.goto(url.href);
    await expect(page.locator('#questionText')).toContainText('選び直してください');
    expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBe(deck.saved);
});

test('a fixed resume link still names its deck if the session is no longer saved', async ({ page }) => {
    const deck = await openSavedDeck(page, 'ids=' + fixedIds.join(',') + '&heavy=1');
    deck.remove(fixedIds);
    await page.evaluate(() => localStorage.removeItem('omoi-progress'));
    await deck.resume();
    await expect(page.locator('#questionText')).toContainText('選び直してください');
    await expect(page.locator('#nextQuestionButton')).toBeDisabled();
    expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBeNull();
    expect(new URL(page.url()).searchParams.get('heavy')).toBe('1');
});

test('a partially removed fixed deck resumes at the surviving current question', async ({ page }) => {
    const ids = [...fixedIds, 'support-003'];
    const deck = await openSavedDeck(page, 'ids=' + ids.join(','));
    deck.remove([ids[0]]);
    await deck.resume();
    await expect(page.locator('#questionProgress')).toHaveText('1 / 2');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')));
    expect(saved.ids).toEqual(ids.slice(1));
    await expect(page.locator('#questionText')).toHaveText(rows.find(q => q.id === ids[1]).question);
});

test('a fully removed automatic student deck still rebuilds within the saved filters and count', async ({ page }) => {
    const deck = await openSavedDeck(page, 'levels=2&themes=school&heavy=1&count=2');
    const old = JSON.parse(deck.saved);
    expect(old.student.source).toBe('themes');
    deck.remove(old.ids);
    await deck.resume();
    await expect(page.locator('#questionProgress')).toHaveText('1 / 2');
    const replacement = await page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')));
    expect(replacement.student).toEqual(old.student);
    for (const id of replacement.ids) {
        expect(old.ids).not.toContain(id);
        const row = rows.find(q => q.id === id);
        expect(row.labels).toContain('school');
        expect(row.sensitivity).not.toBe(4);
    }
});

const { test, expect } = require('@playwright/test');
const { finishTeacherGuide } = require('./welcome-guide');
const dashboard = '/画面/選択/teacher-dashboard.html';
const preview = '/画面/選択/student-preview.html?role=teacher&classroom=1&heavy=1&ids=';
const rows = require('../データ/質問/level2.json');
const key = 'omoi-teacher-decks-v1';

async function save(page, name) {
    await page.locator('#saveLesson summary').click();
    await page.getByLabel('セット名').fill(name);
    await page.locator('#saveLesson button').click();
    await expect(page.locator('#lessonStatus')).toContainText('保存しました');
}

test('個別選択と並べ替えの順を保存し、同じセットで通常・印刷・Liveを使える', async ({ page, context }) => {
    await page.goto(dashboard);
    await finishTeacherGuide(page);
    await page.getByRole('link', { name: 'Omoi Live schoolで授業を準備する' }).click();
    await page.locator('#togglePicker').click();
    const choices = page.locator('#questionPicker .question-pick');
    const ids = [];
    for (const index of [2, 0, 1]) {
        ids.push(await choices.nth(index).locator('input').inputValue());
        await choices.nth(index).locator('label').click();
    }
    await page.locator('#nextButton').click();
    const cards = page.locator('.student-preview-question');
    await expect(cards).toHaveCount(3);
    expect(new URL(page.url()).searchParams.get('ids')).toBe(ids.join(','));
    const [a, b, c] = await cards.allTextContents();
    await page.getByRole('button', { name: '3問目を上へ移動' }).click();
    await expect(cards).toHaveText([a, c, b]);
    await page.reload();
    await expect(cards).toHaveText([a, c, b]);
    await page.locator('#classroomPassword').fill('test-pass');
    await save(page, '道徳・友達');
    expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), key)).toEqual([
        { name: '道徳・友達', ids: [ids[0], ids[2], ids[1]], heavy: true }
    ]);
    const teacher = await context.newPage();
    await page.close();
    await teacher.goto(dashboard);
    const open = teacher.getByRole('link', { name: /道徳・友達/ });
    await open.click();
    await expect(teacher.locator('.student-preview-question')).toHaveText([a, c, b]);
    await expect(teacher.locator('#classroomPassword')).toBeHidden();
    await teacher.locator('#printButton').click();
    await expect(teacher.locator('.worksheet-question')).toHaveText([a, c, b]);
    await teacher.locator('#backLink').click();
    await teacher.getByRole('button', { name: '通常で始める' }).click();
    for (const text of [a, c, b]) {
        await expect(teacher.locator('#questionText')).toHaveText(text);
        if (text !== b) await teacher.locator('#nextQuestionButton').click();
    }
    const live = 'http://127.0.0.1:8787';
    const headers = { 'Access-Control-Allow-Origin': '*' };
    let body;
    await teacher.route(live + '/api/health', route => route.fulfill({ json: { testMode: true }, headers }));
    await teacher.route(live + '/api/rooms', route => {
        body = route.request().postDataJSON();
        return route.fulfill({ json: { code: 'CLASS2', mode: 'classroom', hostUrl: '/host/CLASS2#k=HOSTKEY23456789A' }, headers });
    });
    await teacher.route(live + '/host/CLASS2*', route => route.fulfill({ body: 'Local room stub' }));
    await teacher.goto(dashboard);
    await open.click();
    await teacher.getByRole('radio', { name: /Omoi Live/ }).check();
    await expect(teacher.locator('#startButton')).toBeHidden();
    await expect(teacher.locator('#classroomPassword')).toHaveValue('');
    await teacher.locator('#classroomLiveStart').click();
    await teacher.waitForURL(live + '/host/CLASS2*');
    expect(body.mode).toBe('classroom');
    expect(body).not.toHaveProperty('password');
    expect(body.questions.map(q => q.question)).toEqual([a, c, b]);
});

test('同名の上書きと削除は確認し、別の授業を残す', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 650 });
    await page.goto(dashboard);
    await finishTeacherGuide(page);
    await page.goto(preview + 'support-003,support-001');
    await save(page, '１組');
    const submit = page.locator('#saveLesson button');
    await page.locator('.student-preview-remove').first().click();
    page.once('dialog', dialog => dialog.dismiss());
    await submit.click();
    await expect(page.locator('#lessonStatus')).toContainText('キャンセル');
    page.once('dialog', dialog => dialog.accept());
    await submit.click();
    await expect(page.locator('#lessonStatus')).toContainText('1問');
    await page.getByLabel('セット名').fill('２組');
    await submit.click();
    await page.getByRole('link', { name: '保存した授業セットを見る' }).click();
    await expect(page.locator('#savedLessons li')).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: /２組.*削除/ }).click();
    await page.reload();
    await expect(page.locator('#savedLessons li')).toHaveCount(1);
    await expect(page.locator('#savedLessons li')).toContainText('１組');
});

test('保存後に非公開・重い内容になった問いを除き、全問除外でも補充しない', async ({ page }) => {
    let changes = [];
    await page.route('**/workspace.json', route => route.fulfill({ json: { version: 1, changes } }));
    await page.goto(dashboard);
    await finishTeacherGuide(page);
    const ids = ['support-003', 'support-001', 'support-002'];
    await page.goto(preview + ids.join(','));
    await save(page, '事前準備');
    const [first, second, third] = ids.map(id => rows.find(q => q.id === id));
    changes = [{ id: first.id, base: first, card: null }, {
        id: second.id, base: second, card: { ...second, sensitivity: 4 }
    }];
    await page.goto(dashboard);
    const open = page.getByRole('link', { name: /事前準備/ });
    await open.click();
    await expect(page.locator('#previewErrorText')).toContainText(/公開.*1問.*重い内容.*1問/);
    await expect(page.locator('.student-preview-question')).toHaveText([third.question]);
    changes.push({ id: third.id, base: third, card: null });
    await page.goto(dashboard);
    await open.click();
    await expect(page.locator('#previewTotal')).toHaveText('0問');
    await expect(page.locator('#startButton')).toBeDisabled();
    await page.getByRole('radio', { name: /Omoi Live/ }).check();
    await expect(page.locator('#classroomLiveStart')).toBeDisabled();
    await expect(page.locator('#saveLesson button')).toBeDisabled();
    await page.locator('#backLink').click();
    await expect(page.locator('#studentTotal')).toHaveText('0問');
});

test('保存失敗時も通常の授業ができ、生徒には保存操作を出さない', async ({ page }) => {
    await page.goto(preview + 'support-001');
    await page.evaluate(key => localStorage.setItem(key, 'broken'), key);
    await page.locator('#saveLesson summary').click();
    await page.getByLabel('セット名').fill('授業');
    await page.locator('#saveLesson button').click();
    await expect(page.locator('#lessonStatus')).toContainText('保存できません');
    await expect(page.locator('#startButton')).toBeEnabled();
    expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe('broken');
    await page.goto(preview.replace('role=teacher', 'role=student') + 'support-001');
    await expect(page.locator('#startButton')).toBeEnabled();
    await expect(page.locator('#saveLesson')).toBeHidden();
    await expect(page.locator('#lessonMode')).toBeHidden();
    await expect(page.locator('.student-preview-move')).toHaveCount(0);
});

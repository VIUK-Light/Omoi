const { test, expect } = require('@playwright/test');
const { finishTeacherGuide } = require('./welcome-guide');

const preview = '/画面/選択/student-preview.html?role=teacher&classroom=1&heavy=1&ids=support-003,support-001,support-002';
const api = 'http://127.0.0.1:8787/api/lessons';
const headers = { 'Access-Control-Allow-Origin': '*' };
const id = 'A'.repeat(22);
const url = '/school/?s=' + id;
const base = { name: '道徳', id, revision: 'B'.repeat(22), expiresAt: Date.now() + 60000, heavy: true };

test('共有先は現在の安全設定で再確認し、閲覧リンクから原本の管理操作は行えない', async ({page}) => {
    const cards = require('./published-deck');
    const heavy = cards.find(row => row.sensitivity === 4);
    const ids = ['support-003', heavy.id, 'not-published', 'support-001'];
    await page.route(api + '/' + id, route => route.fulfill({ json: { ...base, ids }, headers }));
    await page.goto(url);
    const expected = [ids[0], ids[3]].map(value => cards.find(q => q.id === value).question);
    await expect(page.locator('.student-preview-question')).toHaveText(expected);
    await expect(page.locator('#previewErrorText')).toContainText(/公開.*1問.*重い内容.*1問/);
    await page.locator('#cloudLesson summary').click();
    await expect(page.locator('#cloudQR svg')).toBeVisible();
    await expect(page.locator('#cloudUpdate')).toBeHidden();
    await expect(page.locator('#cloudDelete')).toBeHidden();
    await expect(page.locator('#cloudCreate')).toBeEnabled();
    await page.getByRole('radio', { name: /Omoi Live/ }).check();
    await expect(page.locator('#classroomLiveStart')).toBeEnabled();
    await page.getByRole('radio', { name: /通常/ }).check();
    await page.locator('#startButton').click();
    await expect(page.locator('#questionText')).toHaveText(expected[0]);
    expect(new URL(page.url()).searchParams.has('lesson')).toBe(false);
});

test('無効・期限切れ・通信障害の共有リンクから無関係な授業を開始しない', async ({page}) => {
    await page.goto('/school/?s=bad');
    await expect(page.locator('#previewErrorText')).toContainText('正しくありません');
    for (const status of [404, 503]) {
        await page.route(api + '/' + id, route => route.fulfill({ headers, status, json: {error: 'not found'} }));
        await page.goto(url);
        await expect(page.locator('#previewErrorText')).toContainText(status === 404 ? /期限/ : /時間をおいて/);
        await expect(page.locator('#startButton')).toBeDisabled();
        await expect(page.locator('#classroomLiveStart')).toBeDisabled();
        await expect(page.locator('#cloudLesson')).toBeHidden();
        await expect(page.locator('.student-preview-item')).toHaveCount(0);
        await page.unroute(api + '/' + id);
    }
});

test('共有する情報を限定し、作成者だけが管理キーで更新できる', async ({page}) => {
    const requests = [];
    const ownerKey = 'c'.repeat(43);
    await page.route('http://127.0.0.1:8787/api/health', route => route.fulfill({ headers, json: { testMode: true } }));
    await page.route(api + '**', route => {
        const request = route.request();
        requests.push({ method: request.method(), data: request.postDataJSON(), auth: request.headers().authorization });
        if (request.method() === 'PUT') return route.fulfill({ status:409, headers, json: { error:'stale version' } });
        return route.fulfill({ headers, json: { ...base, ownerKey, ids: requests[0].data.ids } });
    });
    await page.goto(preview);
    await page.getByRole('radio', {name: /Omoi Live/}).check();
    await page.locator('#classroomPassword').fill('not-for-sharing');
    await page.locator('#classroomRosterNumberRequired').check();
    await page.locator('#cloudLesson summary').click();
    await page.locator('#cloudName').fill(base.name);
    await page.locator('#cloudCreate').click();
    await expect(page.locator('#cloudDelete')).toBeVisible();
    const href = new URL(await page.locator('#cloudLink').inputValue());
    expect(href.pathname + href.search + href.hash).toBe(url);
    expect(requests[0].auth).toBeUndefined();
    expect(requests[0].data).toEqual({name:base.name, heavy:true, ids:['support-003','support-001','support-002'],
        clientId:expect.any(String),turnstileToken:null});
    expect(page.url()).not.toContain(ownerKey);
    await page.locator('.student-preview-remove').nth(1).click();
    page.once('dialog', d => d.accept());
    await page.locator('#cloudUpdate').click();
    await expect(page.locator('#cloudStatus')).toContainText('別の画面で更新');
    expect(requests[1].auth).toBe('Bearer ' + ownerKey);
    expect(requests[1].data.ids).toEqual(['support-003', 'support-002']);
    await expect(page.locator('#cloudUpdate')).toBeDisabled();
    await expect(page.locator('#cloudCreate')).toBeEnabled();
});

test('ローカルR2で別の先生の複製、同じリンクの更新、削除まで確認する', async ({page, browser, baseURL}) => {
    test.skip(process.env.OMOI_LESSON_LOCAL_R2 !== '1', 'ローカルの Wrangler が必要');
    test.setTimeout(60000);
    const health = await page.request.get('http://127.0.0.1:8787/api/health');
    expect((await health.json()).testMode).toBe(true);
    await page.goto('/画面/選択/teacher-dashboard.html');
    await finishTeacherGuide(page);
    await page.goto(preview);
    await page.locator('#cloudLesson summary').click();
    await page.locator('#cloudName').fill('友達との関係');
    await page.locator('#cloudCreate').click();
    await expect(page.locator('#cloudQR svg')).toBeVisible();
    const link = await page.locator('#cloudLink').inputValue();
    const original = await page.locator('.student-preview-question').allTextContents();
    await page.locator('#cloudLesson a').click();
    await page.locator('#managedLessons a').first().click();
    await page.locator('#cloudLesson summary').click();
    await expect(page.locator('#cloudUpdate')).toBeVisible();
    const other = await browser.newPage({ baseURL, viewport:{width:320,height:640} });
    try {
        await other.goto(link);
        await expect(other.locator('.student-preview-question')).toHaveText(original);
        await other.locator('#cloudLesson summary').click();
        expect(await other.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
        await expect(other.locator('#cloudUpdate')).toBeHidden();
        await other.locator('.student-preview-remove').first().click();
        await other.locator('#cloudCreate').click();
        await expect(other.locator('#cloudDelete')).toBeVisible();
        const copy = await other.locator('#cloudLink').inputValue();
        expect(copy).not.toBe(link);
        await page.getByRole('button', { name: '2問目を上へ移動' }).click();
        page.on('dialog', d => d.accept());
        await page.locator('#cloudUpdate').click();
        await expect(page.locator('#cloudStatus')).toContainText('更新しました');
        await other.goto(link);
        await expect(other.locator('.student-preview-question')).toHaveText([original[1], original[0], original[2]]);
        await page.locator('#cloudDelete').click();
        await expect(page.locator('#cloudStatus')).toContainText('削除しました');
        await other.goto(link);
        await expect(other.locator('#previewErrorText')).toContainText('削除');
        await other.goto(copy);
        await expect(other.locator('.student-preview-question')).toHaveText(original.slice(1));
        await other.locator('#cloudLesson summary').click();
        other.once('dialog', d => d.accept());
        await other.locator('#cloudDelete').click();
        await expect(other.locator('#cloudStatus')).toContainText('削除しました');
    } finally { await other.close(); }
});

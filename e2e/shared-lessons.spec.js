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

test('共有する情報を限定し、作成者が編集した場合も別のリンクを発行する', async ({page}) => {
    const requests = [];
    const ownerKey = 'c'.repeat(43);
    await page.route('http://127.0.0.1:8787/api/health', route => route.fulfill({ headers, json: { testMode: true } }));
    await page.route(api + '**', route => {
        const request = route.request();
        requests.push({ method: request.method(), data: request.postDataJSON(), auth: request.headers().authorization });
        return route.fulfill({ headers, json: { ...base, id: requests.length === 1 ? id : 'D'.repeat(22), ownerKey, ids: requests.at(-1).data.ids } });
    });
    await page.goto(preview);
    await page.getByRole('radio', {name: /Omoi Live/}).check();
    await page.locator('#classroomPassword').fill('not-for-sharing');
    await page.locator('#classroomRosterNumberRequired').check();
    await page.locator('#cloudName').fill(base.name);
    await page.locator('#cloudName').press('Enter');
    await expect(page.locator('#cloudResult')).toBeHidden();
    expect(requests).toHaveLength(0);
    await page.locator('#cloudCreate').click();
    await expect(page.locator('#cloudDelete')).toBeVisible();
    const href = new URL(await page.locator('#cloudLink').inputValue());
    expect(href.pathname + href.search + href.hash).toBe(url);
    expect(requests[0].auth).toBeUndefined();
    expect(requests[0].data).toEqual({name:base.name, heavy:true, ids:['support-003','support-001','support-002'],
        clientId:expect.any(String),turnstileToken:null});
    expect(page.url()).not.toContain(ownerKey);
    await page.locator('#lessonHelp summary').click();
    await expect(page.locator('#lessonHelp a')).toBeVisible();
    await expect(page.locator('#lessonHelp a')).toContainText('contact@viuk-light.org');
    const mail = new URL(await page.locator('#lessonHelp a').getAttribute('href'));
    expect(mail.protocol).toBe('mailto:');
    expect(mail.pathname).toBe('contact@viuk-light.org');
    expect(mail.searchParams.get('body')).toContain(href.href);
    for (const secret of [ownerKey, 'not-for-sharing', 'support-003', base.name]) {
        expect(decodeURIComponent(mail.href)).not.toContain(secret);
    }
    await page.locator('.student-preview-remove').nth(1).click();
    await expect(page.locator('#cloudResult')).toBeHidden();
    await expect(page.locator('#cloudLink')).toHaveValue('');
    await expect(page.locator('#cloudQR svg')).toHaveCount(0);
    await expect(page.locator('#linkScope')).toContainText('新しい共有URL');
    expect(requests).toHaveLength(1);
    await page.locator('#cloudCreate').click();
    await expect(page.locator('#cloudLink')).toBeVisible();
    await expect(page.locator('#cloudLink')).not.toHaveValue(href.href);
    const newMail = new URL(await page.locator('#lessonHelp a').getAttribute('href'));
    expect(newMail.searchParams.get('body')).toContain(await page.locator('#cloudLink').inputValue());
    expect(newMail.searchParams.get('body')).not.toContain(href.href);
    expect(requests[1].auth).toBeUndefined();
    expect(requests[1].method).toBe('POST');
    expect(requests[1].data.ids).toEqual(['support-003', 'support-002']);
    expect(requests[1].data).not.toHaveProperty('publish');
});

test('ローカルR2で原本を保持し、再編集・共有・削除を別々の先生として確認する', async ({page, browser, baseURL}) => {
    test.skip(process.env.OMOI_LESSON_LOCAL_R2 !== '1', 'ローカルの Wrangler が必要');
    test.setTimeout(60000);
    const health = await page.request.get('http://127.0.0.1:8787/api/health');
    expect((await health.json()).testMode).toBe(true);
    await page.goto('/画面/選択/teacher-dashboard.html');
    await finishTeacherGuide(page);
    await page.goto(preview);
    await page.locator('#cloudName').fill('友達との関係');
    await page.locator('#cloudCreate').click();
    await expect(page.locator('#cloudQR svg')).toBeVisible();
    const link = await page.locator('#cloudLink').inputValue();
    const original = await page.locator('.student-preview-question').allTextContents();
    await page.locator('#cloudLesson a').click();
    await page.locator('#managedLessons a').first().click();
    await expect(page.locator('#cloudDelete')).toBeVisible();
    const other = await browser.newPage({ baseURL, viewport:{width:320,height:640} });
    try {
        await other.goto(link);
        await expect(other.locator('.student-preview-question')).toHaveText(original);
        expect(await other.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
        await expect(other.locator('#cloudUpdate')).toBeHidden();
        await other.locator('.student-preview-remove').first().click();
        await other.locator('#cloudCreate').click();
        await expect(other.locator('#cloudDelete')).toBeVisible();
        const copy = await other.locator('#cloudLink').inputValue();
        expect(copy).not.toBe(link);
        await page.getByRole('button', { name: '2問目を上へ移動' }).click();
        await edit(page, 1, 'どんな声をかける？');
        await edit(page, 0, '次に何をする？');
        await expect(page.locator('#cloudResult')).toBeHidden();
        await page.locator('#cloudName').fill('友達への声かけ');
        page.on('dialog', d => d.accept());
        await page.locator('#cloudCreate').click();
        await expect(page.locator('#cloudStatus')).toContainText('発行しました');
        const revised = await page.locator('#cloudLink').inputValue();
        expect(revised).not.toBe(link);
        await other.goto(revised);
        await expect(other.locator('.student-preview-question')).toHaveText(['どんな声をかける？', original[0], original[2], '次に何をする？']);
        await other.goto(link);
        await expect(other.locator('.student-preview-question')).toHaveText(original);
        await page.locator('#cloudDelete').click();
        await expect(page.locator('#cloudStatus')).toContainText('削除しました');
        await expect(page.locator('#lessonHelp')).toBeHidden();
        await other.goto(revised);
        await expect(other.locator('#previewErrorText')).toContainText('削除');
        await page.goto(link);
        await expect(page.locator('.student-preview-question')).toHaveText(original);
        await page.locator('#cloudDelete').click();
        await expect(page.locator('#cloudStatus')).toContainText('削除しました');
        await other.goto(copy);
        await expect(other.locator('.student-preview-question')).toHaveText(original.slice(1));
        other.once('dialog', d => d.accept());
        await other.locator('#cloudDelete').click();
        await expect(other.locator('#cloudStatus')).toContainText('削除しました');
    } finally { await other.close(); }
});

async function edit(page, number, question, scenario = '') {
    if (number) await page.getByRole('button', {name: number + '問目を編集', exact: true}).click();
    else await page.locator('#addQuestion').click();
    await page.locator('#editQuestion').fill(question);
    await page.locator('#editScenario').fill(scenario);
    await page.locator('#editQuestionForm button[type=submit]').click();
}

test('共有URLの引数に別の問いや設定を足しても、サーバーにある版を表示する', async ({page}) => {
    const ids = ['support-003'];
    const edits = [{id:ids[0], question:'元の版の問い', scenario:'<script>文字として表示</script>'}];
    await page.route(api + '/' + id, route => route.fulfill({ json: { ...base, ids, edits }, headers }));
    await page.goto(preview + '&lesson=' + id + '&revision=forged&draft=bad#ids=support-002');
    await expect(page.locator('.student-preview-question')).toHaveText(['元の版の問い']);
    await expect(page.locator('.student-preview-scenario')).toHaveText(edits[0].scenario);
    expect(page.url()).not.toMatch(/revision|ids=|draft/);
    await edit(page, 1, '別の版');
    expect(page.url()).not.toContain('lesson=');
    await page.goto(url);
    await expect(page.locator('.student-preview-question')).toHaveText(['元の版の問い']);
});

test('テンプレートを編集して原文に戻し、自作を含むセットを通常・印刷・Liveで利用する', async ({page}) => {
    await page.goto('/画面/選択/teacher-dashboard.html');
    await finishTeacherGuide(page);
    await page.getByRole('link', {name:/授業テンプレート/}).click();
    await expect(page.locator('#templates a')).toHaveCount(6);
    await page.locator('#templates a').first().click();
    const rows = page.locator('.student-preview-question');
    await expect(rows).toHaveCount(3);
    const original = await rows.allTextContents();
    await edit(page, 1, '仮の文章');
    await page.getByRole('button', {name: '1問目を編集'}).click();
    await page.locator('#undoQuestion').click();
    await expect(rows).toHaveText(original);
    const changed = '先生が編集した問い？';
    const own = 'みんなならどうする？';
    await edit(page, 1, changed, '新しい場面');
    await edit(page, 0, own);
    const expected = [changed, ...original.slice(1), own];
    await page.reload();
    await expect(rows).toHaveText(expected);
    await expect(page.locator('#shareButton')).toBeHidden();
    expect(decodeURIComponent(page.url())).not.toContain(changed);
    await page.locator('#backLink').click();
    await page.locator('#nextButton').click();
    await expect(rows).toHaveText(expected);
    await page.locator('#saveLesson summary').click();
    await page.locator('#lessonName').fill('授業の下書き');
    await page.locator('#saveLesson button').click();
    await page.locator('#saveLesson a').click();
    await page.locator('#savedLessons a').first().click();
    await expect(rows).toHaveText(expected);
    const liveCards = await page.evaluate(async () => {
        const ids = new URL(location.href).searchParams.get('ids').split(',');
        const edits = window.OmoiLessonCards.read(new URL(location.href).searchParams);
        return window.OmoiLive.cardsForIds(ids, {avoidHeavy:true, edits});
    });
    expect(liveCards.map(q => q.question)).toEqual(expected);
    expect(liveCards[0].hints).toEqual([]);
    expect(liveCards[0].scenario).toBe('新しい場面');
    await page.locator('#printButton').click();
    await expect(page.locator('.worksheet-question')).toHaveText(expected);
    await page.locator('#backLink').click();
    await page.locator('#startButton').click();
    await expect(page.locator('#scenarioText')).toHaveText('新しい場面');
    await expect(page.locator('#hintButton')).toBeHidden();
    await expect(page.locator('#shareButton')).toBeHidden();
    for (const text of expected) {
        await expect(page.locator('#questionText')).toHaveText(text);
        if (text !== own) await page.locator('#nextQuestionButton').click();
    }
    await page.reload();
    await expect(page.locator('#questionText')).toHaveText(own);
});

test('自作だけの授業を空のセットから作り、Live へ本文と順番を渡す', async ({page}) => {
    await page.goto('/画面/選択/teacher-dashboard.html');
    await finishTeacherGuide(page);
    await page.getByRole('link', { name: /自分で問いを作る/ }).click();
    await expect(page.locator('#startButton')).toBeDisabled();
    await edit(page, 0, '一つ目');
    await edit(page, 0, '二つ目', '二つ目の場面');
    await page.getByRole('button', {name:'2問目を上へ移動'}).click();
    await page.getByRole('radio', {name:/Omoi Live/}).check();
    const live = 'http://127.0.0.1:8787';
    await page.route(live + '/api/health', route => route.fulfill({ json: { testMode: true }, headers }));
    let body;
    await page.route(live + '/api/rooms', route => {
        body = route.request().postDataJSON();
        return route.fulfill({ json: { code:'CLASS2', mode:'classroom', hostUrl:'/host/CLASS2#k=HOSTKEY23456789A' }, headers });
    });
    await page.route(live + '/host/CLASS2*', route => route.fulfill({ body:'Local room stub' }));
    await page.locator('#classroomLiveStart').click();
    await page.waitForURL(live + '/host/CLASS2*');
    expect(body.questions.map(q => q.question)).toEqual(['二つ目', '一つ目']);
    expect(body.questions[0].scenario).toBe('二つ目の場面');
});

test('公式テンプレートのみを表示し、一般投稿を取得しない', async ({page}) => {
    const requests = [];
    page.on('request', req => { if (req.url().includes('/api/lessons')) requests.push(req.url()); });
    await page.goto('/school/library/');
    await expect(page.locator('h1')).toHaveText('授業テンプレート');
    await expect(page.locator('#templates a')).toHaveCount(6);
    await expect(page.locator('#public')).toHaveCount(0);
    expect(requests).toEqual([]);
});

test('編集・並べ替えは送信せず、完了でのみ発行し、通信エラー時も再試行できる', async ({page}) => {
    const requests = [];
    await page.route('http://127.0.0.1:8787/api/health', route => route.fulfill({ headers, json:{testMode:true} }));
    await page.route(api, route => {
        const data = route.request().postDataJSON();
        requests.push(data);
        if (requests.length === 1) return route.fulfill({headers, status:503, json:{}});
        return route.fulfill({headers, json:{...base, ...data, ownerKey:'c'.repeat(43)}});
    });
    await page.goto(preview);
    await expect(page.locator('h1')).toHaveText('授業の準備');
    await edit(page, 2, 'どんな声をかける？');
    await page.getByRole('button', {name:'2問目を上へ移動'}).click();
    await page.locator('#jumpToLesson').click();
    await expect(page.locator('#cloudLink')).toBeHidden();
    expect(requests).toHaveLength(0);
    const finish = page.getByRole('button', {name:'準備を完了', exact:true});
    await finish.click();
    await expect(page.locator('#cloudStatus')).toContainText('時間をおいて');
    await expect(page.locator('#cloudResult')).toBeHidden();
    await finish.evaluate(button => { button.click(); button.click(); });
    await expect(page.locator('#cloudLink')).toBeVisible();
    await expect(finish).toBeHidden();
    await expect(page.locator('#copyLesson')).toBeFocused();
    expect(requests).toHaveLength(2);
    expect(requests[1].name).toBe('授業（3問）');
    expect(requests[1].ids).toEqual(['support-001','support-003','support-002']);
    await page.locator('#cloudName').fill('新しい授業');
    await expect(page.locator('#cloudResult')).toBeHidden();
    await page.locator('#cloudName').fill(requests[1].name);
    await expect(page.locator('#cloudLink')).toBeVisible();
    expect(requests).toHaveLength(2);
    await page.goto(preview.split('ids=')[0] + 'ids=');
    await expect(page.locator('#cloudCreate')).toBeDisabled();
});

test('問い合わせ先を公式サイトに合わせ、スマホでも完了前に共有範囲を確認できる', async ({page}) => {
    const address = 'contact@viuk-light.org';
    await page.setViewportSize({width:320, height:640});
    for (const path of ['/画面/案内/terms.html', '/画面/案内/guide.html', '/school/library/']) {
        await page.goto(path);
        const contact = page.locator('a[href^="mailto:"]');
        await expect(contact).toHaveAttribute('href', 'mailto:' + address);
        await expect(contact).toHaveText(address);
    }
    await page.locator('.contact summary').click();
    await expect(page.locator('.contact a')).toBeVisible();
    await page.goto(preview);
    await expect(page.locator('#cloudCreate')).toHaveAccessibleDescription(/URLを知る人は365日間/);
    await expect(page.locator('#cloudPublish')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

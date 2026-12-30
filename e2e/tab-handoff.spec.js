const { test, expect: baseExpect } = require('@playwright/test');
const { finishCategoryGuide } = require('./welcome-guide');
const expect = baseExpect.configure({ timeout: 20000 });
test.describe.configure({ timeout: 60000 });

async function captureShare(context) {
    await context.addInitScript(() => {
        Object.defineProperty(navigator, 'share', { value: undefined });
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async url => { window.qaCopiedUrl = url; } }
        });
    });
}
async function shareSet(page, start = 0) {
    await page.goto('/画面/選択/custom-select.html');
    const dialog = page.getByRole('dialog', { name: '問いの選び方' });
    if (await dialog.isVisible()) await finishCategoryGuide(page);
    await page.locator('#tabQuestions').click();
    const rows = page.locator('#questionPicker .question-pick input');
    await expect(rows.nth(start + 2)).toBeVisible();
    for (let i = start; i < start + 3; i++) await rows.nth(i).check();
    await page.locator('#nextButton').click();
    await expect(page.locator('#confirmStartButton')).toBeEnabled();
    await page.locator('#confirmShareButton').click();
    await expect.poll(() => page.evaluate(() => window.qaCopiedUrl)).toContain('sel=');
    const link = await page.evaluate(() => window.qaCopiedUrl);
    expect(new URL(link).searchParams.has('session')).toBe(false);
    return link;
}
async function progress(page) {
    return page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')));
}
async function ready(page) {
    await expect(page.locator('#nextQuestionButton')).toBeEnabled();
}
async function sharedState(page, index) {
    await ready(page);
    await expect.poll(async () => (await progress(page))?.index).toBe(index);
    return { data: await progress(page), question: await page.locator('#questionText').innerText() };
}
async function assertRestored(page, before, link) {
    const after = await sharedState(page, before.data.index);
    expect(after.data.token).toBe(before.data.token);
    expect(after.data.ids).toEqual(before.data.ids);
    expect(after.question).toBe(before.question);
    expect(page.url()).toBe(link);
}
test('a received custom set keeps its place on reload, while sharing still exposes only the public current card', async ({ page, context, browser }) => {
    await captureShare(context);
    const link = await shareSet(page);
    // Normal local start is the control.
    await page.locator('#confirmStartButton').click();
    await ready(page);
    await page.locator('#nextQuestionButton').click();
    const normal = await sharedState(page, 1);
    await page.reload();
    await assertRestored(page, normal, page.url());

    const receiver = await browser.newContext();
    await captureShare(receiver);
    try {
        const tab = await receiver.newPage();
        await tab.goto(link);
        const started = await sharedState(tab, 0);
        await tab.evaluate(() => history.replaceState({ ...history.state, qaKeep:'unrelated' }, '', location.href));
        expect(started.data.ids.slice().sort()).toEqual(normal.data.ids.slice().sort());
        await tab.locator('#nextQuestionButton').click();
        const before = await sharedState(tab, 1);
        await tab.reload();
        await assertRestored(tab, before, link);
        expect(await tab.evaluate(() => history.state.qaKeep)).toBe('unrelated');
        await expect(tab.locator('#previousQuestionButton')).toBeEnabled();
        const tools = tab.locator('.question-tool-group');
        if (!(await tools.evaluate(el => el.open))) await tools.locator('> summary').click();
        await tab.locator('#shareButton').click();
        await tab.locator('#shareUrlButton').click();
        await expect.poll(() => tab.evaluate(() => window.qaCopiedUrl)).toContain('id=');
        const publicCard = new URL(await tab.evaluate(() => window.qaCopiedUrl));
        expect(publicCard.searchParams.get('id')).toBe(before.data.ids[1]);
        expect([...publicCard.searchParams.keys()].sort()).toEqual(['id', 'level']);
        expect(publicCard.href).not.toContain(before.data.token);
        const other = await receiver.newPage();
        await other.goto(publicCard.href);
        await expect(other.locator('#sharedQuestionNotice')).toBeVisible();
        await expect(other.locator('#questionText')).toHaveText(before.question);
    } finally { await receiver.close(); }
});

test('different custom links and fresh tabs have independent progress; history back and forward restore their own entry', async ({ page, context }) => {
    await captureShare(context);
    const first = await shareSet(page, 0);
    const second = await shareSet(page, 3);
    expect(first).not.toBe(second);
    const a = await context.newPage();
    await a.goto(first);
    await sharedState(a, 0);
    await a.locator('#nextQuestionButton').click();
    const a1 = await sharedState(a, 1);
    await a.goto(second);
    const b0 = await sharedState(a, 0);
    expect(b0.data.token).not.toBe(a1.data.token);
    expect(b0.data.ids.some(id => a1.data.ids.includes(id))).toBe(false);
    await a.locator('#nextQuestionButton').click();
    await a.locator('#nextQuestionButton').click();
    const b2 = await sharedState(a, 2);
    // A new tab opening the same public URL does not inherit A's progress.
    const fresh = await context.newPage();
    await fresh.goto(first);
    const fresh0 = await sharedState(fresh, 0);
    expect(fresh0.data.token).not.toBe(a1.data.token);
    // Both history entries survive even after localStorage's latest session was replaced.
    await a.goBack();
    await expect(a.locator('#questionText')).toHaveText(a1.question);
    await a.reload();
    await assertRestored(a, a1, first);
    await a.goForward();
    await expect(a.locator('#questionText')).toHaveText(b2.question);
    await a.reload();
    await assertRestored(a, b2, second);
    await fresh.reload();
    await assertRestored(fresh, fresh0, first);
});

test('completing one received set clears only its progress and does not resurrect it on reload', async ({ page, context }) => {
    await captureShare(context);
    const url = await shareSet(page);
    const a = await context.newPage();
    await a.goto(url);
    const old = await sharedState(a, 0);
    await a.evaluate(() => history.replaceState({ ...history.state, qaKeep:'completion' }, '', location.href));
    const other = await context.newPage();
    await other.goto(url);
    await sharedState(other, 0);
    await other.locator('#nextQuestionButton').click();
    const latest = await sharedState(other, 1);
    // Each tab may independently finish or restart.
    await a.locator('#nextQuestionButton').click();
    await a.locator('#nextQuestionButton').click();
    await a.locator('#nextQuestionButton').click();
    await expect(a.locator('#sessionComplete')).toBeVisible();
    expect(await a.evaluate(() => history.state.qaKeep)).toBe('completion');
    expect(await a.evaluate(() => history.state.omoiSharedProgress)).toBeUndefined();
    await other.reload();
    await assertRestored(other, latest, url);
    await a.reload();
    const restarted = await sharedState(a, 0);
    expect(restarted.data.token).not.toBe(old.data.token);
    expect(a.url()).toBe(url);
});

const db = '/画面/データベース/database.html';
const print = '/画面/印刷/print-cards.html';
const selected = page => page.locator('.db-card:has(input.db-card-check:checked)').evaluateAll(els => els.map(el => el.dataset.id).sort());
async function waitSelected(page, ids) {
    await expect(page.locator('#selectedCount')).toHaveText(ids.length + '問を選択中');
    await expect.poll(() => selected(page)).toEqual(ids.slice().sort());
}
async function select(page, ids) {
    for (const id of ids) await page.locator(`[data-id="${id}"] .db-card-check`).check();
    await waitSelected(page, ids);
}
async function expectPrint(page, ids) {
    await expect(page.locator('.print-card')).toHaveCount(ids.length);
    await page.locator('#optId').check();
    await expect(page.locator('.print-card-meta')).toContainText(ids);
}
for (const variant of [
    { name:'different counts ordinary', a:['support-002','support-001'], b:['support-003'], teacher:false },
    { name:'same count teacher', a:['support-002','support-001'], b:['support-003','support-004'], teacher:true },
    { name:'mixed regular and Kids', a:['kids-04','support-001'], b:['support-003','support-004'], teacher:false },
]) {
    test(`print back keeps the original tab's ordered selection: ${variant.name}`, async ({ page, context }) => {
        const b = await context.newPage();
        const path = db + (variant.teacher ? '?from=teacher' : '');
        for (const tab of [page,b]) {
            await tab.goto(path);
            await expect(tab.locator('[data-id="support-001"]')).toBeVisible();
        }
        await page.evaluate(() => history.replaceState({ ...history.state, qaKeep:'database' }, '', location.href));
        await select(page,variant.a);
        await page.locator('#printSelected').click();
        await expectPrint(page,variant.a);
        await select(b,variant.b);
        await page.reload();
        await expectPrint(page,variant.a);
        // Browser back and forward preserve each document's own snapshot.
        await page.goBack();
        await waitSelected(page,variant.a);
        expect(await page.evaluate(() => history.state.qaKeep)).toBe('database');
        await page.reload();
        await waitSelected(page,variant.a);
        await page.goForward();
        await expectPrint(page,variant.a);
        await page.reload();
        await expectPrint(page,variant.a);
        // Explicit "return to database" must not restore the other tab's selection.
        await page.locator('#printCardsBackLink').click();
        await expect(page).toHaveURL(new RegExp('database\\.html'+(variant.teacher ? '\\?from=teacher' : '')+'$'));
        await waitSelected(page,variant.a);
        await page.reload();
        await waitSelected(page,variant.a);
        await page.locator('#printSelected').click();
        await expectPrint(page,variant.a);
        await b.reload();
        await waitSelected(b,variant.b);
    });
}
test('an explicitly empty print preview returns to an empty selection even if another tab selects cards', async ({ page, context }) => {
    const b = await context.newPage();
    await b.goto(db);
    await expect(b.locator('[data-id="support-001"]')).toBeVisible();
    await select(b,['support-003']);
    await page.goto(print+'#printIds=');
    await expect(page.locator('#printStatus')).toContainText('選択されていません');
    await page.locator('#printCardsBackLink').click();
    await expect(page).toHaveURL(/database\.html$/);
    await expect(page.locator('[data-id="support-001"]')).toBeVisible();
    await waitSelected(page,[]);
    await page.reload();
    await waitSelected(page,[]);
});

test('an expired history snapshot cannot restore another session or leak its token', async ({ page, context }) => {
    await captureShare(context);
    const url = await shareSet(page);
    const tab = await context.newPage();
    await tab.goto(url);
    await sharedState(tab, 0);
    await tab.locator('#nextQuestionButton').click();
    const old = await sharedState(tab, 1);
    // Simulate the existing seven-day retention boundary without altering the system clock.
    await tab.evaluate(() => {
        const state = history.state;
        state.omoiSharedProgress.data.updatedAt = Date.now() - 8 * 24 * 60 * 60 * 1000;
        history.replaceState({ ...state, qaKeep:'expired' }, '', location.href);
    });
    await tab.reload();
    const restarted = await sharedState(tab, 0);
    expect(restarted.data.token).not.toBe(old.data.token);
    expect(tab.url()).toBe(url);
    expect(await tab.evaluate(() => history.state.qaKeep)).toBe('expired');
});

test('ending or editing a received set uses that tab rather than the most recently saved other link', async ({ page, context }) => {
    await captureShare(context);
    const first = await shareSet(page,0);
    const second = await shareSet(page,3);
    const a = await context.newPage();
    await a.goto(first);
    await sharedState(a,0);
    await a.locator('#nextQuestionButton').click();
    const savedA = await sharedState(a,1);
    const b = await context.newPage();
    await b.goto(second);
    const savedB = await sharedState(b,0);
    expect(savedB.data.token).not.toBe(savedA.data.token);
    // A deliberate "finish here" makes A the resume target again.
    await a.locator('#finishButton').click();
    await a.locator('#confirmFinishButton').click();
    await a.waitForURL('**/index.html');
    await a.goto('/画面/選択/select.html');
    await a.locator('#resumeNoticeLink').click();
    const resumed = await sharedState(a,1);
    expect(resumed.data.token).toBe(savedA.data.token);
    expect(resumed.question).toBe(savedA.question);
    // Start from another copy of the public link, then overwrite the global progress in B.
    await a.goto(first);
    const editA = await sharedState(a,0);
    await b.locator('#nextQuestionButton').click();
    await sharedState(b,1);
    await a.locator('#changeCategoryLink').click();
    await expect(a.locator('#confirmMessage')).toContainText('進捗は保持');
    await a.locator('#confirmOkButton').click();
    await expect(a.locator('#customTotal')).toHaveText('3問');
    await a.locator('#tabQuestions').click();
    await expect.poll(() => a.locator('#questionPicker input:checked').evaluateAll(inputs => inputs.map(i=>i.value).sort()))
        .toEqual(editA.data.ids.slice().sort());
});

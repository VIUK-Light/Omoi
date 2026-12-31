const { test, expect } = require('@playwright/test');

test.beforeEach(({ page }) => page.addInitScript(() => {
    localStorage.setItem('omoi-kids-teacher-welcome-seen', '1');
}));
const teacher = '/school/kids/?teacher';
const original = 'みんなであそぶにはどうしたらいいかな？';
const own = 'あめのひには、どうする？';
async function edit(page, selector, question) {
    await page.locator(selector).first().click();
    await page.locator('#kidQuestion').fill(question);
    await page.locator('#kidScene').fill('こうえんのはなし');
    await page.locator('#cardEditorForm button[type=submit]').click();
}
async function prepare(page) {
    await page.goto(teacher);
    await expect(page.locator('#prepare h1')).toHaveText('授業の準備');
    await expect(page.locator('#cloudCreate')).toBeDisabled();
    await page.locator('#library-cards label').first().click();
    await edit(page, '.edit-card', original);
    await edit(page, '#newCard', own);
    await page.getByRole('button', {name:'2枚目を上へ移動'}).click();
    await expect(page.locator('#selection details strong')).toHaveText([own, original]);
    await expect(page.locator('#distribute')).toBeDisabled();
    await expect(page.locator('#cloudResult')).toBeHidden();
}

test('Kidsの仕上げボタンはスマホとPCで十分な高さがあり、完了ボタンまで移動できる', async ({ page }) => {
    await page.goto(teacher);
    await page.locator('#library-cards label').first().click();
    const jump = page.locator('#jumpToLesson');
    const finish = page.locator('#cloudCreate');
    for (const width of [320, 1152]) {
        await page.setViewportSize({width, height:width === 320 ? 568 : 810});
        expect((await jump.boundingBox()).height).toBeGreaterThanOrEqual(52);
        await jump.click();
        await expect(finish).toBeInViewport({ratio:1});
        const box = await finish.boundingBox();
        expect(box.height).toBeGreaterThanOrEqual(56);
        expect(box.width).toBeCloseTo((await page.locator('#cloudForm').boundingBox()).width, 0);
        await finish.click({trial:true});
    }
});

test('Kidsの下書きを復元して投影し、編集した公式カードを元に戻す', async ({ page }) => {
    await page.setViewportSize({width:320, height:568});
    await prepare(page);
    await page.reload();
    await expect(page.locator('#selection details strong')).toHaveText([own, original]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.locator('#project').click();
    await expect(page.locator('#question')).toHaveText(own);
    await expect(page.locator('#share-again')).toBeHidden();
    await page.goBack();
    await expect(page.locator('#prepare')).toBeVisible();
    await page.reload();
    await expect(page.locator('#prepare')).toBeVisible();
    await page.locator('.edit-card').last().click();
    await page.locator('#kidReset').click();
    await expect(page.locator('#selection details strong').last()).not.toHaveText(original);
    await page.getByRole('button', {name:'1枚目を外す'}).click();
    await page.locator('#distribute').click();
    await expect(page.locator('#share-code')).toHaveText('01');
});

test('Kidsの先生用URLと子ども用配布で同じ編集と順番を保ち、再編集・削除は版ごとに分ける', async ({ page, browser, baseURL }) => {
    test.skip(process.env.OMOI_LESSON_LOCAL_R2 !== '1', 'ローカルR2を使用');
    test.setTimeout(60000);
    await prepare(page);
    await page.locator('#jumpToLesson').click();
    await page.locator('#cloudName').fill('みんなのこうえん');
    await page.locator('#cloudCreate').click();
    await expect(page.locator('#cloudQR svg')).toBeVisible();
    const link = await page.locator('#cloudLink').inputValue();
    expect(link).toMatch(/\/school\/kids\/\?s=k-[\w-]{22}$/);
    await expect(page.locator('#kidsLessons a')).toHaveAttribute('href', link);
    await page.locator('#distribute').click();
    await expect(page.locator('#share-code')).toBeEmpty();
    const play = await page.locator('#share-link').inputValue();
    expect(play).toMatch(/\/school\/kids\/\?play=c-[\w-]{22}$/);
    await page.keyboard.press('Escape');
    const other = await browser.newPage({baseURL, viewport:{width:320, height:568}});
    try {
        await other.goto(play);
        await expect(other.locator('#question')).toHaveText(own);
        await expect(other.locator('#scene')).toHaveText('こうえんのはなし');
        await expect(other.locator('#prepare')).toBeHidden();
        for (let n=0; n<3; n++) await other.locator('#next').click();
        await expect(other.locator('#question')).toHaveText(original);
        await other.reload();
        await expect(other.locator('#question')).toHaveText(original);
        await other.addInitScript(() => localStorage.setItem('omoi-kids-teacher-welcome-seen', '1'));
        await other.goto(link);
        await expect(other.locator('#selection details strong')).toHaveText([own, original]);
        await expect(other.locator('#cloudDelete')).toBeHidden();
        await edit(other, '.edit-card', 'つぎはどうする？');
        await expect(other.locator('#cloudLink')).toHaveValue('');
        await other.locator('#cloudCreate').click();
        await expect(other.locator('#cloudDelete')).toBeVisible();
        const version = await other.locator('#cloudLink').inputValue();
        expect(version).not.toBe(link);
        await page.goto(link);
        await expect(page.locator('#selection details strong')).toHaveText([own, original]);
        page.once('dialog', d => d.accept());
        await page.locator('#cloudDelete').click();
        await expect(page.locator('#cloudStatus')).toContainText('削除しました');
        await page.goto(play);
        await expect(page.locator('#code-error')).toContainText('ひらけない');
        await page.goto(version);
        await expect(page.locator('#selection details strong')).toHaveText(['つぎはどうする？', original]);
    } finally { await other.close(); }
});

test('Kids Liveで自作・編集済みの文を子どもの画面にも表示する', async ({ page, context }) => {
    test.skip(process.env.KIDS_LIVE !== '1', 'ローカルLiveを使用');
    await prepare(page);
    await page.locator('#delivery input[value="class"]').check();
    await page.locator('#project').click();
    await expect(page.locator('#share')).toBeVisible({timeout:15000});
    const child = await context.newPage();
    await child.goto(await page.locator('#share-link').inputValue());
    await expect(child.locator('#question')).toHaveText(own);
    await expect(child.locator('#scene')).toHaveText('こうえんのはなし');
    await page.locator('#share button[aria-label="閉じる"]').click();
    for (const step of ['talk', 'reflect', 'think']) {
        await page.locator('#next').click();
        await expect(child.locator('#play')).toHaveAttribute('data-step', step);
    }
    await expect(child.locator('#question')).toHaveText(original);
    await child.reload();
    await expect(child.locator('#question')).toHaveText(original);
    await page.locator('#stop').click();
    await page.locator('#leave').click();
    await expect(child.locator('#finish')).toBeVisible();
});

const { test, expect } = require('@playwright/test');
const at = Date.parse('2027-01-01T00:00:00+09:00');
const clock = 'https://omoi-live.omoi-live.workers.dev/api/release';
const levels = '/画面/選択/level-select.html';
const reply = (route, now) => route.fulfill({ json: { now, releaseAt: at, version: now < at ? '3' : '3.1' },
    headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });

for (const [version, time, month] of [['v3', at - 60000, '2026年12月'], ['v3.1', at, '2027年1月']]) {
    test(version + ' is selected by the server even when the browser clock disagrees', async ({page}) => {
        const issues = [];
        page.on('pageerror', error => issues.push(error.message));
        page.on('response', r => { if (r.status() >= 400) issues.push([r.status(), r.url()]); });
        await page.clock.setFixedTime(new Date(time < at ? at + 86400000 : at - 86400000));
        await page.route(clock, route => reply(route, time));
        await page.goto('/');
        await expect(page.locator('h1')).toHaveText('Omoi ' + version);
        await expect(page.locator('.edition-links')).toHaveCount(time < at ? 0 : 1);
        if (time < at) {
            await page.locator('#welcome-continue').click();
            await page.locator('#welcome-continue').click();
        }
        await page.locator('.start-button').click();
        await expect(page).toHaveURL(/select\.html/);
        await expect(page.locator('main')).toBeVisible();
        await page.goto(levels);
        await expect(page.locator('#pickupSummary')).toContainText(month);
        await expect(page.locator('#levelPickup')).toBeEnabled();
        if (time >= at) {
            await page.getByRole('button', { name: '深さを選ぶ' }).click();
            await page.locator('label[for="levelPickup"]').click();
            await expect(page.locator('.preview-wheel > div')).toHaveCount(30);
            await page.locator('#nextButton').click();
            await page.locator('#continueLink').click();
            await expect(page.locator('#questionLive')).toHaveText('1問目 / 30問');
        }
        expect(issues).toEqual([]);
    });
}

test('the open home switches on the boundary while a running session stays in place', async ({context, page}) => {
    let time = at - 850;
    await context.route(clock, route => reply(route, time));
    const inProgress = await context.newPage();
    await inProgress.goto('/画面/対話/question.html?mode=all&level=2');
    await expect(inProgress.locator('#nextQuestionButton')).toBeEnabled();
    const question = await inProgress.locator('#questionText').innerText();
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Omoi v3');
    let navigations = 0;
    inProgress.on('framenavigated', () => navigations++);
    time = at;
    await expect(page.locator('h1')).toHaveText('Omoi v3.1');
    await expect(page.locator('.edition-links')).toBeVisible();
    await page.locator('.start-button').click();
    await expect(page.locator('.mode-link')).toHaveCount(3);
    expect(navigations).toBe(0);
    await expect(inProgress.locator('#questionText')).toHaveText(question);
    await inProgress.locator('#nextQuestionButton').click();
    await expect(inProgress.locator('#questionText')).not.toHaveText(question);
});

test('new entries respect the same boundary, including direct and shared URLs', async ({page}) => {
    let time = at - 30000;
    await page.route(clock, route => reply(route, time));
    await page.goto('/school/kids/?teacher');
    await expect(page).toHaveURL('http://127.0.0.1:4174/');
    await expect(page.locator('h1')).toHaveText('Omoi v3');
    time = at;
    await page.addInitScript(()=>localStorage.setItem('omoi-kids-teacher-welcome-seen','1'));
    await page.goto('/school/kids/?teacher');
    await expect(page.locator('#themes')).toBeVisible();
    await expect(page.locator('script[src*="live-room.js"]')).toHaveAttribute('src', /live-room\.js\?v=3\.1$/);
    await page.goto('/kids/');
    await expect(page.getByRole('heading', {name:'Omoi Kids',exact:true})).toBeVisible();
    await page.goto('/school/');
    await expect(page.getByRole('heading', {name:'Omoi School',exact:true})).toBeVisible();
});

test('Pages HTTP date backs up an unavailable Live clock', async ({page}) => {
    await page.route(clock, route => route.abort());
    await page.route('**/robots.txt?time=*', route => route.fulfill({headers: {date:new Date(at).toUTCString()}}));
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Omoi v3.1');
});

test('one millisecond before release still shows December on the depth page', async ({page}) => {
    await page.route(clock, route => reply(route, at - 1));
    await page.goto(levels);
    await expect(page.locator('#pickupSummary')).toContainText('2026年12月');
    await expect(page.locator('script[src*="level-select.js"]')).toHaveAttribute('src', /omoi-2026/);
});

test('when both clocks are unavailable an incorrect device date cannot release the site', async ({page}) => {
    await page.clock.setFixedTime(new Date(at + 86400000));
    await page.route(clock, route => route.abort());
    await page.route('**/robots.txt?time=*', route => route.abort());
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Omoi v3');
});

test('existing question links keep their query on both releases', async ({page}) => {
    let now = at - 1;
    await page.route(clock, route => reply(route, now));
    for (now of [at - 1, at]) {
        await page.goto('/question.html?level=2&id=bridge-001');
        await expect(page.locator('#questionText')).not.toBeEmpty();
        expect(new URL(page.url()).searchParams.get('id')).toBe('bridge-001');
    }
});

test('without JavaScript the staged site retains the previous home and guide', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
    try {
        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'Omoi v3', exact: true })).toBeVisible();
        await expect(page.locator('.edition-links')).toHaveCount(0);
        await page.getByRole('link', { name: '使い方', exact: true }).click();
        await expect(page).toHaveURL(/guide\.html/);
        await expect(page.locator('main')).toBeVisible();
    } finally {
        await page.close();
    }
});

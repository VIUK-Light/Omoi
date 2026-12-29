const { test, expect } = require('@playwright/test');
const source = require('../データ/質問/level2.json');
const rows = ['support-003', 'support-001', 'support-002'].map(id => source.find(q => q.id === id));
const revised = '検証用：どの色を選びますか？';
const keys = ['id', 'level', 'category', 'question', 'scenario', 'sensitivity', 'topic', 'labels', 'perspective'];
function recategorize(cards) {
    return { version: 1, changes: cards.map(row => {
        const base = Object.fromEntries(keys.filter(key => Object.hasOwn(row, key)).map(key => [key, row[key]]));
        return { id: row.id, base, card: { ...base, sensitivity: 4, question: revised } };
    }) };
}
const empty = { version: 1, changes: [] };
const preview = '/画面/選択/student-preview.html?mode=student&role=teacher&purpose=';
const worksheet = '/画面/対話/worksheet.html?role=teacher&purpose=worksheet';
const question = '/画面/対話/question.html?mode=student&role=teacher';
const selection = '/画面/選択/student-select.html?role=teacher&purpose=worksheet';
const ids = cards => '&ids=' + cards.map(r => r.id).join(',');
const heavy = '&heavy=1';
const survivors = [rows[0], rows[2]];
const texts = cards => cards.map(r => r.question);
const notice = /重い内容.*除外/;
const localLive = 'http://127.0.0.1:8787';
test.describe.configure({ timeout: 60000 });
async function published(page, initial=empty) {
    let doc = initial;
    await page.route('**/workspace.json', route => route.fulfill({ json: doc }));
    return next => { doc = next; };
}
test('a previously reviewed teacher set filters new heavy cards, shares/prints only the survivors in order', async ({ page }) => {
    const update = await published(page);
    const old = preview + 'worksheet' + ids(rows) + heavy;
    await page.goto(old);
    await expect(page.locator('.student-preview-question')).toHaveText(texts(rows));
    update(recategorize([rows[1]]));
    await page.reload();
    await expect(page.locator('.student-preview-question')).toHaveText(texts(survivors));
    await expect(page.locator('#previewErrorText')).toContainText(notice);
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async url => { window.testShared = url; } } }); });
    await page.locator('#shareButton').click();
    await expect.poll(() => page.evaluate(() => window.testShared)).toContain('heavy=1');
    const shared = new URL(await page.evaluate(() => window.testShared));
    expect(shared.searchParams.get('ids')).toBe(survivors.map(r => r.id).join(','));
    await page.locator('#printButton').click();
    await expect(page.locator('.worksheet-question')).toHaveText(texts(survivors));
    await page.goto(old.replace('&heavy=1', '&heavy=0'));
    await expect(page.locator('.student-preview-question')).toHaveText([rows[0].question, revised, rows[2].question]);
});
test('the teacher settings remove newly heavy manual selections without replacing all-disallowed sets', async ({ page }) => {
    const update = await published(page, recategorize([rows[1]]));
    await page.goto(selection + ids(rows) + heavy);
    await expect(page.locator('#studentTotal')).toHaveText('2問');
    await expect(page.locator('#avoidHeavy')).toBeChecked();
    await expect(page.locator('#studentErrorText')).toContainText(notice);
    update(recategorize(rows));
    await page.reload();
    await expect(page.locator('#studentTotal')).toHaveText('0問');
    await expect(page.locator('#nextButton')).toBeDisabled();
    await page.reload();
    await expect(page.locator('#studentTotal')).toHaveText('0問');
    await expect(page.locator('#nextButton')).toBeDisabled();
});
test('an old Live preview or worksheet with all cards reclassified cannot start/share/print or fall back', async ({ page }) => {
    await published(page, recategorize(rows));
    await page.goto(preview + 'live' + ids(rows) + heavy);
    await expect(page.locator('#previewTotal')).toHaveText('0問');
    await expect(page.locator('#previewErrorText')).toContainText(notice);
    for (const id of ['classroomLiveStart','shareButton','printButton','startButton']) await expect(page.locator('#'+id)).toBeDisabled();
    await page.locator('#backLink').click();
    await expect(page.locator('#studentTotal')).toHaveText('0問');
    await expect(page.locator('#nextButton')).toBeDisabled();
    await page.goto(worksheet + ids(rows) + heavy);
    await expect(page.locator('#worksheetError')).toContainText(notice);
    await expect(page.locator('.worksheet-question')).toHaveCount(0);
    await expect(page.locator('#printButton')).toBeDisabled();
    await page.locator('#backLink').click();
    await expect(page.locator('#previewTotal')).toHaveText('0問');
    // A legacy worksheet lacking the teacher parameter must preserve the empty set too.
    await page.goto('/画面/対話/worksheet.html?mode=student' + ids(rows) + heavy);
    await expect(page.locator('#worksheetError')).toContainText(notice);
    await page.locator('#backLink').click();
    await expect(page.locator('#previewTotal')).toHaveText('0問');
    await page.locator('#backLink').click();
    await expect(page.locator('#studentTotal')).toHaveText('0問');
    await expect(page.locator('#nextButton')).toBeDisabled();
});
test('old direct worksheets keep allowed rows in order and do not print a newly heavy card', async ({ page }) => {
    await published(page, recategorize([rows[1]]));
    await page.goto(worksheet + ids(rows) + heavy);
    await expect(page.locator('.worksheet-question')).toHaveText(texts(survivors));
    await expect(page.locator('#worksheetSafetyNotice')).toContainText(notice);
    await page.emulateMedia({ media:'print' });
    await expect(page.locator('.worksheet-question')).toHaveText(texts(survivors));
    await page.emulateMedia({ media:'screen' });
    await page.locator('#backLink').click();
    await expect(page.locator('.student-preview-question')).toHaveText(texts(survivors));
});
for (const all of [false, true]) {
    test(`direct and resumed fixed sets require review (all excluded: ${all})`, async ({ page }) => {
        const update = await published(page);
        await page.goto(question + ids(rows) + heavy + '&count=10');
        await expect(page.locator('#questionText')).toHaveText(rows[0].question);
        const originalProgress = await page.evaluate(() => window.OmoiProgress.read());
        const resumed = await page.evaluate(() => {
            const saved = window.OmoiProgress.read();
            return new URL(window.OmoiProgress.buildQuestionUrl(saved)).href;
        });
        const oldResume = new URL(resumed);
        oldResume.searchParams.delete('ids'); oldResume.hash = ''; oldResume.searchParams.delete('heavy');
        update(recategorize(all ? rows : [rows[1]]));
        for (const url of [question + ids(rows) + heavy, oldResume.href]) {
            await page.goto(url);
            await expect(page.locator('#questionText')).toContainText(notice);
            await expect(page.locator('#nextQuestionButton')).toBeDisabled();
            const review = new URL(await page.locator('#changeCategoryLink').getAttribute('href'), page.url());
            expect(review.searchParams.get('heavy')).toBe('1');
            expect(review.searchParams.get('ids')).toBe(all ? '' : survivors.map(r=>r.id).join(','));
            expect(await page.evaluate(() => window.OmoiProgress.read())).toEqual(originalProgress);
            await page.locator('#changeCategoryLink').click();
            await page.locator('#confirmOkButton').click();
            await expect(page.locator('#studentTotal')).toHaveText(all ? '0問' : '2問');
            if (all) await expect(page.locator('#nextButton')).toBeDisabled();
        }
        await page.goto(selection + '&edit=1');
        await expect(page.locator('#studentTotal')).toHaveText(all ? '0問' : '2問');
        await expect(page.locator('#studentErrorText')).toContainText(notice);
    });
}
test('a new reclassification after preview blocks any Live room request at the final card load', async ({ page }) => {
    const update = await published(page);
    let requests = 0;
    await page.route(localLive+'/api/health', route => route.fulfill({json:{testMode:true},headers:{'Access-Control-Allow-Origin':'*'}}));
    await page.route(localLive+'/api/rooms', route => { requests++; return route.abort(); });
    await page.goto(preview + 'live' + ids(rows) + heavy);
    await expect(page.locator('.student-preview-question')).toHaveText(texts(rows));
    update(recategorize([rows[1]]));
    const alert = page.waitForEvent('dialog');
    await page.locator('#classroomLiveStart').click({ noWaitAfter:true });
    const dialog = await alert;
    const message = dialog.message();
    await dialog.dismiss();
    expect(message).toMatch(/重い内容/);
    expect(requests).toBe(0);
});

test('legacy bitmask worksheet and question links enforce the same safety setting', async ({ page }) => {
    await published(page, recategorize([rows[1]]));
    const indexed = require('../データ/索引/question-filter-index.json').questions;
    const share = require('../スクリプト/question-share.js');
    const byId = new Map(indexed.map(q => [q.id, q.index]));
    const ordered = [...survivors].sort((a,b)=>byId.get(a.id)-byId.get(b.id));
    const old = '&sel='+share.encodeSharePayload(rows.map(row=>byId.get(row.id)))+heavy;
    await page.goto(worksheet + old);
    await expect(page.locator('.worksheet-question')).toHaveText(texts(ordered));
    await page.goto(question + old);
    await expect(page.locator('#questionText')).toContainText(notice);
    const review = new URL(await page.locator('#changeCategoryLink').getAttribute('href'), page.url());
    expect(review.searchParams.get('ids')).toBe(ordered.map(r=>r.id).join(','));
});
test('foreground Live requests are safe when latest publication is available and the remaining set is confirmed', async ({ page }) => {
    await published(page, recategorize([rows[1]]));
    let request;
    await page.route(localLive+'/api/health', route => route.fulfill({json:{testMode:true},headers:{'Access-Control-Allow-Origin':'*'}}));
    await page.route(localLive+'/api/rooms', route => {
        request = route.request().postDataJSON();
        return route.fulfill({json:{code:'CLASS2',mode:'classroom',hostUrl:'/host/CLASS2#k=HOSTKEY23456789A'},headers:{'Access-Control-Allow-Origin':'*'}});
    });
    await page.route(localLive+'/host/CLASS2*', route => route.fulfill({body:'Local room stub'}));
    await page.goto(preview + 'live' + ids(rows) + heavy);
    await expect(page.locator('.student-preview-question')).toHaveText(texts(survivors));
    await expect(page.locator('#previewErrorText')).toContainText(notice);
    await page.locator('#classroomLiveStart').click();
    await page.waitForURL(localLive+'/host/CLASS2*');
    expect(request.questions.map(q=>q.question)).toEqual(texts(survivors));
});
test('failure to refresh classification after Live preview keeps room creation blocked', async ({ page }) => {
    let unavailable = false;
    await page.route('**/workspace.json', route => unavailable ? route.fulfill({status:503,body:'unavailable'}) : route.fulfill({json:empty}));
    let requests = 0;
    await page.route(localLive+'/api/health', route => route.fulfill({json:{testMode:true},headers:{'Access-Control-Allow-Origin':'*'}}));
    await page.route(localLive+'/api/rooms', route => { requests++; return route.abort(); });
    await page.goto(preview + 'live' + ids(rows) + heavy);
    await expect(page.locator('.student-preview-question')).toHaveText(texts(rows));
    unavailable = true;
    const alert = page.waitForEvent('dialog');
    await page.locator('#classroomLiveStart').click({noWaitAfter:true});
    const dialog = await alert;
    expect(dialog.message()).toMatch(/最新の分類を確認できません/);
    await dialog.dismiss();
    expect(requests).toBe(0);
});

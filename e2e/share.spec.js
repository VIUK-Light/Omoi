const fs = require('fs');
const { test, expect } = require('@playwright/test');

test.describe.configure({ timeout: 60000 });

const ready = { timeout: 20000 };

test('the share button offers a link or a picture of the question', async ({ page }) => {
    await page.goto('/画面/対話/question.html?level=2&id=bridge-001');
    await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);

    await page.locator('#shareButton').click();
    await expect(page.getByRole('menuitem', { name: 'リンクを共有' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: '問いの画像を保存' })).toBeVisible();
    await expect(page.locator('#shareButton')).toHaveAttribute('aria-expanded', 'true');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('menuitem', { name: '問いの画像を保存' }).click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe('omoi-question.png');
    await expect(page.locator('#shareStatus')).toHaveText('画像を保存しました', ready);
    await expect(page.locator('#shareMenu')).toBeHidden();

    const file = fs.readFileSync(await download.path());
    expect(file.subarray(1, 4).toString()).toBe('PNG');
    expect(file.readUInt32BE(16)).toBe(1080);
    expect(file.readUInt32BE(20)).toBe(1620);
});

test('the share menu stays inside narrow and short viewports', async ({ page }) => {
    for (const viewport of [
        { width: 320, height: 480 },
        { width: 844, height: 390 }
    ]) {
        await page.setViewportSize(viewport);
        await page.goto('/画面/対話/question.html?level=2');
        await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);

        // スマホ幅では「その他」メニューを開いてから共有ボタンを押す
        const toolGroup = page.locator('.question-tool-group');
        if (!(await toolGroup.evaluate(group => group.open))) {
            await toolGroup.locator('> summary').click();
        }
        await page.locator('#shareButton').click();
        const menuBox = await page.locator('#shareMenu').boundingBox();
        expect(menuBox).not.toBeNull();
        expect(menuBox.x).toBeGreaterThanOrEqual(0);
        expect(menuBox.y).toBeGreaterThanOrEqual(0);
        expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(viewport.width);
        expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(viewport.height);
        await expect(page.getByRole('menuitem', { name: 'リンクを共有' }))
            .toBeInViewport({ ratio: 1 });
        await expect(page.getByRole('menuitem', { name: '問いの画像を保存' }))
            .toBeInViewport({ ratio: 1 });

        await page.keyboard.press('Escape');
        await expect(page.locator('#shareMenu')).toBeHidden();
    }
});

test('the card shows the level name instead of the level number', async ({ page }) => {
    await page.goto('/画面/対話/question.html?level=2');
    await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);

    const texts = await page.evaluate(async () => {
        const original = CanvasRenderingContext2D.prototype.fillText;
        const calls = [];
        CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
            calls.push(String(text));
            return original.call(this, text, ...args);
        };
        try {
            await createQuestionCard({
                level: 4,
                scenario: 'テストの場面文',
                question: 'テストの問い'
            });
        } finally {
            CanvasRenderingContext2D.prototype.fillText = original;
        }
        return calls;
    });

    expect(texts).toContain('高');
});

test('the share menu closes with Escape and keeps the focus on the share button', async ({ page }) => {
    await page.goto('/画面/対話/question.html?level=2');
    await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);

    await page.locator('#shareButton').click();
    await expect(page.locator('#shareMenu')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator('#shareMenu')).toBeHidden();
    await expect(page.locator('#shareButton')).toBeFocused();
});

test('the card follows the chosen background and theme', async ({ page }) => {
    await page.goto('/画面/対話/question.html?level=2');
    await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);

    const question = {
        level: 3,
        scenario: 'テストの場面文',
        question: 'テストの問い'
    };
    const card = () => page.evaluate(async (value) => (await createQuestionCard(value)).toDataURL(), question);

    const plain = await card();

    await page.locator('.theme-control > summary').click();
    await page.getByRole('button', { name: '桜' }).click();
    await page.waitForTimeout(200);
    const withBackground = await card();
    expect(withBackground).not.toBe(plain);

    await page.getByRole('button', { name: 'VIUK-Light dark' }).click();
    await page.waitForTimeout(200);
    const withDarkTheme = await card();
    expect(withDarkTheme).not.toBe(withBackground);
});

test('image cards keep the full question and scenario inside the card', async ({ page }) => {
    await page.goto('/画面/対話/question.html?level=2&id=bridge-001');
    await expect(page.locator('#shareButton')).toBeVisible(ready);

    const catalog = [2, 3, 4].flatMap(level => require(`../データ/質問/level${level}.json`));
    const longCard = {
        id: 'synthetic-long',
        level: 4,
        scenario: 'とても長い場面の説明がここに入ります。'.repeat(12),
        question: 'とても長い問いがここに入りますか？'.repeat(10)
    };
    const fixtures = ['bridge-001', 'bridge-021', 'r6-20-10-l3', 'r6-08-02-l4']
        .map(id => catalog.find(card => card.id === id)).concat(longCard);

    const results = await page.evaluate(async cards => {
        const original = CanvasRenderingContext2D.prototype.fillText;
        const results = [];
        for (const card of cards) {
            let question = '';
            let scenario = '';
            let withinBounds = true;
            CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...args) {
                if (y > 248 && y < 1468 && text !== 'こんな場面を想像してください') {
                    if (x === 118) {
                        scenario += text;
                    } else {
                        question += text;
                    }
                    const bounds = this.measureText(text);
                    withinBounds &&= x - bounds.actualBoundingBoxLeft >= 0 &&
                        x + bounds.actualBoundingBoxRight <= 1080 &&
                        y + bounds.actualBoundingBoxDescent <= 1468;
                }
                return original.call(this, text, x, y, ...args);
            };
            try {
                const canvas = await createQuestionCard(card);
                results.push({
                    id: card.id, question, scenario, withinBounds,
                    size: canvas ? [canvas.width, canvas.height] : null
                });
            } finally {
                CanvasRenderingContext2D.prototype.fillText = original;
            }
        }
        return results;
    }, fixtures);

    for (const [i, result] of results.entries()) {
        const card = fixtures[i];
        expect(result, card.id).toEqual({
            id: card.id,
            question: card.question.replaceAll('\n', ''),
            scenario: (card.scenario || '').replaceAll('\n', ''),
            withinBounds: true,
            size: [1080, 1620]
        });
    }
});

test('printing shows only a clean question card and runs from the share menu', async ({ page }) => {
    await page.goto('/画面/対話/question.html?level=2');
    await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
    const question = (await page.locator('#questionText').innerText()).trim();

    await expect(page.locator('#printSheet')).toBeHidden();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#printSheet')).toBeVisible();
    await expect(page.locator('.question-screen')).toBeHidden();
    await expect(page.locator('#printSheetQuestion')).toHaveText(question);
    await expect(page.locator('#printSheetLevel')).toContainText('低');
    await expect(page.locator('#nextQuestionButton')).toBeHidden();
    await expect(page.locator('#finishButton')).toBeHidden();

    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => {
        window.__omoiPrinted = false;
        window.print = () => { window.__omoiPrinted = true; };
    });
    await page.locator('#shareButton').click();
    await page.getByRole('menuitem', { name: 'この問いを印刷' }).click();
    await expect.poll(() => page.evaluate(() => window.__omoiPrinted)).toBe(true);
});

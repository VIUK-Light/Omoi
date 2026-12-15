const { test, expect } = require('@playwright/test');

const ready = { timeout: 15000 };

async function openReportDeck(page, { failFirst = false } = {}) {
    const reports = [];
    await page.route('https://challenges.cloudflare.com/**', route => route.abort());
    await page.route('**/api/report-question', route => {
        reports.push(route.request().postDataJSON());
        const ok = !failFirst || reports.length > 1;
        return route.fulfill({ status: ok ? 200 : 503, json: { ok }, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    await page.goto('/画面/対話/question.html?mode=student&ids=support-001,support-002');
    await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
    await page.evaluate(() => {
        window.turnstile = {
            render(container, options) {
                const widget = document.createElement('div');
                widget.style.width = options.size === 'compact' ? '150px' : '300px';
                container.append(widget);
                this.onReady = options.callback;
                this.attempt = 1;
                queueMicrotask(this.onReady);
                return 'test-widget';
            },
            reset() { this.attempt += 1; queueMicrotask(this.onReady); },
            getResponse() { return 'test-token-' + this.attempt; }
        };
    });
    return reports;
}

test('a report stays on the opened question and sends only its single-question link', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2026-12-01T00:01:00Z'));
    const reports = await openReportDeck(page);
    await page.locator('#reportButton').click();
    await page.locator('[name=reportReason][value=typo]').check();
    await page.locator('#reportConsentCheckbox').check();
    const submit = page.locator('#reportSubmitButton');
    await expect(submit).toBeEnabled();
    await submit.press('ArrowRight');
    await expect(page.locator('#questionProgress')).toHaveText('1 / 2');
    await submit.click();
    await expect(page.locator('#reportStatus')).toContainText('報告を送信しました');
    expect(await submit.isDisabled()).toBe(true);
    const [submitted] = reports;
    expect(submitted.questionId).toBe('support-001');
    const url = new URL(submitted.sourceUrl);
    expect(url.hash).toBe('');
    expect(Object.fromEntries(url.searchParams)).toEqual({ level: String(submitted.level), id: 'support-001' });
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#questionProgress')).toHaveText('2 / 2');
    await page.locator('#reportButton').click();
    await page.locator('#reportNote').fill('2問目の補足');
    await page.clock.fastForward(1500);
    await expect(page.locator('#reportDialog')).toBeVisible();
    await expect(page.locator('#reportNote')).toHaveValue('2問目の補足');
});

test('a failed mobile report can be retried without losing the note or the original target', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const reports = await openReportDeck(page, { failFirst: true });
    await page.locator('.question-tool-parent').click();
    await page.locator('#reportButton').click();
    await page.locator('[name=reportReason][value=typo]').check();
    await page.locator('#reportNote').fill('テスト補足');
    await page.locator('#reportConsentCheckbox').check();
    const submit = page.locator('#reportSubmitButton');
    await submit.click();
    await expect(page.locator('#reportStatus')).toContainText('送信に失敗しました');
    await expect(page.locator('#reportNote')).toHaveValue('テスト補足');
    expect(await page.locator('#reportDialog').evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true);
    await submit.click();
    await expect(page.locator('#reportStatus')).toContainText('報告を送信しました');
    expect(reports.map(r => r.questionId)).toEqual(['support-001', 'support-001']);
    expect(reports.map(r => r.turnstileToken)).toEqual(['test-token-1', 'test-token-2']);
});

test('report dialog explains when the bot check cannot load', async ({ page }) => {
    await page.route('https://challenges.cloudflare.com/**', route => route.abort());
    await page.goto('/画面/対話/question.html?level=2');
    await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
    await expect(page.locator('#reportButton')).toBeVisible(ready);
    await page.locator('#reportButton').click();

    const dialog = page.locator('#reportDialog');
    await expect(dialog).toBeVisible();
    await expect(page.locator('#reportStatus')).toContainText('botチェックを読み込めませんでした');
    await expect(page.locator('#reportSubmitButton')).toBeDisabled();
});

const { test, expect } = require('@playwright/test');

const ready = { timeout: 15000 };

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

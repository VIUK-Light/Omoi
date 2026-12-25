const { test, expect } = require('@playwright/test');
const { finishWelcome } = require('./home-guide');
const sample = require('../データ/質問/level3.json').find(q => q.id === 'education-003');

test('first visit introduces a real question and hint before returning focus to the home page', async ({ page }) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveAccessibleName('Omoiへようこそ');
  await expect(dialog.getByRole('heading')).toBeFocused();
  await expect(dialog.locator('strong')).toHaveText([sample.question, sample.hints[0]]);
  await expect(dialog.locator('.welcome-card')).toHaveCSS('animation-name', 'welcome-flip');
  await expect(dialog.getByRole('button')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveAccessibleName('Omoi v3でできること');
  await expect(dialog.getByRole('heading')).toBeFocused();
  await expect(dialog.locator('#welcome-preview')).toBeHidden();
  await expect(dialog.locator('dt')).toHaveText(['会話のヒント', 'Omoi Live', 'Omoi Live school']);
  await dialog.getByRole('button', { name: 'つかってみる' }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('link', { name: 'はじめる' })).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBeNull();

  const other = await page.context().newPage();
  await other.goto('/index.html');
  await expect(other.getByRole('dialog')).toBeHidden();
  await expect(other.getByRole('link', { name: '使い方' })).toBeVisible();
});

test('the guide remembers only completion and falls back to this tab when storage is restricted', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: '次へ' }).click();
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.reload();
  await finishWelcome(page);
  await page.reload();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('the guide still closes when both storage areas are blocked', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, { get() { throw new Error('blocked'); } });
    }
  });
  await page.goto('/');
  await finishWelcome(page);
  await page.getByRole('link', { name: 'はじめる' }).click();
  await expect(page.getByRole('heading', { name: 'どんな話をしたい？' })).toBeVisible();
});

test('both steps fit the viewport with reduced motion, from small phones to desktop', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('.welcome-card')).toHaveCSS('animation-name', 'none');
  for (const label of ['次へ', 'つかってみる']) {
    const button = dialog.getByRole('button', { name: label });
    for (const [width, height] of [[320, 480], [320, 568], [390, 844], [480, 320], [640, 320], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      await expect(button).toBeInViewport({ ratio: 1 });
      await expect(dialog).toBeInViewport({ ratio: 1 });
      const overflow = await dialog.locator('.welcome-body').evaluate(el =>
        el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
      expect(overflow, width + 'x' + height).toBe(false);
    }
    await button.click();
  }
});

const { test, expect } = require('@playwright/test');

const guide = '/画面/案内/guide.html';

test('使い方から選択画面へ直接進める', async ({ page }) => {
  for (const [name, file] of [
    ['レベルから選ぶ', '/画面/選択/level-select.html'],
    ['カテゴリーから選ぶ', '/画面/選択/custom-select.html'],
    ['学校で使う', '/school/index.html'],
  ]) {
    await page.goto(guide);
    await page.getByRole('link', { name }).click();
    await expect(page).toHaveURL(url => decodeURIComponent(url.pathname) === file);
  }
});

test('使い方の詳細は必要な項目を開け、旧リンクからも読める', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(guide);
  await expect(page.getByRole('link', { name: '質問データベース' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'ホーム' })).toBeVisible();
  const choices = page.getByRole('navigation', { name: '問いを選ぶ' }).getByRole('link');
  await expect(choices).toHaveCount(3);
  for (const choice of await choices.all()) await expect(choice).toBeInViewport({ ratio: 1 });
  await expect(page.locator('main details[open]')).toHaveCount(0);
  await page.getByText('スマホで意見を共有する').press('Enter');
  await expect(page.getByText(/対話モード（Omoi Live）では、各自/)).toBeVisible();
  for (const id of ['privacy', 'safe-conversation']) {
    await page.goto(guide + '#' + id);
    await expect(page.locator('#' + id)).toBeInViewport();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('使い方の画面例から同じ問いを開ける', async ({ page }) => {
  const question = require('../データ/質問/level2.json').find(item => item.id === 'bridge-059');
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.goto(guide);
    const images = page.locator('.screens img:visible');
    await expect(images).toHaveCount(2);
    for (const image of await images.all()) {
      await expect(image).toHaveAttribute('src', new RegExp(colorScheme + '[.]webp$'));
      expect(await image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    }
    await page.getByRole('img', { name: question.question }).click();
    await expect(page.locator('#questionText')).toHaveText(question.question);
  }
});

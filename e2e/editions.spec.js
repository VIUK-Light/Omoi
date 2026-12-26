const { test, expect } = require('@playwright/test');
const { finishTeacherGuide } = require('./welcome-guide');

test('index.html links to both edition files and back without JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  await page.goto('/index.html');
  for (const name of ['Kids', 'School']) {
    const link = page.getByRole('link', { name: new RegExp('Omoi ' + name) });
    await expect(link).toHaveAttribute('href', name.toLowerCase() + '/index.html');
    await link.click();
    await expect(page.getByRole('heading', { name: 'Omoi ' + name, exact: true })).toBeVisible();
    const back = page.getByRole('link', { name: /^Omoiに/ });
    await expect(back).toHaveAttribute('href', '../index.html');
    await back.click();
    await expect(page).toHaveURL('/index.html');
  }
  await page.close();
});

test('the home page shows both editions alongside the usual actions', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Omoi Kids/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Omoi School/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'はじめる' })).toHaveAttribute('href', '画面/選択/select.html');
  await page.getByRole('button', { name: 'まずは一問' }).click();
  await expect(page.locator('#trial')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.edition-links')).toBeVisible();
});

test('Kids has its own three questions and leaves the normal deck alone', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('omoi-progress', 'keep'));
  const dataRequests = [];
  page.on('request', req => {
    if (req.resourceType() === 'fetch' || req.resourceType() === 'xhr') dataRequests.push(req.url());
  });
  await page.getByRole('link', { name: /Omoi Kids/ }).click();
  await expect(page).toHaveURL(/\/kids\/index\.html$/);
  await page.getByRole('button', { name: 'はじめる' }).click();
  const questions = new Set();
  for (const [i, name] of ['パスする', 'つぎへ', 'おわる'].entries()) {
    await expect(page.locator('#count')).toHaveText(`${i + 1} / 3`);
    await expect(page.locator('#question')).toBeFocused();
    questions.add(await page.locator('#question').innerText());
    await page.getByRole('button', { name }).click();
  }
  expect(questions.size).toBe(3);
  await expect(page.locator('#start')).toBeFocused();
  expect(dataRequests).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBe('keep');
  const back = page.getByRole('link', { name: 'Omoiにもどる' });
  await expect(back).toHaveText('Omoi');
  await back.click();
  await expect(page.locator('.edition-links')).toBeVisible();
});

test('School leads to the student settings and teacher dashboard with a way back', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Omoi School/ }).click();
  await expect(page).toHaveURL(/\/school\/index\.html$/);
  await expect(page.getByText('パソコン・タブレットでの利用をおすすめします。')).toBeVisible();
  await page.getByRole('link', { name: /生徒として使う/ }).click();
  await page.getByRole('button', { name: '設定へ進む' }).click();
  await expect(page.locator('#avoidHeavy')).toBeChecked();
  await expect(page.locator('#quickStartButton')).toBeEnabled();
  await page.locator('#backToRole').click();
  await page.getByRole('link', { name: /先生として使う/ }).click();
  await finishTeacherGuide(page);
  await expect(page.getByRole('heading', { name: '教師向けダッシュボード' })).toBeVisible();
  await page.getByRole('link', { name: /使う人を選び直す/ }).click();
  await expect(page).toHaveURL(/\/school\/$/);
  const back = page.getByRole('link', { name: 'Omoiに戻る' });
  await expect(back).toHaveText('Omoi');
  await back.click();
  await expect(page.locator('.edition-links')).toBeVisible();
});

test('capture the entrances at phone and desktop widths', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  async function capture(name, width = 390, height = 844) {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('main')).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width, height });
    await page.mouse.move(0, 0);
    const body = await page.screenshot({ animations: 'disabled', fullPage: true });
    await testInfo.attach(name, { body, contentType: 'image/png' });
  }
  await page.goto('/');
  await capture('hub');
  await capture('hub-pc', 1280, 800);
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture('hub-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByRole('link', { name: /Omoi Kids/ }).click();
  await capture('kids');
  await page.locator('#start').click();
  await capture('kids-question');
  await page.goto('/school/');
  await capture('school');
  await capture('school-tablet', 820, 1180);
  await capture('school-pc', 1280, 800);
});

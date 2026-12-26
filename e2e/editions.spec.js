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
  await expect(page.getByText('まずはお試し')).toHaveCount(0);
  await expect(page.locator('.edition-links')).toBeVisible();
});

test('Kids passes one turn at a time without loading or changing the normal deck', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('omoi-progress', 'keep'));
  const dataRequests = [];
  page.on('request', req => {
    if (req.resourceType() === 'fetch' || req.resourceType() === 'xhr') dataRequests.push(req.url());
  });
  await page.getByRole('link', { name: /Omoi Kids/ }).click();
  await expect(page).toHaveURL(/\/kids\/index\.html$/);
  await expect(page.getByRole('radio', { name: 'ふたり' })).toBeChecked();
  await page.getByRole('button', { name: 'はじめる' }).click();
  const questions = new Set();
  for (let i = 1; i <= 3; i++) {
    await expect(page.locator('#speaker')).toHaveText('1ばんの ひと');
    await expect(page.locator('#speaker')).toBeFocused();
    await expect(page.locator('#count')).toHaveText(`${i} / 3`);
    await expect(page.locator('#scene')).not.toBeEmpty();
    const question = await page.locator('#question').innerText();
    questions.add(question);
    await page.getByRole('button', { name: 'もっと はなす' }).click();
    await expect(page.locator('#trial-hint')).toHaveText(/？$/);
    await page.getByRole('button', { name: 'パスする' }).click();
    await expect(page.locator('#speaker')).toHaveText('2ばんの ひと');
    await expect(page.locator('#question')).toHaveText(question);
    await expect(page.locator('#trial-hint')).toBeHidden();
    await expect(page.locator('#more')).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: i === 3 ? 'おわる' : 'つぎへ' }).click();
  }
  expect(questions.size).toBe(3);
  await expect(page.locator('#finish h1')).toBeFocused();
  await page.getByRole('button', { name: 'もういちど' }).click();
  await expect(page.locator('#count')).toHaveText('1 / 3');
  expect(questions.has(await page.locator('#question').innerText())).toBe(false);
  expect(dataRequests).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBe('keep');
  const back = page.getByRole('link', { name: 'Omoiにもどる' });
  await expect(back).toHaveText('Omoi');
  await back.click();
  await expect(page.locator('.edition-links')).toBeVisible();
});

test('Kids lets everyone speak, stop early or change group size without speech support', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }));
  await page.goto('/kids/');
  for (const size of [3, 4]) {
    const choice = page.getByRole('radio', { name: size + 'にん' });
    await choice.check();
    await page.locator('#start').click();
    await expect(page.locator('#read')).toBeHidden();
    for (let n = 1; n < size; n++) {
      await expect(page.locator('#speaker')).toHaveText(n + 'ばんの ひと');
      await page.getByRole('button', { name: 'こうたい' }).click();
    }
    await expect(page.locator('#speaker')).toHaveText(size + 'ばんの ひと');
    await expect(page.locator('#count')).toHaveText('1 / 3');
    await page.locator('#pass').click();
    await expect(page.locator('#count')).toHaveText('2 / 3');
    await expect(page.locator('#speaker')).toHaveText('1ばんの ひと');
    await page.getByRole('button', { name: 'ここまで' }).click();
    await page.getByRole('button', { name: 'はじめに もどる' }).click();
    await expect(choice).toBeFocused();
  }
});

test('Kids reads the scene, question and open follow-up, and cancels on handoff', async ({ page }) => {
  await page.addInitScript(() => {
    window.SpeechSynthesisUtterance = class {
      constructor(text) { this.text = text; }
    };
    Object.defineProperty(window, 'speechSynthesis', { value: {
      speak(voice) { this.current = voice; },
      cancel() { this.current = null; }
    } });
  });
  await page.goto('/kids/');
  await page.locator('#start').click();
  await page.locator('#more').click();
  const lines = await page.locator('#scene, #question, #trial-hint p').allTextContents();
  await page.getByRole('button', { name: 'よんで' }).click();
  expect(await page.evaluate(() => window.speechSynthesis.current.text)).toBe(lines.join('').replaceAll(' ', ''));
  expect(await page.evaluate(() => window.speechSynthesis.current.lang)).toBe('ja-JP');
  await page.getByRole('button', { name: 'とめる' }).click();
  expect(await page.evaluate(() => window.speechSynthesis.current)).toBeNull();
  await page.locator('#read').click();
  await page.locator('#next').click();
  expect(await page.evaluate(() => window.speechSynthesis.current)).toBeNull();
  await expect(page.locator('#read')).toHaveText('よんで');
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
  await page.evaluate(() => { Math.random = () => 0; });
  await page.locator('#start').click();
  await capture('kids-question');
  await page.locator('#more').click();
  await expect(page.locator('#trial-hint')).toBeInViewport({ ratio: 1 });
  await testInfo.attach('kids-more', { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  await page.locator('#more').click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture('kids-pc-dark', 1280, 800);
  await page.locator('#stop').click();
  await capture('kids-finish');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/school/');
  await capture('school');
  await capture('school-tablet', 820, 1180);
  await capture('school-pc', 1280, 800);
});

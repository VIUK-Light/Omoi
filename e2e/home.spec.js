const { test, expect } = require('@playwright/test');
const { finishLevelGuide } = require('./welcome-guide');

test('home catchcopy cycles through the thought words once per second and ends at Omoi', async ({ page }) => {
  // 初期位置の測定中に1秒後のスクロールが始まらないようにする。
  const start = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 60000));
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  const word = page.locator('[data-catchcopy-word]');
  const fixedQuotes = await page.evaluate(() => Array.from(
    document.querySelectorAll('.catchcopy__quote'),
    (quote) => {
      const { left, top } = quote.getBoundingClientRect();
      return { left, top };
    }
  ));
  const expectStableSpacing = async () => {
    const layout = await page.evaluate(() => {
      const current = document.querySelector('[data-catchcopy-word]');
      const range = document.createRange();
      range.selectNodeContents(current);
      const word = range.getBoundingClientRect();
      const viewport = document.querySelector('.catchcopy__word').getBoundingClientRect();
      const quotes = Array.from(document.querySelectorAll('.catchcopy__quote'),
        (quote) => quote.getBoundingClientRect());
      const suffix = document.querySelector('.catchcopy__suffix').getBoundingClientRect();
      return {
        openQuoteToWord: viewport.left - quotes[0].right,
        wordCenterOffset: Math.abs((word.left + word.right) / 2 - (viewport.left + viewport.right) / 2),
        closeQuoteToSuffix: suffix.left - quotes[1].right,
        quotePositions: quotes.map((quote) => ({ left: quote.left, top: quote.top })),
        wordBaselineOffset: word.bottom - suffix.bottom
      };
    });
    expect(Math.abs(layout.openQuoteToWord)).toBeLessThan(1);
    expect(layout.wordCenterOffset).toBeLessThan(1);
    expect(Math.abs(layout.closeQuoteToSuffix)).toBeLessThan(1);
    layout.quotePositions.forEach((position, index) => {
      expect(Math.abs(position.left - fixedQuotes[index].left)).toBeLessThan(1);
      expect(Math.abs(position.top - fixedQuotes[index].top)).toBeLessThan(1);
    });
    return layout;
  };
  await expect(word).toHaveText('Omoi');
  const initialLayout = await expectStableSpacing();
  expect(Math.abs(initialLayout.wordBaselineOffset)).toBeLessThan(1);
  await page.clock.runFor(450);
  for (const nextWord of ['重い', '思い', '想い', 'Omoi']) {
    await page.clock.runFor(1000);
    await expect(word).toHaveText(nextWord);
    await expectStableSpacing();
  }

  await page.clock.runFor(1100);
  await expect(word).toHaveText('Omoi');
});

test('home opens mode selection and moves to level selection', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle(/Omoi/);
  await expect(page.getByRole('heading', { name: 'Omoi v3.1', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'はじめる' }).click();

  await expect(page.getByRole('heading', { name: 'どんな話をしたい？' })).toBeVisible();
  const modeNext = page.getByRole('button', { name: '次へ' });
  await expect(modeNext).toBeDisabled();
  await expect(page.locator('input[name="mode"]')).toHaveCount(3);
  await expect(page.locator('input[name="level"]')).toHaveCount(0);
  await page.locator('label[for="modeAll"]').click();
  await expect(modeNext).toBeEnabled();
  await modeNext.click();

  await expect(page).toHaveURL(/\/level-select\.html$/);
  await finishLevelGuide(page);
  await expect(page.getByRole('heading', { name: '話の深さを選ぶ' })).toBeVisible();
  const levelNext = page.getByRole('button', { name: '次へ' });
  await expect(levelNext).toBeDisabled();
  await expect(page.locator('input[name="level"]')).toHaveCount(4);
  await expect(page.locator('#level1')).toHaveCount(0);
  await expect(page.locator('#levelPickup')).toBeVisible();
  await expect(page.locator('label[for="level2"]')).toContainText('低');
  await expect(page.locator('label[for="level3"]')).toContainText('中');
  await expect(page.locator('label[for="level4"]')).toContainText('高');
  await page.locator('label[for="level2"]').click();
  await expect(levelNext).toBeEnabled();
});

test('theme can follow the device or be set manually across pages', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');

  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(22, 24, 27)');

  await page.locator('.theme-control > summary').click();
  await page.getByRole('button', { name: 'ライト' }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');

  await page.goto('/画面/選択/select.html');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');

  await page.locator('.theme-control > summary').click();
  await page.getByRole('button', { name: '自動' }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-theme', 'light');
});

test('Astryx entry screens fit a narrow viewport and support keyboard selection', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  const checkLayout = async () => {
    const layout = await page.locator('main').evaluate(main => ({
      radius: getComputedStyle(main).getPropertyValue('--radius-full').trim(),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }));
    expect(layout.radius).toBeTruthy();
    expect(layout.overflow).toBe(false);
  };

  await checkLayout();
  await page.getByRole('link', { name: 'はじめる' }).click();
  await checkLayout();
  await page.locator('#modeStudent').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#modeAll')).toBeChecked();
  await expect(page.locator('label[for="modeAll"]')).toHaveCSS('outline-style', 'solid');
  await page.getByRole('button', { name: '次へ' }).click();
  await finishLevelGuide(page);
  await checkLayout();
});

test('trial cards match the friendship deck and leave progress untouched', async ({ page }) => {
  const deck = require('../データ/質問/level2.json');
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('omoi-progress', 'keep'));
  const trial = page.locator('#trial');
  const homeButton = page.getByRole('button', { name: 'まずは一問', exact: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const first = deck.find(q => q.id === 'bridge-032');
  await expect(page.locator('main')).not.toContainText(first.question);
  await expect(page.locator('[data-trial-id]:visible')).toHaveCount(0);
  await homeButton.click();
  await expect(trial.locator('[data-trial-id]:visible')).toHaveText(first.question);
  await trial.locator('.trial-close').click();
  await expect(homeButton).toBeFocused();
  await homeButton.click();
  await expect(trial).toBeVisible();
  await expect(trial).toContainText('理由を言わずにパス');
  const shown = new Set();
  for (let i = 0; i < 3; i++) {
    const card = trial.locator('[data-trial-id]:visible');
    const id = await card.getAttribute('data-trial-id');
    shown.add(id);
    const source = deck.find(entry => entry.id === id);
    expect(source.sensitivity).toBe(1);
    expect(source.labels).toContain('friendship');
    await expect(card).toHaveText(source.question);
    await trial.locator('summary').click();
    await trial.locator('.trial-pass').click();
    await expect(trial.locator('details')).not.toHaveAttribute('open');
  }
  expect(shown.size).toBe(3);
  await page.keyboard.press('Escape');
  await expect(homeButton).toBeFocused();
  await expect(page.locator('[data-trial-id]:visible')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBe('keep');
});

test('the desktop start button is centered in the viewport', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const start = page.getByRole('link', { name: 'はじめる' });
  for (const [width, height] of [[1024, 600], [1280, 800], [1366, 720], [1464, 765], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    const box = await start.boundingBox();
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(1);
    expect(Math.abs(box.y + box.height / 2 - height / 2)).toBeLessThan(1);
    await expect(page.locator('main')).toBeInViewport({ ratio: 1 });
  }
});

test.describe('phone home actions', () => {
  test.use({ hasTouch: true });
  test('both actions respond to taps near their edges', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const start = page.getByRole('link', { name: 'はじめる' });
    const trial = page.getByRole('button', { name: 'まずは一問' });
    for (const [width, height] of [[320, 568], [360, 640], [390, 844], [430, 932]]) {
      await page.setViewportSize({ width, height });
      const primary = await start.boundingBox();
      const secondary = await trial.boundingBox();
      expect(primary.width).toBeGreaterThanOrEqual(256);
      expect(primary.height).toBeGreaterThanOrEqual(56);
      expect(secondary.width).toBeGreaterThanOrEqual(256);
      expect(secondary.height).toBeGreaterThanOrEqual(48);
      expect(secondary.y - primary.y - primary.height).toBeGreaterThanOrEqual(12);
      await expect(page.locator('main')).toBeInViewport({ ratio: 1 });
    }
    await trial.tap({ position: { x: 12, y: 24 } });
    await expect(page.locator('#trial')).toBeVisible();
    await page.locator('.trial-close').tap();
    await start.tap({ position: { x: 12, y: 28 } });
    await expect(page).toHaveURL(/\/select\.html$/);
  });
});

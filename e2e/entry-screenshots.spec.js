const { test, expect } = require('@playwright/test');
const { finishLevelGuide, finishTeacherGuide } = require('./welcome-guide');

test('capture public Omoi entry screens', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  const capture = async name => {
    await page.mouse.move(0, 0);
    const fontsLoaded = await page.evaluate(async () => {
      await document.fonts.ready;
      const faces = [...document.fonts].filter(face => face.family.includes('Omoi Noto Sans JP'));
      return faces.length === 2 && faces.every(face => face.status === 'loaded');
    });
    expect(fontsLoaded).toBe(true);
    const body = await page.screenshot({ animations: 'disabled', fullPage: true });
    await testInfo.attach(name, { body, contentType: 'image/png' });
  };
  const setStars = async () => {
    await page.locator('.theme-control > summary').click();
    await page.getByRole('button', { name: '星空' }).click();
    await page.locator('#themeScrimRange').press('End');
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
  };
  await page.goto('/');
  await capture('home');
  await page.setViewportSize({ width: 1280, height: 800 });
  await capture('desktop');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture('home-dark');
  await page.setViewportSize({ width: 738, height: 765 });
  await capture('home-split');
  await page.setViewportSize({ width: 390, height: 844 });
  await setStars();
  await capture('home-star');
  await page.setViewportSize({ width: 1464, height: 765 });
  await capture('desktop-star');
  await page.locator('.theme-control > summary').click();
  await page.getByRole('button', { name: '表示設定を初期化' }).click();
  await page.keyboard.press('Escape');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.start-button').click();
  for (const screen of ['select', 'trial']) {
    if (screen === 'trial') await page.locator('#modeTrial').click();
    await capture(screen);
    await page.setViewportSize({ width: 1280, height: 800 });
    await capture(screen + '-pc');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 390, height: 844 });
    await capture(screen + '-dark');
    await setStars();
    await capture(screen + '-star');
    await page.setViewportSize({ width: 1464, height: 765 });
    await capture(screen + '-star-pc');
    await page.locator('.theme-control > summary').click();
    await page.getByRole('button', { name: '表示設定を初期化' }).click();
    await page.keyboard.press('Escape');
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 390, height: 844 });
  }
  await page.locator('.trial-deepen').click();
  await capture('trial-hint');
  await page.locator('#nextQuestionButton').click();
  await capture('trial-second');
  await page.locator('#nextQuestionButton').click();
  await capture('trial-last');
  await page.locator('#changeCategoryLink').click();
  await page.locator('#modeAll').click();
  await expect(page.locator('#levelPickup')).toBeEnabled();
  await capture('levels-guide');
  await page.setViewportSize({ width: 1280, height: 800 });
  await capture('levels-guide-pc');
  await page.setViewportSize({ width: 390, height: 844 });
  await finishLevelGuide(page);
  await capture('levels');
  await page.locator('label[for="level3"]').click();
  await capture('levels-selected');
  await page.setViewportSize({ width: 1280, height: 800 });
  await capture('levels-pc');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture('levels-dark');
  await setStars();
  await page.locator('label[for="level4"]').click();
  await capture('levels-star');
  await page.setViewportSize({ width: 1464, height: 765 });
  await capture('levels-star-pc');
});

test('capture custom selection, confirmation and Omoi Live settings', async ({ page }, testInfo) => {
  const capture = async (name, width = 390, height = 844) => {
    await page.setViewportSize({ width, height });
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    const body = await page.screenshot({ fullPage: true, animations: 'disabled' });
    await testInfo.attach(name, { body, contentType: 'image/png' });
  };
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/画面/選択/custom-select.html');
  await page.locator('[data-label-id="friendship"]').waitFor();
  await capture('custom-guide');
  await page.locator('#welcome-continue').click();
  await capture('custom');
  await page.locator('[data-label-id="friendship"]').click();
  await page.locator('[data-label-id="family"]').click();
  await capture('custom-selected');
  await capture('custom-pc', 1280, 800);
  await page.locator('#tabQuestions').click();
  await capture('custom-search-pc', 1280, 800);
  await page.locator('#tabLabels').click();
  await page.locator('label[for="liveMode"]').click();
  await capture('custom-live-pc', 1280, 800);
  await capture('custom-live');
  const stars = async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.locator('.theme-control > summary').click();
    await page.getByRole('button', { name: '星空' }).click();
    await page.locator('#themeScrimRange').press('End');
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
  };
  await stars();
  await capture('custom-live-star');
  await page.locator('label[for="liveMode"]').click();
  await capture('custom-star');
  await page.locator('#tabQuestions').click();
  await page.locator('#questionCategoryFilter').selectOption('school');
  await page.locator('.question-pick[data-selected=false] label').first().click();
  await page.locator('#nextButton').click();
  await page.locator('#confirmStartButton:enabled').waitFor();
  await capture('confirm-star');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.evaluate(() => localStorage.removeItem('omoi-display'));
  await page.reload();
  await page.locator('#confirmStartButton:enabled').waitFor();
  await capture('confirm');
  await capture('confirm-pc', 1280, 800);
  await page.locator('.confirm-toggle').last().click();
  await capture('confirm-expanded');
  await stars();
  await page.goto('/画面/選択/level-select.html');
  await finishLevelGuide(page);
  await page.locator('label[for="level3"]').click();
  await page.locator('label[for="liveMode"]').click();
  await capture('levels-live');
  await capture('levels-live-pc', 1280, 800);
});

test('capture the common question card from the level picker', async ({ page }, testInfo) => {
  await page.addInitScript(() => { Math.random = () => 0.999999; });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  const capture = async (name, width = 390, height = 844) => {
    await page.setViewportSize({ width, height });
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    const body = await page.screenshot({ fullPage: true, animations: 'disabled' });
    await testInfo.attach(name, { body, contentType: 'image/png' });
  };
  await page.goto('/画面/選択/level-select.html');
  await finishLevelGuide(page);
  await page.locator('label[for="level2"]').click();
  await page.locator('#nextButton').click();
  await expect(page.locator('#dialogueDepthName')).toHaveText('低');
  await capture('all-low');

  await page.locator('#changeCategoryLink').click();
  await page.locator('#confirmOkButton').click();
  await page.locator('#modeAll').click();
  await page.locator('label[for="level3"]').click();
  await page.locator('#nextButton').click();
  await page.locator('#continueLink').click();
  await expect(page.locator('#dialogueDepthName')).toHaveText('中');
  await expect(page.locator('#dialogueCard #scenarioText')).toBeVisible();
  await capture('all-question-pc', 1280, 800);
  await expect(page.locator('html')).toHaveAttribute('data-background', 'none');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-background', 'none');
  await capture('all-question-dark');
});

test('capture optional backgrounds at the initial strength', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  for (const id of ['star', 'christmas', 'sakura', 'momiji', 'hanabi']) {
    await page.emulateMedia({ colorScheme: ['star', 'hanabi', 'christmas'].includes(id) ? 'dark' : 'light' });
    await page.locator('.theme-control > summary').click();
    await page.locator(`[data-theme-background="${id}"]`).click();
    await expect(page.locator('#themeScrimRange')).toHaveValue('55');
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    const body = await page.screenshot({ animations: 'disabled', fullPage: true });
    await testInfo.attach('background-' + id, { body, contentType: 'image/png' });
  }
});

test('teacher dashboard keeps the classroom and print choices together and reopens its guide', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.goto('/画面/選択/teacher-dashboard.html?from=school');
  await finishTeacherGuide(page);
  await page.reload();
  await expect(page.getByRole('dialog')).toBeHidden();
  const choices = page.locator('.teacher-materials a');
  await expect(choices).toHaveCount(4);
  for (const [name, width, height, colorScheme] of [
    ['teacher-pc', 1280, 800, 'light'], ['teacher-tablet', 768, 1024, 'dark'],
    ['teacher-phone', 390, 844, 'light'], [null, 320, 568, 'light']
  ]) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const live = page.locator('.teacher-dashboard-action-primary');
    await expect(live).toHaveCSS('color', colorScheme === 'dark' ? 'rgb(17, 17, 17)' : 'rgb(255, 255, 255)');
    if (width >= 768) await expect(choices.last()).toBeInViewport({ ratio: 1 });
    if (name) await testInfo.attach(name, {
      body: await page.screenshot({ fullPage: true, animations: 'disabled' }), contentType: 'image/png'
    });
  }
  const guide = page.getByRole('button', { name: '授業ガイド' });
  await guide.click();
  await page.getByRole('button', { name: '授業の進め方を見る' }).click();
  await page.getByRole('button', { name: '授業ガイドを閉じる' }).click();
  await expect(guide).toBeFocused();
  await guide.click();
  await expect(page.getByRole('dialog', { name: '授業でできること' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await guide.click();
  await finishTeacherGuide(page);
  await expect(page.locator('.teacher-dashboard-action-primary')).toBeFocused();
});

const { test, expect } = require('@playwright/test');
const { finishLevelGuide } = require('./welcome-guide');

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
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture('home-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await capture('desktop');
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
  await page.locator('.start-back').click();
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

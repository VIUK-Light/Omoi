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
  await page.goto('/');
  await capture('home');
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture('home-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await capture('desktop');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.start-button').click();
  await capture('select');
  await page.locator('.trial-deepen').click();
  await capture('trial');
  await page.locator('.trial-deepen').click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await capture('select-pc');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  await capture('select-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.locator('#modeAll').click();
  await finishLevelGuide(page);
  await page.locator('label[for="level2"]').click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture('levels');
});

const { test, expect } = require('@playwright/test');
const { finishWelcome, finishLevelGuide } = require('./welcome-guide');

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
  await page.getByRole('button', {name: 'まずは一問'}).click();
  await capture('trial');
  await page.locator('.trial-close').click();
  await page.locator('.about-button').click();
  await capture('intro');
  await finishWelcome(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await capture('desktop');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.start-button').click();
  await page.locator('label[for="modeAll"]').click();
  await capture('select');
  await page.locator('#nextButton').click();
  await finishLevelGuide(page);
  await page.locator('label[for="level2"]').click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture('levels');
});

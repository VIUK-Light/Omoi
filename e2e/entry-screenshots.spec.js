const { test } = require('@playwright/test');
const { finishWelcome, finishLevelGuide } = require('./welcome-guide');

test('capture public Omoi entry screens', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  const capture = async name => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    const body = await page.screenshot({ animations: 'disabled', fullPage: true });
    await testInfo.attach(name, { body, contentType: 'image/png' });
    // One-off transfer of these public UI snapshots for the v3.1 review.
    if (process.env.GITHUB_REF === 'refs/heads/v3.1') {
      for (const chunk of body.toString('base64').match(/.{1,3000}/g)) {
        console.log('OMOI_SCREEN_' + name + ' ' + chunk);
      }
    }
  };
  await page.goto('/');
  await capture('intro');
  await page.locator('#welcome .trial-open').click();
  await capture('trial');
  await page.locator('.trial-close').click();
  await finishWelcome(page);
  await capture('home');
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

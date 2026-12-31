const { test, expect } = require('@playwright/test');

test('the dialogue menu closes by the same dots, outside, Escape and action selection', async ({ page }) => {
  await page.route('https://challenges.cloudflare.com/**', route => route.abort());
  await page.goto('/画面/対話/question.html?level=2');
  const dots = page.locator('#dialogueBar .question-tool-parent');
  const menu = page.locator('#dialogueBar .question-tool-menu');
  const checkMenu = async open => {
    await expect(page.locator('#dialogueBar details')).toHaveJSProperty('open', open);
    await expect(menu).toBeVisible({ visible: open });
  };
  for (const width of [1464, 390]) {
    await page.setViewportSize({ width, height: 760 });
    await dots.click();
    await checkMenu(true);
    await dots.click();
    await checkMenu(false);
    await dots.press('Enter');
    await checkMenu(true);
    await dots.press('Space');
    await checkMenu(false);
    await dots.click();
    await page.locator('#questionText').click();
    await checkMenu(false);
    await dots.click();
    await page.locator('#reportButton').focus();
    await page.keyboard.press('Escape');
    await checkMenu(false);
    await expect(dots).toBeFocused();
  }
  await dots.click();
  await page.locator('#reportButton').click();
  await expect(page.locator('#reportDialog')).toBeVisible();
  await checkMenu(false);
  await page.keyboard.press('Escape');
  await expect(dots).toBeFocused();
  await dots.click();
  if (await page.locator('#speakButton').isVisible()) {
    await page.locator('#speakButton').click();
    await checkMenu(false);
  }
});

test('projected questions have separate paragraphs with and without furigana', async ({ page }) => {
  await page.setViewportSize({ width: 1464, height: 760 });
  await page.goto('/画面/対話/question.html?mode=student&ids=youth-pregnancy-018,support-001&classroom=1');
  const question = page.locator('#questionText');
  const gap = question.locator('.classroom-break');
  const original = require('../データ/質問/level4.json').find(item => item.id === 'youth-pregnancy-018').question;
  await expect(question).toHaveJSProperty('textContent', original);
  for (const ruby of [false, true]) {
    if (ruby) {
      await page.locator('#furiganaSettingsSummary').click();
      await page.locator('#furiganaToggle').click();
      await page.keyboard.press('Escape');
      await expect(question.locator('ruby').first()).toBeVisible();
    }
    await expect(gap).toBeVisible();
    const bounds = await question.boundingBox();
    const scene = await page.locator('.scenario-block').boundingBox();
    expect(bounds.y - scene.y - scene.height).toBeGreaterThanOrEqual(30);
    expect((await gap.boundingBox()).height).toBeGreaterThan(12);
    await expect(page.locator('#finishButton')).toBeInViewport({ ratio: 1 });
    await page.locator('#classroomModeButton').click();
    await expect(gap).toHaveCount(0);
    await page.locator('#classroomModeButton').click();
    await expect(gap).toBeVisible();
  }
});

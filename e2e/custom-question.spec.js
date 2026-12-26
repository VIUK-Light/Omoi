const { test, expect } = require('@playwright/test');
const { finishCategoryGuide } = require('./welcome-guide');
const deck = require('./published-deck');

const first = deck.find(card => card.id === 'support-009');

async function startCustom(page) {
  // 出題順だけを固定し、選択から確認まで実際の操作を通す。
  await page.addInitScript(() => { Math.random = () => 0.9999; });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  await page.locator('#tabQuestions').click();
  for (const id of [first.id, 'support-013']) {
    const card = deck.find(q => q.id === id);
    await page.locator('#questionSearch').fill(card.question.slice(0, 8));
    await page.locator(`.question-pick:has(input[data-question-id="${id}"]) label`).click();
  }
  await page.locator('#nextButton').click();
  await expect(page.locator('#confirmTotal')).toHaveText('2問');
  await page.locator('#confirmStartButton').click();
  await expect(page.locator('#questionText')).toHaveText(first.question);
  await expect(page.locator('#scenarioText')).toHaveText(first.scenario);
  await expect(page.locator('#dialogueDepthName')).toHaveText('中');
  await expect(page.locator('#questionProgress')).toBeHidden();
  await expect(page.locator('#levelPreview, .preview-wheel')).toHaveCount(0);
}

test('custom card keeps context, direct help and navigation together', async ({ page }, testInfo) => {
  const capture = async name => {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    const body = await page.screenshot({ fullPage: true, animations: 'disabled' });
    await testInfo.attach(name, { body, contentType: 'image/png' });
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await startCustom(page);
  await capture('question');
  await page.locator('#hintButton').click();
  await expect(page.locator('#hintsPanel')).toBeVisible();
  await capture('question-hints');
  await page.locator('#detailButton').click();
  await expect(page.locator('#hintsPanel')).toBeHidden();
  await expect(page.locator('#detailPanel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#detailButton')).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.mouse.click(5, 5);
  await capture('question-pc');
  await page.locator('.question-tool-parent').click();
  await page.locator('#questionSummaryToggle').click();
  await expect(page.locator('#questionSummary')).toBeVisible();
  await expect(page.locator('.question-tool-menu')).toBeHidden();
  await page.locator('#closeSummary').click();
  await expect(page.locator('.question-tool-parent')).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.locator('.theme-control > summary').click();
  await page.getByRole('button', { name: '星空' }).click();
  await page.locator('#themeScrimRange').press('End');
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await capture('question-star');
  await page.locator('#shareButton').click();
  await expect(page.locator('#shareMenu')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await page.locator('#hintButton').click();
  await page.locator('#nextQuestionButton').click();
  await expect(page.locator('#hintsPanel')).toBeHidden();
  await expect(page.locator('#nextQuestionLabel')).toHaveText('すべての問いを終える');
  await page.locator('#previousQuestionButton').click();
  await expect(page.locator('#questionText')).toHaveText(first.question);
  await page.reload();
  await expect(page.locator('#questionText')).toHaveText(first.question);
});

test('custom card reflows in narrow, enlarged and forced-color views', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await startCustom(page);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('#nextQuestionButton')).toBeInViewport({ ratio: 1 });
  const row = await page.locator('#dialogueBar').boundingBox();
  expect(row.height).toBeLessThan(62);
  await page.emulateMedia({ forcedColors: 'active' });
  await page.locator('#furiganaSettingsSummary').click();
  await page.locator('#largeTextToggle').click();
  await page.locator('#furiganaToggle').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#questionText ruby').first()).toBeVisible();
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  await page.locator('#detailButton').click();
  await expect(page.locator('#detailPanel')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('custom cards without scenarios leave no empty scenario block', async ({ page }) => {
  await page.goto('/画面/対話/question.html?mode=custom&ids=support-002');
  await expect(page.locator('#nextQuestionButton')).toBeEnabled();
  await expect(page.locator('#dialogueDepthName')).toHaveText('低');
  await expect(page.locator('#scenarioBlock')).toHaveCSS('display', 'none');
  await expect(page.locator('#hintButton')).toBeHidden();
  await page.locator('#nextQuestionButton').click();
  await expect(page.locator('#dialogueCard')).toBeHidden();
  await expect(page.locator('#sessionComplete')).toBeVisible();
});

test('a missing custom selection has an edit link and no empty tool menu', async ({ page }) => {
  await page.goto('/画面/対話/question.html?mode=custom');
  await expect(page.locator('#questionText')).toContainText('選んだ内容が見つかりません');
  await expect(page.locator('#changeCategoryLink')).toBeVisible();
  await expect(page.locator('#dialogueBar')).toBeHidden();
  await expect(page.locator('#dialogueDepth')).toBeHidden();
});

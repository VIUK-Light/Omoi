const { test, expect } = require('@playwright/test');
const { finishTeacherGuide } = require('./welcome-guide');

async function openPrep(page) {
  await page.goto('/画面/選択/teacher-dashboard.html?from=school');
  await finishTeacherGuide(page);
  await page.getByRole('link', { name: 'Omoi Live schoolで授業を準備する' }).click();
  await expect(page.locator('#nextButton')).toBeEnabled();
  await expect(page.locator('#avoidHeavy')).toBeChecked();
  await page.evaluate(() => document.fonts.ready);
}

test('Live preparation fits each screen and updates the candidate and set sizes', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  await openPrep(page);
  async function capture(name) {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    await testInfo.attach(name, { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  }
  const next = page.locator('#nextButton');
  const standard = page.locator('.prep-default');
  await expect(standard).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#studentTotal')).toHaveText('10問');
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1024, 768], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: width === 768 ? 'dark' : 'light' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(next).toBeInViewport({ ratio: 1 });
    if (width >= 390) {
      const bottom = await page.locator('#avoidHeavyToggle').boundingBox();
      expect(bottom.y + bottom.height).toBeLessThan((await next.boundingBox()).y);
    }
    if (width === 390) await capture('live-prep-phone');
    if (width === 768) await capture('live-prep-tablet');
    if (width === 1280) await capture('live-prep-pc');
  }
  const choices = page.locator('#themeGroups input[name="theme-group"]');
  const title = standard.locator('.label-card-name');
  const accent = await title.evaluate(el => getComputedStyle(el).color);
  await expect(standard).toHaveCSS('border-color', accent);
  await choices.first().press('Space');
  await expect(choices.first()).toBeFocused();
  await expect(standard).toHaveAttribute('aria-pressed', 'false');
  await expect(title).toHaveCSS('color', accent);
  await expect(page.locator('.student-category-card:has(:checked)')).not.toHaveCSS('border-color', accent);
  await choices.nth(3).check();
  await page.locator('[data-student-level="3"]').click();
  await page.locator('[data-student-count="5"]').click();
  await expect(page.locator('#themeGroups input:checked')).toHaveCount(2);
  await expect(page.locator('#studentTotal')).toHaveText('5問');
  await capture('live-prep-selected');
  await standard.click();
  await expect(page.locator('#themeGroups input:checked')).toHaveCount(0);
  await expect(standard).toHaveAttribute('aria-pressed', 'true');
  await next.click();
  await expect(page).toHaveURL(/student-preview\.html\?.*purpose=live/);
  await expect(page.locator('.student-preview-question')).toHaveCount(5);
  await expect(page.locator('.student-preview-badge-heavy')).toHaveCount(0);
});

test('individual selection requires a choice and preserves the automatic settings on return', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openPrep(page);
  await page.locator('#themeGroups .label-card').first().click();
  await page.locator('[data-student-count="5"]').click();
  const toggle = page.locator('#togglePicker');
  const count = await page.locator('#themeGroups .label-card .label-card-count').first().innerText();
  await toggle.click();
  await expect(page.locator('#questionTopicFilter option:checked')).toContainText('学校・友達');
  await expect(page.locator('#selectAllQuestions')).toHaveText(`候補${count}をすべて選択`);
  await expect(page.locator('#countSettingsBlock')).toBeVisible();
  await expect(page.locator('[data-student-count="5"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#nextButton')).toBeDisabled();
  await expect(page.locator('#studentTotal')).toHaveText('0問');
  await page.locator('#questionSearch').fill('友達');
  await expect(page.locator('#selectAllQuestions')).toBeEnabled();
  const results = page.locator('#questionPicker .question-pick-label');
  await results.first().click();
  await results.nth(1).click();
  for (const block of ['levelSettingsBlock', 'countSettingsBlock', 'avoidHeavyToggle']) {
    await expect(page.locator('#' + block)).toBeVisible();
  }
  await expect(page.locator('#avoidHeavy')).toBeDisabled();
  await expect(page.locator('#studentTotal')).toHaveText('2問');
  await expect(page.locator('#nextButton')).toBeEnabled();
  await page.mouse.move(0, 0);
  await testInfo.attach('live-prep-picker', { body: await page.screenshot(), contentType: 'image/png' });
  await toggle.click();
  await expect(page.locator('#selectedQuestionList li')).toHaveCount(2);
  await page.locator('.selected-question-remove').first().click();
  await expect(page.locator('#studentTotal')).toHaveText('1問');
  await toggle.click();
  await page.locator('#exitIndividualMode').click();
  await expect(page.locator('#avoidHeavy')).toBeEnabled();
  await expect(page.locator('#nextButton')).toBeEnabled();
  await expect(page.locator('#themeGroups input:checked')).toHaveCount(1);
  await expect(page.locator('#studentTotal')).toHaveText('5問');
  await expect(page.locator('#avoidHeavy')).toBeChecked();
  await page.locator('#backToDashboard').click();
  await expect(page.locator('.teacher-dashboard')).toBeVisible();
});

test('Live safety controls stay usable with large type and forced colors', async ({ page }) => {
  await page.goto('/画面/選択/student-select.html?role=teacher&purpose=live&heavy=1');
  await expect(page.locator('#nextButton')).toBeEnabled();
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await page.emulateMedia({ forcedColors: 'active' });
  for (const width of [320, 720, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    for (const selector of ['#themeGroups', '#studentSummary', '#levelFilters']) {
      const box = page.locator(selector);
      expect(await box.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }
  }
  const safety = page.locator('#avoidHeavy');
  await safety.uncheck();
  await expect(page.locator('#safetyNote')).toBeVisible();
  await safety.check();
  await expect(page.locator('#safetyNote')).toBeHidden();
});

test('choosing multiple categories leaves the grid in place and examples closed', async ({ page }) => {
  await page.setViewportSize({ width: 1464, height: 760 });
  await openPrep(page);
  const cards = page.locator('#themeGroups .label-card');
  const positions = () => cards.evaluateAll(items => items.map(el => {
    const { x, y } = el.getBoundingClientRect();
    return [x, y];
  }));
  const initial = await positions();
  await cards.first().click();
  await cards.nth(2).click();
  await page.locator('[data-topic="school"]').click();
  await page.locator('[data-topic="bullying"]').click();
  expect(await positions()).toEqual(initial);
  const groups = page.locator('.prep-topics:visible');
  await expect(groups).toHaveCount(2);
  expect((await groups.first().boundingBox()).y).toBeGreaterThan((await cards.last().boundingBox()).y);
  await expect(groups.last()).toBeInViewport({ ratio: 1 });
  const examples = page.locator('.prep-topic-examples:visible');
  await expect(examples).toHaveCount(0);
  await groups.first().locator('summary').click();
  await expect(page.locator('#topic-examples-school')).toBeVisible();
  await page.locator('[data-student-level="2"]').click();
  await expect(page.locator('#topic-examples-school')).toBeVisible();
  await groups.last().locator('summary').click();
  await expect(page.locator('#topic-examples-money')).toBeVisible();
  await expect(page.locator('#topic-examples-school')).toBeHidden();
  await expect(page.locator('#themeGroups input:checked')).toHaveCount(2);
  await expect(page.locator('#nextButton')).toBeEnabled();
});

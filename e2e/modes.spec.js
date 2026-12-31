const { test, expect } = require('@playwright/test');
const { finishCategoryGuide } = require('./welcome-guide');

const deck = require('./published-deck');
const schoolCount = deck.filter(q => q.labels.includes('school')).length;

test.describe.configure({ timeout: 60000 });

const ready = { timeout: 20000 };

const customCategory = (page, label) => page.locator(`#labelList label:has(input[value="${label}"])`);
const readProgress = page => page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')));

test('removing an overlapping question applies to the selection, shared link, Live and playback', async ({ page, context }) => {
  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  await page.locator('#tabQuestions').click();
  await page.locator('#questionCategoryFilter').selectOption('school');
  const first = page.locator('#questionPicker .question-pick').first();
  const id = await first.locator('input').inputValue();
  await first.locator('label').click();
  await page.locator('#tabLabels').click();
  await customCategory(page, 'school').click();
  await page.locator('#tabQuestions').click();
  await first.locator('label').click();
  await expect(first.locator('input')).not.toBeChecked();
  await expect(page.locator('#customTotal')).toHaveText((schoolCount - 1) + '問');
  await page.locator('#nextButton').click();
  await expect(page.locator('#confirmTotal')).toHaveText((schoolCount - 1) + '問', ready);
  await expect(page.locator('#confirmExcludedCount')).toHaveText('1問');
  await expect(page.locator('#confirmQuestionCount')).toHaveText('0問');

  // 公開・入室はせず、画面から各機能に渡る内容だけを確認する。
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'share', { value: async data => { window.sharedUrl = data.url; } });
    window.OmoiLive.startLiveMode = async (_button, cards) => {
      window.liveQuestions = (await cards).map(card => card.question);
    };
  });
  await page.locator('#confirmShareButton').click();
  const recipient = await context.newPage();
  await recipient.goto(await page.evaluate(() => window.sharedUrl));
  await expect(recipient.locator('#nextQuestionButton')).toBeEnabled(ready);
  const shared = await readProgress(recipient);
  expect(shared.ids).toHaveLength(schoolCount - 1);
  expect(shared.ids).not.toContain(id);
  await recipient.close();
  const questions = require('../データ/索引/questions-index.json').questions;
  const expected = questions.filter(q => q.labels.includes('school') && q.id !== id);
  await page.locator('label[for="liveMode"]').click();
  await page.locator('#confirmStartButton').click();
  await expect.poll(() => page.evaluate(() => window.liveQuestions)).toEqual(expected.map(q => q.question));
  await page.locator('label[for="liveMode"]').click();
  await page.locator('#confirmStartButton').click();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  const regular = await readProgress(page);
  expect(regular.ids.sort()).toEqual(expected.map(q => q.id).sort());
  expect(shared.ids.sort()).toEqual(regular.ids);
});

test('an exclusion survives unrelated category edits and editing after resume', async ({ page }) => {
  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  await customCategory(page, 'school').click();
  await page.locator('#tabQuestions').click();
  await page.locator('#questionCategoryFilter').selectOption('school');
  const first = page.locator('#questionPicker .question-pick').first();
  const id = await first.locator('input').inputValue();
  await first.locator('label').click();
  await page.locator('#tabLabels').click();
  await customCategory(page, 'technology').click();
  await customCategory(page, 'technology').click();
  await expect(page.locator('#customTotal')).toHaveText((schoolCount - 1) + '問');
  await page.locator('#nextButton').click();
  await page.locator('#confirmStartButton').click();
  await page.locator('#nextQuestionButton').click();
  await page.locator('#finishButton').click();
  await page.locator('#confirmFinishButton').click();
  await page.waitForURL('**/index.html');
  await page.goto('/画面/選択/select.html');
  await page.locator('#resumeNoticeLink').click();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  const resumed = await readProgress(page);
  expect(resumed.index).toBe(1);
  expect(resumed.ids).toHaveLength(schoolCount - 1);
  expect(resumed.excludedIds).toEqual([id]);
  await page.locator('#changeCategoryLink').click();
  await page.locator('#confirmOkButton').click();
  await expect(page.locator('#customTotal')).toHaveText((schoolCount - 1) + '問', ready);
  await page.locator('#nextButton').click();
  await page.locator('#confirmStartButton').click();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  expect((await readProgress(page)).ids.sort()).toEqual(resumed.ids.sort());
});

test('custom confirmation disables start and sharing until an excluded question is restored', async ({ page }) => {
  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  await customCategory(page, 'values').click();
  await page.locator('#nextButton').click();
  await page.locator('.confirm-toggle').click();
  const remove = page.locator('.confirm-nested-remove');
  const count = await remove.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; ++i) await remove.first().click();
  await expect(page.locator('#confirmTotal')).toHaveText('0問');
  await expect(page.locator('#confirmStartButton')).toBeDisabled();
  await expect(page.locator('#confirmShareButton')).toBeDisabled();
  await page.getByRole('button', { name: '除外を解除する' }).first().click();
  await expect(page.locator('#confirmTotal')).toHaveText('1問');
  await expect(page.locator('#confirmShareButton')).toBeEnabled();
  await page.locator('#confirmStartButton').click();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  expect((await readProgress(page)).ids).toHaveLength(1);
});

test('Omoi School opens student settings and starts without a warning', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Omoi School/ }).click();
  await page.getByRole('link', { name: '生徒として使う', exact: false }).click();
  await expect(page.locator('html[data-student-select-ready="true"]')).toBeAttached(ready);
  await page.getByRole('button', { name: '設定へ進む' }).click();
  await expect(page.locator('#avoidHeavy')).toBeChecked();
  await expect(page.getByRole('heading', { name: '自分で設定する' })).toBeVisible();
  await page.locator('#quickStartButton').click();
  await expect(page).toHaveURL(/\/question\.html\?mode=student(?:&[^#]*)?$/);
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  await expect(page.locator('#sharedQuestionNotice')).toBeHidden();

  await page.reload();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  await expect(page.locator('#sharedQuestionNotice')).toBeHidden();
});

test('custom mode starts from selected categories without a warning', async ({ page }) => {
  await page.goto('/画面/選択/select.html');
  await page.locator('#modeCustom').click();
  await expect(page).toHaveURL(/\/custom-select\.html$/);
  await finishCategoryGuide(page);
  await expect(page.getByRole('heading', { name: '自分で選ぶ' })).toBeVisible();
  await expect(page.locator('#labelList input[value="school"]')).toHaveCount(1, ready);

  await page.locator('#labelList label.label-card')
    .filter({ has: page.locator('input[value="school"]') })
    .click();
  await expect(page.locator('#customTotal')).toHaveText(schoolCount + '問');
  await expect(page.locator('#customBreakdown')).toContainText('カテゴリー1件');
  await expect(page.locator('#labelSelectionSummary')).toHaveText('1件選択中');
  await expect(page.locator('#clearLabels')).toBeVisible();
  await page.locator('#nextButton').click();

  await expect(page).toHaveURL(/\/custom-confirm.html\?.*session=/);
  await expect(page.locator('#confirmStartButton')).toBeEnabled(ready);

  await page.locator('#confirmStartButton').click();
  await expect(page).toHaveURL(/\/question.html\?mode=custom&session=/);
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')));
  expect(saved.version).toBe(2);
  expect(saved.mode).toBe('custom');
  expect(saved.labels).toEqual(['school']);
});

test('custom mode can start from an individually selected question', async ({ page }) => {
  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  await expect(page.locator('#labelList input[value="school"]')).toHaveCount(1, ready);

  await page.locator('#tabQuestions').click();
  const firstQuestion = page.locator('#questionPicker .question-pick').first();
  await expect(firstQuestion).toBeVisible(ready);
  await firstQuestion.locator('label').click();

  await expect(firstQuestion).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('#questionPickerCount')).toHaveText('1問');
  await expect(page.locator('#openSelectedQuestions')).toBeVisible();
  await expect(page.locator('.selected-question-item')).toHaveCount(1);
  await expect(page.locator('#customTotal')).toHaveText('1問');
  await expect(page.locator('#customBreakdown')).toContainText('個別1問');
  await expect(page.locator('#nextButton')).toBeEnabled();
  await page.locator('#nextButton').click();

  await expect(page).toHaveURL(/\/custom-confirm.html\?.*session=/);
  await expect(page.locator('#confirmStartButton')).toBeEnabled(ready);

  await page.locator('#confirmStartButton').click();
  await expect(page).toHaveURL(/\/question.html\?mode=custom&session=/);
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')));
  expect(saved.labels).toEqual([]);
  expect(saved.selectedIds).toHaveLength(1);
});

test('the question picker filters by words and level and keeps a selected list', async ({ page }) => {
  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  await expect(page.locator('#labelList input[value="school"]')).toHaveCount(1, ready);

  await page.locator('#tabQuestions').click();
  await expect(page.locator('#questionsPanel')).toBeVisible();
  await expect(page.locator('#questionPickerStatus')).toContainText(deck.length + '問', ready);

  const search = page.locator('#questionSearch');
  await search.fill('いじめ');
  const firstQuestion = page.locator('#questionPicker .question-pick').first();
  await expect(firstQuestion).toBeVisible();

  await page.locator('[data-level-filter="2"]').click();
  await expect(page.locator('[data-level-filter="2"]')).toHaveAttribute('aria-pressed', 'true');
  const badges = page.locator('#questionPicker .level-badge');
  expect(await badges.count()).toBeGreaterThan(0);
  for (const text of await badges.allTextContents()) {
    expect(text).toBe('低');
  }

  await firstQuestion.locator('label').click();
  await expect(firstQuestion).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('.selected-question-item')).toHaveCount(1);
  await expect(page.locator('#questionPickerCount')).toHaveText('1問');

  await page.locator('#tabLabels').click();
  await page.locator('#labelList label.label-card')
    .filter({ has: page.locator('input[value="school"]') })
    .click();
  await page.locator('#tabQuestions').click();

  // カテゴリーで選んだ問いは、個別選択タブでも選択済みとして表示される。
  await expect(firstQuestion).toHaveAttribute('data-selected', 'true');
  await expect(firstQuestion).toContainText('カテゴリーに含む');
  await expect(page.locator('#questionPickerHint')).toBeVisible();
  await expect(page.locator('#customBreakdown')).toContainText('カテゴリー1件');

  const totalBefore = await page.locator('#customTotal').textContent();
  const totalNumber = Number(totalBefore.replace('問', ''));
  await firstQuestion.locator('label').click();
  await expect(firstQuestion).toHaveAttribute('data-selected', 'false');
  await expect(firstQuestion).toContainText('カテゴリーから除外');
  await expect(page.locator('#customTotal')).toHaveText(`${totalNumber - 1}問`);

  await firstQuestion.locator('label').click();
  await expect(firstQuestion).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('#customTotal')).toHaveText(`${totalNumber}問`);

  // カテゴリーを外すと、個別に選んでいた問いだけが残る。
  await page.locator('#tabLabels').click();
  await page.locator('#labelList label.label-card')
    .filter({ has: page.locator('input[value="school"]') })
    .click();
  await expect(page.locator('#customTotal')).toHaveText('1問');
  await expect(page.locator('#customBreakdown')).toContainText('個別1問');
  await expect(page.locator('#questionPickerHint')).toBeHidden();
  await page.locator('#tabQuestions').click();

  await page.locator('[data-level-filter="all"]').click();
  await search.fill('血のつながり');
  await expect(page.locator('#questionPickerStatus')).not.toHaveAttribute('data-empty', 'true');
  await expect(page.locator('#questionPicker input[data-question-id="l4-relationship-002"]')).toHaveCount(1);

  await search.fill('存在しない語句xyz');
  await expect(page.locator('#questionPickerStatus')).toHaveAttribute('data-empty', 'true');
  await expect(page.locator('#questionPickerStatus')).toContainText('一致する問いがありません');
});

test('category selection pre-checks its questions in the individual picker', async ({ page }) => {
  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  await expect(page.locator('#labelList input[value="school"]')).toHaveCount(1, ready);

  await page.locator('#labelList label.label-card')
    .filter({ has: page.locator('input[value="school"]') })
    .click();

  const categoryTotal = Number((await page.locator('#customTotal').textContent()).replace('問', ''));
  expect(categoryTotal).toBeGreaterThan(1);

  await page.locator('#tabQuestions').click();
  await page.locator('#questionCategoryFilter').selectOption('school');
  await expect(page.locator('#questionPickerHint')).toBeVisible();

  const pick = page.locator('#questionPicker .question-pick').first();
  await expect(pick).toHaveAttribute('data-selected', 'true');
  await expect(pick.locator('input[type="checkbox"]')).toBeChecked();
  await expect(pick).toContainText('カテゴリーに含む');

  // チェックを外すと、その問いだけが出題から外れる。
  await pick.locator('label').click();
  await expect(pick).toHaveAttribute('data-selected', 'false');
  await expect(pick).toContainText('カテゴリーから除外');
  await expect(page.locator('#customTotal')).toHaveText(`${categoryTotal - 1}問`);

  await page.locator('#openSelectedQuestions').click();
  await expect(page.locator('.selected-question-item')).toHaveCount(categoryTotal - 1);
  await expect(page.locator('.selected-question-tag')).toHaveCount(categoryTotal - 1);
  await page.locator('#closeSelectedQuestions').click();

  // もう一度チェックすると選択状態に戻る。
  await pick.locator('label').click();
  await expect(pick).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('#customTotal')).toHaveText(`${categoryTotal}問`);
  await expect(page.locator('#nextButton')).toBeEnabled();
});

test('custom selection fits 320px and keeps the action bar visible', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('#labelList input[value="school"]')).toHaveCount(1, ready);

  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const actionBar = page.locator('.custom-action-bar');
  await expect(actionBar).toBeVisible();
  const bottom = await actionBar.evaluate(element =>
    Math.round(element.getBoundingClientRect().bottom));
  expect(bottom).toBe(800);

  await page.locator('#tabQuestions').click();
  await expect(page.locator('#questionSearch')).toBeVisible();
  await expect(page.locator('[data-level-filter="all"]')).toBeVisible();

  await page.locator('#questionPicker .question-pick').first().locator('label').click();
  await expect(page.locator('.selected-question-item')).toHaveCount(1);
  const pickerOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(pickerOverflow).toBeLessThanOrEqual(0);

  await page.locator('#openSelectedQuestions').click();
  await page.locator('.selected-question-remove').click();
  await expect(page.locator('#openSelectedQuestions')).toBeHidden();

  await page.locator('#tabLabels').click();
  await page.locator('#labelList label.label-card')
    .filter({ has: page.locator('input[value="school"]') })
    .click();
  await expect(page.locator('#nextButton')).toBeEnabled();
  await expect(actionBar).toBeVisible();
});

test('custom links keep original indices and include the last v3.02 question', async ({ page }) => {
  const { encodeSharePayload } = require('../スクリプト/question-share.js');
  const { questions } = require('../データ/索引/question-filter-index.json');
  for (const indices of [[80], [80, 748, 749, 832, 1019], questions.map(q => q.index)]) {
    await page.goto('/画面/対話/question.html?mode=custom&sel=' + encodeSharePayload(indices));
    await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
    const ids = await page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')).ids);
    expect(ids.sort()).toEqual(indices.map(index => questions[index].id).sort());
  }
});

const noCustomPreview = page => expect(page.locator(
  '#levelPreview, .preview-wheel, .empty-preview, script[src*="selection-preview"]'
)).toHaveCount(0);

test('custom selection skips previews, counts distinct questions and preserves Live when editing', async ({ page }) => {
  const roomRequests = [];
  page.on('request', request => {
    if (request.url().includes('/api/rooms')) roomRequests.push(request.url());
  });
  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  const labels = ['friendship', 'family'];
  for (const label of labels) await customCategory(page, label).click();
  await noCustomPreview(page);
  const toggle = page.locator('#liveMode');
  await toggle.check();
  await noCustomPreview(page);
  await page.locator('#nextButton').click();
  await expect(page.locator('#confirmStartButton')).toBeEnabled();
  await noCustomPreview(page);
  await expect(toggle).toBeChecked();
  const pool = deck.filter(q => q.labels.some(label => labels.includes(label)));
  const total = page.locator('#confirmTotal');
  await expect(total).toHaveText(pool.length + '問');
  await expect(page.locator('#confirmOverlap')).toBeVisible();
  for (const [i, id] of ['lowCount', 'midCount', 'highCount'].entries()) {
    await expect(page.locator('#' + id)).toHaveText(pool.filter(q => q.level === i + 2).length + '問');
  }
  await page.locator('.confirm-toggle').first().click();
  await page.locator('.confirm-nested-remove').first().click();
  await expect(total).toHaveText((pool.length - 1) + '問');
  await page.getByRole('button', { name: '除外を解除する' }).first().click();
  await expect(total).toHaveText(pool.length + '問');
  await toggle.uncheck();
  await noCustomPreview(page);
  await page.locator('#confirmEditLink').click();
  for (const label of labels) await expect(customCategory(page, label).locator('input')).toBeChecked();
  await expect(toggle).not.toBeChecked();
  expect(roomRequests).toEqual([]);
});

test('custom picker and confirmation keep the primary action in view while browsing', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  const sizes = [[320, 568], [390, 844], [768, 1024], [1024, 640], [1280, 800]];
  const category = customCategory(page, 'values');
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await category.click();
    await expect(category).toBeInViewport({ ratio: 0.98 });
    await expect(page.locator('#nextButton')).toBeInViewport({ ratio: 1 });
    await category.click();
  }
  await category.click();
  await page.locator('#nextButton').click();
  const start = page.locator('#confirmStartButton');
  await expect(start).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    const list = await page.locator('.confirm-selection').boundingBox();
    const controls = await page.locator('.confirm-controls').boundingBox();
    if (width >= 960) expect(controls.x).toBeGreaterThan(list.x + list.width);
    else expect(controls.y).toBeGreaterThan(list.y + list.height);
    const position = await start.boundingBox();
    for (const open of [true, false]) {
      await page.locator('.confirm-toggle').click();
      await expect(page.locator('.confirm-toggle')).toHaveAttribute('aria-expanded', String(open));
      await expect(start).toBeInViewport({ ratio: 1 });
      expect(await start.boundingBox()).toEqual(position);
      expect(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight])).toEqual([width, height]);
    }
  }
  await page.locator('.confirm-category-head .confirm-remove').click();
  await expect(start).toBeDisabled();
  await expect(page.locator('#confirmShareButton')).toBeDisabled();
  await expect(page.locator('#confirmEmpty')).toBeVisible();
});

test('custom selection reflows for enlarged text and shows native checks in forced colors', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' });
  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  const school = customCategory(page, 'school');
  await school.click();
  await expect(school.locator('input')).toBeChecked();
  await expect(school.locator('input')).toHaveCSS('appearance', 'auto');
  const first = await school.boundingBox();
  const second = await customCategory(page, 'bullying').boundingBox();
  expect(second.y).toBeGreaterThan(first.y + first.height);
  for (const live of [false, true]) {
    await page.locator('#liveMode').setChecked(live);
    await noCustomPreview(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  }
  await page.locator('#nextButton').click();
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  await page.locator('.confirm-toggle').click();
  await expect(page.locator('#liveMode')).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

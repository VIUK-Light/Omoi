const { test, expect } = require('@playwright/test');
const { finishTeacherGuide, openTeacherDashboard, openStudentSettings } = require('./welcome-guide');

const deck = require('./published-deck');
const light = deck.filter(q => q.sensitivity !== 4);
const lightCount = light.length;
const studentCount = deck.filter(q => q.labels.includes('student')).length;
const lightStudentCount = light.filter(q => q.labels.includes('student')).length;
const classroomTopics = new Set(['school', 'bullying', 'friendship', 'family', 'care', 'romance', 'media',
  'technology', 'privacy', 'politics', 'environment', 'culture', 'ethics', 'crime']);
const classroomCount = light.filter(q => q.labels.some(label => classroomTopics.has(label))).length;

test.describe.configure({ timeout: 60000 });

const ready = { timeout: 20000 };

async function waitForStudentSelect(page) {
  await expect(page.locator('html[data-student-select-ready="true"]')).toBeAttached(ready);
}

async function openSettings(page, role = 'teacher') {
  await page.goto('/画面/選択/student-select.html');
  await waitForStudentSelect(page);
  await expect(page.locator('[data-student-role="student"]')).toBeVisible(ready);
  if (role === 'teacher') {
    await openTeacherDashboard(page);
    await page.getByRole('link', { name: '授業の準備' }).click();
  } else {
    await openStudentSettings(page);
  }
  await expect(page.locator('#themeGroups input[name="theme-group"]')).toHaveCount(7, ready);
  await expect(page.locator('#studentTotal')).not.toHaveText('—', ready);
}

async function chooseTheme(page, id) {
  await page.locator('#themeGroups label.label-card')
    .filter({ has: page.locator(`input[data-topic-ids*="${id}"]`) })
    .click();
}

test('the teacher picker keeps its filters when a first check precedes select all', async ({ page }) => {
  await page.goto('/画面/選択/teacher-dashboard.html');
  await finishTeacherGuide(page);
  await page.getByRole('link', { name: 'Omoi Live schoolの問いを選ぶ' }).click();
  await expect(page.locator('#avoidHeavy')).toBeChecked(ready);
  await page.locator('#togglePicker').click();
  const choices = page.locator('#questionPicker .question-pick');
  await expect(page.locator('#questionPickerStatus')).toContainText(lightCount + '問中');
  await choices.first().locator('label').click();
  await page.locator('#selectAllQuestions').click();
  await expect(page.locator('#studentTotal')).toHaveText(lightCount + '問');
  await page.locator('#nextButton').click();
  await expect(page.locator('.student-preview-item')).toHaveCount(lightCount, ready);
  await expect(page.locator('.student-preview-badge-heavy')).toHaveCount(0);
  await page.locator('#backLink').click();
  await expect(page.locator('#avoidHeavy')).toBeChecked(ready);
  await page.locator('#togglePicker').click();
  await expect(page.locator('#questionPickerStatus')).toContainText(lightCount + '問中');
});

test('classroom mode keeps the depth filter and avoids heavy additions after a light individual choice', async ({ page }) => {
  await page.goto('/画面/選択/student-select.html?role=teacher');
  await expect(page.locator('#studentTotal')).toHaveText('10問', ready);
  await page.locator('[data-student-level="2"]').click();
  await page.locator('#togglePicker').click();
  await page.locator('#questionPicker .question-pick label').first().click();
  await page.locator('#classroomStart').check();
  await expect(page.locator('#avoidHeavy')).toBeChecked();
  await page.locator('#selectAllQuestions').click();
  const allowed = indexedQuestions.filter(q => q.level === 2 && q.sensitivity !== 4);
  await expect(page.locator('#studentTotal')).toHaveText(allowed.length + '問');
  await page.locator('#nextButton').click();
  await expect(page.locator('.student-preview-item')).toHaveCount(allowed.length, ready);
  expect(orderedIds(page.url())).toEqual(allowed.map(q => q.id));
  await page.locator('#backLink').click();
  await expect(page.locator('[data-student-level="2"]')).toHaveAttribute('aria-pressed', 'true', ready);
  await page.locator('#togglePicker').click();
  await expect(page.locator('#selectAllQuestions')).toHaveText(`候補${allowed.length}問の選択をすべて解除`);
});

test('removing the last question keeps the classroom preview empty on reload', async ({ page }) => {
  await page.goto('/画面/選択/student-select.html?role=teacher&purpose=live&heavy=1');
  await page.locator('#togglePicker').click();
  await page.locator('#questionPicker .question-pick label').first().click();
  await page.locator('#nextButton').click();
  await expect(page.locator('#previewTotal')).toHaveText('1問', ready);
  await page.locator('.student-preview-remove').click();
  await expect(page.locator('#previewTotal')).toHaveText('0問');
  await page.reload();
  await expect(page.locator('#previewTotal')).toHaveText('0問', ready);
  for (const id of ['classroomLiveStart', 'printButton', 'shareButton', 'startButton']) {
    await expect(page.locator('#' + id)).toBeDisabled();
  }
  await page.locator('#backLink').click();
  await expect(page.locator('#avoidHeavy')).toBeChecked(ready);
  await expect(page.locator('#individualModeNotice')).toBeHidden();
});

test('an empty teacher set stays empty in settings until an explicit manual or automatic choice', async ({ page }) => {
  for (const source of ['ids=support-001', 'count=5&heavy=1']) {
    const manual = source.startsWith('ids=');
    await page.goto('/画面/選択/student-preview.html?mode=student&role=teacher&purpose=worksheet&' + source);
    for (let i = manual ? 1 : 5; i > 0; i--) await page.locator('.student-preview-remove').first().click();
    await expect(page.locator('#previewTotal')).toHaveText('0問');
    if (!manual) await page.reload();
    await expect(page.locator('#previewTotal')).toHaveText('0問', ready);
    await page.locator('#backLink').click();
    await expect(page.locator('#studentTotal')).toHaveText('0問', ready);
    await page.reload();
    await expect(page.locator('#studentTotal')).toHaveText('0問', ready);
    await expect(page.locator('#nextButton')).toBeDisabled();
    await expect(page.locator('[data-student-count][aria-pressed="true"]')).toHaveCount(0);
    if (manual) {
      await page.locator('#togglePicker').click();
      await page.locator('#questionPicker .question-pick label').first().click();
    } else {
      await expect(page.locator('#avoidHeavy')).toBeChecked();
      await page.locator('[data-student-count="5"]').click();
    }
    await page.locator('#nextButton').click();
    await expect(page.locator('#previewTotal')).toHaveText(manual ? '1問' : '5問', ready);
  }
});

test('returning to teacher settings keeps just the remaining questions after a removal', async ({ page }) => {
  for (const source of ['ids=support-001,support-002,support-003', 'count=5&heavy=1']) {
    await page.goto('/画面/選択/student-preview.html?mode=student&role=teacher&' + source);
    await page.locator('.student-preview-remove').first().click();
    const remaining = orderedIds(page.url());
    expect(remaining).toHaveLength(source.startsWith('ids=') ? 2 : 4);
    await page.locator('#backLink').click();
    await expect(page.locator('#selectedQuestionList li')).toHaveCount(remaining.length, ready);
    await page.locator('#nextButton').click();
    await expect(page.locator('.student-preview-item')).toHaveCount(remaining.length, ready);
    expect(orderedIds(page.url())).toEqual(remaining);
  }
});

test('student filters can retry after the first index request fails', async ({ page }) => {
  let attempts = 0;
  await page.route('**/question-filter-index.json', route => ++attempts === 1
    ? route.fulfill({ status: 503, body: '' }) : route.continue());
  await page.goto('/画面/選択/student-select.html?role=teacher&purpose=live&heavy=1');
  await expect(page.locator('#nextButton')).toBeDisabled();
  await page.locator('#retryLoadButton').click();
  await expect(page.locator('#nextButton')).toBeEnabled();
  expect(attempts).toBe(2);
  await expect(page.locator('#retryLoadButton')).toBeHidden();
  await expect(page.locator('#avoidHeavy')).toBeChecked();
});

test('student quick start and the safety note reflect the same avoid-heavy setting', async ({ page }) => {
  await openSettings(page, 'student');
  await expect(page.locator('#safetyNote')).toBeVisible();
  await page.locator('#avoidHeavy').check();
  await expect(page.locator('#safetyNote')).toBeHidden();
  await expect(page.locator('#quickStartDescription')).toContainText(lightStudentCount + '問');
  await expect(page.locator('#studentBreakdown')).toContainText('重い内容を除外');
  await page.locator('#avoidHeavy').uncheck();
  await expect(page.locator('#safetyNote')).toBeVisible();
  await expect(page.locator('#quickStartDescription')).toContainText(studentCount + '問');
  await page.locator('#avoidHeavy').check();
  await page.locator('#quickStartButton').click();
  await expect(page.locator('#questionProgress')).toHaveText('1 / ' + lightStudentCount, ready);
});

test('quick start opens all student questions without a settings detour', async ({ page }) => {
  await page.goto('/画面/選択/student-select.html');
  await expect(page).toHaveURL(/\/student-select\.html$/);
  await expect(page.getByRole('heading', { name: '使うのは？' })).toBeVisible();
  await waitForStudentSelect(page);

  await openStudentSettings(page);
  await expect(page.getByRole('heading', { name: '自分で設定する' })).toBeVisible();
  await page.locator('#quickStartButton').click();
  await expect(page).toHaveURL(/\/question\.html\?mode=student/);
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  await expect(page.locator('#questionProgress')).toHaveText('1 / ' + studentCount);
  await expect(page.locator('#sharedQuestionNotice')).toBeHidden();

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')));
  expect(saved.version).toBe(3);
  expect(saved.mode).toBe('student');
  expect(saved.ids).toHaveLength(studentCount);
  expect(saved.student.source).toBe('default');
});

test('category, level, count, heavy and classroom settings reach the question URL', async ({ page }) => {
  await openSettings(page);

  await chooseTheme(page, 'bullying');
  await page.locator('[data-student-level="2"]').click();
  await page.locator('[data-student-count="5"]').click();
  await page.locator('#avoidHeavy').check();
  await page.locator('#classroomStart').check();

  await expect(page.locator('#studentTotal')).toHaveText('5問');
  const candidates = light.filter(q => q.level === 2 && q.labels.some(label => ['school', 'bullying', 'friendship'].includes(label)));
  await expect(page.locator('#studentBreakdown')).toHaveText(`候補${candidates.length}問から出題`);

  await page.locator('#nextButton').click();
  await expect(page).toHaveURL(/\/student-preview\.html\?mode=student/);
  await expect(page.getByRole('heading', { name: '授業の準備' })).toBeVisible();
  await expect(page.locator('#previewTotal')).toHaveText('5問');
  await expect(page.locator('.student-preview-item')).toHaveCount(5);
  await page.getByRole('radio', { name: /Omoi Live/ }).check();
  await expect(page.getByRole('button', { name: 'Omoi Live schoolで授業を始める' })).toBeEnabled();

  await page.getByRole('radio', { name: /通常/ }).check();
  await page.locator('#startButton').click();
  await expect(page).toHaveURL(/\/question\.html\?mode=student/);
  const url = new URL(page.url());
  expect(url.searchParams.get('ids')).toBeTruthy();
  expect(url.searchParams.get('classroom')).toBe('1');

  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  await expect(page.locator('.question-screen')).toHaveClass(/classroom-mode/);
  await expect(page.locator('#questionProgress')).toHaveText('1 / 5');

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')));
  expect(saved.version).toBe(3);
  expect(saved.classroom).toBe(true);
  expect(saved.student.source).toBe('selection');
  expect(saved.ids).toHaveLength(5);
});

test('a category shows its themes and can be narrowed to one of them', async ({ page }) => {
  await openSettings(page);
  const card = page.locator('#themeGroups .label-card').filter({ hasText: 'お金・経済・仕事' });
  const topics = page.locator('#topics-money');
  const topic = id => topics.locator(`[data-topic="${id}"]`);
  const total = (...ids) => light.filter(q => q.labels.some(label => ids.includes(label))).length;
  await expect(card).toHaveAttribute('title', 'お金、経済・税・社会保障、仕事');
  await expect(topics).toBeHidden();

  await chooseTheme(page, 'economy');
  await expect(topic('')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#studentBreakdown')).toHaveText(`候補${total('money', 'economy', 'work')}問から出題`);
  await topic('economy').click();
  await expect(topic('economy')).toBeFocused();
  await expect(topic('')).toHaveAttribute('aria-pressed', 'false');
  await expect(card.locator('.label-card-count')).toHaveText(total('economy') + '問');
  await expect(page.locator('#studentBreakdown')).toHaveText(`候補${total('economy')}問から出題`);
  await topic('money').click();
  await expect(page.locator('#studentBreakdown')).toHaveText(`候補${total('money', 'economy')}問から出題`);
  await topic('money').click();
  await topic('economy').click();
  await expect(topic('')).toHaveAttribute('aria-pressed', 'true');
  await topic('economy').click();

  await page.locator('[data-student-count="all"]').click();
  await page.locator('#nextButton').click();
  await expect(page.locator('.student-preview-item')).toHaveCount(total('economy'), ready);
  const byId = new Map(deck.map(q => [q.id, q]));
  expect(orderedIds(page.url()).every(id => byId.get(id).labels.includes('economy'))).toBe(true);
  await page.locator('#backLink').click();
  await expect(topic('economy')).toHaveAttribute('aria-pressed', 'true', ready);
  await expect(topic('money')).toHaveAttribute('aria-pressed', 'false');

  await page.locator('#togglePicker').click();
  await expect(page.locator('#questionTopicFilter option:checked')).toContainText('経済・税・社会保障');
});

test('selected categories show real example questions that follow the settings', async ({ page }) => {
  await openSettings(page);
  const level = value => page.locator(`[data-student-level="${value}"]`);
  const examples = id => page.locator(`#topic-examples-${id} > span`);
  // 選んである例は、どれも実在して、そのテーマに入っている。
  const source = await page.evaluate(() => fetch('/スクリプト/student-select.js').then(r => r.text()));
  const picked = source.match(/const themeExamples = \{([\s\S]*?)\n    \};/)[1];
  const rows = [...picked.matchAll(/(\w+): \[(.*?)\]/g)];
  expect(rows).toHaveLength(22);
  for (const [, theme, ids] of rows) {
    for (const [, id] of ids.matchAll(/"(.*?)"/g)) {
      const question = deck.find(q => q.id === id);
      expect(question?.labels, id).toContain(theme);
      expect(question.sensitivity, id).not.toBe(4);
    }
  }

  await chooseTheme(page, 'economy');
  for (const id of ['money', 'economy', 'work']) await expect(examples(id)).toHaveCount(1);
  await page.locator('[data-topic="economy"]').click();
  await expect(examples('economy')).toHaveCount(3);
  await expect(examples('money')).toHaveCount(1);
  await level(3).click();
  await page.locator('#topics-money summary').click();
  await expect(examples('economy').first()).toBeVisible();
  const texts = await examples('economy').allInnerTexts();
  expect(texts.every(text => light.some(q => q.question === text && q.level === 3 && q.labels.includes('economy')))).toBe(true);
  await level(3).click();
  await chooseTheme(page, 'values');
  await expect(examples('values')).toHaveCount(3);
  await expect(page.locator('div[data-topic="values"]')).toBeVisible();
});

test('individual question selection starts an exact deck and survives a reload', async ({ page }) => {
  await openSettings(page, 'teacher');
  await page.locator('#classroomStart').uncheck();

  await expect(page.locator('#togglePicker')).toBeVisible();
  await expect(page.locator('#pickerBody')).toBeHidden();
  await page.locator('#togglePicker').click();
  await expect(page.locator('#pickerBody')).toBeVisible();
  await page.locator('#questionSearch').fill('いじめ');
  await expect(page.locator('#questionPicker .question-pick').first()).toBeVisible(ready);

  const first = page.locator('#questionPicker .question-pick').nth(0);
  const second = page.locator('#questionPicker .question-pick').nth(1);
  await first.locator('label').click();
  await second.locator('label').click();
  await page.locator('#togglePicker').click();

  await expect(page.locator('#selectedQuestionsSection')).toBeVisible();
  await expect(page.locator('#selectedQuestionsStatus')).toContainText('2問');
  await expect(page.locator('#studentTotal')).toHaveText('2問');
  await expect(page.locator('#studentBreakdown')).toHaveText('個別に選んだ問い');

  await page.locator('#nextButton').click();
  await expect(page).toHaveURL(/\/student-preview\.html\?mode=student/);
  await expect(page.locator('.student-preview-item')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Omoi Live schoolで授業を始める' })).toBeHidden();
  await page.locator('#startButton').click();
  await expect(page).toHaveURL(/\/question\.html\?mode=student/);
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  await expect(page.locator('#questionProgress')).toHaveText('1 / 2');
  const firstQuestion = await page.locator('#questionText').innerText();

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')));
  expect(saved.version).toBe(3);
  expect(saved.ids).toHaveLength(2);
  expect(saved.student.source).toBe('selection');

  await page.reload();
  await expect(page.locator('#questionText')).toHaveText(firstQuestion, ready);
  await expect(page.locator('#questionProgress')).toHaveText('1 / 2');
});

test('the settings screen restores the saved student session for editing', async ({ page }) => {
  await openSettings(page, 'student');

  await chooseTheme(page, 'bullying');
  await page.locator('[data-student-level="2"]').click();
  await page.locator('[data-student-count="5"]').click();
  await page.locator('#avoidHeavy').check();
  await page.locator('#nextButton').click();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);

  await expect(page.locator('#changeCategoryLink')).toHaveText('← 設定を変える');
  await page.locator('#changeCategoryLink').click();
  await page.locator('#confirmOkButton').waitFor();
  await page.locator('#confirmOkButton').click();
  await expect(page).toHaveURL(/\/student-select\.html\?.*edit=1/);
  await expect(page.locator('#themeGroups input[name="theme-group"]')).toHaveCount(7, ready);

  await expect(page.locator('#themeGroups input[data-topic-ids*="bullying"]')).toBeChecked();
  await expect(page.locator('[data-student-level="2"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-student-count="5"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#avoidHeavy')).toBeChecked();
  await expect(page.locator('.student-picker-block')).toBeHidden();
});

test('teacher settings wait for filters before accepting a change to classroom mode', async ({ page }) => {
  let releaseIndex;
  const gate = new Promise(resolve => { releaseIndex = resolve; });
  await page.route('**/question-filter-index.json', async route => {
    await gate;
    await route.continue();
  });
  const classroom = page.locator('#classroomStart');
  try {
    await page.goto('/画面/選択/student-select.html?role=teacher&heavy=1&classroom=1');
    await expect(classroom).toBeChecked();
    await expect(classroom).toBeDisabled();
    await expect(page.locator('#avoidHeavy')).toBeDisabled();
  } finally {
    releaseIndex();
  }
  await expect(classroom).toBeEnabled(ready);
  await expect(page.locator('#avoidHeavy')).toBeEnabled();
  await classroom.uncheck();
  await page.locator('#nextButton').click();
  await expect(page).toHaveURL(/student-preview\.html/);
  expect(new URL(page.url()).searchParams.has('classroom')).toBe(false);
  expect(new URL(page.url()).searchParams.get('heavy')).toBe('1');
});

test('editing a lesson after reload returns the teacher to the dashboard and School', async ({ page }) => {
  await page.goto('/school/');
  await page.getByRole('link', { name: /先生として使う/ }).click();
  await finishTeacherGuide(page);
  await page.getByRole('link', { name: '授業の準備' }).click();
  // 授業モードは設定へのリンクを隠すので、切って確かめる。
  await page.locator('#classroomStart').uncheck();
  await chooseTheme(page, 'bullying');
  await page.locator('[data-student-count="5"]').click();
  await page.locator('#nextButton').click();
  await page.locator('#startButton').click();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  await page.reload();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  await page.locator('#changeCategoryLink').click();
  await page.locator('#confirmOkButton').click();
  await expect(page.locator('#themeGroups input[data-topic-ids*="bullying"]')).toBeChecked(ready);
  await expect(page.locator('[data-student-count="5"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#togglePicker')).toBeVisible();
  await page.locator('#backToDashboard').click();
  await page.getByRole('link', { name: /使う人を選び直す/ }).click();
  await expect(page).toHaveURL('/school/');
});

test('student tabs and the teacher preparation controls stay separate', async ({ page }) => {
  await page.goto('/画面/選択/student-select.html');
  await expect(page.getByRole('heading', { name: '使うのは？' })).toBeVisible(ready);
  await waitForStudentSelect(page);

  await openStudentSettings(page);
  await expect(page.locator('#themeGroups input[name="theme-group"]')).toHaveCount(7, ready);
  await expect(page.locator('.student-picker-block')).toBeHidden();
  await expect(page.locator('#tabQuestions')).toBeVisible();
  await expect(page.locator('#togglePicker')).toBeHidden();

  await page.locator('#backToRole').click();
  await expect(page.getByRole('heading', { name: '使うのは？' })).toBeVisible();
  await openTeacherDashboard(page);
  await expect(page.getByRole('heading', { name: '教師向けダッシュボード', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '授業の準備' }).click();
  await expect(page.locator('#togglePicker')).toBeVisible();
  await expect(page.locator('#pickerBody')).toBeHidden();
  await page.locator('#togglePicker').click();
  await expect(page.locator('#pickerBody')).toBeVisible();
});

test('the teacher dashboard links to the question database and official help', async ({ page }) => {
  await page.goto('/画面/選択/student-select.html');
  await openTeacherDashboard(page);
  const dashboardHeading = page.getByRole('heading', { name: '教師向けダッシュボード', exact: true });
  await expect(dashboardHeading).toBeVisible();
  const help = page.getByRole('link', { name: 'VIUK-Light公式Omoiのドキュメントを開く' });
  await expect(help).toHaveAttribute('href', 'https://viuk-light.org/omoi-docs.html');

  await page.getByRole('link', { name: '質問データベースを開く' }).click();
  await expect(page).toHaveURL(/\/database\.html\?from=teacher$/);
  await expect(page.getByRole('heading', { name: '質問データベース' })).toBeVisible();
  await expect(page.locator('#dbSearch')).toBeVisible();
  await page.getByRole('link', { name: /教師向けダッシュボードへ/ }).click();
  await expect(dashboardHeading).toBeVisible();
});

test('the teacher dashboard opens a worksheet and returns to the same set', async ({ page }) => {
  await page.goto('/画面/選択/student-select.html');
  await openTeacherDashboard(page);
  await page.getByRole('link', { name: 'ワークシートを印刷する' }).click();
  await expect(page.getByRole('heading', { name: 'ワークシートの問いを選ぶ' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'セットを確認する' })).toBeEnabled();
  // Live と同じ準備画面で、今の選び方と「問いを個別に選ぶ」が最初から見える。
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('.prep-default')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#studentBreakdown')).toHaveText(/^候補\d+問からおまかせ$/);
  await expect(page.locator('#safetyNote')).toContainText('印刷する前に');
  for (const name of ['問いを個別に選ぶ', 'セットを確認する']) {
    await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  }
  await expect(page.locator('#classroomToggle')).toBeHidden();
  await page.locator('[data-student-count="5"]').click();
  await page.getByRole('button', { name: 'セットを確認する' }).click();
  await expect(page.locator('.student-preview-question')).toHaveCount(5);
  await page.locator('.student-preview-remove').nth(1).click();
  const questions = await page.locator('.student-preview-question').allTextContents();
  await page.getByRole('button', { name: 'ワークシートを確認する' }).click();
  await expect(page).toHaveURL(/\/worksheet\.html\?.*purpose=worksheet/);
  await expect(page.locator('.worksheet-question')).toHaveText(questions);
  await expect(page.getByRole('button', { name: '印刷する', exact: true })).toBeEnabled();
  await page.getByRole('link', { name: /セットの確認に戻る/ }).click();
  await expect(page.locator('.student-preview-question')).toHaveText(questions);
  await expect(page.getByRole('button', { name: 'ワークシートを確認する' })).toBeVisible();
  await page.getByRole('link', { name: /設定に戻る/ }).click();
  await expect(page.getByRole('heading', { name: 'ワークシートの問いを選ぶ' })).toBeVisible();
  await expect(page.locator('#selectedQuestionList li')).toHaveCount(4);
  await page.getByRole('link', { name: /教師向けダッシュボードへ/ }).click();
  await expect(page.getByRole('heading', { name: '教師向けダッシュボード', exact: true })).toBeVisible();
});

test('teacher picker finds a kanji phrase from the scenario when it finishes loading', async ({ page }) => {
  let releaseLevel;
  const levelGate = new Promise(resolve => { releaseLevel = resolve; });
  await page.route('**/level3.json', async route => {
    await levelGate;
    await route.continue();
  });

  try {
    await openSettings(page);
    await page.locator('#avoidHeavy').uncheck();
    await page.locator('#togglePicker').click();
    await page.locator('#questionSearch').fill('体育館');
    await expect(page.locator('#questionPickerStatus')).toContainText('読み込み中');
    await expect(page.locator('#selectAllQuestions')).toBeDisabled();
    const choice = page.locator('#questionPicker input[data-question-id]').first();
    const id = await choice.getAttribute('data-question-id');
    await choice.focus();

    releaseLevel();
    await expect(page.locator('#selectAllQuestions')).toBeEnabled(ready);
    await expect(page.locator(`#questionPicker input[data-question-id="${id}"]`)).toBeFocused();
    await expect(page.locator('#selectAllQuestions')).toHaveText('候補3問をすべて選択');
    await page.locator('#questionSearch').fill('体育館の雨漏り');
    await expect(page.locator('#questionPicker input[data-question-id="ethics-008"]')).toBeAttached(ready);
    await expect(page.locator('#questionPickerStatus')).toHaveText('1問を表示しています。');
    await expect(page.locator('#questionSearch')).toHaveValue('体育館の雨漏り');
  } finally {
    releaseLevel();
  }
});

test('worksheet labels its printable summary as the question key points', async ({ page }) => {
  await page.goto('/画面/選択/student-preview.html?mode=student&role=teacher&purpose=worksheet&ids=ethics-008');
  await page.getByRole('button', { name: 'ワークシートを確認する' }).click();
  await expect(page.locator('.worksheet-question')).toHaveCount(1, ready);
  const helpers = page.getByRole('checkbox', { name: '要点・ヒント・用語' });
  await helpers.check();
  await expect(page.locator('.worksheet-helper-summary .worksheet-helper-label')).toHaveText('問いの要点');
  await expect(page.locator('.worksheet-helper-summary .worksheet-helper-text')).not.toBeEmpty();
});

test('worksheet color, category names and the heavy-topic notice can be turned off', async ({ page }) => {
  const heavy = indexedQuestions.find(question => question.sensitivity === 4);
  const light = indexedQuestions.find(question => question.sensitivity !== 4);
  const open = ids => page.goto('/画面/対話/worksheet.html?mode=student&role=teacher&purpose=worksheet&ids=' + ids);
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(heavy.id + ',' + light.id);
  const categories = page.locator('.worksheet-category');
  const note = page.locator('#worksheetNote');
  const badge = page.locator('.worksheet-heavy');
  await expect(categories).toHaveCount(2, ready);
  await expect(note).toBeVisible();
  await expect(badge).toHaveCount(1);

  const colored = () => page.locator('#worksheetPage').evaluate(sheet => [sheet, ...sheet.querySelectorAll('*')].some(el => {
    const style = getComputedStyle(el);
    return [style.color, style.backgroundColor, style.borderLeftColor, style.borderBottomColor].some(value => {
      const [r, g, b] = value.match(/[\d.]+/g).map(Number);
      return r !== g || g !== b;
    });
  }));
  await page.emulateMedia({ media: 'print' });
  expect(await colored()).toBe(true);
  await page.emulateMedia({ media: 'screen' });
  for (const name of ['カラー', 'カテゴリー名', '重い内容の注意']) {
    await page.getByRole('checkbox', { name }).uncheck();
  }
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expect(page.locator('.worksheet-question')).toHaveCount(2, ready);
    for (const media of ['screen', 'print']) {
      await page.emulateMedia({ media });
      expect(await colored()).toBe(false);
      await expect(categories.first()).toBeHidden();
      await expect(note).toBeHidden();
      await expect(badge).toBeHidden();
    }
    await page.emulateMedia({ media: 'screen' });
  }

  for (const width of [320, 390, 768, 900, 1010]) {
    await page.setViewportSize({ width, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const print = await page.locator('#printButton').boundingBox();
    const control = await page.locator('.theme-control').boundingBox();
    expect(print.x + print.width <= control.x || print.y >= control.y + control.height, String(width)).toBe(true);
  }
  await open(light.id);
  await expect(page.locator('.worksheet-question')).toHaveCount(1, ready);
  await expect(page.locator('#heavyOption')).toBeHidden();
});

test('the teacher dashboard opens card printing through the question database', async ({ page }) => {
  await page.goto('/画面/選択/student-select.html');
  await openTeacherDashboard(page);
  await page.getByRole('link', { name: '質問カードを印刷する' }).click();
  await expect(page.getByRole('heading', { name: '質問データベース' })).toBeVisible();
  await page.locator('.db-card-check').first().check();
  await page.getByRole('button', { name: '選択した問いの印刷レイアウトへ' }).click();
  await expect(page).toHaveURL(/\/print-cards\.html\?from=teacher$/);
  await expect(page.locator('.print-card')).toHaveCount(1);
  await page.locator('#cardSize').selectOption('full');
  await expect(page.locator('#fullOrientation')).toBeVisible();
  await page.getByRole('link', { name: /データベースに戻る/ }).click();
  await expect(page).toHaveURL(/\/database\.html\?from=teacher$/);
  await expect(page.locator('.db-card-check').first()).toBeVisible(ready);
  await expect(page.locator('.db-card-check').first()).toBeChecked();
  await page.getByRole('link', { name: /教師向けダッシュボードへ/ }).click();
  await expect(page.getByRole('heading', { name: '教師向けダッシュボード', exact: true })).toBeVisible();
});

test('the student settings screen fits 320px and keeps the action bar visible', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await openSettings(page);

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  const actionBar = page.locator('.custom-action-bar');
  await expect(actionBar).toBeVisible();
  const bottom = await actionBar.evaluate(element =>
    Math.round(element.getBoundingClientRect().bottom));
  expect(bottom).toBe(800);

  await chooseTheme(page, 'school');
  await expect(page.locator('#nextButton')).toBeEnabled();
  await expect(actionBar).toBeVisible();
});

test('classroom quick start honors the avoid-heavy option', async ({ page }) => {
  await openSettings(page, 'student');
  await page.locator('#classroomStart').check();
  await expect(page.locator('#avoidHeavy')).toBeChecked();
  await page.locator('#quickStartButton').click();
  await expect(page).toHaveURL(/\/question\.html\?mode=student/);
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  const url = new URL(page.url());
  expect(url.searchParams.get('classroom')).toBe('1');
  expect(url.searchParams.get('heavy')).toBe('1');
  await expect(page.locator('#questionProgress')).toHaveText('1 / ' + lightStudentCount);
});

test('teacher settings open ready for a Live classroom set after switching from student settings', async ({ page }) => {
  await page.goto('/画面/選択/student-select.html?edit=1&role=student');
  await expect(page.getByRole('heading', { name: '自分で設定する' })).toBeVisible(ready);
  await page.locator('#backToRole').click();
  await openTeacherDashboard(page);
  await expect(page.getByRole('heading', { name: '教師向けダッシュボード', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '授業の準備' }).click();
  await expect(page.getByRole('heading', { name: '授業の準備' })).toBeVisible();
  await expect(page.locator('.prep-default')).toHaveAttribute('aria-pressed', 'true', ready);
  await expect(page.locator('#studentQuickStart')).toHaveCount(0);
  await expect(page.locator('#avoidHeavy')).toBeChecked();
  await expect(page.locator('#classroomStart')).toBeChecked();
  await expect(page.locator('#studentBreakdown')).toHaveText(`候補${lightStudentCount}問から出題`);
  await page.getByRole('button', { name: 'セットを確認する' }).click();

  await expect(page.getByRole('heading', { name: '授業の準備' })).toBeVisible(ready);
  const url = new URL(page.url());
  expect(url.searchParams.get('role')).toBe('teacher');
  expect(url.searchParams.get('classroom')).toBe('1');
  expect(url.searchParams.get('heavy')).toBe('1');
  await expect(page.locator('#previewTotal')).toHaveText('10問', ready);
  await page.getByRole('radio', { name: /Omoi Live/ }).check();
  await expect(page.getByRole('button', { name: 'Omoi Live schoolで授業を始める' })).toBeEnabled();
});

const { questions: indexedQuestions } = require('../データ/索引/question-filter-index.json');

function orderedIds(url) {
  const parsed = new URL(url);
  const values = parsed.searchParams.get('ids') ?? new URLSearchParams(parsed.hash.slice(1)).get('ids');
  return values?.split(',') ?? [];
}

async function savedDeck(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')).ids);
}

test('a filtered classroom set keeps its order through preview, sharing, playback and printing', async ({ page, context, browser }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openSettings(page);
  for (const theme of ['bullying', 'family', 'media', 'politics']) await chooseTheme(page, theme);
  await page.locator('[data-student-count="all"]').click();
  await page.locator('#classroomStart').check();
  await page.locator('#avoidHeavy').check();

  await expect(page.locator('#studentTotal')).toHaveText(classroomCount + '問');
  await page.locator('#nextButton').click();
  const preview = page.locator('.student-preview-question');
  await expect(preview).toHaveCount(classroomCount);
  const expected = await preview.allTextContents();
  const ids = orderedIds(page.url());
  expect(ids).toHaveLength(classroomCount);
  expect(new URL(page.url()).searchParams.has('ids')).toBe(false);
  await page.reload();
  await expect(preview).toHaveText(expected);

  await expect(page.locator('#shareButton')).toBeHidden();
  const headers = { 'Access-Control-Allow-Origin': '*' };
  await page.route('**/api/health', route => route.fulfill({ headers, json: { testMode: true } }));
  await page.route('**/api/lessons', route => route.fulfill({ headers, json: {
    ...route.request().postDataJSON(), id:'a'.repeat(22), revision:'b'.repeat(22), ownerKey:'c'.repeat(43), expiresAt:Date.now() + 60000
  } }));
  await page.locator('#cloudCreate').click();
  await page.locator('#shareButton').click();
  await expect(page.locator('#previewShareStatus')).toContainText('コピーしました');
  const sharedUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(new URL(sharedUrl).searchParams.has('role')).toBe(false);
  expect(orderedIds(sharedUrl)).toEqual(ids);
  const secondContext = await browser.newContext();
  try {
    const recipient = await secondContext.newPage();
    await recipient.goto(sharedUrl);
    await expect(recipient.locator('#questionProgress')).toHaveText('1 / ' + classroomCount, ready);
    expect(await savedDeck(recipient)).toEqual(ids);
  } finally {
    await secondContext.close();
  }

  await page.locator('#printButton').click();
  await expect(page.locator('.worksheet-question')).toHaveText(expected);
  await expect(page.getByRole('button', { name: '印刷する', exact: true })).toBeEnabled();
  await page.getByRole('link', { name: /セットの確認に戻る/ }).click();
  await expect(preview).toHaveText(expected);

  await page.locator('#startButton').click();
  await expect(page.locator('#questionProgress')).toHaveText('1 / ' + classroomCount, ready);
  expect(await savedDeck(page)).toEqual(ids);
  await page.locator('#nextQuestionButton').click();
  await expect(page.locator('#questionProgress')).toHaveText('2 / ' + classroomCount);
  await page.reload();
  await expect(page.locator('#questionProgress')).toHaveText('2 / ' + classroomCount, ready);
  expect(await savedDeck(page)).toEqual(ids);
});

for (const count of [200, 201, 289]) {
  test(`legacy query opens all ${count} explicit IDs in the original order`, async ({ page }) => {
    const questions = indexedQuestions.slice(0, count).reverse();
    const ids = questions.map(q => q.id);
    const query = new URLSearchParams({ mode: 'student', role: 'teacher', classroom: '1', ids: ids.join(',') });
    await page.goto('/画面/選択/student-preview.html?' + query);
    await expect(page.locator('.student-preview-question')).toHaveText(questions.map(q => q.question), ready);
    expect(orderedIds(page.url())).toEqual(ids);
  });
}

test('worksheet bulk selection keeps the heavy-content filter and states the full candidate count', async ({ page }) => {
  await page.goto('/画面/選択/student-select.html');
  await openTeacherDashboard(page);
  await page.getByRole('link', { name: 'ワークシートを印刷する' }).click();
  await expect(page.locator('#nextButton')).toBeEnabled(ready);
  await page.locator('#avoidHeavy').check();
  await page.locator('#togglePicker').click();

  const eligible = indexedQuestions.filter(question => question.sensitivity !== 4);
  const total = eligible.length;
  const bulk = page.locator('#selectAllQuestions');
  const status = page.locator('#questionPickerStatus');
  await expect(status).toHaveText(`${total}問中30問を表示しています。`, ready);
  await expect(bulk).toHaveText(`候補${total}問をすべて選択`);
  await bulk.click();
  await expect(page.locator('#studentTotal')).toHaveText(`${total}問`);
  await expect(status).toHaveText(`${total}問中30問を表示しています。`);
  await expect(bulk).toHaveText(`候補${total}問の選択をすべて解除`);

  await bulk.click();
  await expect(page.locator('#selectedQuestionsSection')).toBeHidden();
  await expect(bulk).toHaveText(`候補${total}問をすべて選択`);
  await bulk.click();
  await page.locator('#nextButton').click();

  await expect(page.locator('#previewTotal')).toHaveText(`${total}問`, ready);
  await expect(page.locator('.student-preview-item')).toHaveCount(total);
  await expect(page.locator('.student-preview-badge-heavy')).toHaveCount(0);
  const expectedIds = eligible.map(question => question.id);
  expect(orderedIds(page.url())).toEqual(expectedIds);

  const expectFilteredPickerAfterReturn = async () => {
    await page.getByRole('link', { name: /設定に戻る/ }).click();
    await expect(page.locator('#studentTotal')).toHaveText(`${total}問`, ready);
    await expect(page.locator('#selectedQuestionsStatus')).toContainText(`${total}問`);
    expect(orderedIds(page.url())).toEqual(expectedIds);
    await page.locator('#togglePicker').click();
    await expect(status).toHaveText(`${total}問中30問を表示しています。`);
    await expect(bulk).toHaveText(`候補${total}問の選択をすべて解除`);
  };

  await expectFilteredPickerAfterReturn();
  await page.locator('#nextButton').click();
  await page.getByRole('button', { name: 'ワークシートを確認する' }).click();
  await expect(page.locator('.worksheet-question')).toHaveCount(total, ready);
  await page.getByRole('link', { name: /セットの確認に戻る/ }).click();
  await expectFilteredPickerAfterReturn();
});

test('all teacher-picker cards use a short HTTP request and open the complete worksheet', async ({ page }) => {
  await openSettings(page);
  await page.locator('#avoidHeavy').uncheck();
  await page.locator('#togglePicker').click();
  await page.locator('#selectAllQuestions').click();
  await expect(page.locator('#studentTotal')).toHaveText(`${indexedQuestions.length}問`);
  await page.locator('#nextButton').click();
  const questions = indexedQuestions.map(q => q.question);
  const ids = indexedQuestions.map(q => q.id);
  await expect(page.locator('.student-preview-question')).toHaveText(questions, ready);
  const previewUrl = new URL(page.url());
  expect(previewUrl.search.length).toBeLessThan(200);
  expect(orderedIds(previewUrl)).toEqual(ids);
  expect(previewUrl.hash.length).toBeGreaterThan(8000);

  await page.locator('#printButton').click();
  await expect(page.locator('.worksheet-question')).toHaveText(questions, ready);
  const printUrl = new URL(page.url());
  expect(printUrl.search.length).toBeLessThan(200);
  expect(orderedIds(printUrl)).toEqual(ids);
  await page.getByRole('link', { name: /セットの確認に戻る/ }).click();
  await expect(page.locator('.student-preview-question')).toHaveText(questions, ready);
});

test('a small legacy teacher guidance URL remains usable in the query', async ({ page }) => {
  await page.goto('/画面/選択/student-preview.html?mode=student&role=teacher&classroom=1&ids=support-004');
  await expect(page.locator('.student-preview-question')).toHaveText([
    indexedQuestions.find(q => q.id === 'support-004').question
  ], ready);
  expect(new URL(page.url()).searchParams.get('ids')).toBe('support-004');
  await expect(page.locator('#classroomLiveStart')).toBeEnabled();
});

test('a large classroom set makes a short Live return link and restores the same ordered deck', async ({ page, browser }) => {
  const live = 'http://127.0.0.1:8787';
  const questions = [...indexedQuestions].reverse();
  const deck = questions.map(q => q.id);
  let roomRequest;
  await page.route(`${live}/api/health`, route => route.fulfill({
    json: { testMode: true },
    headers: { 'Access-Control-Allow-Origin': '*' }
  }));
  await page.route(`${live}/api/rooms`, route => {
    roomRequest = route.request().postDataJSON();
    return route.fulfill({
      json: { code: 'CLASS2', mode: 'classroom', hostUrl: '/host/CLASS2#k=HOSTKEY23456789A' },
      headers: { 'Access-Control-Allow-Origin': '*' }
    });
  });
  await page.route(`${live}/host/CLASS2*`, route => route.fulfill({ body: 'Omoi Live' }));

  await page.goto('/画面/選択/student-preview.html?mode=student&role=teacher&purpose=live#ids=' + deck.join(','));
  const preview = page.locator('.student-preview-question');
  await expect(preview).toHaveCount(deck.length, ready);
  await page.locator('#classroomLiveStart').click();
  await page.waitForURL(`${live}/host/CLASS2*`);
  expect(roomRequest.questions.map(q => q.question)).toEqual(questions.map(q => q.question));
  const liveUrl = new URL(page.url());
  const returnUrl = new URL(liveUrl.searchParams.get('r'));
  expect(liveUrl.search.length).toBeLessThan(1000);
  expect(liveUrl.hash).toBe('#k=HOSTKEY23456789A');
  expect(returnUrl.hash).toBe('');
  expect(returnUrl.searchParams.has('deckReturn')).toBe(true);

  await page.goto(returnUrl.href);
  await expect(preview).toHaveText(questions.map(q => q.question), ready);
  expect(orderedIds(page.url())).toEqual(deck);
  expect(new URL(page.url()).searchParams.has('deckReturn')).toBe(false);

  const otherContext = await browser.newContext();
  try {
    const otherTab = await otherContext.newPage();
    await otherTab.goto(returnUrl.href);
    await expect(otherTab.locator('#previewErrorText')).toContainText('直前の授業セットを復元できませんでした');
    await expect(otherTab.locator('#startButton')).toBeDisabled();
    await expect(otherTab.getByRole('link', { name: /設定に戻る/ })).toBeEnabled();
  } finally {
    await otherContext.close();
  }
});

test('student tabs keep school settings and resume the selected questions after editing', async ({ page }) => {
  await page.goto('/画面/選択/student-select.html?role=student&from=school&heavy=1');
  await page.getByRole('button', { name: '設定へ進む' }).click();
  const labels = page.locator('#tabLabels');
  const questions = page.locator('#tabQuestions');
  await expect(page.locator('#nextButton')).toBeEnabled(ready);
  await expect(labels).toHaveAttribute('aria-selected', 'true');
  await page.locator('[data-student-count="5"]').click();
  await labels.press('End');
  await expect(questions).toBeFocused();
  await expect(page.locator('#nextButton')).toBeDisabled();
  await expect(page.locator('#selectAllQuestions')).toContainText(lightStudentCount + '問');
  await page.locator('[data-student-level="2"]').click();
  const available = light.filter(q => q.labels.includes('student') && q.level === 2);
  await expect(page.locator('#selectAllQuestions')).toContainText(available.length + '問');
  const picks = page.locator('#questionPicker input');
  await picks.nth(0).check();
  await picks.nth(1).check();
  const ids = await picks.evaluateAll(items => items.slice(0, 2).map(item => item.value));
  expect(ids.every(id => available.some(q => q.id === id))).toBe(true);
  await page.locator('#openSelectedQuestions').click();
  await expect(page.locator('#selectedQuestionsDialog')).toBeVisible();
  await page.locator('.selected-question-remove').first().click();
  await page.keyboard.press('Escape');
  await expect(picks.nth(0)).not.toBeChecked();
  await questions.press('Home');
  await expect(page.locator('#studentTotal')).toHaveText('5問');
  await labels.press('ArrowRight');
  await expect(page.locator('#studentTotal')).toHaveText('1問');
  await page.reload();
  await expect(page.locator('#studentTotal')).toHaveText('1問', ready);
  await expect(questions).toHaveAttribute('aria-selected', 'true');
  await page.locator('#nextButton').click();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  await expect(page.locator('#questionProgress')).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('omoi-progress')).ids)).toEqual([ids[1]]);
  await page.locator('#changeCategoryLink').click();
  await page.locator('#confirmOkButton').click();
  await expect(questions).toHaveAttribute('aria-selected', 'true', ready);
  await expect(page.locator('#avoidHeavy')).toBeChecked();
  await expect(page.locator('[data-student-level="2"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(picks.nth(1)).toBeChecked();
  await page.locator('#openSelectedQuestions').click();
  await page.locator('#clearQuestions').click();
  await expect(page.locator('#selectedQuestionsDialog')).toBeHidden();
  await expect(page.locator('#nextButton')).toBeDisabled();
});

test('student tabs fit narrow screens and apply safety settings to individual questions', async ({ page }) => {
  await openSettings(page, 'student');
  const tab = page.locator('#tabQuestions');
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1464, 760]]) {
    await page.setViewportSize({ width, height });
    for (const button of [page.locator('#tabLabels'), tab]) {
      await button.click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await expect(page.locator('#nextButton')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('#avoidHeavy')).toBeInViewport({ ratio: 1 });
    }
  }
  await page.locator('#selectAllQuestions').click();
  await expect(page.locator('#studentTotal')).toHaveText(studentCount + '問');
  await page.locator('#avoidHeavy').check();
  await expect(page.locator('#studentTotal')).toHaveText(lightStudentCount + '問');
  const ids = await page.evaluate(() => history.state.studentSettings.ids);
  expect(ids.sort()).toEqual(light.filter(q => q.labels.includes('student')).map(q => q.id).sort());
});

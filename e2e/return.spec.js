const { test, expect } = require('@playwright/test');

const ready = { timeout: 15000 };

async function baseText(locator) {
  return locator.evaluate(element => {
    const copy = element.cloneNode(true);
    copy.querySelectorAll('rt').forEach(node => node.remove());
    return copy.textContent.trim();
  });
}

// 先生画面の初回案内は専用のテストで確かめる。ほかのテストは見終えた状態から始める。
test.beforeEach(({ page }) => page.addInitScript(() => {
  localStorage.setItem('omoi-kids-teacher-welcome-seen', '1');
}));

test('Kids asks before Back ends a round and continues the same turn after a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Omoi Kids/ }).click();
  await page.locator('#start').click();
  await page.locator('#players input[value="3"]').check();
  await page.locator('#topics input[value="1"]').check();
  await page.reload();
  await expect(page.locator('#players input[value="3"]')).toBeChecked();
  await expect(page.locator('#topics input[value="1"]')).toBeChecked();
  await page.locator('#begin').click();
  await page.locator('#next').click();
  const question = await baseText(page.locator('#question'));

  await page.reload();
  expect(await baseText(page.locator('#speaker'))).toBe('2番の人');
  expect(await baseText(page.locator('#question'))).toBe(question);
  await expect(page.locator('#count')).toHaveText('1まいめ／3まい');

  const dialog = page.getByRole('dialog', { name: 'ここでやめますか？' });
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await expect(dialog).toBeVisible();
    await expect.poll(() => page.evaluate(() => Boolean(history.state?.kids))).toBe(true);
    await page.locator('#keep').click();
    expect(await baseText(page.locator('#speaker'))).toBe('2番の人');
  }

  // 補充と重複なしの状態も引き継ぎ、最後まで続けられる。
  await page.locator('#next').click();
  await page.locator('#next').click();
  await expect(page.locator('#speaker')).toHaveText('ふりかえり');
  await page.reload();
  await expect(page.locator('#speaker')).toHaveText('ふりかえり');
  const questions = new Set([question]);
  await page.locator('#next').click();
  for (let i = 2; i <= 3; i++) {
    questions.add(await baseText(page.locator('#question')));
    for (let n = 0; n < 3; n++) await page.locator('#pass').click();
  }
  expect(questions.size).toBe(3);
  await expect(page.locator('#finish')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#intro')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.edition-links')).toBeVisible();
});

test('Kids for school keeps the prepared cards and the step on reload and Back', async ({ page }) => {
  await page.goto('/school/kids/?teacher');
  await page.getByRole('checkbox', { name: /図書室の本/ }).check();
  await page.getByRole('checkbox', { name: /町のお金/ }).check();
  await page.reload();
  await expect(page.locator('#total')).toHaveText('2 / 3');
  await expect(page.getByRole('checkbox', { name: /町のお金/ })).toBeChecked();

  await page.locator('#project').click();
  for (let i = 0; i < 4; i++) await page.locator('#next').click();
  await page.reload();
  await expect(page.locator('#count')).toHaveText('2 / 2');
  expect(await baseText(page.locator('#speaker'))).toBe('みんなで話そう');
  expect(await baseText(page.locator('#topic'))).toBe('町のお金');
  await expect(page.locator('#teacher-tools')).toBeVisible();

  await page.goBack();
  await expect(page.locator('#prepare')).toBeVisible();
  await expect(page.locator('#total')).toHaveText('2 / 3');
  await page.goForward();
  await expect(page.locator('#count')).toHaveText('2 / 2');

  await page.locator('#share-again').click();
  const link = await page.locator('#share-link').inputValue();
  await page.goBack();
  await expect(page.locator('#share')).toBeHidden();
  await expect(page.locator('#prepare')).toBeVisible();

  // 配られたリンクは新しく開けば最初から、再読み込みなら途中から。
  await page.goto(link);
  await expect(page.locator('#count')).toHaveText('1 / 2');
  for (let i = 0; i < 3; i++) await page.locator('#next').click();
  await page.reload();
  await expect(page.locator('#count')).toHaveText('2 / 2');
  await page.goto('/school/kids/');
  await page.goto(link);
  await expect(page.locator('#count')).toHaveText('1 / 2');
});

test('Back never brings back an older card selection after the teacher changes it', async ({ page }) => {
  await page.goto('/school/kids/');
  await page.getByRole('link', { name: '先生', exact: true }).click();
  await page.getByRole('checkbox', { name: /図書室の本/ }).check();
  await page.locator('#project').click();
  for (let i = 0; i < 3; i++) await page.locator('#next').click();
  await page.locator('#change').click();
  await expect(page.locator('#prepare h1')).toBeFocused();
  await page.getByRole('checkbox', { name: /図書室の本/ }).uncheck();
  await page.getByRole('checkbox', { name: /町のお金/ }).check();
  await page.goBack();
  await expect(page.locator('#class-home')).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('checkbox', { name: /町のお金/ })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /図書室の本/ })).not.toBeChecked();
  await page.locator('#project').click();
  expect(await baseText(page.locator('#topic'))).toBe('町のお金');
});

test('Double-clicking a return button neither goes back twice nor presses what appears below it', async ({ page }) => {
  await page.goto('/');
  await page.goto('/kids/');
  await page.locator('#start').click();
  await page.locator('#back-home').dblclick();
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  await expect(page.locator('#start')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(/\/kids\/$/);

  for (const [width, height] of [[1280, 720], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/school/');
    await page.goto('/school/kids/?teacher');
    await page.getByRole('checkbox', { name: /町のお金/ }).check();
    await page.locator('#project').click();
    for (let i = 0; i < 3; i++) await page.locator('#next').click();
    // 準備の画面でカードが並ぶ位置にボタンを置き、二度目が届けば選択が変わるようにする。
    await page.locator('#change').evaluate(element => {
      Object.assign(element.style, { position: 'fixed', left: '40px', top: '300px', width: '120px', height: '120px' });
    });
    await page.locator('#change').dblclick();
    await expect.poll(() => page.evaluate(() => history.state?.kids?.screen)).toBe('prepare');
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/school\/kids\/\?teacher$/);
    await expect(page.locator('#prepare')).toBeVisible();
    await expect(page.locator('#total')).toHaveText('1 / 3');
    await expect(page.getByRole('checkbox', { name: /町のお金/ })).toBeChecked();
  }
});

test('A double tap is ignored even when the click event does not say it came from touch', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  // iOS Safari のように、click からは連打の回数もタッチかどうかも分からない状態にする。
  await page.addInitScript(() => {
    Object.defineProperty(PointerEvent.prototype, 'detail', { get: () => 1 });
    const { get } = Object.getOwnPropertyDescriptor(PointerEvent.prototype, 'pointerType');
    Object.defineProperty(PointerEvent.prototype, 'pointerType', {
      get() { return this.type === 'click' ? 'mouse' : get.call(this); },
    });
  });
  await page.goto('/');
  await page.goto('/kids/');
  await page.locator('#start').tap();
  const box = await page.locator('#back-home').boundingBox();
  const point = [box.x + box.width / 2, box.y + box.height / 2];
  await page.touchscreen.tap(...point);
  await page.touchscreen.tap(...point);
  await page.waitForTimeout(700);
  await expect(page).toHaveURL(/\/kids\/$/);
  await expect(page.locator('#start')).toBeVisible();
  // 時間をおいて押せば、同じ位置のボタンも普通に使える。
  await page.touchscreen.tap(...point);
  await expect(page.locator('.edition-links')).toBeVisible();
  await context.close();
});

test('Children who typed the card number stay in the lesson after a reload', async ({ page }) => {
  await page.goto('/school/kids/?join');
  await page.locator('#code').fill('0417');
  await page.locator('#code').press('Enter');
  await page.locator('#next').click();
  await page.reload();
  await expect(page.locator('#join')).toBeHidden();
  await expect(page.locator('#count')).toHaveText('1 / 2');
  expect(await baseText(page.locator('#speaker'))).toBe('みんなで話そう');
  await page.goBack();
  await expect(page.locator('#join')).toBeVisible();
});

test('The furigana setting is shared by both Kids editions and remembered', async ({ page }) => {
  await page.goto('/kids/');
  await page.locator('#furigana').uncheck();
  await page.reload();
  await expect(page.locator('#furigana')).not.toBeChecked();
  await page.goto('/school/kids/?cards=04');
  await expect(page.locator('#furigana')).not.toBeChecked();
  await expect(page.locator('#topic rt').first()).toBeHidden();
  await page.locator('#furigana').check();
  await page.goto('/kids/');
  await expect(page.locator('#furigana')).toBeChecked();
});

test('Student settings survive Back, reload and editing from the School entrance', async ({ page }) => {
  await page.goto('/school/');
  await page.getByRole('link', { name: /生徒として使う/ }).click();
  await page.getByRole('button', { name: '設定へ進む' }).click();
  await expect(page.locator('#nextButton')).toBeEnabled(ready);
  const theme = page.locator('#themeGroups input[data-topic-ids*="bullying"]');
  const expectSettings = async () => {
    await expect(theme).toBeChecked(ready);
    await expect(page.locator('[data-student-level="2"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-student-count="5"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#avoidHeavy')).not.toBeChecked();
  };
  await page.locator('#themeGroups label', { has: page.locator('input[data-topic-ids*="bullying"]') }).click();
  await page.locator('[data-student-level="2"]').click();
  await page.locator('[data-student-count="5"]').click();
  await page.locator('#avoidHeavy').uncheck();
  await page.reload();
  await expectSettings();

  await page.locator('#nextButton').click();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  await page.goBack();
  await expectSettings();

  await page.locator('#nextButton').click();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  await page.reload();
  await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);
  await page.locator('#changeCategoryLink').click();
  await page.locator('#confirmOkButton').click();
  await expectSettings();
  await page.locator('#backToRole').click();
  await expect(page).toHaveURL(/\/school\/$/);
});

test('A slow web font never resizes text that is already on screen', async ({ page }) => {
  await page.route('**/*.woff2', async route => {
    await new Promise(resolve => setTimeout(resolve, 600));
    await route.continue();
  });
  for (const path of ['/', '/画面/選択/select.html', '/画面/対話/question.html?mode=all&level=2', '/kids/', '/school/']) {
    await page.goto(path, { waitUntil: 'commit' });
    const heading = page.locator('h1:visible, #questionText:visible').first();
    await expect(heading).toBeVisible(ready);
    await expect(heading).not.toBeEmpty();
    const sizes = await heading.evaluate(async element => {
      const range = document.createRange();
      const seen = new Set();
      const end = performance.now() + 1000;
      while (performance.now() < end) {
        range.selectNodeContents(element);
        const { width, height } = range.getBoundingClientRect();
        seen.add(`${element.textContent.trim()} ${Math.round(width)}x${Math.round(height)}`);
        await new Promise(requestAnimationFrame);
      }
      return [...seen];
    });
    expect(new Set(sizes.map(size => size.replace(/ \S+$/, ''))).size, path).toBe(sizes.length);
  }
});

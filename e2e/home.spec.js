const { test, expect } = require('@playwright/test');
const { finishLevelGuide } = require('./welcome-guide');

test('home catchcopy cycles through the thought words once per second and ends at Omoi', async ({ page }) => {
  // 初期位置の測定中に1秒後のスクロールが始まらないようにする。
  const start = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 60000));
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  const word = page.locator('[data-catchcopy-word]');
  const fixedQuotes = await page.evaluate(() => Array.from(
    document.querySelectorAll('.catchcopy__quote'),
    (quote) => {
      const { left, top } = quote.getBoundingClientRect();
      return { left, top };
    }
  ));
  const expectStableSpacing = async () => {
    const layout = await page.evaluate(() => {
      const current = document.querySelector('[data-catchcopy-word]');
      const range = document.createRange();
      range.selectNodeContents(current);
      const word = range.getBoundingClientRect();
      const viewport = document.querySelector('.catchcopy__word').getBoundingClientRect();
      const quotes = Array.from(document.querySelectorAll('.catchcopy__quote'),
        (quote) => quote.getBoundingClientRect());
      const suffix = document.querySelector('.catchcopy__suffix').getBoundingClientRect();
      return {
        openQuoteToWord: viewport.left - quotes[0].right,
        wordCenterOffset: Math.abs((word.left + word.right) / 2 - (viewport.left + viewport.right) / 2),
        closeQuoteToSuffix: suffix.left - quotes[1].right,
        quotePositions: quotes.map((quote) => ({ left: quote.left, top: quote.top })),
        wordBaselineOffset: word.bottom - suffix.bottom
      };
    });
    expect(Math.abs(layout.openQuoteToWord)).toBeLessThan(1);
    expect(layout.wordCenterOffset).toBeLessThan(1);
    expect(Math.abs(layout.closeQuoteToSuffix)).toBeLessThan(1);
    layout.quotePositions.forEach((position, index) => {
      expect(Math.abs(position.left - fixedQuotes[index].left)).toBeLessThan(1);
      expect(Math.abs(position.top - fixedQuotes[index].top)).toBeLessThan(1);
    });
    return layout;
  };
  await expect(word).toHaveText('Omoi');
  const initialLayout = await expectStableSpacing();
  expect(Math.abs(initialLayout.wordBaselineOffset)).toBeLessThan(1);
  await page.clock.runFor(450);
  for (const nextWord of ['重い', '思い', '想い', 'Omoi']) {
    await page.clock.runFor(1000);
    await expect(word).toHaveText(nextWord);
    await expectStableSpacing();
  }

  await page.clock.runFor(1100);
  await expect(word).toHaveText('Omoi');
});

test('home opens mode selection and moves to level selection', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveTitle(/Omoi/);
  await expect(page.getByRole('heading', { name: 'Omoi v3.1', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'はじめる' }).click();

  await expect(page.getByRole('heading', { name: '問いを選ぶ' })).toBeVisible();
  await expect(page.locator('#trial, [data-trial-id], a[href*="student-select"], a[href*="school/"]')).toHaveCount(0);
  await expect(page.locator('.mode-link strong')).toHaveText(['まずはお試し', 'すべてから選ぶ', '自分で選ぶ']);
  await expect(page.locator('.mode-link')).toHaveCount(3);
  await expect(page.locator('input[name="level"]')).toHaveCount(0);
  await page.getByRole('link', { name: /すべてから選ぶ/ }).click();

  await expect(page).toHaveURL(/\/level-select\.html$/);
  await finishLevelGuide(page);
  await expect(page.getByRole('heading', { name: '話の深さを選ぶ' })).toBeVisible();
  const levelNext = page.getByRole('button', { name: '次へ' });
  await expect(levelNext).toBeDisabled();
  await expect(page.locator('input[name="level"]')).toHaveCount(4);
  await expect(page.locator('#level1')).toHaveCount(0);
  await expect(page.locator('#levelPickup')).toBeVisible();
  await expect(page.locator('label[for="level2"]')).toContainText('低');
  await expect(page.locator('label[for="level3"]')).toContainText('中');
  await expect(page.locator('label[for="level4"]')).toContainText('高');
  await page.locator('label[for="level2"]').click();
  await expect(levelNext).toBeEnabled();
});

test('theme can follow the device or be set manually across pages', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');

  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(22, 24, 27)');

  await page.locator('.theme-control > summary').click();
  await page.getByRole('button', { name: 'ライト' }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');

  await page.goto('/画面/選択/select.html');
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(255, 255, 255)');

  await page.locator('.theme-control > summary').click();
  await page.getByRole('button', { name: '自動' }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-theme', 'light');
});

test('Astryx entry screens fit a narrow viewport and support keyboard selection', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  const checkLayout = async () => {
    const layout = await page.locator('main').evaluate(main => ({
      radius: getComputedStyle(main).getPropertyValue('--radius-full').trim(),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    }));
    expect(layout.radius).toBeTruthy();
    expect(layout.overflow).toBe(false);
  };

  await checkLayout();
  await page.getByRole('link', { name: 'はじめる' }).click();
  await checkLayout();
  await page.locator('#modeTrial').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('#modeAll')).toBeFocused();
  await expect(page.locator('#modeAll')).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await finishLevelGuide(page);
  await checkLayout();
});

test('trial cards match the friendship deck and leave progress untouched', async ({ page }) => {
  const deck = require('../データ/質問/level2.json');
  await page.goto('/');
  const progress = JSON.stringify({
    version: 1, level: 2, token: 'test-progress', ids: ['bridge-010', 'bridge-029'], index: 1, updatedAt: Date.now()
  });
  await page.evaluate(value => localStorage.setItem('omoi-progress', value), progress);
  const trial = page.locator('#trial');
  const first = deck.find(q => q.id === 'bridge-032');
  await expect(page.locator('main')).not.toContainText(first.question);
  await expect(trial).toHaveCount(0);
  await page.getByRole('link', { name: 'はじめる' }).click();
  await expect(page.locator('#resumeNotice')).toBeVisible();
  await page.getByRole('link', { name: /まずはお試し.*友人関係をテーマにした3問/ }).click();
  await expect(page).toHaveURL(/\/trial\.html$/);
  await expect(trial.locator('#dialogueDepth')).toContainText('お試し');
  await expect(trial.getByRole('heading', { name: first.question })).toBeVisible();
  const previous = trial.getByRole('button', { name: '前の問い' });
  await expect(previous).toBeDisabled();
  await expect(page.locator('#resumeNotice, .mode-link')).toHaveCount(0);
  await expect(trial.locator('[data-trial-id]:visible')).toHaveText(first.question);
  await expect(trial).toContainText('理由を言わずにパス');
  const hints = new Set();
  const shown = new Set();
  for (let i = 0; i < 3; i++) {
    const card = trial.locator('[data-trial-id]:visible');
    const id = await card.getAttribute('data-trial-id');
    shown.add(id);
    const source = deck.find(entry => entry.id === id);
    expect(source.sensitivity).toBe(1);
    expect(source.labels).toContain('friendship');
    await expect(card).toHaveText(source.question);
    await expect(trial.locator('#trial-position')).toHaveText(`${i + 1} / 3`);
    await trial.getByRole('button', { name: '話を深める' }).click();
    const hint = trial.locator('#trial-hint p:visible');
    await expect(hint).toBeVisible();
    hints.add(await hint.innerText());
    if (i === 2) break;
    await trial.getByRole('button', { name: '次の問いを見る' }).click();
    await expect(trial.locator('#trial-hint')).toBeHidden();
    await expect(trial.locator('.trial-deepen')).toHaveAttribute('aria-expanded', 'false');
  }
  expect(shown.size).toBe(3);
  expect(hints.size).toBe(3);
  const more = trial.getByRole('button', { name: 'ほかの問いを選ぶ' });
  await expect(more).toBeVisible();
  await previous.click();
  await expect(trial.locator('#trial-position')).toHaveText('2 / 3');
  await expect(trial.locator('#trial-hint')).toBeHidden();
  await expect(trial.locator('#questionText')).toBeFocused();
  await trial.getByRole('button', { name: '次の問いを見る' }).click();
  await more.click();
  await expect(page.locator('#resumeNotice')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBe(progress);
  await page.locator('#modeTrial').click();
  await expect(trial.locator('[data-trial-id]:visible')).toHaveText(first.question);
  await trial.getByRole('link', { name: 'ここで終える' }).click();
  await expect(page.locator('#resumeNotice')).toBeVisible();
  await page.getByRole('link', { name: 'Omoiに戻る' }).click();
  await expect(page.locator('.start-button')).toBeVisible();
});

test('the desktop start button sits just below the viewport center', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const start = page.getByRole('link', { name: 'はじめる' });
  for (const [width, height] of [[1024, 600], [1024, 621], [1024, 681], [1280, 800], [1366, 720], [1464, 765], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    const box = await start.boundingBox();
    expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(1);
    const center = (box.y + box.height / 2) / height;
    expect(center).toBeGreaterThan(0.5);
    expect(center).toBeLessThan(0.55);
    await expect(page.locator('main')).toBeInViewport({ ratio: 1 });
  }
});

test.describe('phone home actions', () => {
  test.use({ hasTouch: true });
  test('the three choices and the separate card fit on phones', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const start = page.getByRole('link', { name: 'はじめる' });
    const phones = [[320, 568], [360, 640], [390, 844], [430, 932]];
    for (const [width, height] of phones) {
      await page.setViewportSize({ width, height });
      const primary = await start.boundingBox();
      const center = (primary.y + primary.height / 2) / height;
      expect(center).toBeGreaterThan(0.5);
      expect(center).toBeLessThan(0.6);
      expect(primary.width).toBeGreaterThanOrEqual(256);
      expect(primary.height).toBeGreaterThanOrEqual(56);
      await expect(page.locator('main')).toBeInViewport({ ratio: 1 });
    }
    await start.tap({ position: { x: 12, y: 28 } });
    await expect(page).toHaveURL(/\/select\.html$/);
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of phones) {
      await page.setViewportSize({ width, height });
      await expect(page.locator('.start-modes')).toBeInViewport({ ratio: 1 });
    }
    await page.locator('#modeTrial').tap();
    await expect(page).toHaveURL(/\/trial\.html$/);
    await page.evaluate(() => document.fonts.ready);
    for (const [width, height] of phones) {
      await page.setViewportSize({ width, height });
      await page.reload();
      await expect(page.locator('#dialogueCard')).toBeInViewport({ ratio: 1 });
      const pass = page.locator('#nextQuestionButton');
      const deepen = page.locator('.trial-deepen');
      expect((await pass.boundingBox()).height).toBeGreaterThanOrEqual(48);
      expect((await deepen.boundingBox()).height).toBeGreaterThanOrEqual(48);
      await deepen.tap();
      await expect(page.locator('#trial-hint')).toBeVisible();
      await pass.tap();
      await expect(page.locator('#trial-hint')).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
  });
});

test('depth preview appears on selection and keeps the Live switch independent', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/画面/選択/level-select.html');
  await finishLevelGuide(page);
  await expect(page.locator('#levelPickup')).toBeEnabled();
  const next = page.getByRole('button', { name: '次へ' });
  const live = page.getByRole('switch', { name: /Omoi Live/ });
  const preview = page.locator('#levelPreview');
  await expect(preview).toBeHidden();
  await expect(page.locator('.level-list input:checked')).toHaveCount(0);
  await expect(next).toBeDisabled();
  await live.click();
  await expect(preview).toHaveAttribute('data-preview', 'live');
  await expect(preview).toContainText('QRで参加');
  await expect(next).toBeDisabled();
  for (const [width, height] of [[320, 568], [360, 640], [390, 844], [1024, 640], [1280, 800], [1464, 765]]) {
    await page.setViewportSize({ width, height });
    for (const level of ['2', '3', '4', 'Pickup']) {
      const option = page.locator('label[for="level' + level + '"]');
      await option.locator('strong').click();
      await expect(option.locator('input')).toBeChecked();
      await expect(preview).toBeVisible();
      const current = preview.locator('.preview-wheel > div:not([aria-hidden])');
      await expect(current).toHaveCount(1);
      if (level === '2') {
        await expect(live).toBeChecked();
        await expect(current).toHaveAttribute('data-id', /^live-/);
        await expect(current.locator('p')).toHaveCount(2);
        await expect(next).toBeInViewport({ ratio: 1 });
        await live.click();
      }
      await expect(current.locator('strong')).toBeVisible();
      await expect(preview.locator('#previewPosition')).toHaveText(/^1 \/ \d+$/);
      const list = await page.locator('.level-list').boundingBox();
      const panel = await preview.boundingBox();
      if (width >= 960) {
        expect(panel.x).toBeGreaterThan(list.x + list.width);
        expect(Math.abs(panel.y - list.y)).toBeLessThan(1);
        expect(Math.abs(panel.height - list.height)).toBeLessThan(1);
      } else {
        expect(panel.y).toBeGreaterThan(list.y + list.height);
      }
      await expect(preview.getByRole('button')).toHaveCount(0);
      await expect(live).not.toBeChecked();
      await expect(preview).toHaveAttribute('data-preview', 'questions');
      await expect(preview.locator('.live-steps')).toBeHidden();
      await expect(current).not.toHaveAttribute('data-id', /^live-/);
      await expect(current.locator('p')).toBeVisible();
      await expect(next).toBeEnabled();
      await expect(next).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => [
        document.documentElement.scrollWidth, document.documentElement.scrollHeight,
      ])).toEqual([width, height]);
    }
    await live.click();
    await expect(next).toBeInViewport({ ratio: 1 });
  }
  await page.locator('#levelPickup').press('ArrowUp');
  await expect(page.locator('#level4')).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(preview).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(live).toBeFocused();
  await live.press('Space');
  await expect(live).not.toBeChecked();
  await page.getByRole('link', { name: '問いを選ぶ画面に戻る' }).click();
  await expect(page.locator('#modeAll')).toBeVisible();
});

test('examples rotate upwards, pause and restart with the selected deck', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.clock.install();
  await page.goto('/画面/選択/level-select.html');
  await finishLevelGuide(page);
  const current = page.locator('.preview-wheel > div:not([aria-hidden])');
  const preview = page.locator('#levelPreview');
  await page.locator('#level2').check();
  const scene = current.locator('p');
  const question = current.locator('strong');
  const firstScene = await scene.textContent();
  const firstQuestion = await question.textContent();
  await page.clock.fastForward(9000);
  await expect(scene).toHaveText(firstScene);
  await page.clock.fastForward(1100);
  await expect(scene).not.toHaveText(firstScene);
  await expect(question).not.toHaveText(firstQuestion);
  await preview.focus();
  const second = await current.textContent();
  await page.clock.fastForward(11000);
  await expect(current).toHaveText(second);
  await preview.press('ArrowUp');
  await expect(scene).toHaveText(firstScene);
  await expect(question).toHaveText(firstQuestion);
  await preview.press('ArrowDown');
  await expect(current).toHaveText(second);
  await page.keyboard.press('Tab');
  await page.clock.fastForward(10100);
  await expect(current).not.toHaveText(second);
  await page.locator('#level3').check();
  await expect(scene).toContainText('授業中');
  await expect(question).toHaveText(/休み時間/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  await page.clock.fastForward(11000);
  await expect(question).toHaveText(/休み時間/);
  expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBeNull();
});

test('short previews use existing question IDs and loop within the chosen deck', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/画面/選択/level-select.html');
  await finishLevelGuide(page);
  const current = page.locator('.preview-wheel > div:not([aria-hidden])');
  const pickup = require('../データ/ピックアップ/questions.json');
  for (const level of ['2', '3', '4', 'Pickup']) {
    const ids = level === 'Pickup' ? Object.values(pickup.levels).flat()
      : require('../データ/質問/level' + level + '.json').map(q => q.id);
    await page.locator('#level' + level).check();
    const seen = new Set();
    const first = await current.getAttribute('data-id');
    do {
      const id = await current.getAttribute('data-id');
      expect(ids).toContain(id);
      expect(seen.has(id)).toBe(false);
      seen.add(id);
      await expect(current.locator('p')).toHaveText(/。$/);
      await expect(current.locator('strong')).toHaveText(/？$/);
      await page.locator('#levelPreview').evaluate(panel => panel.click());
    } while (await current.getAttribute('data-id') !== first);
    expect(seen.size).toBeGreaterThan(2);
  }
});

test('depth preview reflows at twice the text size and keeps native controls in forced colors', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' });
  await page.goto('/画面/選択/level-select.html');
  await finishLevelGuide(page);
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  await page.locator('#level3').check();
  await expect(page.locator('#level3')).toBeChecked();
  await expect(page.locator('#levelPreview')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const clipped = await page.locator('.depth-option, .preview-header, .preview-wheel, .depth-live')
    .evaluateAll(items => items.some(item => item.scrollWidth > item.clientWidth || item.scrollHeight > item.clientHeight));
  expect(clipped).toBe(false);
});

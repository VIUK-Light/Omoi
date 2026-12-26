const { test, expect } = require('@playwright/test');
const { finishWelcome, finishTeacherGuide } = require('./welcome-guide');

test('the optional introduction presents the themes and three features', async ({ page }) => {
  await page.goto('/');
  await page.locator('.about-button').click();
  const dialog = page.getByRole('dialog');
  const heading = dialog.getByRole('heading');
  const back = dialog.getByRole('button', { name: '前に戻る' });
  await expect(dialog).toHaveAccessibleName('Omoiへようこそ');
  await expect(dialog.locator('.welcome-nav')).toBeHidden();
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription(/全2ページの1ページ目.*人間関係.*社会問題.*人生の選択.*重い話題.*話せます/);
  await expect(dialog).not.toContainText('？');
  await expect(dialog.locator('svg:visible, .welcome-mark')).toHaveCount(0);
  await expect(dialog.getByRole('button')).toHaveCount(2);
  await expect(dialog.locator('img, picture, video, input, textarea')).toHaveCount(0);

  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'まずは一問' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveAccessibleName('Omoiでできること');
  await expect(dialog.locator('#welcome-progress')).toBeHidden();
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription(/全2ページの2ページ目.*カテゴリー.*ヒント.*Omoi Live.*スマホ.*全員の意見/);
  await expect(dialog.locator('dt')).toHaveText(['問いを選ぶ', '対話を深める', 'Omoi Liveで意見を共有']);
  await expect(dialog.locator('blockquote')).toHaveCount(0);
  await expect(dialog.locator('dt svg:visible')).toHaveCount(3);
  await expect(dialog.locator('#welcome-intro')).toBeHidden();

  await back.click();
  await expect(heading).toBeFocused();
  await expect(back).toBeHidden();
  await dialog.getByRole('button', { name: '次へ' }).click();
  await expect(dialog.getByRole('button')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'ホームへ進む' }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('link', { name: 'はじめる' })).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBeNull();

  const other = await page.context().newPage();
  await other.goto('/index.html');
  await expect(other.getByRole('dialog')).toBeHidden();
  await expect(other.getByRole('link', { name: '使い方' })).toBeVisible();
  const description = other.locator('.description');
  await expect(description).toBeVisible();
  await expect(description).toContainText('身近な悩みも、生と死をめぐる重い話題も。');
  await expect(description).toContainText('1,000を超える質問で、価値観を語り合う。');
});

test('the optional introduction can be reopened after closing with Escape or finishing', async ({ page }) => {
  await page.goto('/');
  const about = page.getByRole('button', { name: 'Omoiとは' });
  await about.click();
  await page.getByRole('button', { name: '次へ' }).click();
  await page.keyboard.press('Escape');
  await expect(about).toBeFocused();
  await about.click();
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Omoiへようこそ');
  await finishWelcome(page);
  await about.click();
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Omoiへようこそ');
});

test('the guide still closes when both storage areas are blocked', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, { get() { throw new Error('blocked'); } });
    }
  });
  await page.goto('/');
  await page.locator('.about-button').click();
  await finishWelcome(page);
  await page.getByRole('link', { name: 'はじめる' }).click();
  await expect(page.getByRole('heading', { name: 'どんな話をしたい？' })).toBeVisible();
});

test('the home page stays usable without modal dialog support', async ({ page }) => {
  await page.addInitScript(() => { HTMLDialogElement.prototype.showModal = undefined; });
  await page.goto('/');
  await expect(page.locator('#welcome')).toBeHidden();
  await page.getByRole('link', { name: 'はじめる' }).click();
  await expect(page).toHaveURL(/\/select\.html$/);
});

for (const path of ['/', '/画面/選択/teacher-dashboard.html']) {
  test('both steps stay centered and respect reduced motion on ' + path, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await page.goto(path);
    if (path === '/') await page.locator('.about-button').click();
    const dialog = page.getByRole('dialog');
    const button = dialog.locator('#welcome-continue');
    for (let step = 0; step < 2; step++) {
      await expect(dialog.locator('section:visible')).toHaveCSS('animation-name', 'none');
      for (const [width, height] of [
        [320, 320], [320, 480], [360, 640], [390, 421], [390, 451], [390, 844],
        [480, 320], [640, 320], [1280, 720], [1280, 800],
      ]) {
        await page.setViewportSize({ width, height });
        await expect(button).toBeInViewport({ ratio: 1 });
        const box = await dialog.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(15);
        expect(box.y).toBeGreaterThanOrEqual(15);
        expect(Math.abs(box.x * 2 + box.width - width)).toBeLessThan(1);
        expect(Math.abs(box.y * 2 + box.height - height)).toBeLessThan(1);
        const overflow = await dialog.locator('.welcome-body').evaluate(el =>
          el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);
        expect(overflow, width + 'x' + height).toBe(false);
      }
      await button.click();
    }
  });
}

for (const colorScheme of ['light', 'dark']) {
  test('the four centered sheets stay opaque over a transparent backdrop in ' + colorScheme, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 844 });
    const dialog = page.getByRole('dialog');
    for (const path of ['/', '/画面/選択/level-select.html', '/画面/選択/custom-select.html', '/画面/選択/student-select.html']) {
      await page.goto(path);
      if (path === '/') await page.locator('.about-button').click();
      if (path.endsWith('student-select.html')) await page.locator('[data-student-role="student"]').click();
      await expect(dialog).toBeVisible();
      const pageColor = await page.locator('html').evaluate(el => getComputedStyle(el).backgroundColor);
      expect(pageColor).toMatch(/^rgb\(/);
      await expect(dialog).toHaveCSS('background-color', pageColor);
      const backdrop = await dialog.evaluate(el => {
        const style = getComputedStyle(el, '::backdrop');
        return { color: style.backgroundColor, filter: style.backdropFilter };
      });
      expect(backdrop.color).toBe('rgba(0, 0, 0, 0)');
      expect(backdrop.filter).toContain('blur(');
      await expect(dialog.getByRole('heading')).toHaveCSS('mask-image', 'none', { pseudo: 'before' });
      for (const [width, height] of [[390, 844], [1280, 800]]) {
        await page.setViewportSize({ width, height });
        const box = await dialog.boundingBox();
        expect(box.width).toBe(width === 390 ? 358 : 600);
        expect(Math.abs(box.x * 2 + box.width - width)).toBeLessThan(1);
        expect(Math.abs(box.y * 2 + box.height - height)).toBeLessThan(1);
        expect(await dialog.locator('.welcome-body').evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0);
        await expect(dialog.locator('#welcome-continue')).toBeInViewport({ ratio: 1 });
      }
    }
  });
}

test('enlarged text scrolls inside the guide and each new step starts at the top', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto('/');
  await page.locator('.about-button').click();
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  const body = page.locator('.welcome-body');
  await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await page.getByRole('button', { name: '次へ' }).click();
  expect(await body.evaluate(el => el.scrollTop)).toBe(0);
  await expect(page.getByRole('button', { name: 'ホームへ進む' })).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: '前に戻る' }).click();
  await finishWelcome(page);
});

test('each first visit shows only the guide for the chosen role', async ({ page }) => {
  await page.goto('/');
  await page.locator('.about-button').click();
  await finishWelcome(page);
  await page.goto('/画面/選択/student-select.html');
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.locator('[data-student-role="student"]').click();
  const school = page.getByRole('dialog', { name: '学校での使い方' });
  await expect(school).toContainText('答えにくい問い');
  await school.getByRole('button', { name: '設定へ進む' }).click();
  await expect(page.locator('#quickStartButton')).toBeFocused();
  await page.locator('#backToRole').click();
  await page.locator('[data-student-role="student"]').click();
  await expect(school).toBeHidden();
  await page.locator('#backToRole').click();
  await page.locator('[data-student-role="teacher"]').click();

  const dialog = page.getByRole('dialog');
  const heading = dialog.getByRole('heading');
  await expect(dialog).toHaveAccessibleName('授業でできること');
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription(/重い内容を避ける.*ワークシート.*グループ/);
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: '「問いを選ぶ」の画面例' })).toBeFocused();
  await dialog.getByRole('button', { name: '授業の進め方を見る' }).press('Enter');
  await expect(dialog).toHaveAccessibleName('Omoi Live school');
  await expect(heading).toHaveAccessibleDescription(/全2ページの2ページ目.*生徒が端末.*授業モード.*QRコード.*40人.*投影前.*公開範囲.*教師のみ/);
  await expect(dialog.getByRole('listitem')).toHaveCount(3);
  await page.reload();
  await finishTeacherGuide(page);
  await expect(page.getByRole('link', { name: 'Omoi Live schoolで授業を準備する' })).toBeFocused();
  await page.reload();
  await expect(dialog).toBeHidden();

  await page.goto('/');
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBeNull();
});

test('the level guide explains depth, pickup and Live once without choosing a setting', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 320 });
  await page.goto('/画面/選択/level-select.html');
  const guide = page.getByRole('dialog', { name: 'レベルの選び方' });
  const heading = guide.getByRole('heading');
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription(/低.*身近な話.*中.*社会や倫理.*高.*人生の選択.*ピックアップ.*30問.*Omoi Live.*スマホ.*全員の意見/);
  await expect(guide.locator('#welcome-levels dt')).toHaveText(['低', '中', '高']);
  await expect(guide.getByRole('button')).toHaveCount(1);
  expect(await guide.locator('.welcome-body').evaluate(el =>
    el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight)).toBe(false);
  await guide.getByRole('button', { name: 'レベルを選ぶ' }).press('Enter');
  await expect(page.locator('.level-list input:focus')).toHaveCount(1);
  await expect(page.locator('.level-list input:checked')).toHaveCount(0);
  await expect(page.locator('#liveMode')).not.toBeChecked();
  await expect(page.locator('#nextButton')).toBeDisabled();
  await page.reload();
  await expect(guide).toBeHidden();
  await page.locator('label[for="level4"]').click();
  await page.locator('#nextButton').click();
  await expect(page).toHaveURL(/\/warning\.html$/);
});

test('the category guide closes without changing the selection or the existing tabs', async ({ page }) => {
  await page.goto('/画面/選択/custom-select.html');
  const guide = page.getByRole('dialog', { name: '問いの選び方' });
  await expect(guide.getByRole('heading')).toBeFocused();
  await expect(guide).toContainText('一問ずつ追加・除外');
  await expect(guide.getByRole('button')).toHaveCount(1);
  await guide.getByRole('button', { name: '問いを選ぶ' }).press('Enter');
  await expect(page.locator('#tabLabels')).toBeFocused();
  await expect(page.locator('#tabQuestions')).toContainText('問いを個別に選ぶ');
  await expect(page.locator('#labelList input:checked')).toHaveCount(0);
  await expect(page.locator('#nextButton')).toBeDisabled();
  await page.reload();
  await expect(guide).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBeNull();
});

for (const colorScheme of ['light', 'dark']) {
  test('teachers can preview six classroom actions without creating a room in ' + colorScheme, async ({ page }) => {
    const requests = [];
    page.on('request', request => {
      if (request.method() === 'POST' || request.url().includes('/api/')) requests.push(request.url());
    });
    await page.emulateMedia({ colorScheme, reducedMotion: 'no-preference' });
    await page.goto('/画面/選択/teacher-dashboard.html');
    const dialog = page.getByRole('dialog');
    const frame = dialog.locator('#teacher-frame');
    const replay = dialog.getByRole('button', { name: '操作例をもう一度再生' });
    const example = label => dialog.getByRole('button', { name: '「' + label + '」の画面例' });
    const checkExample = async (label, alt) => {
      await expect(example(label)).toHaveAttribute('aria-pressed', 'true');
      await expect(dialog.locator('.teacher-example[aria-pressed=true]')).toHaveCount(1);
      await expect(frame.getByRole('img', { name: alt })).toBeVisible();
      expect(await frame.locator('img').evaluateAll(imgs => imgs.every(img => img.naturalWidth > 0))).toBe(true);
    };

    expect((await dialog.boundingBox()).width).toBeGreaterThan(1000);
    await checkExample('問いを選ぶ', /重い内容を避ける/);
    await expect(frame.locator('img')).toHaveCount(2);
    const timedExample = () => frame.evaluate(el =>
      el.getAnimations({ subtree: true }).some(a => a.animationName === 'teacher-settings' && a.playState === 'running'));
    await frame.evaluate(el => el.getAnimations({ subtree: true }).forEach(animation => animation.finish()));
    await replay.press('Enter');
    await expect.poll(timedExample).toBe(true);
    await expect(replay).toBeFocused();

    await example('教材を印刷する').press('Enter');
    await checkExample('教材を印刷する', /ワークシート/);
    await expect(frame.getByRole('img', { name: /3問/ })).toBeVisible();
    await expect(dialog.getByRole('button', { name: '実物大で見る' })).toHaveCount(0);
    await example('クラスで話し合う').click();
    await checkExample('クラスで話し合う', /投影/);
    await dialog.locator('#welcome-continue').click();
    await checkExample('問いを確認する', /授業を始める/);
    await example('生徒を招待する').click();
    await checkExample('生徒を招待する', /QRコードを拡大/);
    await example('投影前に公開範囲を選ぶ').click();
    await checkExample('投影前に公開範囲を選ぶ', /教師のみ/);
    await dialog.getByRole('button', { name: '前に戻る' }).click();
    await checkExample('問いを選ぶ', /重い内容を避ける/);
    await finishTeacherGuide(page);
    expect(requests).toEqual([]);
  });
}

test('teacher previews load on wide screens only and reduced motion shows the final settings', async ({ page }) => {
  const images = [];
  page.on('request', request => {
    const path = decodeURI(new URL(request.url()).pathname);
    if (path.startsWith('/画像/授業ガイド/')) images.push(path.split('/').pop());
  });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/画面/選択/teacher-dashboard.html');
  const preview = page.locator('#teacher-preview');
  await expect(preview).toBeHidden();
  await expect(page.getByRole('button', { name: /の画面例/ })).toHaveCount(0);
  expect(images).toEqual([]);

  await page.setViewportSize({ width: 900, height: 560 });
  await expect(preview.getByRole('img', { name: /重い内容を避ける/ })).toBeVisible();
  await expect(preview.getByRole('button')).toHaveCount(0);
  expect(await preview.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
  expect(images).toEqual(['select-dark.webp']);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(preview).toBeHidden();
  await finishTeacherGuide(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.reload();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(images).toEqual(['select-dark.webp']);
});

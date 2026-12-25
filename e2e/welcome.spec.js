const { test, expect } = require('@playwright/test');
const { finishWelcome, finishTeacherGuide } = require('./welcome-guide');
const sample = require('../データ/質問/level2.json').find(q => q.id === 'bridge-036');

test('a first visit introduces an Omoi question and three features without starting a session', async ({ page }) => {
  await page.goto('/');
  const dialog = page.getByRole('dialog');
  const heading = dialog.getByRole('heading');
  const back = dialog.getByRole('button', { name: '前に戻る' });
  await expect(dialog).toHaveAccessibleName('Omoiへようこそ');
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription(/全2ページの1ページ目.*重い話題.*社会問題/);
  const text = await dialog.locator('#welcome-sample').textContent();
  expect(text.replace(/\s/g, '')).toBe(sample.question);
  await expect(dialog.getByRole('button')).toHaveCount(1);
  await expect(dialog.locator('img, picture, video, input, textarea')).toHaveCount(0);

  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveAccessibleName('Omoiでできること');
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription(/全2ページの2ページ目.*カテゴリー.*ヒント.*Omoi Live/);
  await expect(dialog.locator('dt')).toHaveText(['問いを選ぶ', '対話を深める', '意見を見比べる']);
  await expect(dialog.locator('blockquote')).toHaveCount(0);
  await expect(dialog.locator('#welcome-sample')).toBeHidden();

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
  expect(await other.locator('.description').innerText()).toBe(
    '人間関係から社会問題、倫理、人生の選択まで。\n' +
    '正解のない問いをきっかけに、相手の考えと自分の考えを深める無償の質問カード。'
  );
});

test('only the final button marks the guide as read, with a fallback to tab storage', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: '次へ' }).click();
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Omoiでできること');
  await page.reload();
  await finishWelcome(page);
  await page.reload();
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('the guide still closes when both storage areas are blocked', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, { get() { throw new Error('blocked'); } });
    }
  });
  await page.goto('/');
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

test('enlarged text scrolls inside the guide and each new step starts at the top', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto('/');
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

test('teachers can replay the class guide independently of the home welcome', async ({ page }) => {
  await page.goto('/');
  await finishWelcome(page);
  await page.goto('/画面/選択/student-select.html');
  await expect(page.locator('#roleStep')).toContainText('友人関係');
  await page.locator('[data-student-role="student"]').click();
  await expect(page.locator('#settingsGuide')).toContainText('答えずに次へ');
  await page.locator('#backToRole').click();
  await expect(page.locator('#settingsGuide')).toBeHidden();
  await page.locator('[data-student-role="teacher"]').click();

  const dialog = page.getByRole('dialog');
  const heading = dialog.getByRole('heading');
  await expect(dialog).toHaveAccessibleName('授業でできること');
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription(/重い内容を避ける.*ワークシート.*グループ/);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveAccessibleName('Omoi Live school');
  await expect(heading).toHaveAccessibleDescription(/全2ページの2ページ目.*QRコード.*40人.*教師のみ.*投影/);
  await expect(dialog.getByRole('listitem')).toHaveCount(3);
  await page.reload();
  await finishTeacherGuide(page);
  await expect(page.getByRole('link', { name: 'Omoi Live schoolで授業を準備する' })).toBeFocused();
  await page.reload();
  await expect(dialog).toBeHidden();

  const reopen = page.getByRole('button', { name: '授業ガイド' });
  await reopen.click();
  await finishTeacherGuide(page);
  await expect(reopen).toBeFocused();
  await page.goto('/');
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBeNull();
});

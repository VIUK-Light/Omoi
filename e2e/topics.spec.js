const { test, expect } = require('@playwright/test');

const social = '/topics/social-issues/';
const philosophy = '/topics/philosophy/';
const education = '/education/';
const question = page => page.locator('[data-part="question"]');

test.describe('JavaScriptを使わない場合', () => {
  test.use({ javaScriptEnabled: false });
  test('問いと授業案を最後まで読める', async ({ page }) => {
    for (const path of [social, philosophy]) {
      await page.goto(path);
      await expect(page.locator('li[data-id] h3')).toHaveCount(20);
      await expect(page.locator('li[data-id] h3').last()).toBeVisible();
      await expect(question(page)).not.toBeEmpty();
      await expect(page.getByRole('button')).toHaveCount(0);
    }
    await page.goto(education);
    await expect(page.getByRole('row')).toHaveCount(5);
    await expect(page.locator('.screen img:visible')).toHaveCount(2);
  });
});

test('社会問題: 順に進み、場面・ヒント・背景・言葉の意味を読める', async ({ page }) => {
  await page.goto(social);
  await expect(page.locator('[data-part="number"]')).toHaveText('7 / 20');
  await page.getByRole('button', { name: '次の問い' }).click();
  const next = page.locator('li[data-id]').nth(7);
  await expect(question(page)).toHaveText(await next.locator('h3').textContent());
  await expect(question(page)).toBeFocused();
  await expect(page.locator('[data-part="setting"]')).toHaveText(await next.locator('[data-scene]').textContent());

  const item = page.locator('#q-r6-10-02-l3');
  await item.locator('summary').click();
  for (const name of ['考えるヒント', 'この問いの背景', '言葉の意味']) {
    await expect(item.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  await item.getByRole('link', { name: 'Omoiで開く' }).click();
  await expect(page.locator('#questionText')).toContainText('運営会社は被害を補償するべき？', { timeout: 20000 });
});

test('問いごとのリンクを共有でき、開くとその問いが出る', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(social);
  await page.evaluate(() => Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }));
  const item = page.locator('#q-politics-001');
  await item.getByRole('button', { name: '共有' }).click();
  await expect(page.locator('#topicStatus')).toHaveText('問いとリンクをコピーしました');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const url = copied.split('\n').pop();
  expect(url).toMatch(/\/topics\/social-issues\/#q-politics-001$/);
  await page.goto('about:blank');
  await page.goto(url);
  await expect(item).toBeInViewport();

  await page.goto(`${philosophy}#q-bridge-108`);
  await expect(question(page)).toHaveText('仲間の行動にどこまで責任を持てる？');
  await expect(question(page)).toBeInViewport();
});

test('哲学対話: 20問を重複なく引き、さらに問える', async ({ page }) => {
  await page.goto(philosophy);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const seen = new Set([await question(page).textContent()]);
  for (let i = 0; i < 19; i++) {
    await page.getByRole('button', { name: '別の問いを引く' }).click();
    seen.add(await question(page).textContent());
  }
  expect(seen.size).toBe(20);
  await expect(page.locator('#deeper')).toBeHidden();
  await page.getByRole('button', { name: 'さらに問う' }).click();
  await expect(page.locator('#deeper')).toBeVisible();

  const row = page.locator('#q-bridge-192');
  for (let i = 0; i < 2; i++) {
    await row.getByRole('link').click();
    await expect(question(page)).toHaveText(await row.locator('h3').textContent());
    await expect(question(page)).toBeInViewport();
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  }
  // 続きの問いは、いま表示している問いのまとまりに合わせる。
  await page.getByRole('button', { name: 'さらに問う' }).click();
  await expect(page.locator('[data-part="deeper-text"]')).toHaveText(await page.locator('#group-3 .aside span').textContent());
  expect(errors).toEqual([]);
});

test('教育: 授業の問いを選んだ状態で準備画面とワークシートへ進める', async ({ page }) => {
  await page.goto(education);
  await page.getByRole('link', { name: 'この問いで準備する' }).click();
  await expect(page.locator('body')).toContainText('反対はないよね', { timeout: 20000 });
  await page.goto(education);
  await page.getByRole('link', { name: 'ワークシートを作る' }).click();
  await expect(page.locator('body')).toContainText('反対はないよね', { timeout: 20000 });

  await page.goto(education);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.lesson-plan table')).toBeVisible();
  await expect(page.locator('.lesson-live')).toBeHidden();
  await expect(page.locator('.topic-header')).toBeHidden();
});

for (const colorScheme of ['light', 'dark']) {
  test(`特集ページは横にはみ出さず、押しやすい大きさを保つ (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const path of [social, philosophy, education]) {
      await page.goto(path);
      for (const width of [320, 390, 430, 768, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} ${width}`).toBe(width);
        const small = await page.locator('main :is(button, summary, .button):visible').evaluateAll(all =>
          all.filter(el => el.getBoundingClientRect().height < 44).map(el => el.textContent));
        expect(small, `${path} ${width}`).toEqual([]);
      }
    }
    expect(errors).toEqual([]);
  });
}

test('トップには特集へのリンクを並べない', async ({ page }) => {
  await page.goto('/');
  for (const path of [social, philosophy, education]) await expect(page.locator(`a[href="${path}"]`)).toHaveCount(0);
});

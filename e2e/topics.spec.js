const { test, expect } = require('@playwright/test');

const social = '/topics/social-issues/';
const philosophy = '/topics/philosophy/';
const education = '/education/';
const promo = {
  [social]: '.topic-live',
  [philosophy]: '.topic-live',
  [education]: '.lesson-live',
};

test.describe('JavaScriptを使わない場合', () => {
  test.use({ javaScriptEnabled: false });
  test('トップから使い方と授業案を通って両方の問いに進める', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto('/');
    await expect(page).toHaveTitle(/質問カード/);
    await page.getByRole('link', { name: '使い方' }).click();
    await page.getByRole('link', { name: '中学校の道徳で使える15分の授業案' }).click();
    await expect(page).toHaveURL(education);
    for (const [name, path] of [['哲学対話の問い', philosophy], ['社会問題の問い', social]]) {
      await page.getByRole('link', { name: new RegExp(name) }).click();
      await expect(page).toHaveURL(path);
      await expect(page.locator('li[data-id] h3')).toHaveCount(20);
      await page.goBack();
    }
  });

  test('問いと授業案を最後まで読める', async ({ page }) => {
    for (const path of [social, philosophy]) {
      await page.goto(path);
      await expect(page.locator('li[data-id] h3')).toHaveCount(20);
      await expect(page.locator('li[data-id] h3').first()).toBeVisible();
      await expect(page.locator('li[data-id] h3').last()).toBeVisible();
      await expect(page.getByRole('button')).toHaveCount(0);
    }
    await page.goto(education);
    await expect(page.getByRole('row')).toHaveCount(5);
    await expect(page.locator('.lesson-board .question')).toBeVisible();
    await expect(page.locator('.screen img:visible')).toHaveCount(2);
  });
});

test('社会問題: 場面・ヒント・背景・言葉の意味を一覧で読める', async ({ page }) => {
  await page.goto(social);
  await expect(page.locator('li[data-id]')).toHaveCount(20);
  await expect(page.locator('#q-technology-005 h3')).toHaveText('多くの人の暮らしが楽になるとしても、一部の人の仕事がなくなるAIの導入を社会は受け入れるべきだと思う？');
  await expect(page.locator('#q-technology-005 [data-scene]')).toContainText('企業がAIを導入すると');

  const item = page.locator('#q-r6-10-02-l3');
  await item.locator('summary').click();
  for (const name of ['考えるヒント', 'この問いの背景', '言葉の意味']) {
    await expect(item.getByRole('heading', { name, exact: true })).toBeVisible();
  }
  await expect(page.locator('.social-list').getByRole('link', { name: 'Omoiで開く' })).toHaveCount(0);
  await page.locator('.topic-live').getByRole('link', { name: 'Omoiを開く' }).click();
  await expect(page).toHaveURL(/select\.html/);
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
  await expect(page.locator('#q-bridge-108 h3')).toHaveText('仲間の行動にどこまで責任を持てる？');
  await expect(page.locator('#q-bridge-108')).toBeInViewport();
});

test('哲学対話: 20問を一覧で読め、さらに問う文も残る', async ({ page }) => {
  await page.goto(philosophy);
  const questions = page.locator('li[data-id] h3');
  await expect(questions).toHaveCount(20);
  const texts = await questions.allTextContents();
  expect(new Set(texts).size).toBe(20);
  await expect(page.locator('#group-1 .aside span')).toHaveText('相手にとっての優しさと、自分が安心できる行動は同じでしょうか。');
  await page.locator('.thinking-uses a[href="#q-bridge-192"]').click();
  await expect(page.locator('#q-bridge-192')).toBeInViewport();
  await page.locator('.topic-live').getByRole('link', { name: 'Omoiを開く' }).click();
  await expect(page).toHaveURL(/select\.html/);
});

test('教育: 最後の案内からOmoiを開け、印刷では授業案だけが残る', async ({ page }) => {
  await page.goto(education);
  await page.locator('.lesson-live').getByRole('link', { name: 'Omoiを開く' }).click();
  await expect(page).toHaveURL(/select\.html/);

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
  await expect(page.getByRole('link', { name: '使い方' })).toBeVisible();
  await expect(page.locator('.theme-control')).toBeVisible();
});

test('一覧ページのヘッダーはVIUK-Lightの印と名前で、使い方と表示設定を出さない', async ({ page }) => {
  for (const path of [social, philosophy, education]) {
    await page.goto(path);
    const header = page.locator('.topic-header');
    await expect(header.locator('img[src="/画像/viuk-light-mark.png"]')).toBeVisible();
    await expect(header.getByText('VIUK-Light', { exact: true })).toBeVisible();
    await expect(header.getByRole('link', { name: 'VIUK-Light、トップへ戻る' })).toHaveAttribute('href', '/');
    await expect(header).not.toContainText('Omoi');
    await expect(header.getByRole('link', { name: '使い方' })).toHaveCount(0);
    await expect(page.locator('.theme-control')).toBeHidden();
  }
});

test('問いはページでいちばん大きく読め、無償であることは最後の案内にある', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of [social, philosophy, education]) {
      await page.goto(path);
      const sizes = await page.evaluate((promoSelector) => {
        const question = document.querySelector(promoSelector === '.lesson-live' ? '.lesson-board .question' : 'li[data-id] h3');
        const others = [...document.querySelectorAll('main h1, main h2, main p, main .lead, main .scene, main .setting')]
          .filter(node => !node.closest(promoSelector) && node !== question);
        const questionSize = parseFloat(getComputedStyle(question).fontSize);
        const otherMax = Math.max(...others.map(node => parseFloat(getComputedStyle(node).fontSize)));
        const top = (document.querySelector('h1')?.textContent || '') + (document.querySelector('.lead')?.textContent || '');
        return { questionSize, otherMax, top, promoText: document.querySelector(promoSelector)?.textContent || '' };
      }, promo[path]);
      expect(sizes.questionSize, `${path} ${width}`).toBeGreaterThan(sizes.otherMax);
      expect(sizes.top, path).not.toMatch(/無償|無料/);
      expect(sizes.promoText, path).toContain('無償');
    }
  }
});

test('先頭は検索した話題で、製品の案内は最後にある', async ({ page }) => {
  for (const path of [social, philosophy, education]) {
    await page.goto(path);
    const heading = page.locator('h1');
    await expect(heading).toBeVisible();
    await expect(heading).not.toContainText('Omoi');
    const lead = page.locator('main .lead, main h1 + p').first();
    await expect(lead).toBeVisible();
    await expect(lead).not.toContainText('Omoi');
    await expect(page.locator('main').getByRole('link', { name: 'Omoiを開く' })).toHaveCount(1);
    const order = await page.evaluate((promoSelector) => {
      const main = document.querySelector('main');
      const nodes = [...main.children];
      const more = nodes.findIndex(node => node.classList.contains('topic-more'));
      const promoIndex = nodes.findIndex(node => node.matches(promoSelector));
      const firstText = (main.querySelector('h1')?.textContent || '') + (main.querySelector('.lead')?.textContent || '');
      const promo = main.querySelector(promoSelector);
      const images = [...(promo?.querySelectorAll('img') || [])].map(img => img.getAttribute('src') || '');
      return {
        more,
        promoIndex,
        last: nodes.length - 1,
        firstText,
        hasStage: Boolean(main.querySelector('[data-stage]')),
        promoText: promo?.textContent || '',
        images,
        openHref: promo?.querySelector('a.button')?.getAttribute('href') || '',
        detailHref: promo?.querySelector('.topic-detail a')?.getAttribute('href') || '',
      };
    }, promo[path]);
    expect(order.hasStage, path).toBe(false);
    expect(order.more, path).toBeGreaterThan(-1);
    expect(order.promoIndex, path).toBe(order.last);
    expect(order.promoIndex, path).toBeGreaterThan(order.more);
    expect(order.firstText, path).not.toMatch(/Omoi|Live|この問いで話す/);
    expect(order.promoText, path).toContain('こんな質問がOmoiでできるよ');
    expect(order.promoText, path).toContain('Omoi');
    expect(order.promoText, path).not.toMatch(/Live/);
    expect(order.openHref, path).toBe('/画面/選択/select.html');
    expect(order.detailHref, path).toBe('https://viuk-light.org/');
    expect(order.images, path).toEqual([
      '/画像/特集/omoi-select-light.webp',
      '/画像/特集/omoi-select-dark.webp',
      '/画像/特集/omoi-question-light.webp',
      '/画像/特集/omoi-question-dark.webp',
    ]);
  }
});

test('ほかの特集リンクは、ページにない件数を名乗らない', async ({ page }) => {
  const expected = {
    [social]: ['哲学対話の問い', '道徳の授業案', '質問一覧をすべて見る'],
    [philosophy]: ['社会問題の問い', '道徳の授業案', '質問一覧をすべて見る'],
    [education]: ['哲学対話の問い', '社会問題の問い', '質問一覧をすべて見る'],
  };
  for (const path of [social, philosophy, education]) {
    await page.goto(path);
    const labels = await page.locator('.topic-more strong').allTextContents();
    expect(labels, path).toEqual(expected[path]);
    expect(labels.join(''), path).not.toMatch(/120/);
    if (path !== education) await expect(page.locator('li[data-id] h3')).toHaveCount(20);
  }
});

test('同じ問いのリンクを押し直すと、その問いに戻る', async ({ page }) => {
  for (const [path, link] of [
    [philosophy, '.thinking-uses a[href="#q-bridge-192"]'],
    [social, '.number[href="#q-ethics-002"]'],
  ]) {
    await page.goto(path);
    const id = (await page.locator(link).getAttribute('href')).slice(1);
    await page.locator(link).click();
    await expect(page.locator(`#${id}`)).toBeInViewport();
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator(link).click();
    await expect(page.locator(`#${id}`)).toBeInViewport();
  }
});

test('共有できないときは、いま見ている問いのリンクを出す', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { value: undefined });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } });
  });
  await page.goto(social);
  const item = page.locator('#q-ethics-002');
  await item.getByRole('button', { name: '共有' }).click();
  const link = page.locator('[role="status"] a');
  await expect(link).toBeVisible();
  await expect(link).toHaveText(/#q-ethics-002$/);
});

test('教育: ダーク表示から印刷しても黒板の問いが読める', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('omoi_theme', 'dark'));
  await page.goto('/education/');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.lesson-board')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(page.locator('.lesson-board .question')).toHaveCSS('color', 'rgb(0, 0, 0)');
});

test('教育: 目次から授業案の各見出しへ移れる', async ({ page }) => {
  await page.goto('/education/');
  const links = page.locator('.lesson-toc a');
  await expect(links).toHaveText(await page.locator('.lesson > section:not(.lesson-live) > h2').allTextContents());
  for (const link of await links.all()) {
    await link.click();
    await expect(page.locator(`${await link.getAttribute('href')} > h2`)).toBeInViewport();
  }
});

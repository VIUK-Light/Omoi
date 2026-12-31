const { test, expect } = require('@playwright/test');

const paths = [
  '/education/elementary/', '/education/middle-school/', '/education/debate/', '/education/inquiry/',
  '/kids/town/', '/kids/nature/', '/topics/friends/', '/topics/values/',
];

test.describe('特集を静的なページとして読める', () => {
  test.use({ javaScriptEnabled: false });
  test('一覧から全特集へ進め、画像と本文を狭い画面でも読める', async ({ page }) => {
    await page.goto('/topics/');
    for (const path of paths) await expect(page.locator(`main a[href="${path}"]`)).toHaveCount(1);
    for (const path of ['/topics/', ...paths]) {
      await page.goto(path);
      const list = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent())
        ['@graph'].find(node => node['@type'] === 'ItemList');
      const entries = page.locator(path === '/topics/' ? '.links a' : '.questions li');
      expect(await entries.evaluateAll(els => els.map(el => el.getAttribute('href') || location.pathname + '#' + el.id)))
        .toEqual(list.itemListElement.map(item => item.url.replace('https://omoi.viuk-light.org', '')));
      const closing = page.locator('main > .closing:last-child, article > .closing:last-child');
      await expect(closing.locator('h2')).toHaveText('このようなことがOmoiでできます');
      await expect(closing.locator('a.action')).toBeVisible();
      await expect(closing.locator('figure img')).toHaveCount(1);
      for (const image of await page.locator('figure img').all()) {
        await image.scrollIntoViewIfNeeded();
        await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBe(Number(await image.getAttribute('width')));
      }
      for (const width of [320, 390, 820, 1024, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(width);
      }
    }
  });
});

for (const path of paths) {
  test(`${path} 掲載した問いと同じ内容を開ける`, async ({ page }) => {
    await page.goto(path);
    const items = await page.locator('.questions li').evaluateAll(els => els.map(el => ({
      text: el.querySelector('.question').textContent, url: el.querySelector('a.open').href,
    })));
    const worksheet = page.locator('a[href*="worksheet.html"]');
    if (path.startsWith('/education/') && !path.endsWith('/elementary/')) {
      await worksheet.click();
      await expect(page.locator('.worksheet-question')).toHaveText(items.map(item => item.text));
      await expect(page.locator('#printButton')).toBeEnabled();
    }
    for (const { text, url } of items) {
      await page.goto(url);
      if (url.includes('/school/kids/')) {
        await expect(page.locator('#play')).toBeVisible();
        await expect.poll(() => page.locator('#question').evaluate(element => {
          const copy = element.cloneNode(true);
          copy.querySelectorAll('rt').forEach(rt => rt.remove());
          return copy.textContent.trim();
        })).toBe(text);
      } else {
        await expect(page.locator('#questionText')).toHaveText(text);
      }
    }
  });
}

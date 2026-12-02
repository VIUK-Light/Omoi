const { test, expect } = require('@playwright/test');

const redirects = [
  ['/guide.html?ref=v2#safe-conversation', '/画面/案内/guide.html?ref=v2#safe-conversation'],
  ['/howto.html', '/画面/案内/guide.html'],
  ['/terms.html#section-9', '/画面/案内/terms.html#section-9'],
  ['/select.html', '/画面/選択/level-select.html'],
  ['/warning.html?pickup=1', '/画面/対話/warning.html?pickup=1'],
  ['/warning3.html', '/画面/対話/warning3.html'],
];

const decodedUrl = url => decodeURIComponent(url.pathname) + url.search + url.hash;

test.beforeEach(async ({ page }) => {
  await page.route('https://challenges.cloudflare.com/**', route => route.abort());
});

for (const [oldUrl, currentUrl] of redirects) {
  test(`${oldUrl} opens the corresponding v3 page`, async ({ page }) => {
    await page.goto(oldUrl, { waitUntil: 'commit' });
    await expect(page).toHaveURL(url => decodedUrl(url) === currentUrl);
  });
}

test('an old question link opens the selected question', async ({ page }) => {
  const query = '?level=3&id=family-law-001#questionText';
  await page.goto(`/question.html${query}`, { waitUntil: 'commit' });
  await expect(page).toHaveURL(url => decodedUrl(url) === `/画面/対話/question.html${query}`);
  await expect(page.locator('#questionText')).toContainText('共同親権');
});

test('retired Level 1 links explain the change and offer a low-level question', async ({ page }) => {
  await page.goto('/question.html?level=1');
  await expect(page.getByRole('heading', { name: '旧 Level 1「身近な話」は終了しました' })).toBeVisible();
  await page.getByRole('link', { name: '「低」の問いを開く' }).click();
  await expect(page).toHaveURL(url => decodeURIComponent(url.pathname) === '/画面/対話/question.html' && url.searchParams.get('level') === '2');
  await expect(page.locator('#nextQuestionButton')).toBeEnabled();
});

test('the old social preview image URL still serves a PNG', async ({ request }) => {
  const response = await request.get('/og-image.png');
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toBe('image/png');
});

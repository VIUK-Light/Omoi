const { test, expect } = require('@playwright/test');

// 実際の RoomDO を使用する。別ターミナルで npm run dev:live を起動して実行する。
// 先生画面の初回案内は専用のテストで確かめる。ほかのテストは見終えた状態から始める。
test.beforeEach(({ page }) => page.addInitScript(() => {
  localStorage.setItem('omoi-kids-teacher-welcome-seen', '1');
}));

test.skip(process.env.KIDS_LIVE !== '1', 'ローカルの Omoi Live が必要です');
test.setTimeout(120000);

async function createLesson(page, mode, groupCount) {
  await page.goto('/school/kids/?teacher');
  await page.locator('#themes label').last().click();
  await page.getByRole('checkbox', { name: /みんなのしゃしん/ }).check();
  if (mode === 'groups') await page.getByRole('checkbox', { name: /みんなの声/ }).check();
  await page.locator('#delivery input[value="' + mode + '"]').check();
  if (groupCount) await page.locator('#group-count').selectOption(String(groupCount));
  await page.locator('#project').click();
  await expect(page.locator('#share')).toBeVisible({ timeout: 15000 });
  const link = await page.locator('#share-link').inputValue();
  expect(new URL(link).search).toMatch(/^\?live=[A-Z0-9]{6}$/);
  await page.locator('#share button[aria-label="閉じる"]').click();
  return link;
}

test('Teacher moves every device with no name, submission or child navigation', async ({ page, context }) => {
  const link = await createLesson(page, 'class');
  const child = await context.newPage();
  await child.goto(link);
  await expect(child.locator('#speaker')).toHaveAccessibleName('一人で考えよう');
  await expect(child.locator('#next')).toBeHidden();
  await expect(child.locator('#opinion')).toBeHidden();
  await page.locator('#next').click();
  await expect(child.locator('#speaker')).toHaveAccessibleName('みんなで話そう');
  await child.reload();
  await expect(child.locator('#speaker')).toHaveAccessibleName('みんなで話そう');
  await page.locator('#previous').click();
  await expect(child.locator('#speaker')).toHaveAccessibleName('一人で考えよう');
  await page.locator('#stop').click();
  await page.locator('#leave').click();
  await expect(child.locator('#finish')).toBeVisible();
});

for (const groupCount of [2, 10]) {
  test(`Kids Live offers exactly ${groupCount} groups and the teacher can advance the last group`, async ({ page, context }) => {
    const link = await createLesson(page, 'groups', groupCount);
    const child = await context.newPage();
    await child.setViewportSize({ width: 320, height: 568 });
    await child.goto(link);
    const choices = child.locator('#group-choices button');
    await expect(choices).toHaveCount(groupCount);
    const lastGroup = groupCount === 10 ? '10ぱん' : '2はん';
    await expect(choices.last()).toHaveText(lastGroup);
    await expect(choices.last()).toBeInViewport({ ratio: 1 });
    await choices.first().click();
    await child.locator('#choose-other').click();
    await choices.last().click();
    await expect(child.locator('#live-title')).toHaveText(lastGroup + 'でいい？');
    await expect(child.locator('#enter-group')).toBeInViewport({ ratio: 1 });
    await child.locator('#enter-group').click();
    await expect(child.locator('#live-role')).toHaveText(lastGroup + '・1ばん（だいひょう）');
    await page.locator('#manage').click();
    const rows = page.locator('.group-row');
    await expect(rows).toHaveCount(groupCount);
    await expect(rows.last().locator('h3')).toHaveText(groupCount + '班');
    await expect(rows.first().locator('small')).toHaveText('0台');
    await expect(rows.last().locator('small')).toHaveText('1台');
    await rows.last().locator('.group-step').selectOption('1');
    await expect(child.locator('#speaker')).toHaveAccessibleName('みんなで話そう');
    await page.locator('#transfer').click();
    await page.locator('#transfer-member').selectOption(groupCount + ':1');
    const target = page.locator('#transfer-group');
    await expect(target.locator('option:not([value=""])')).toHaveCount(groupCount);
    await expect(target.locator('option').last()).toHaveJSProperty('disabled', true);
    await target.selectOption('1');
    await page.locator('#transfer-form button[type=submit]').click();
    await expect(child.locator('#live-role')).toHaveText('1ぱん・1ばん（だいひょう）');
    await expect(child.locator('#speaker')).toHaveAccessibleName('一人で考えよう');
    await expect(rows.last().locator('small')).toHaveText('0台');
    await expect(rows.first().locator('small')).toHaveText('1台');
    await page.locator('#progress').getByRole('button', { name: '閉じる' }).click();
    await page.locator('#stop').click();
    await page.locator('#leave').click();
    await expect(child.locator('#finish')).toBeVisible();
  });
}

test('Five groups, voting, representative changes, private summaries and teacher spotlight', async ({ page, context }, info) => {
  const link = await createLesson(page, 'groups');
  async function join(group) {
    const tab = await context.newPage();
    await tab.setViewportSize({ width: 390, height: 844 });
    await tab.goto(link);
    await tab.locator('#group-choices button').nth(group - 1).click();
    await tab.locator('#enter-group').click();
    await expect(tab.locator('#play')).toBeVisible({ timeout: 15000 });
    return tab;
  }
  const [a, b, c, d, e] = await Promise.all([1, 2, 3, 4, 5].map(join));
  const peer = await join(1);
  await expect(peer.locator('#next')).toBeHidden();
  await a.locator('#next').click();
  await expect(peer.locator('#speaker')).toHaveAccessibleName('みんなで話そう');
  await expect(b.locator('#speaker')).toHaveAccessibleName('一人で考えよう');
  for (const [tab, text] of [[a, 'たしかめる'], [peer, 'ほかのしゃしんをえらぶ']]) {
    await tab.locator('#opinion').click();
    await tab.locator('#idea-text').fill(text);
    await tab.locator('#idea-form button').click();
  }
  await expect(peer.locator('#ideas button')).toHaveCount(2);
  await peer.locator('#ideas button').first().click();
  await expect(a.locator('#tally')).toContainText('1 / 2');
  await expect(a.locator('#tally')).not.toContainText('いちばん');
  await expect(a.locator('#idea-warning')).toBeVisible();
  await a.locator('#idea-text').fill('たしかめてみる');
  await a.locator('#idea-form button').click();
  await expect(peer.locator('#revote-note')).toBeVisible();
  await expect(a.locator('#revote-note')).toBeHidden();
  await expect(a.locator('#tally')).toContainText('0 / 2');
  await peer.locator('#ideas button').first().click();
  await expect(peer.locator('#revote-note')).toBeHidden();
  await a.locator('#ideas button').first().click();
  await expect(peer.locator('#ideas button strong').first()).toHaveText('2ひょう');
  await expect(peer.locator('#tally')).toContainText('1ばんが いちばん');
  await expect(peer.locator('#use-idea')).toBeHidden();
  await a.locator('#use-idea').click();
  await expect(a.locator('#opinion-text')).toHaveValue('たしかめてみる');
  await peer.locator('#ideas button').last().click();
  await expect(a.locator('#ideas button strong').first()).toHaveText('1ひょう');
  await expect(a.locator('#use-idea')).toBeHidden();
  await expect(a.locator('#opinion-text')).toHaveValue('たしかめてみる');
  await info.attach('ballot', { body: await peer.screenshot(), contentType: 'image/png' });
  await page.locator('#manage').click();
  const first = page.locator('.group-row').first();
  await expect(page.locator('.group-row')).toHaveCount(5);
  await first.locator('.representative').selectOption('2');
  await expect(peer.locator('#next')).toBeVisible();
  await expect(a.locator('#next')).toBeHidden();
  await peer.reload();
  await expect(peer.locator('#next')).toBeVisible();
  await peer.locator('#opinion').click();
  await expect(peer.locator('#ideas button').last()).toHaveAttribute('aria-pressed', 'true');
  await peer.locator('#opinion-text').fill('みんなにきいてからえらぶ');
  await peer.locator('#send-opinion').click();
  await expect(peer.locator('#write')).toBeHidden();
  await b.locator('#opinion').click();
  await expect(b.locator('#ballot')).toBeHidden();
  await b.locator('#opinion-text').fill('べつのしゃしんにする');
  await b.locator('#send-opinion').click();
  await expect(b.locator('#write')).toBeHidden();
  await first.locator('summary').click();
  await expect(first.locator('p')).toHaveText('みんなにきいてからえらぶ');
  await expect(b.locator('#spotlight')).toBeHidden();
  await expect(page.locator('.group-row').last()).toBeInViewport({ ratio: 1 });
  await info.attach('progress', { body: await page.screenshot(), contentType: 'image/png' });
  await first.locator('button').click();
  for (const device of [page, a, peer, b, c, d, e]) {
    await expect(device.locator('#spotlight')).toBeVisible();
    await expect(device.locator('#spotlight-text')).toHaveText('みんなにきいてからえらぶ');
  }
  await info.attach('spotlight', { body: await e.screenshot(), contentType: 'image/png' });
  await page.locator('#hide-opinion').click();
  await expect(e.locator('#spotlight')).toBeHidden();
  await expect(e.locator('#spotlight-text')).toBeEmpty();
  await page.locator('#manage').click();
  await page.locator('.group-step').nth(4).selectOption('2');
  await expect(e.locator('#speaker')).toHaveAccessibleName('ふりかえり');
  await expect(c.locator('#speaker')).toHaveAccessibleName('一人で考えよう');
  await page.locator('#class-step').selectOption('1');
  await page.locator('#align').click();
  for (const device of [page, a, peer, b, c, d, e]) {
    await expect(device.locator('#speaker')).toHaveAccessibleName('みんなで話そう');
  }
  await page.locator('#stop').click();
  await page.locator('#leave').click();
  await expect(e.locator('#finish')).toBeVisible();
});

test('Drafts stay on the same card during group moves and class sharing, then clear on transfer', async ({ page, context }) => {
  const link = await createLesson(page, 'groups');
  const a = await context.newPage();
  const b = await context.newPage();
  for (const tab of [a, b]) {
    await tab.setViewportSize({ width: 390, height: 844 });
    await tab.goto(link);
    await tab.locator('#group-choices button').nth(2).click();
    await expect(tab.locator('#live-title')).toHaveText('3ぱんでいい？');
    await tab.locator('#choose-other').click();
    await tab.locator('#group-choices button').first().click();
    await tab.locator('#enter-group').click();
    await expect(tab.locator('#play')).toBeVisible();
  }
  await b.locator('#opinion').click();
  await expect(b.locator('#idea-note')).toContainText('クラスのみんな');
  await b.locator('#idea-text').fill('まずきこう');
  await b.locator('#idea-form button').click();
  await expect(b.locator('#idea-draft')).toBeHidden();
  await b.locator('#idea-text').fill('みんなにききたい');
  await a.locator('#next').click();
  await expect(b.locator('#write')).toBeHidden();
  await b.locator('#opinion').click();
  await expect(b.locator('#idea-text')).toHaveValue('みんなにききたい');
  await expect(b.locator('#idea-draft')).toBeVisible();
  await a.locator('#opinion').click();
  await expect(a.locator('#ideas')).toContainText('まずきこう');
  await expect(a.locator('#ideas')).not.toContainText('みんなにききたい');
  await expect(a.locator('#opinion-note')).toBeVisible();
  await a.locator('#opinion-text').fill('1まいめのまとめ');
  await a.locator('#send-opinion').click();
  await expect(a.locator('#write')).toBeHidden();
  await a.locator('#opinion').click();
  await a.locator('#idea-text').fill('じぶんのあん');
  await a.locator('#opinion-text').fill('まとめのつづき');
  await page.locator('#manage').click();
  const first = page.locator('.group-row').first();
  await first.locator('.group-step').selectOption('3');
  await expect(a.locator('#write')).toBeHidden();
  await a.locator('#opinion').click();
  await expect(a.locator('#idea-text')).toHaveValue('');
  await expect(a.locator('#opinion-text')).toHaveValue('');
  await a.locator('#opinion-text').fill('2まいめのまとめ');
  await a.locator('#send-opinion').click();
  await expect(a.locator('#write')).toBeHidden();
  await expect(first.locator('summary')).toContainText('1枚目「みんなのしゃしん」の意見を見る');
  await first.locator('summary').click();
  await expect(first.locator('p')).toHaveText('1まいめのまとめ');
  await first.locator('.group-step').selectOption('1');
  await expect(a.locator('#speaker')).toHaveAccessibleName('みんなで話そう');
  await a.locator('#opinion').click();
  await expect(a.locator('#opinion-text')).toHaveValue('まとめのつづき');
  await first.getByRole('button', { name: '全員の端末に送る' }).click();
  await expect(a.locator('#spotlight-text')).toHaveText('1まいめのまとめ');
  await page.locator('#hide-opinion').click();
  await expect(a.locator('#spotlight')).toBeHidden();
  await a.locator('#opinion').click();
  await expect(a.locator('#idea-text')).toHaveValue('じぶんのあん');
  await expect(a.locator('#opinion-text')).toHaveValue('まとめのつづき');
  await expect(a.locator('#opinion-draft')).toBeVisible();
  await page.locator('#manage').click();
  await page.locator('#transfer').click();
  await page.locator('#transfer-member').selectOption('1:1');
  await page.locator('#transfer-group').selectOption('2');
  await page.locator('#transfer-form button[type=submit]').click();
  await expect(a.locator('#live-role')).toContainText('2はん');
  await expect(a.locator('#write')).toBeHidden();
  await a.locator('#opinion').click();
  await expect(a.locator('#opinion-text')).toHaveValue('');
  await expect(a.locator('#idea-text')).toHaveValue('');
  await expect(b.locator('#live-role')).toContainText('だいひょう');
  await b.locator('#opinion').click();
  await expect(b.locator('#opinion-text')).toHaveValue('1まいめのまとめ');
  await a.reload();
  await expect(a.locator('#live-role')).toContainText('2はん');
  await page.locator('#progress .dialog-title button').last().click();
  await page.locator('#stop').click();
  await page.locator('#leave').click();
  await expect(b.locator('#finish')).toBeVisible();
});

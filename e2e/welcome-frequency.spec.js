const { test, expect } = require('@playwright/test');
const { finishTeacherGuide, finishLevelGuide } = require('./welcome-guide');

test.use({ timezoneId: 'Asia/Tokyo' });

test('guides return after one intervening local calendar day', async ({ page }) => {
  const guide = page.locator('#welcome');
  await page.clock.setFixedTime(new Date('2027-01-02T23:55:00+09:00'));
  await page.goto('/画面/選択/level-select.html');
  await expect(guide).toBeVisible();
  await finishLevelGuide(page);
  await expect(guide).toBeHidden();

  await page.reload();
  await expect(guide).toBeHidden();
  await page.clock.setFixedTime(new Date('2027-01-03T00:01:00+09:00'));
  await page.reload();
  await expect(guide).toBeHidden();

  await page.clock.setFixedTime(new Date('2027-01-04T00:01:00+09:00'));
  await page.reload();
  await expect(guide).toBeVisible();
  await finishLevelGuide(page);
  await page.clock.setFixedTime(new Date('2027-01-05T12:00:00+09:00'));
  await page.reload();
  await expect(guide).toBeHidden();
});

test('manual review does not postpone the next automatic teacher guide', async ({ page }) => {
  const guide = page.locator('#welcome');
  await page.clock.setFixedTime(new Date('2027-01-02T12:00:00+09:00'));
  await page.goto('/画面/選択/teacher-dashboard.html');
  await finishTeacherGuide(page);
  await page.clock.setFixedTime(new Date('2027-01-03T12:00:00+09:00'));
  await page.reload();
  await expect(guide).toBeHidden();
  await page.getByRole('button', { name: '授業ガイド', exact: true }).click();
  await expect(guide).toBeVisible();
  await finishTeacherGuide(page);
  await page.clock.setFixedTime(new Date('2027-01-04T12:00:00+09:00'));
  await page.reload();
  await expect(guide).toBeVisible();
});

test('existing completion flags are migrated and each guide keeps its own date', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2027-01-02T12:00:00+09:00'));
  await page.addInitScript(() => {
    if (!localStorage.getItem('omoi-level-welcome-seen')) {
      localStorage.setItem('omoi-level-welcome-seen', '1');
    }
  });
  await page.goto('/画面/選択/level-select.html');
  await expect(page.locator('#welcome')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('omoi-level-welcome-seen'))).toMatch(/^day:\d+$/);
  await page.goto('/画面/選択/custom-select.html');
  await expect(page.locator('#welcome')).toBeVisible();
  await page.clock.setFixedTime(new Date('2027-01-04T12:00:00+09:00'));
  await page.goto('/画面/選択/level-select.html');
  await expect(page.locator('#welcome')).toBeVisible();
});

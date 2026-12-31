// 対話モード: 選択画面のチェックからOmoi Liveへの遷移を検証する。
// ルームサーバーはモックで置き換え、本流側の挙動だけを見る。
const { test, expect } = require('@playwright/test');
const { openTeacherDashboard, finishCategoryGuide, finishLevelGuide } = require('./welcome-guide');
const level2 = require('./published-deck').filter(q => q.level === 2);

// 本流側は localStorage の omoiLiveOrigin でオリジンを差し替えられるため、
// テストではモック用オリジンを使い、デプロイURLに依存しない
const LIVE_ORIGIN = 'https://omoi-live.test';
const ROOM_RESPONSE = {
  code: 'LIVE01',
  hostKey: 'HOSTKEY12345678',
  joinUrl: '/r/LIVE01'
};

test('ローカルの注意画面はテストモードを確認してから部屋を作る', async ({ page }) => {
  const localLive = 'http://127.0.0.1:8787';
  let turnstileRequested = false;
  let requestBody;
  await page.route('https://challenges.cloudflare.com/turnstile/**', () => { turnstileRequested = true; });
  await page.route(`${localLive}/api/health`, route => route.fulfill({
    status: 503,
    json: { testMode: true, turnstileConfigured: false },
    headers: { 'Access-Control-Allow-Origin': '*' }
  }));
  await page.route(`${localLive}/api/rooms`, route => {
    requestBody = route.request().postDataJSON();
    return route.fulfill({ json: ROOM_RESPONSE });
  });
  await page.route(`${localLive}/r/**`, route => route.fulfill({ body: 'Omoi Live' }));

  await page.goto('/画面/対話/warning.html?live=1', { waitUntil: 'domcontentloaded' });
  await page.locator('#continueLink').click();
  await page.waitForURL(`${localLive}/r/LIVE01*`, { timeout: 5000 });

  expect(new URL(page.url()).searchParams.get('b')).toBe('none');
  expect(turnstileRequested).toBe(false);
  expect(requestBody.turnstileToken).toBeNull();
  expect(requestBody.questions.length).toBeGreaterThan(0);
});

test.beforeEach(async ({ page }) => {
  await page.route('https://challenges.cloudflare.com/turnstile/**', route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      let callbacks;
      function verify() {
        if (window.failuresLeft > 0) {
          window.failuresLeft--;
          callbacks['error-callback']('300000');
        } else {
          callbacks.callback('verified');
        }
      }
      window.turnstile = {
        render(el, options) { callbacks = options; queueMicrotask(verify); return 'widget'; },
        reset() { queueMicrotask(verify); }
      };
    `
  }));
});

for (const failures of [1, 2]) {
  test(`認証が${failures}回失敗しても空のトークンでルームを作らない`, async ({ page }) => {
    const tokens = [];
    await page.route(`${LIVE_ORIGIN}/api/rooms`, route => {
      tokens.push(route.request().postDataJSON().turnstileToken);
      return route.fulfill({ json: ROOM_RESPONSE });
    });
    await page.goto('/画面/対話/warning.html?live=1');
    const result = await page.evaluate(async ({ origin, failures }) => {
      localStorage.setItem('omoiLiveOrigin', origin);
      window.failuresLeft = failures;
      try {
        await window.OmoiLive.createRoom([{ question: '確認' }]);
        return 'ok';
      } catch (error) {
        return error.message;
      }
    }, { origin: LIVE_ORIGIN, failures });
    expect(tokens).toEqual(failures === 1 ? ['verified'] : []);
    if (failures === 1) expect(result).toBe('ok');
    else expect(result).toContain('入室確認');
  });
}

test('対話モードにチェックすると問いデータとともにOmoi Liveへ遷移する', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('omoiLiveOrigin', 'https://omoi-live.test'));
  let requestBody = null;
  await page.route(`${LIVE_ORIGIN}/api/rooms`, async route => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({ json: ROOM_RESPONSE });
  });
  await page.route(`${LIVE_ORIGIN}/r/**`, async route => {
    await route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<html><body><p id="stub">OMOI-LIVE-STUB</p></body></html>' });
  });

  await page.goto('/画面/選択/level-select.html');
  await finishLevelGuide(page);
  await page.locator('label[for="level2"]').click();
  await page.locator('label[for="liveMode"]').click();
  await page.locator('#nextButton').click();

  // 作成者も参加者と同じURL(/r/)に入る
  await page.waitForURL(`${LIVE_ORIGIN}/r/LIVE01*`);
  await expect(page.locator('#stub')).toHaveText('OMOI-LIVE-STUB');

  expect(Array.isArray(requestBody.questions)).toBe(true);
  expect(requestBody).not.toHaveProperty('mode');
  expect(requestBody.questions).toHaveLength(level2.length);
  expect(requestBody.questions.map(q => q.question).sort())
    .toEqual(level2.map(q => q.question).sort());
  for (const card of requestBody.questions) {
    expect(typeof card.question).toBe('string');
    expect(card.question.length).toBeGreaterThan(0);
  }
});

test('対話モードのチェックなしでは従来どおり質問画面へ進む', async ({ page }) => {
  await page.goto('/画面/選択/level-select.html');
  await finishLevelGuide(page);
  await page.locator('label[for="level2"]').click();
  await page.locator('#nextButton').click();
  // 「前回の続き」復帰で追加パラメータが付くことがあるためパスだけを見る
  await expect(page).toHaveURL(/question\.html/);
  expect(page.url()).not.toContain('omoi-live');
});

test('自分で選ぶの確認画面からも対話モードで開始できる', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('omoiLiveOrigin', 'https://omoi-live.test'));
  let requestBody = null;
  await page.route(`${LIVE_ORIGIN}/api/rooms`, async route => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({ json: ROOM_RESPONSE });
  });
  await page.route(`${LIVE_ORIGIN}/r/**`, async route => {
    await route.fulfill({ contentType: 'text/html; charset=utf-8', body: '<html><body><p id="stub">OMOI-LIVE-STUB</p></body></html>' });
  });

  await page.goto('/画面/選択/custom-select.html');
  await finishCategoryGuide(page);
  await page.locator('input[type="checkbox"]').first().locator('xpath=..').click();
  await page.locator('#nextButton').click();
  await expect(page).toHaveURL(/custom-confirm\.html/);
  await expect(page.locator('#confirmStartButton')).toBeEnabled({ timeout: 15000 });
  await page.locator('label[for="liveMode"]').click();
  await page.locator('#confirmStartButton').click();

  await page.waitForURL(`${LIVE_ORIGIN}/r/LIVE01*`);
  expect(Array.isArray(requestBody.questions)).toBe(true);
  expect(requestBody.questions.length).toBeGreaterThan(0);
});

test('教師は確認済みの授業用セットを表示順のままパスワードと名簿番号の設定付きで開始できる', async ({ page }) => {
  const localLive = 'http://127.0.0.1:8787';
  const code = 'CLASS2';
  const hostKey = 'HOSTKEY23456789A';
  const password = 'class-2026';
  const questions = [level2[2], level2[1], level2[0]];
  let requestBody;
  await page.route(`${localLive}/api/health`, route => route.fulfill({
    json: { testMode: true },
    headers: { 'Access-Control-Allow-Origin': '*' }
  }));
  await page.route(`${localLive}/api/rooms`, route => {
    requestBody = route.request().postDataJSON();
    return route.fulfill({
      json: {
        code, mode: 'classroom', passwordRequired: true, rosterNumberRequired: true,
        hostUrl: `/host/${code}#k=${hostKey}`, joinUrl: `/r/${code}`
      },
      headers: { 'Access-Control-Allow-Origin': '*' }
    });
  });
  await page.route(`${localLive}/host/${code}*`, route => route.fulfill({ body: 'Omoi Live' }));

  const ids = questions.map(question => question.id).join(',');
  await page.goto(`/画面/選択/student-preview.html?mode=student&role=teacher&ids=${ids}&classroom=1`);
  await expect(page.locator('.student-preview-question')).toHaveText(questions.map(question => question.question));
  await page.locator('.student-preview-remove').nth(1).click();
  await expect(page.locator('.student-preview-item')).toHaveCount(2);
  await page.getByRole('radio', { name: /Omoi Live/ }).check();
  await expect(page.getByText('最大40名', { exact: false })).toBeVisible();
  const previewUrl = page.url();

  const passwordField = page.getByLabel('入室パスワード（任意）');
  await passwordField.fill(password);
  await passwordField.hover();
  await expect(passwordField).toHaveAttribute('type', 'text');
  await page.mouse.move(0, 0);
  await expect(passwordField).toHaveAttribute('type', 'password');
  await page.locator('#peekPassword').focus();
  await page.keyboard.down('Space');
  await expect(passwordField).toHaveAttribute('type', 'text');
  await page.keyboard.up('Space');
  await expect(passwordField).toHaveAttribute('type', 'password');
  await expect(passwordField).toHaveValue(password);
  const rosterNumberOption = page.getByRole('checkbox', { name: '入室時に名簿番号を入力してもらう' });
  await expect(rosterNumberOption).not.toBeChecked();
  await rosterNumberOption.check();
  await page.getByRole('button', { name: 'Omoi Live schoolで授業を始める' }).click();
  await page.waitForURL(`${localLive}/host/${code}*`);
  const hostUrl = new URL(page.url());
  expect(hostUrl.hash).toBe(`#k=${hostKey}`);
  expect(hostUrl.searchParams.has('k')).toBe(false);
  expect(hostUrl.searchParams.get('r')).toBe(previewUrl);
  expect(hostUrl.searchParams.has('t')).toBe(true);
  expect(hostUrl.href).not.toContain(password);
  expect(requestBody.mode).toBe('classroom');
  expect(requestBody.password).toBe(password);
  expect(requestBody.rosterNumberRequired).toBe(true);
  expect(requestBody.questions.map(question => question.question)).toEqual([questions[0].question, questions[2].question]);
});

test('授業モードの確認URLでも学生にはルームの作成操作を出さない', async ({ page }) => {
  await page.goto(`/画面/選択/student-preview.html?mode=student&role=student&ids=${level2[0].id}&classroom=1&purpose=live`);
  await expect(page.locator('.student-preview-question')).toHaveText(level2[0].question);
  await expect(page.getByRole('button', { name: 'Omoi Live schoolで授業を始める' })).toBeHidden();
});

test('教師向けダッシュボードで選んだ問いを確認してからLiveを開始する', async ({ page }) => {
  const localLive = 'http://127.0.0.1:8787';
  let roomRequest;
  await page.route(`${localLive}/api/health`, route => route.fulfill({
    json: { testMode: true },
    headers: { 'Access-Control-Allow-Origin': '*' }
  }));
  await page.route(`${localLive}/api/rooms`, route => {
    roomRequest = route.request().postDataJSON();
    return route.fulfill({
      json: { code: 'CLASS2', mode: 'classroom', hostUrl: '/host/CLASS2#k=HOSTKEY23456789A' },
      headers: { 'Access-Control-Allow-Origin': '*' }
    });
  });
  await page.route(`${localLive}/host/CLASS2*`, route => route.fulfill({ body: 'Omoi Live' }));

  await page.goto('/画面/選択/student-select.html');
  await openTeacherDashboard(page);
  await expect(page.getByRole('heading', { name: '教師向けダッシュボード', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Omoi Live schoolで授業を準備する' }).click();
  await expect(page.getByRole('heading', { name: 'Omoi Live schoolの問いを選ぶ' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'おまかせで始める' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'セットを確認する' })).toBeEnabled();
  await page.locator('[data-student-count="5"]').click();
  await page.getByRole('button', { name: 'セットを確認する' }).click();
  await expect(page).toHaveURL(/\/student-preview\.html\?.*purpose=live/);
  await expect(page.locator('.student-preview-question')).toHaveCount(5);
  const questions = await page.locator('.student-preview-question').allTextContents();
  expect(roomRequest).toBeUndefined();
  await page.getByRole('button', { name: 'Omoi Live schoolで授業を始める' }).click();
  await page.waitForURL(`${localLive}/host/CLASS2*`);
  expect(roomRequest.mode).toBe('classroom');
  expect(roomRequest).not.toHaveProperty('rosterNumberRequired');
  expect(roomRequest.questions.map(card => card.question)).toEqual(questions);
});

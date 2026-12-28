const { test, expect } = require('@playwright/test');
const { finishTeacherGuide } = require('./welcome-guide');

test('index.html links to both edition files and back without JavaScript', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  await page.goto('/index.html');
  for (const name of ['Kids', 'School']) {
    const link = page.getByRole('link', { name: new RegExp('Omoi ' + name) });
    await expect(link).toHaveAttribute('href', name.toLowerCase() + '/index.html');
    await link.click();
    await expect(page.getByRole('heading', { name: 'Omoi ' + name, exact: true })).toBeVisible();
    const back = page.getByRole('link', { name: /^Omoiに/ });
    await expect(back).toHaveAttribute('href', '../index.html');
    await back.click();
    await expect(page).toHaveURL('/index.html');
  }
  await page.close();
});

test('the home page shows both editions alongside the usual actions', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: /Omoi Kids/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Omoi School/ })).toBeVisible();
  await expect(page.getByRole('link', { name: 'はじめる' })).toHaveAttribute('href', '画面/選択/select.html');
  await expect(page.getByText('まずはお試し')).toHaveCount(0);
  await expect(page.locator('.edition-links')).toBeVisible();
});

// ルビを除いた本文を確認する。innerText は rt の読みも含む。
async function baseText(locator) {
  return locator.evaluate(element => {
    const copy = element.cloneNode(true);
    copy.querySelectorAll('rt').forEach(node => node.remove());
    return copy.textContent.trim();
  });
}

test('Kids goes from home to choices to three shared cards without touching normal progress', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.setItem('omoi-progress', 'keep'));
  const dataRequests = [];
  page.on('request', req => {
    if (req.resourceType() === 'fetch' || req.resourceType() === 'xhr') dataRequests.push(req.url());
  });
  await page.getByRole('link', { name: /Omoi Kids/ }).click();
  await expect(page).toHaveURL(/\/kids\/index\.html$/);
  await expect(page.getByRole('heading', { name: 'Omoi Kids' })).toBeVisible();
  await expect(page.locator('#setup')).toBeHidden();
  await page.getByRole('button', { name: 'はじめる' }).click();
  await expect(page.locator('#intro')).toBeHidden();
  await expect(page.locator('#setup h1')).toBeFocused();
  await expect(page.locator('#players input[value="2"]')).toBeChecked();
  await expect(page.getByRole('radio', { name: 'おまかせ' })).toBeChecked();
  await expect(page.locator('#setup h1')).toHaveAccessibleName('あそびかたをえらぶ');
  await expect(page.locator('#mix-note')).toHaveText('3つのテーマから1まいずつ');
  await page.locator('#begin').click();
  const questions = new Set();
  for (let i = 1; i <= 3; i++) {
    await expect(page.locator('#speaker')).toBeFocused();
    expect(await baseText(page.locator('#speaker'))).toBe('1番の人');
    await expect(page.locator('#count')).toHaveText(`${i}まいめ／3まい`);
    await expect(page.locator('#scene')).not.toBeEmpty();
    const question = await baseText(page.locator('#question'));
    questions.add(question);
    await page.locator('#more').click();
    await expect(page.locator('#trial-hint')).toHaveText(/？$/);
    await page.getByRole('button', { name: 'パスする' }).click();
    expect(await baseText(page.locator('#speaker'))).toBe('2番の人');
    expect(await baseText(page.locator('#question'))).toBe(question);
    await expect(page.locator('#trial-hint')).toBeHidden();
    await expect(page.locator('#more')).toHaveAttribute('aria-expanded', 'false');
    await page.getByRole('button', { name: 'ふりかえる' }).click();
    await expect(page.locator('#speaker')).toBeFocused();
    await expect(page.locator('#speaker')).toHaveText('ふりかえり');
    await expect(page.locator('#count')).toHaveText(`${i}まいめ／3まい`);
    expect(await baseText(page.locator('#scene'))).toBe(question);
    expect(await baseText(page.locator('#question'))).toBe('ほかの人の考えを聞いて、どう思った？');
    await expect(page.locator('#pass')).toBeHidden();
    await page.getByRole('button', { name: i === 3 ? 'おわる' : 'つぎのカードへ' }).click();
  }
  expect(questions.size).toBe(3);
  await expect(page.locator('#finish h1')).toBeFocused();
  await expect(page.locator('#again')).toHaveAccessibleName('また3まい引く');
  await expect(page.locator('#review summary')).toHaveCount(3);
  await page.reload();
  await page.locator('#review summary').first().click();
  expect(await baseText(page.locator('#review details[open] p').last())).toBe([...questions][0]);
  await page.locator('#again').click();
  await expect(page.locator('#count')).toHaveText('1まいめ／3まい');
  expect(questions.has(await baseText(page.locator('#question')))).toBe(false);
  expect(dataRequests).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('omoi-progress'))).toBe('keep');
});

test('Kids lets one child think before seeing a different example on each card', async ({ page }) => {
  await page.goto('/kids/');
  await page.locator('#start').click();
  await page.locator('#players input[value="1"]').check();
  await expect(page.locator('#players label').first().locator('rt')).toHaveText('ひとり');
  expect(await baseText(page.locator('.kids-note'))).toContain('考えたあとで、れいを読もう。');
  await page.locator('#begin').click();
  const examples = new Set();
  for (let i = 1; i <= 3; i++) {
    expect(await baseText(page.locator('#speaker'))).toBe('自分の考え');
    expect(await baseText(page.locator('#more'))).toBe('もっと考える');
    expect(await baseText(page.locator('#next'))).toBe('れいを見る');
    const topic = await baseText(page.locator('#topic'));
    const scene = await baseText(page.locator('#scene'));
    const question = await baseText(page.locator('#question'));
    const example = await page.evaluate(name => kidsDecks.flat().find(c => c.topic === name).example, topic);
    expect(example).toBeTruthy();
    expect(await baseText(page.locator('#play'))).not.toContain(example);
    await page.locator('#more').click();
    await page.locator('#next').click();
    await expect(page.locator('#trial-hint')).toBeHidden();
    await expect(page.locator('#speaker')).toHaveAccessibleName('こんな考えもあるよ');
    expect(await baseText(page.locator('#topic'))).toBe(topic);
    expect(await baseText(page.locator('#scene'))).toContain(example);
    expect(await baseText(page.locator('#question'))).toContain('自分の考えと');
    await page.locator('#original summary').click();
    expect(await baseText(page.locator('#original p').first())).toBe(scene);
    expect(await baseText(page.locator('#original p').last())).toBe(question);
    await expect(page.locator('#count')).toHaveText(`${i}まいめ／3まい`);
    examples.add(example);
    await page.locator('#next').click();
  }
  expect(examples.size).toBe(3);
  await expect(page.locator('#finish')).toBeVisible();
  expect(await baseText(page.locator('#finish header'))).not.toContain('みんな');
  await expect(page.locator('#review summary')).toHaveCount(3);
  await page.locator('#again').click();
  await page.locator('#pass').click();
  await expect(page.locator('#count')).toHaveText('2まいめ／3まい');
  expect(await baseText(page.locator('#speaker'))).toBe('自分の考え');
  await page.locator('#stop').click();
  await page.locator('#leave').click();
  await expect(page.locator('#review')).toBeHidden();
  await expect(page.locator('#finish-note')).toHaveText('またあそぼうね。');
  await page.locator('#change').click();
  await expect(page.locator('#players input[value="1"]')).toBeChecked();
  await page.locator('#players input[value="2"]').check();
  expect(await baseText(page.locator('.kids-note'))).toContain('一人ずつ');
  await page.locator('#begin').click();
  expect(await baseText(page.locator('#speaker'))).toBe('1番の人');
});

test('Kids respects the theme, switches furigana and avoids repeats across refills', async ({ page }) => {
  await page.goto('/kids/');
  await page.evaluate(() => { Math.random = () => 0; });
  await page.locator('#start').click();
  await page.locator('#topics input[value="0"]').check();
  await expect(page.locator('#mix-note')).toBeHidden();
  await page.locator('#begin').click();
  const reading = page.locator('#topic rt').first();
  await expect(reading).toHaveText('こうえん');
  await expect(reading).toBeVisible();
  await page.getByRole('switch', { name: 'ふりがな' }).uncheck();
  await expect(reading).toBeHidden();
  expect(await baseText(page.locator('#topic'))).toBe('公園のルール');
  // 1枚で終了し、2回目の再開時にテーマ内の残りが2枚の状態にする。
  await page.locator('#stop').click();
  await page.locator('#leave').click();
  for (const topics of [['図書室の本', 'おまつりの音', '町のお金'], ['夜の明かり', '町のお店', '公園のルール']]) {
    await page.locator('#again').click();
    for (const topic of topics) {
      expect(await baseText(page.locator('#topic'))).toBe(topic);
      await page.locator('#pass').click();
      await page.locator('#pass').click();
    }
    await expect(page.locator('#finish')).toBeVisible();
    await expect(page.locator('#review')).toBeHidden();
    await expect(page.locator('#finish-note')).toHaveText('またあそぼうね。');
  }
});

test('Kids ignores repeated taps on the same turn control and keeps the current card after reading the rules', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } });
  await page.goto('/kids/');
  await page.evaluate(() => { Math.random = () => 0.2; }); // 図書室の本
  await page.locator('#start').click();
  await page.locator('#begin').click();
  await page.locator('#more').tap();
  await expect(page.locator('#trial-hint')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#next')).toBeInViewport({ ratio: 1 });
  await page.locator('footer a').click();
  await expect(page.locator('#kids-rules')).toBeVisible();
  await expect(page.locator('#kids-rules a')).toHaveAttribute('target', '_blank');
  await page.getByRole('button', { name: 'カードにもどる' }).click();
  await expect(page.locator('#trial-hint')).toBeVisible();
  await page.locator('#more').click();
  const tapTwice = async id => {
    const box = await page.locator(id).boundingBox();
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  };
  await tapTwice('#next');
  await expect(page.locator('#speaker')).toHaveAccessibleName('2番の人');
  await page.locator('#next').press('Enter');
  await page.locator('#next').press('Enter');
  await tapTwice('#pass');
  await expect(page.locator('#speaker')).toHaveAccessibleName('2番の人');
  await expect(page.locator('#count')).toHaveText('2まいめ／3まい');
  await page.close();
});

test('Kids confirms early exit and keeps the same turn on cancel or Escape', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { value: undefined }));
  await page.goto('/kids/');
  await page.locator('#start').click();
  for (const size of [3, 4]) {
    const choice = page.locator(`#players input[value="${size}"]`);
    await choice.check();
    await page.locator('#begin').click();
    await expect(page.locator('#read')).toBeHidden();
    for (let n = 1; n < size; n++) {
      expect(await baseText(page.locator('#speaker'))).toBe(n + '番の人');
      expect(await baseText(page.locator('#next'))).toBe('つぎの人へ');
      await page.locator('#next').click();
    }
    await page.locator('#more').click();
    const card = await page.locator('.trial-sheet').textContent();
    const stop = page.getByRole('button', { name: 'ここまで' });
    await stop.click();
    await expect(page.getByRole('dialog', { name: 'ここでやめますか？' })).toBeVisible();
    await expect(page.locator('#keep')).toBeFocused();
    await page.getByRole('button', { name: 'つづける' }).click();
    await expect(stop).toBeFocused();
    await stop.click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    expect(await baseText(page.locator('#speaker'))).toBe(size + '番の人');
    await expect(page.locator('#trial-hint')).toBeVisible();
    expect(await page.locator('.trial-sheet').textContent()).toBe(card);
    await page.locator('#pass').click();
    await expect(page.locator('#speaker')).toHaveText('ふりかえり');
    await expect(page.locator('#trial-hint')).toBeHidden();
    await stop.click();
    await page.locator('#keep').click();
    await expect(page.locator('#speaker')).toHaveText('ふりかえり');
    await page.locator('#next').click();
    await expect(page.locator('#count')).toHaveText('2まいめ／3まい');
    await stop.click();
    await page.getByRole('button', { name: 'やめる', exact: true }).click();
    await expect(page.locator('#finish h1')).toBeFocused();
    await page.locator('#change').click();
    await expect(choice).toBeChecked();
  }
  await page.locator('#back-home').click();
  await expect(page.locator('#start')).toBeFocused();
  await page.getByRole('link', { name: 'Omoiにもどる' }).click();
  await expect(page.locator('.edition-links')).toBeVisible();
});

test('Kids reads the scene, question and open follow-up, and cancels on handoff', async ({ page }) => {
  await page.addInitScript(() => {
    window.SpeechSynthesisUtterance = class {
      constructor(text) { this.text = text; }
    };
    Object.defineProperty(window, 'speechSynthesis', { value: {
      speak(voice) { this.current = voice; },
      cancel() { this.current = null; }
    } });
  });
  await page.goto('/kids/');
  await page.locator('#start').click();
  await page.locator('#begin').click();
  await page.locator('#more').click();
  const lines = await Promise.all(['#scene', '#question', '#trial-hint p'].map(id => baseText(page.locator(id))));
  await page.locator('#read').click();
  expect(await page.evaluate(() => window.speechSynthesis.current.text)).toBe(lines.join(''));
  expect(await page.evaluate(() => window.speechSynthesis.current.lang)).toBe('ja-JP');
  expect(await baseText(page.locator('#read'))).toBe('止める');
  await page.locator('#read').click();
  expect(await page.evaluate(() => window.speechSynthesis.current)).toBeNull();
  await page.locator('#read').click();
  await page.locator('#next').click();
  expect(await page.evaluate(() => window.speechSynthesis.current)).toBeNull();
  expect(await baseText(page.locator('#read'))).toBe('読み上げ');
  await page.locator('#next').click();
  await page.locator('#more').click();
  const reflection = await Promise.all(['#scene', '#question', '#trial-hint p'].map(id => baseText(page.locator(id))));
  await page.locator('#read').click();
  expect(await page.evaluate(() => window.speechSynthesis.current.text)).toBe(reflection.join(''));
  await page.locator('#next').click();
  expect(await page.evaluate(() => window.speechSynthesis.current)).toBeNull();
  await page.locator('#stop').click();
  await page.locator('#leave').click();
  await page.locator('#change').click();
  await page.locator('#players input[value="1"]').check();
  await page.locator('#begin').click();
  await page.locator('#next').click();
  await page.locator('#original summary').click();
  const original = await Promise.all(['#original p:first-of-type', '#original p:last-of-type', '#scene', '#question']
    .map(id => baseText(page.locator(id))));
  await page.locator('#read').click();
  expect(await page.evaluate(() => window.speechSynthesis.current.text)).toBe(original.join(''));
});

test('Kids shows what the cards are like and starts from the card a child picks', async ({ page }) => {
  await page.goto('/kids/');
  await expect(page.locator('#start')).toBeInViewport({ ratio: 1 });
  expect(await baseText(page.locator('#today .today-question'))).toMatch(/？$/);
  await expect(page.locator('#gallery button')).toHaveCount(18);
  for (const picture of await page.locator('#gallery img').all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  }

  const card = page.getByRole('button', { name: '公園の木', exact: true });
  await card.click();
  await expect(page.locator('#setup h1')).toBeFocused();
  await expect(page.locator('#setup h1')).toBeInViewport({ ratio: 1 });
  await page.reload();
  expect(await baseText(page.locator('#picked span'))).toBe('公園の木');
  await expect(page.locator('#topics input[value="1"]')).toBeChecked();
  await page.locator('#back-home').click();
  await expect(card).toBeVisible();
  await card.click();
  await page.locator('#begin').click();
  expect(await baseText(page.locator('#topic'))).toBe('公園の木');
  await expect(page.locator('.card-picture img')).toHaveAttribute('src', /\/09\.webp$/);

  // 選んだカードは1まいめだけに出し、同じ回と次の回では繰り返さない。
  const topics = ['公園の木'];
  for (let i = 0; i < 6; i++) {
    if (i === 3) await page.locator('#again').click();
    if (i) topics.push(await baseText(page.locator('#topic')));
    await page.locator('#pass').click();
    await page.locator('#pass').click();
  }
  expect(new Set(topics).size).toBe(6);
});

test('Kids drops the picked card when the theme changes or the child starts without one', async ({ page }) => {
  await page.goto('/kids/');
  await page.locator('#today-start').click();
  await expect(page.locator('#picked')).toBeVisible();
  await page.locator('#topics input[value="mix"]').check();
  await expect(page.locator('#picked')).toBeHidden();
  await page.locator('#back-home').click();
  await expect(page.locator('#today-start')).toBeFocused();
  await page.locator('#gallery button').first().click();
  await page.locator('#back-home').click();
  await page.locator('#start').click();
  await expect(page.locator('#picked')).toBeHidden();
  await expect(page.locator('#topics input[value="mix"]')).toBeChecked();
});

test('Kids leads grown-ups to printing the Kids cards and back', async ({ page }) => {
  await page.goto('/kids/');
  await page.getByRole('link', { name: 'カードを印刷する' }).click();
  await expect(page.getByRole('radio', { name: 'Omoi Kids' })).toBeChecked();
  await expect(page.locator('.db-kids-picture')).toHaveCount(18);
  await page.getByRole('link', { name: 'Omoi Kidsへ' }).click();
  await expect(page.locator('#start')).toBeVisible();
});

test('Kids lines up the theme choices and keeps the picked card from pushing the button down', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 746 });
  await page.goto('/kids/');
  await page.getByRole('button', { name: 'みんなのしゃしん' }).click();
  // 上下の選択肢で、丸印・文字の始まり・絵の位置がそろう。
  const offsets = await page.locator('#topics label').evaluateAll(labels => labels.map(label => {
    const { left } = label.getBoundingClientRect();
    return ['input', 'span', '.topic-art'].map(part => Math.round(label.querySelector(part).getBoundingClientRect().left - left));
  }));
  for (const offset of offsets) expect(offset).toEqual(offsets[0]);
  await expect(page.locator('.kids-note')).toBeInViewport({ ratio: 1 });
  // いちばん長い題名でも、見出しは1行のままにする。
  await page.locator('#back-home').click();
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.getByRole('button', { name: 'きゅうしょくのごはん' }).click();
  expect(await page.locator('#setup h1').evaluate(h1 => h1.getBoundingClientRect().height / parseFloat(getComputedStyle(h1).lineHeight))).toBeLessThan(1.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(768);
});

test('Kids shows every card without scrolling on a laptop and keeps the top controls level', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 746 });
  await page.goto('/kids/');
  const names = await page.locator('#gallery button').evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label')));
  for (const name of names) {
    await page.getByRole('button', { name, exact: true }).click();
    await page.locator('#begin').click();
    expect(await page.evaluate(() => document.documentElement.scrollHeight), name).toBeLessThanOrEqual(746);
    await page.reload();
    await page.locator('#stop').click();
    await page.locator('#leave').click();
    await page.locator('#back-home').click();
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await page.locator('#start').click();
  await page.locator('#begin').click();
  const level = () => page.evaluate(() => {
    const middle = selector => { const { top, height } = document.querySelector(selector).getBoundingClientRect(); return top + height / 2; };
    return Math.abs(middle('#reading-setting') - middle('.theme-control > summary'));
  });
  const before = await level();
  await page.evaluate(() => window.scrollTo(0, 60));
  expect(await level()).toBeCloseTo(before, 0);
});

test('Kids keeps the next button on a short phone screen for every card', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/kids/');
  for (let i = 0; i < 18; i++) {
    await page.locator('#gallery button').nth(i).click();
    await page.locator('#begin').click();
    await expect(page.locator('.card-picture')).toBeVisible();
    await expect(page.locator('#next'), `card ${i + 1}`).toBeInViewport({ ratio: 1 });
    await page.evaluate(() => history.replaceState(null, ''));
    await page.reload();
  }
});

for (const [width, height] of [[1280, 720], [844, 390], [390, 844], [320, 568]]) {
  test(`Kids fits its home, choices and cards at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/kids/');
    const expectNoOverflow = async () =>
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.locator('#start')).toBeInViewport({ ratio: 1 });
    await expectNoOverflow();
    await page.locator('#gallery button').last().click();
    await expectNoOverflow();
    await page.locator('#begin').click();
    await expectNoOverflow();
    if (height > 390) await expect(page.locator('#next')).toBeInViewport({ ratio: 1 });
  });
}

test('the teacher dashboard always returns to School after visiting teaching tools', async ({ page }) => {
  await page.goto('/school/');
  const teacher = page.getByRole('link', { name: /先生として使う/ });
  const back = page.getByRole('link', { name: /使う人を選び直す/ });
  await teacher.click();
  await finishTeacherGuide(page);
  for (const name of ['Omoi Live schoolで授業を準備する', '質問データベースを開く', 'ワークシートを印刷する', '授業用の問いを選ぶ']) {
    await page.getByRole('link', { name }).click();
    await page.getByRole('link', { name: /教師向けダッシュボードへ/ }).click();
    await back.click();
    await expect(page).toHaveURL('/school/');
    await teacher.click();
  }
  await page.goBack();
  await expect(page).toHaveURL('/school/');
});

test('School leads to the student settings and teacher dashboard with a way back', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Omoi School/ }).click();
  await expect(page).toHaveURL(/\/school\/index\.html$/);
  await expect(page.getByText('パソコン・タブレットでの利用をおすすめします。')).toBeVisible();
  await page.getByRole('link', { name: /生徒として使う/ }).click();
  await page.getByRole('button', { name: '設定へ進む' }).click();
  await expect(page.locator('#avoidHeavy')).toBeChecked();
  await expect(page.locator('#quickStartButton')).toBeEnabled();
  await page.locator('#backToRole').click();
  await page.getByRole('link', { name: /先生として使う/ }).click();
  await finishTeacherGuide(page);
  await expect(page.getByRole('heading', { name: '教師向けダッシュボード' })).toBeVisible();
  await page.getByRole('link', { name: /使う人を選び直す/ }).click();
  await expect(page).toHaveURL(/\/school\/$/);
  const back = page.getByRole('link', { name: 'Omoiに戻る' });
  await expect(back).toHaveText('Omoi');
  await back.click();
  await expect(page.locator('.edition-links')).toBeVisible();
});

test('capture the entrances at phone and desktop widths', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  async function capture(name, width = 390, height = 844, fits = 'main') {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator(fits)).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width, height });
    await page.mouse.move(0, 0);
    const body = await page.screenshot({ animations: 'disabled', fullPage: true });
    await testInfo.attach(name, { body, contentType: 'image/png' });
  }
  await page.goto('/');
  await capture('hub');
  await capture('hub-pc', 1280, 800);
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture('hub-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.getByRole('link', { name: /Omoi Kids/ }).click();
  // Kids のホームは下にカードの一覧が続くため、最初の画面に「はじめる」が収まることを確かめる。
  await capture('kids', 390, 844, '#start');
  await page.evaluate(() => { Math.random = () => 0; });
  await page.locator('#start').click();
  await capture('kids-setup');
  await page.locator('#begin').click();
  await capture('kids-question');
  await page.locator('#more').click();
  await expect(page.locator('#trial-hint')).toBeInViewport({ ratio: 1 });
  await testInfo.attach('kids-more', { body: await page.screenshot({ animations: 'disabled' }), contentType: 'image/png' });
  await page.locator('#more').click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await capture('kids-pc-dark', 1280, 800);
  await page.locator('#stop').click();
  await capture('kids-confirm');
  await page.locator('#leave').click();
  await capture('kids-finish');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/school/');
  await capture('school');
  await capture('school-tablet', 820, 1180);
  await capture('school-pc', 1280, 800);
});

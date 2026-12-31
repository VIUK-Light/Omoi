const { test, expect } = require('@playwright/test');

async function text(page, selector) {
  return page.locator(selector).evaluate(node => {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('rt').forEach(rt => rt.remove());
    return copy.textContent.trim();
  });
}

// 先生画面の初回案内は専用のテストで確かめる。ほかのテストは見終えた状態から始める。
test.beforeEach(({ page }) => page.addInitScript(() => {
  localStorage.setItem('omoi-kids-teacher-welcome-seen', '1');
}));

test('Kids teachers can select 2–10 groups and keep the count when reloading or switching modes', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/school/kids/?teacher');
  const count = page.locator('#group-count');
  const summary = page.locator('#delivery-name');
  const grouped = page.getByRole('radio', { name: 'Omoi Live で班に分かれる' });
  await expect(count).toBeHidden();
  await grouped.check();
  await expect(count).toHaveAccessibleName('班数');
  await expect(count).toHaveValue('5');
  await expect(summary).toHaveText('Omoi Live（5班）');
  await expect(count.locator('option')).toHaveText(['2班', '3班', '4班', '5班', '6班', '7班', '8班', '9班', '10班']);
  await count.selectOption('10');
  await expect(summary).toHaveText('Omoi Live（10班）');
  await page.reload();
  await expect(grouped).toBeChecked();
  await expect(count).toBeVisible();
  await expect(count).toHaveValue('10');
  await expect(summary).toHaveText('Omoi Live（10班）');
  await page.locator('#change-delivery').click();
  await expect(grouped).toBeFocused();
  await expect(count).toBeInViewport({ ratio: 1 });
  const bottom = await count.evaluate(el => el.getBoundingClientRect().bottom);
  expect(bottom).toBeLessThanOrEqual(await page.locator('.lesson-actions').evaluate(el => el.getBoundingClientRect().top));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole('radio', { name: 'Omoi Live で一斉に進める' }).check();
  await expect(count).toBeHidden();
  await expect(summary).toHaveText('Omoi Live で一斉に進める');
  await grouped.check();
  await expect(count).toHaveValue('10');
  await count.selectOption('2');
  await page.getByRole('radio', { name: '投影・カード配布' }).check();
  await expect(count).toBeHidden();
  await expect(summary).toHaveText('投影・カード配布');
  await grouped.check();
  await expect(count).toHaveValue('2');
  await expect(summary).toHaveText('Omoi Live（2班）');
});

test('School distributes the selected cards in order and lets each device advance independently', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/school/');
  await page.getByRole('link', { name: /Omoi Kids for school/ }).click();
  await expect(page.getByRole('heading', { name: 'Omoi Kids for school' })).toBeVisible();
  await expect(page.locator('#back')).toHaveAttribute('href', '../');
  await page.getByRole('link', { name: '先生', exact: true }).click();
  await expect(page.locator('#project')).toBeDisabled();
  await expect(page.locator('#distribute')).toBeDisabled();
  await page.locator('#themes label').last().click();
  await page.getByRole('checkbox', { name: /みんなの声/ }).check();
  await page.locator('#themes label').first().click();
  await page.getByRole('checkbox', { name: /町のお金/ }).check();
  await page.getByRole('checkbox', { name: /図書室の本/ }).check();
  await expect(page.locator('#total')).toHaveText('3 / 3');
  await expect(page.getByRole('checkbox', { name: /町のお店/ })).toBeDisabled();
  await page.getByRole('button', { name: '図書室の本を外す' }).click();
  await expect(page.getByRole('checkbox', { name: /町のお店/ })).toBeEnabled();
  await expect(page.locator('summary').filter({ hasText: '町のお金' })).toBeVisible();
  await page.locator('#selection summary').last().click();
  await expect(page.locator('#selection details[open] p')).toContainText('水のみ場とベンチ');
  await page.locator('#distribute').click();
  await expect(page.locator('#qr svg')).toBeVisible();
  await expect(page.locator('#local-link-note')).toBeVisible();
  await expect(page.locator('#share-code')).toHaveText('17 04');
  const link = await page.locator('#share-link').inputValue();
  expect(link).toBe(new URL('/school/kids/?cards=1704', page.url()).href);
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async text => { window.copiedLink = text; } },
  }));
  await page.locator('#copy').click();
  expect(await page.evaluate(() => window.copiedLink)).toBe(link);
  await page.keyboard.press('Escape');
  await page.locator('#project').click();
  await expect(page.locator('#previous')).toBeDisabled();
  await expect(page.locator('#teacher-tools')).toBeVisible();
  await expect(page.locator('#picture')).toHaveAttribute('src', 'illustrations/17.webp');
  await expect(page.locator('#next')).toBeInViewport({ ratio: 1 });

  const child = await context.newPage();
  await child.setViewportSize({ width: 390, height: 844 });
  await child.goto(link);
  await expect(child.locator('#teacher-tools')).toBeHidden();
  await expect(child.locator('#pace')).toHaveCount(0);
  await expect(child.locator('#picture')).toHaveJSProperty('complete', true);
  await expect(child.locator('#speaker')).toHaveAccessibleName('一人で考えよう');
  await expect(child.locator('#next')).toHaveAccessibleName('話し合う');
  expect(await text(child, '#speaker')).toBe('一人で考えよう');
  const fontSize = p => p.locator('#question').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  expect(await fontSize(page)).toBeGreaterThan(await fontSize(child));
  await page.locator('#more').click();
  await expect(page.locator('#more')).toHaveCSS('color', await page.locator('#scene').evaluate(el => getComputedStyle(el).color));
  await page.locator('#next').click();
  expect(await text(page, '#speaker')).toBe('みんなで話そう');
  expect(await text(child, '#speaker')).toBe('一人で考えよう');
  await page.locator('#share-again').click();
  await expect(page.locator('#share-link')).toHaveValue(link);
  await page.getByRole('button', { name: '閉じる', exact: true }).click();
  await page.locator('#previous').click();
  await expect(page.locator('#trial-hint')).toBeHidden();

  for (const [index, topic] of ['みんなの声', '町のお金'].entries()) {
    for (const heading of ['一人で考えよう', 'みんなで話そう', 'ふりかえり']) {
      for (const device of [page, child]) {
        expect(await text(device, '#speaker')).toBe(heading);
        expect(await text(device, '#topic')).toBe(topic);
        await expect(device.locator('#count')).toHaveText(`${index + 1} / 2`);
        await expect(device.locator('#next')).toBeInViewport({ ratio: 1 });
      }
      expect(await text(page, '#question')).toBe(await text(child, '#question'));
      if (heading === 'ふりかえり') expect(await text(page, '#question')).toContain('ほかの人の考えを聞いて');
      await page.locator('#next').click();
      await child.locator('#next').click();
    }
  }
  await expect(page.locator('#finish h1')).toBeFocused();
  await expect(child.locator('#finish h1')).toBeFocused();
  await page.locator('#change').click();
  await expect(page.locator('#total')).toHaveText('2 / 3');
  await child.locator('#again').click();
  expect(await text(child, '#topic')).toBe('みんなの声');
  await child.close();
});

for (const [role, width, height] of [
  ['teacher', 1280, 720], ['teacher', 1024, 768],
  ['child', 768, 1024], ['child', 390, 844], ['child', 320, 568],
]) {
  test(`The ${role} illustration stays in place on the same card at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    if (role === 'teacher') {
      await page.goto('/school/kids/?teacher');
      await page.getByRole('checkbox', { name: /図書室の本/ }).check();
      await page.locator('#project').click();
    } else {
      await page.goto('/school/kids/?cards=02');
    }
    const picture = page.locator('#picture');
    await picture.evaluate(img => img.decode());
    await page.evaluate(() => document.fonts.ready);
    await expect(picture).toBeInViewport({ ratio: 1 });
    const initial = await picture.boundingBox();
    for (const [action, step] of [['next', 'talk'], ['next', 'reflect'], ['previous', 'talk'], ['previous', 'think']]) {
      await page.locator('#' + action).click();
      await expect(page.locator('#play')).toHaveAttribute('data-step', step);
      await expect(picture).toHaveAttribute('src', 'illustrations/02.webp');
      const box = await picture.boundingBox();
      for (const key of ['x', 'y', 'width', 'height']) {
        expect(Math.abs(box[key] - initial[key]), `${key} after ${action} to ${step}`).toBeLessThanOrEqual(1);
      }
    }
  });
}

test('Projection keeps the lesson readable when the browser denies fullscreen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.addInitScript(() => {
    Object.defineProperty(document, 'fullscreenEnabled', { value: true });
    Element.prototype.requestFullscreen = async () => { throw new Error('blocked'); };
  });
  await page.goto('/school/kids/?teacher');
  await page.locator('#themes label').last().click();
  await page.getByRole('checkbox', { name: /みんなのしゃしん/ }).check();
  await page.locator('#project').click();
  const fontSize = () => page.locator('#question').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const originalSize = await fontSize();
  await page.getByRole('button', { name: '全画面' }).click();
  await expect(page.locator('#teacher-tools')).toBeHidden();
  await expect(page.locator('.theme-control')).toBeHidden();
  await expect(page.locator('#furigana')).toBeVisible();
  await expect(page.locator('#fullscreen')).toBeVisible();
  expect(await fontSize()).toBeGreaterThan(originalSize);
  await page.locator('#more').click();
  await expect(page.locator('#trial-hint')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#next')).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#speaker')).toHaveAccessibleName('みんなで話そう');
  await expect(page.locator('#scene')).toHaveText('そのしゃしんをどうする？');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#speaker')).toHaveAccessibleName('一人で考えよう');
  await page.keyboard.press('Escape');
  await expect(page.locator('#teacher-tools')).toBeVisible();
  await expect(page.locator('#question')).toHaveText('そのしゃしんをどうする？');
});

test('Fullscreen shows just the follow-up and returns to the same card without moving the controls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }));
  await page.goto('/school/kids/?teacher');
  await page.getByRole('checkbox', { name: /図書室の本/ }).check();
  await page.getByRole('checkbox', { name: /おまつりの音/ }).check();
  await page.locator('#project').click();
  const more = page.locator('#more');
  const hint = page.locator('#trial-hint');
  const question = page.locator('#question');
  const fullscreen = page.locator('#fullscreen');
  await fullscreen.click();
  await page.evaluate(() => document.fonts.ready);
  const picture = await page.locator('#picture').boundingBox();
  const next = await page.locator('#next').boundingBox();
  await more.click();
  await expect(more).toHaveAccessibleName('もとのカードへ');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#scene')).toBeHidden();
  await expect(question).toBeHidden();
  await expect(hint).toBeInViewport({ ratio: 1 });
  expect(await text(page, '#trial-hint')).toBe('自分がずっとまっていた人なら、どう思う？');
  await expect(page.locator('#speaker')).toHaveAttribute('aria-describedby', 'count topic trial-hint');
  for (const [selector, before] of [['#picture', picture], ['#next', next]]) {
    const after = await page.locator(selector).boundingBox();
    for (const key of ['x', 'y', 'width', 'height']) {
      expect(Math.abs(after[key] - before[key]), selector + ' ' + key).toBeLessThanOrEqual(1);
    }
  }
  await page.locator('#furigana').uncheck();
  await expect(hint.locator('rt').first()).toBeHidden();
  await more.click();
  await expect(more).toHaveAccessibleName('もっと考える');
  await expect(hint).toBeHidden();
  await expect(question).toBeVisible();
  await expect(page.locator('#count')).toHaveText('1 / 2');
  await more.click();
  await fullscreen.click();
  await expect(hint).toBeVisible();
  await expect(question).toBeVisible();
  await fullscreen.click();
  await expect(question).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(hint).toBeHidden();
  await expect(question).toBeVisible();
  await expect(more).toHaveAccessibleName('もっと話す');
  await expect(page.locator('#speaker')).toHaveAttribute('aria-describedby', 'count topic scene question');
});

test('Children can enlarge the card and keep the size on the next step', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/school/kids/?cards=14');
  const question = page.locator('#question');
  await expect(question).toHaveText('そのしゃしんをどうする？');
  await expect(page.locator('#next')).toBeInViewport({ ratio: 1 });
  const size = () => question.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const originalSize = await size();
  const zoom = page.getByRole('button', { name: '大きな字' });
  await zoom.click();
  await expect(zoom).toHaveAttribute('aria-pressed', 'true');
  expect(await size()).toBeGreaterThan(originalSize);
  await page.locator('#more').click();
  await expect(page.locator('#trial-hint')).toBeInViewport({ ratio: 1 });
  await page.locator('#next').click();
  await expect(zoom).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.locator('#previous').click();
  await expect(question).toHaveText('そのしゃしんをどうする？');
});

test('Kids for school accepts card numbers and never falls back to a random lesson on bad input', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/school/kids/?cards=0299');
  await expect(page.locator('#join')).toBeVisible();
  await expect(page.locator('#code')).toHaveAccessibleName('カードのすうじ');
  await expect(page.locator('#code-error')).not.toBeEmpty();
  await page.locator('#back').click();
  await page.getByRole('link', { name: '子ども', exact: true }).click();
  for (const value of ['', '4', '04 04', '00', '12345678', '04x17']) {
    await page.locator('#code').fill(value);
    await page.locator('#code').press('Enter');
    await expect(page.locator('#code')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#play')).toBeHidden();
  }
  await page.locator('#code').fill('０４　１７');
  await page.locator('#code').press('Enter');
  expect(await text(page, '#topic')).toBe('町のお金');
  await page.locator('#furigana').uncheck();
  await page.locator('#next').click();
  await page.locator('#next').click();
  await expect(page.locator('#topic rt').first()).toBeHidden();
  await expect(page.locator('#next')).toBeInViewport({ ratio: 1 });
  await page.locator('#stop').click();
  await page.locator('#keep').click();
  await expect(page.locator('#speaker')).toHaveText('ふりかえり');
  await page.locator('#next').click();
  expect(await text(page, '#topic')).toBe('みんなの声');
  await page.locator('#stop').click();
  await page.locator('#leave').click();
  await page.locator('#change').click();
  await expect(page.locator('#code')).toHaveValue('');
});

test('The teacher can still distribute a card without QR or clipboard support', async ({ page }) => {
  await page.goto('/画面/案内/guide.html');
  await page.getByText('小学校低学年の授業でカードを使う').click();
  await page.getByRole('link', { name: 'Omoi Kids for school を開く' }).click();
  await page.getByRole('link', { name: '先生', exact: true }).click();
  await page.evaluate(() => {
    window.qrcode = undefined;
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
  });
  await page.getByRole('checkbox', { name: /図書室の本/ }).check();
  await page.locator('#distribute').click();
  await expect(page.locator('#share-code')).toHaveText('02');
  await page.locator('#copy').click();
  await expect(page.locator('#copy-state')).toHaveText('選択したリンクをコピーしてください。');
  const link = page.locator('#share-link');
  expect(await link.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(await link.inputValue());
  await page.goto(await link.inputValue());
  await expect(page.locator('#count')).toHaveText('1 / 1');
  expect(await text(page, '#topic')).toBe('図書室の本');
});

test('School keeps the back link clear of the settings and lesson actions visible on phones', async ({ page }) => {
  await page.goto('/school/kids/');
  await page.evaluate(() => document.fonts.ready);
  const checkHeader = async () => {
    const back = await page.locator('#back').boundingBox();
    const control = await page.locator('#reading-setting:not([hidden]), .theme-control').evaluateAll(nodes =>
      Math.min(...nodes.map(el => el.getBoundingClientRect().left)));
    expect(back.x + back.width).toBeLessThanOrEqual(control - 6);
  };
  await page.setViewportSize({ width: 320, height: 568 });
  await checkHeader();
  await page.getByRole('link', { name: '先生', exact: true }).click();
  await page.getByRole('checkbox', { name: /公園のルール/ }).check();
  for (const [width, height] of [[320, 568], [390, 844], [768, 1024]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await checkHeader();
    await expect(page.locator('#total')).toHaveText('1 / 3');
    for (const id of ['total', 'distribute', 'project']) {
      await expect(page.locator('#' + id)).toBeInViewport({ ratio: 1 });
    }
    await page.locator('#library-cards label').last().click();
    await expect(page.locator('#total')).toHaveText('2 / 3');
    await expect(page.locator('#project')).toBeInViewport({ ratio: 1 });
    await page.locator('#library-cards label').last().click();
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
    window.scrollTo(0, 0);
  });
  await checkHeader();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('Children can switch entry methods and retry a Live code without retyping it', async ({ page }) => {
  await page.route('**/api/rooms/ABC234/access', route => route.fulfill({ status: 404 }));
  await page.goto('/school/kids/?join');
  const code = page.locator('#code');
  await code.fill('ABC234');
  await page.locator('#join-action').click();
  await expect(page.locator('#code-error')).toContainText('「ライブのコード」をえらんでみてね。');
  for (const mode of ['live', 'cards', 'live']) {
    const label = mode === 'live' ? 'ライブのコード' : 'カードのすうじ';
    await page.getByRole('radio', { name: label }).check();
    await expect(code).toHaveAccessibleName(label);
    await expect(code).toHaveValue('ABC234');
    await expect(page.locator('#join-action')).toHaveText(mode === 'live' ? 'Omoi Live にはいる' : 'ひらく');
  }
  await page.locator('#join-action').click();
  await expect(page.locator('#retry')).toBeVisible();
  expect(await text(page, '#connection-back')).toBe('コードを入れなおす');
  await page.locator('#connection-back').click();
  await expect(page.locator('#join-mode input[value="live"]')).toBeChecked();
  await expect(code).toHaveValue('ABC234');
  await expect(code).toBeFocused();
});

test('The phone preparation bar shows the selected delivery and links to its controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/school/kids/?teacher');
  await page.locator('#library-cards label').first().click();
  await expect(page.locator('#change-delivery')).toBeInViewport({ ratio: 1 });
  await page.locator('#change-delivery').click();
  await expect(page.locator('#delivery input:checked')).toBeFocused();
  await expect(page.locator('#delivery')).toBeInViewport({ ratio: 1 });
  await page.locator('#delivery [value="groups"]').check();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('#delivery-name')).toContainText('Omoi Live');
  await expect(page.locator('#project')).toHaveText('Liveを始める');
  await expect(page.locator('#distribute')).toBeHidden();
});

test('Every Kids card has a unique classroom number and an example with furigana', async ({ page }) => {
  await page.goto('/school/kids/');
  const result = await page.evaluate(() => {
    const numbers = [];
    const errors = [];
    const target = document.createElement('p');
    for (const card of kidsDecks.flat()) {
      numbers.push(card.number);
      if (!card.example) errors.push(card.topic);
      for (const line of [card.topic, card.scene, card.question, card.more, card.example]) {
        setKidsText(target, line);
        target.querySelectorAll('ruby').forEach(node => node.remove());
        if (/\p{Script=Han}/u.test(target.textContent)) errors.push(target.textContent);
      }
    }
    return { numbers, errors };
  });
  expect(result.errors).toEqual([]);
  expect(new Set(result.numbers).size).toBe(18);
  for (const number of result.numbers) expect(number).toMatch(/^\d{2}$/);
});

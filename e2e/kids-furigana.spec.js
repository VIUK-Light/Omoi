const { test, expect } = require('@playwright/test');

// span 自体は中央でも、WebKit では漢字だけが浮く場合がある。文字の位置を直接測る。
function measureLabels(controls) {
  const range = document.createRange();
  const measure = node => {
    range.selectNodeContents(node);
    const { left, top, width, height } = range.getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 + scrollY, top: top + scrollY, width };
  };
  return controls.map(control => {
    const label = control.querySelector('span');
    const bounds = control.getBoundingClientRect();
    const icon = control.querySelector('input, svg');
    const visibleIcon = icon?.getClientRects().length && getComputedStyle(icon).opacity !== '0';
    const anchor = visibleIcon ? icon.getBoundingClientRect() : bounds;
    const drawing = icon?.querySelector('path')?.getBBox();
    const words = [...label.childNodes].filter(node => node.textContent.trim()).map(node => {
      if (node.nodeType === Node.TEXT_NODE) return { base: measure(node) };
      const rt = node.querySelector('rt');
      const reading = getComputedStyle(rt).visibility === 'visible' ? measure(rt.firstChild) : null;
      return { base: measure(node.firstChild), reading };
    });
    return {
      name: control.id || label.textContent,
      fontSize: parseFloat(getComputedStyle(label).fontSize),
      fontWeight: getComputedStyle(label).fontWeight,
      iconSize: drawing ? [anchor.width, anchor.height, drawing.width, drawing.height] : null,
      top: bounds.top + scrollY,
      centerX: bounds.left + bounds.width / 2,
      center: anchor.top + anchor.height / 2 + scrollY,
      words,
    };
  });
}

function expectAligned(labels) {
  for (const { name, top, center, words } of labels) {
    expect(words.length, name).toBeGreaterThan(0);
    for (const { base, reading } of words) {
      expect(Math.abs(base.y - center), name).toBeLessThanOrEqual(1);
      if (!reading) continue;
      expect(reading.top, name).toBeGreaterThanOrEqual(top);
      expect(reading.y, name).toBeLessThanOrEqual(base.top);
      expect(Math.abs(reading.x - base.x), name).toBeLessThanOrEqual(1);
    }
  }
}

for (const [width, height] of [[1470, 766], [390, 844], [320, 568]]) {
  test(`Kids for school aligns entry and lesson controls at ${width}x${height}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      Object.defineProperty(window, 'speechSynthesis', { value: { speak() {}, cancel() {} } });
      window.SpeechSynthesisUtterance = class {};
    });
    await page.setViewportSize({ width, height });
    await page.goto('/school/kids/?join');
    await page.evaluate(() => document.fonts.ready);
    const choices = page.locator('#join-mode label');
    await expect(choices).toHaveText(['カードのすうじ', 'ライブのコード']);
    const modes = await choices.evaluateAll(measureLabels);
    expectAligned(modes);
    const [cards, live] = modes;
    expect(cards.fontSize).toBe(live.fontSize);
    expect(cards.fontWeight).toBe(live.fontWeight);
    expect(cards.words[0].base.width).toBeCloseTo(live.words[0].base.width, 1);
    expect(cards.center).toBeCloseTo(live.center, 1);
    for (const { centerX, words } of modes) {
      expect(words).toHaveLength(1);
      expect(Math.abs(words[0].base.x - centerX)).toBeLessThanOrEqual(1);
    }

    // 説明文が変わっても選択欄の位置と文字の大きさは変えない。
    await page.getByRole('radio', { name: 'ライブのコード' }).check();
    expect(await choices.evaluateAll(measureLabels)).toEqual(modes);
    await page.locator('#furigana').uncheck();
    expect(await choices.evaluateAll(measureLabels)).toEqual(modes);
    await page.getByRole('radio', { name: 'カードのすうじ' }).check();
    expect(await choices.evaluateAll(measureLabels)).toEqual(modes);
    await page.locator('#furigana').check();

    await page.locator('#code').fill('04 17');
    await page.locator('#code').press('Enter');
    await page.locator('#picture').evaluate(img => img.decode());
    const toolbar = await page.locator('#stop, #large-text, #reading-setting, #fullscreen, .theme-control summary')
      .evaluateAll(nodes => nodes.map(node => {
        const rect = node.getBoundingClientRect();
        return rect.top + rect.height / 2;
      }));
    expect(Math.max(...toolbar) - Math.min(...toolbar)).toBeLessThanOrEqual(1);
    const next = page.locator('#next');
    const initial = await next.boundingBox();
    for (const step of ['think', 'talk', 'reflect']) {
      if (step !== 'think') await next.click();
      await expect(page.locator('#play')).toHaveAttribute('data-step', step);
      const buttons = await page.locator('#stage-actions button:visible').evaluateAll(measureLabels);
      expect(buttons).toHaveLength(step === 'think' ? 3 : 4);
      expectAligned(buttons);
      expectAligned(await page.locator('#large-text').evaluateAll(measureLabels));
      for (const button of buttons) {
        expect(button.fontSize).toBe(buttons[0].fontSize);
        expect(button.fontWeight).toBe(buttons[0].fontWeight);
        expect(button.iconSize).toEqual(buttons[0].iconSize);
      }
      const box = await next.boundingBox();
      expect(Math.abs(box.y - initial.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.height - initial.height)).toBeLessThanOrEqual(1);
      await expect(next).toBeInViewport({ ratio: 1 });
    }
  });
}

test('Kids aligns kana, kanji and furigana with the icons on each screen', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    Math.random = () => 0.5; // 町のお金
    Object.defineProperty(window, 'speechSynthesis', { value: { speak() {}, cancel() {} } });
    window.SpeechSynthesisUtterance = class {};
  });
  await page.goto('/kids/');
  const toggle = page.getByRole('switch', { name: 'ふりがな' });

  async function checkLabels(screen, selector, count) {
    const controls = page.locator(selector);
    const reading = controls.locator('rt').first();
    for (const [width, height, minChoiceSize] of [[1464, 768, 20], [390, 844, 18], [320, 568, 16]]) {
      await page.setViewportSize({ width, height });
      await expect(reading).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const labels = await controls.evaluateAll(measureLabels);
      expect(labels).toHaveLength(count);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      expectAligned(labels);
      if (screen === 'setup') {
        await expect(page.locator('#begin')).toBeInViewport({ ratio: 1 });
        for (const { name, fontSize } of labels) {
          expect(fontSize, name).toBeGreaterThanOrEqual(minChoiceSize);
        }
        for (const [left, right] of [[0, 1], [1, 2], [2, 3], [4, 5], [6, 7]]) {
          expect(Math.abs(labels[left].words[0].base.y - labels[right].words[0].base.y)).toBeLessThanOrEqual(1);
        }
      }
      if (width === 1464) {
        await testInfo.attach('kids-' + screen + '-dark', { body: await page.screenshot(), contentType: 'image/png' });
      }
      await toggle.uncheck();
      await expect(reading).toBeHidden();
      const hidden = await controls.evaluateAll(measureLabels);
      const positions = list => list.flatMap(label => label.words.map(word => word.base));
      expect(positions(hidden)).toEqual(positions(labels));
      await toggle.check();
    }
  }

  await page.locator('#start').click();
  await page.locator('#topics input[value="0"]').check();
  await checkLabels('setup', '#setup .depth-option, #begin', 9);
  await page.locator('#begin').click();
  await expect(page.locator('#topic rt')).toHaveText(['まち', 'かね']);
  await expect(page.locator('#read rt, #more rt, #next rt')).toHaveText(['よ', 'あ', 'はな', 'ひと']);
  await checkLabels('play', '.trial-meta, #read, #more, #next', 4);
  await page.locator('#next').click();
  await page.locator('#next').click();
  await expect(page.locator('#speaker')).toHaveText('ふりかえり');
  await checkLabels('reflection', '.trial-meta, #read, #more, #next', 4);
  await page.locator('#stop').click();
  await page.locator('#leave').click();
  await checkLabels('finish', '#again, #change', 2);
});

test('Kids keeps settings and the four choices usable with enlarged text', async ({ page }) => {
  await page.goto('/kids/');
  await page.locator('#start').click();
  for (const [width, height, size] of [[320, 568, 125], [390, 844, 200]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(percent => { document.documentElement.style.fontSize = percent + '%'; }, size);
    await page.evaluate(() => document.fonts.ready);
    const back = await page.locator('#back-home').boundingBox();
    const setting = await page.locator('#reading-setting').boundingBox();
    expect(back.y + back.height).toBeLessThanOrEqual(setting.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const choices = await page.locator('#setup .depth-option').evaluateAll(measureLabels);
    for (const { words, center, name } of choices) {
      expect(Math.abs(words[0].base.y - center), name).toBeLessThanOrEqual(1);
    }
    await page.locator('#players input[value="1"]').check();
    await page.locator('#back-home').click();
    await expect(page.locator('#intro')).toBeVisible();
    await page.locator('#start').click();
  }
});

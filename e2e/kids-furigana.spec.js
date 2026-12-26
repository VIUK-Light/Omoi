const { test, expect } = require('@playwright/test');

// span 自体は中央でも、WebKit では漢字だけが浮く場合がある。文字の位置を直接測る。
function measureLabels(controls) {
  const range = document.createRange();
  const measure = node => {
    range.selectNodeContents(node);
    const { left, top, width, height } = range.getBoundingClientRect();
    return { x: left + width / 2, y: top + height / 2 + scrollY, top: top + scrollY };
  };
  return controls.map(control => {
    const label = control.querySelector('span');
    const icon = (control.querySelector('input, svg') || control).getBoundingClientRect();
    const words = [...label.childNodes].filter(node => node.textContent.trim()).map(node => {
      if (node.nodeType === Node.TEXT_NODE) return { base: measure(node) };
      const rt = node.querySelector('rt');
      return { base: measure(node.firstChild), reading: measure(rt.firstChild) };
    });
    return {
      name: control.id || label.textContent,
      fontSize: parseFloat(getComputedStyle(label).fontSize),
      top: control.getBoundingClientRect().top + scrollY,
      center: icon.top + icon.height / 2 + scrollY,
      words,
    };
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
      if (screen === 'setup') {
        await expect(page.locator('#begin')).toBeInViewport({ ratio: 1 });
        for (const { name, fontSize } of labels) {
          expect(fontSize, name).toBeGreaterThanOrEqual(minChoiceSize);
        }
        for (const [left, right] of [[3, 4], [5, 6]]) {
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
  await checkLabels('setup', '#setup .depth-option, #begin', 8);
  await page.locator('#begin').click();
  await expect(page.locator('#topic rt')).toHaveText(['まち', 'かね']);
  await expect(page.locator('#read rt, #more rt, #next rt')).toHaveText(['よ', 'あ', 'はな', 'ひと']);
  await checkLabels('play', '.trial-meta, #read, #more, #next', 4);
  await page.locator('#stop').click();
  await page.locator('#leave').click();
  await checkLabels('finish', '#again, #change', 2);
});

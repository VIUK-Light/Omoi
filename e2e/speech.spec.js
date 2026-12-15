const { test, expect } = require('@playwright/test');

test.describe.configure({ timeout: 60000 });

const ready = { timeout: 20000 };

test('reading prefers a high quality Japanese voice and keeps an explicit choice', async ({ page }) => {
    await page.goto('/画面/対話/question.html?level=2');
    await expect(page.locator('#nextQuestionButton')).toBeEnabled(ready);

    const automatic = await page.evaluate(() => {
        const voices = [
            { name: 'Kyoko', voiceURI: 'Kyoko', lang: 'ja-JP', localService: true },
            { name: 'Google 日本語', voiceURI: 'Google 日本語', lang: 'ja-JP', localService: false },
            { name: 'Samantha', voiceURI: 'Samantha', lang: 'en-US', localService: true }
        ];
        return window.chooseJapaneseVoice(voices)?.name;
    });
    expect(automatic).toBe('Google 日本語');

    const explicit = await page.evaluate(() => {
        const voices = [
            { name: 'Kyoko', voiceURI: 'Kyoko', lang: 'ja-JP', localService: true },
            { name: 'Google 日本語', voiceURI: 'Google 日本語', lang: 'ja-JP', localService: false }
        ];
        return window.chooseJapaneseVoice(voices, 'Kyoko')?.name;
    });
    expect(explicit).toBe('Kyoko');
});

const sharedCardUrl = '/画面/対話/question.html?level=3&id=gender-relations-001';

test('a shared card reads its scenario and question in Japanese and can stop', async ({ page }) => {
    const question = require('../データ/質問/level3.json').find(({ id }) => id === 'gender-relations-001');
    await page.addInitScript(() => {
        const voice = { name: 'QA 日本語', voiceURI: 'qa-ja', lang: 'ja-JP' };
        const speech = { utterances: [] };
        window.qaSpeech = speech;
        const synthesis = {
            speaking: false,
            getVoices: () => [voice],
            speak(utterance) {
                speech.utterances.push({
                    text: utterance.text,
                    lang: utterance.lang,
                    voice: utterance.voice.voiceURI
                });
                this.speaking = true;
            },
            cancel() {
                this.speaking = false;
            }
        };
        Object.defineProperty(window, 'speechSynthesis', { value: synthesis });
        window.SpeechSynthesisUtterance = class {
            constructor(text) { this.text = text; }
        };
    });

    await page.goto(sharedCardUrl);
    await expect(page.locator('#sharedQuestionNotice')).toBeVisible(ready);
    await expect(page.locator('#nextQuestionButton')).toBeHidden();
    await expect(page.locator('#previousQuestionButton')).toBeHidden();
    await expect(page.locator('#voiceControl')).toBeHidden();

    const readAloud = page.getByRole('button', { name: '読み上げ', exact: true });
    await expect(readAloud).toBeVisible();
    await readAloud.click();

    const stop = page.getByRole('button', { name: '停止', exact: true });
    await expect(stop).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => window.qaSpeech.utterances)).toEqual([{
        text: [question.scenario.trim(), question.question].join('。'),
        lang: 'ja-JP',
        voice: 'qa-ja'
    }]);
    await stop.click();
    await expect(readAloud).toHaveAttribute('aria-pressed', 'false');
    expect(await page.evaluate(() => window.speechSynthesis.speaking)).toBe(false);
    expect(await page.evaluate(() => location.search)).toBe('?level=3&id=gender-relations-001');
});

test('a shared card hides read-aloud when speech synthesis is unavailable', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(window, 'speechSynthesis', { value: undefined });
    });

    await page.goto(sharedCardUrl);
    await expect(page.locator('#sharedQuestionNotice')).toBeVisible(ready);
    await expect(page.locator('#shareButton')).toBeVisible();
    await expect(page.locator('#speakButton')).toBeHidden();
});

test('shared card waits for Japanese after an English-only voice update', async ({ page }) => {
    await page.addInitScript(() => {
        const synthesis = Object.assign(new EventTarget(), {
            voices: [], calls: [],
            getVoices() { return this.voices; },
            cancel() {},
            speak(utterance) { this.calls.push(utterance.voice?.lang || 'default'); }
        });
        Object.defineProperty(window, 'speechSynthesis', { value: synthesis });
        window.SpeechSynthesisUtterance = class {};
    });
    await page.goto(sharedCardUrl);
    await expect(page.locator('#sharedQuestionNotice')).toBeVisible(ready);
    const calls = await page.evaluate(() => {
        document.querySelector('#speakButton').click();
        const synth = window.speechSynthesis;
        for (const lang of ['en-US', 'ja-JP']) {
            synth.voices.push({ name: lang, voiceURI: lang, lang });
            synth.dispatchEvent(new Event('voiceschanged'));
        }
        return synth.calls;
    });
    expect(calls).toEqual(['ja-JP']);
});

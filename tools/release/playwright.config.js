const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
    testDir: __dirname,
    workers: 2,
    use: { baseURL: 'http://127.0.0.1:4174', timezoneId: 'Asia/Tokyo', locale: 'ja-JP',
        screenshot: 'only-on-failure' },
    projects: ['chromium', 'webkit'].map(browserName => ({name: browserName, use: { browserName }})),
});

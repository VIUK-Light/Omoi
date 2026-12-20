// Run with node tools/render-og.mjs after installing Playwright Chromium.
import { chromium } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    const svg = await readFile(new URL('画像/og-image.svg', root), 'utf8');
    await page.setContent('<style>body{margin:0}</style>' + svg);
    const png = await page.screenshot();
    // Keep both unversioned URLs available for existing shares.
    for (const file of ['画像/og-image-v2.png', '画像/og-image.png', 'og-image.png']) {
        await writeFile(new URL(file, root), png);
    }
} finally {
    await browser.close();
}

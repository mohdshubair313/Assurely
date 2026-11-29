/* Run against a local production build with Clerk unconfigured.
 * Set PLAYWRIGHT_MODULE and CHROMIUM_PATH for an external Playwright installation.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.FRONTEND_BROWSER_BASE || 'http://localhost:3000';

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true });
  const results = [];
  try {
    for (const [width, height] of [[360, 640], [390, 640], [390, 844], [768, 1024], [900, 700], [901, 700], [1024, 768], [1440, 900]]) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: width <= 390 ? 2 : 1, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const imageResponses = [];
      page.on('response', response => {
        if (response.url().includes('/_next/image?')) {
          imageResponses.push(response.body().then(bytes => ({ encodedBodyBytes: bytes.length, url: new URL(response.url()).pathname + new URL(response.url()).search })).catch(() => null));
        }
      });
      assert.equal((await page.goto(base, { waitUntil: 'networkidle' })).status(), 200);
      await page.getByRole('heading', { name: /Less guesswork/ }).waitFor();
      const layout = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        heroCTA: Math.round(document.querySelector('main a[href="/workspace"]').getBoundingClientRect().bottom),
        image: document.querySelector('main img')?.currentSrc || null,
      }));
      assert.equal(layout.scrollWidth, layout.width, `horizontal overflow at ${width}px`);
      assert.ok(layout.heroCTA <= height, `primary action below viewport at ${width}×${height}`);
      const initialImage = (await Promise.all(imageResponses)).filter(Boolean);
      if (process.env.FRONTEND_SCREENSHOTS && ((width === 390 && height === 844) || width === 1440)) {
        await fs.mkdir(process.env.FRONTEND_SCREENSHOTS, { recursive: true });
        await page.screenshot({ path: path.join(process.env.FRONTEND_SCREENSHOTS, `assurely-${width}x${height}.png`) });
      }
      const theme = await page.getByRole('button', { name: 'Toggle color theme' }).boundingBox();
      assert.ok(theme.width >= 44 && theme.height >= 44);
      const menu = page.getByRole('button', { name: 'Open navigation' });
      if (await menu.isVisible()) {
        await menu.focus();
        await page.keyboard.press('Enter');
        await page.getByRole('link', { name: 'What we compare' }).filter({ visible: true }).waitFor();
        await page.keyboard.press('Escape');
        assert.equal(await menu.getAttribute('aria-expanded'), 'false');
        assert.equal(await menu.evaluate((element) => document.activeElement === element), true);
        await menu.click();
      }
      await page.getByRole('link', { name: 'What we compare' }).filter({ visible: true }).click();
      await page.waitForURL('**/#what-we-compare');
      await page.getByRole('link', { name: 'Explore a sample', exact: true }).click();
      await page.waitForURL('**/#policy-decoder');
      for (const tab of await page.getByRole('tab').all()) {
        await tab.click();
        assert.equal(await tab.getAttribute('aria-selected'), 'true');
      }
      await page.getByRole('button', { name: 'Find clarity', exact: true }).click();
      await page.getByRole('heading', { name: 'Bring the evidence together.' }).waitFor();
      const control = await page.getByRole('button', { name: 'Rotate model left' }).boundingBox();
      assert.ok(control.width >= 44 && control.height >= 44);
      assert.deepEqual(errors, []);
      results.push({ width, height, heroActionBottomCSSPx: layout.heroCTA, image: initialImage });
      await page.close();
    }
    const page = await browser.newPage();
    for (const path of ['/workspace', '/comparison']) {
      await page.goto(base + path);
      await page.getByRole('heading', { name: 'Account access is unavailable' }).waitFor();
      assert.equal(await page.getByRole('textbox').count(), 0);
      await page.getByRole('link', { name: 'Explore a sample' }).click();
      await page.waitForURL('**/#policy-decoder');
    }
    console.log(JSON.stringify({ results, privateRecoveryVerified: true }, null, 2));
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

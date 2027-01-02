import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const output = 'docs/design/visual-baseline-v6_77';
const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
];
const targets = [
  { name: 'figma-reference', url: 'http://127.0.0.1:5177/' },
  { name: 'next-product', url: 'http://127.0.0.1:5178/' },
];

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const measurements = [];
try {
  for (const target of targets) {
    for (const viewport of viewports) {
      const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1 });
      const response = await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
      assert.equal(response?.status(), 200, `${target.name} ${viewport.name} did not return HTTP 200`);
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await page.waitForTimeout(500);
      const measurement = await page.evaluate(() => ({
        title: document.title,
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
        headings: Array.from(document.querySelectorAll('h1')).map(heading => heading.textContent?.trim()).filter(Boolean),
      }));
      const file = `${output}/${target.name}-${viewport.name}.png`;
      await page.screenshot({ path: file, fullPage: true, animations: 'disabled' });
      measurements.push({ target: target.name, viewport: viewport.name, ...measurement, screenshot: file });
      assert.equal(measurement.horizontalOverflow, false, `${target.name} ${viewport.name} has horizontal overflow`);
      console.log(`ok - ${target.name} ${viewport.name}: HTTP 200, no horizontal overflow, ${file}`);
      await page.close();
    }
  }
} finally {
  await browser.close();
}
await (await import('node:fs/promises')).writeFile(`${output}/measurements.json`, `${JSON.stringify(measurements, null, 2)}\n`);

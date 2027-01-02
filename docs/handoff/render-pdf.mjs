import { resolve } from 'node:path';
import { dirname } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(resolve('package.json'));
const { chromium } = require('playwright');

const handoffDir = dirname(fileURLToPath(import.meta.url));
const source = resolve(handoffDir, 'handoff.html');
const target = resolve(handoffDir, 'VENTURE_TEAM_HANDOFF_v6_72_WIP.pdf');
// Chromium blocks sibling file:// reads by default; the handoff HTML references
// checked-in local screenshot assets. Keep this allowance inside this renderer.
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--allow-file-access-from-files'] });
try {
  const page = await browser.newPage({ viewport: { width: 1240, height: 1754 }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(source).href, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await page.pdf({ path: target, format: 'A4', printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false, margin: { top: '0', right: '0', bottom: '0', left: '0' } });
  const pages = await page.locator('.page').count();
  process.stdout.write(`Rendered ${target}; source has ${pages} designed page sections.\n`);
} finally {
  await browser.close();
}

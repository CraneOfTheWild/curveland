// Layout stability: switching one/two tiles, shape/draw, triangle/polygon or tabs must not move
// the disk, the panel or the button just pressed (max 1 px), nor the scroll position.
// Usage: node tests-browser/run-layout.mjs <base-url>   (local Playwright + Chromium, like run-agree.mjs)
import { createRequire } from 'module';
const require = createRequire(process.env.PLAYWRIGHT_FROM || process.cwd() + '/package.json');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://127.0.0.1:8080';
const exe = process.env.CHROMIUM_PATH;
const browser = await chromium.launch({
  ...(exe ? { executablePath: exe } : {}),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'],
});
const sizes = [[1440, 900], [1024, 768], [375, 812]];
const rect = (page, sel) => page.evaluate((s) => {
  const el = document.querySelector(s);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10);
}, sel);
let fail = false;
for (const [w, h] of sizes) {
  for (const lang of ['nl', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
    await page.goto(`${base}/?lang=${lang}`);
    await page.waitForTimeout(800);
    // each step: [selector of the control to press]
    const presses = [
      'input[name=layout][value=two]', 'input[name=form][value=poly]', 'input[name=step][value=shape]', 'input#fineInput', 'input#fineInput',
      'input[name=step][value=draw]', 'input[name=form][value=tri]', 'input[name=layout][value=one]',
      'input[name=layout][value=two]', 'input[name=layout][value=one]',
    ];
    for (const sel of presses) {
      const el = page.locator(sel);
      if (!(await el.count()) || !(await el.isVisible().catch(() => false))) { console.log(`${w} ${lang} skip ${sel}`); continue; }
      await el.evaluate((e) => e.scrollIntoView({ block: 'end' }));
      await page.waitForTimeout(150);
      const names = ['#disk', '#panel', sel];
      const before = {}; for (const n of names) before[n] = await rect(page, n);
      const sy0 = await page.evaluate(() => scrollY);
      const bb = await el.locator('xpath=..').boundingBox();
      await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); // a real pointer click, no scrolling by the test
      await page.waitForTimeout(500);
      const after = {}; for (const n of names) after[n] = await rect(page, n);
      const sy1 = await page.evaluate(() => scrollY);
      const focus = await page.evaluate(() => document.activeElement && (document.activeElement.name || document.activeElement.id));
      let worst = Math.abs(sy1 - sy0);
      for (const n of names) if (before[n] && after[n]) for (let i = 0; i < (n === '#panel' ? 3 : 4); i++) worst = Math.max(worst, Math.abs(before[n][i] - after[n][i]));
      const landed = await el.isChecked();
      const isCheckbox = sel === 'input#fineInput'; // a checkbox toggles, radios must end up checked
      const bad = worst > 1 || (!landed && !isCheckbox);
      if (bad) fail = true;
      console.log(`${w}x${h} ${lang} ${sel.replace('input[name=', '').replace(']', '')} maxDiff=${worst.toFixed(1)} checked=${landed} focus=${focus} ${bad ? 'FAIL ' + JSON.stringify({ before, after }) : 'ok'}`);
    }
    await ctx.close();
  }
}
await browser.close();
console.log(fail ? 'FAIL' : 'OK');
process.exit(fail ? 1 : 0);

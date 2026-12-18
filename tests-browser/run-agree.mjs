// Usage: node tests-browser/run-agree.mjs <base-url>   (needs a local Playwright + Chromium; not a project dependency)
// Example: python3 -m http.server 8080 &   node tests-browser/run-agree.mjs http://127.0.0.1:8080
import { createRequire } from 'module';
const require = createRequire(process.env.PLAYWRIGHT_FROM || process.cwd() + '/package.json');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://127.0.0.1:8080';
const exe = process.env.CHROMIUM_PATH;
const browser = await chromium.launch({
  ...(exe ? { executablePath: exe } : {}),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'],
});
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(base + '/tests-browser/agree.html');
await page.waitForFunction(() => window.agreeReady);
const res = await page.evaluate(() => window.runAgree());
let fail = false;
for (const r of res) {
  const frac = r.bad / r.n;
  if (frac > 0.01) fail = true;
  console.log(`{${r.p},${r.q}} ${r.mode.padEnd(6)} samples=${r.n} mismatches=${r.bad} (${(frac * 100).toFixed(2)}%) maxErr=${r.maxErr}`);
}
await browser.close();
console.log(fail ? 'FAIL' : 'OK');
process.exit(fail ? 1 : 0);

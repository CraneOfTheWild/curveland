// A picture example (angel and devil, moon goddess and shadow beast) in a real browser: deep link and list entry (NL / EN), both pictures loaded before
// anything shows, free sides and pictures in the free frame, the angel upright on opening, no tile background
// showing, undo, switching to and from other examples, the larger tile texture, drawing on top and the PNG export.
// Usage: node tests-browser/run-preset.mjs <base-url> [angeldevil | goddessbeast | pairs | all]
// (local Playwright + Chromium like run-agree.mjs). 'pairs' switches between the two pictures examples; default all.
import { createRequire } from 'module';
const require = createRequire(process.env.PLAYWRIGHT_FROM || process.cwd() + '/package.json');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://127.0.0.1:8080';
const which = process.argv[3] || 'all';
const exe = process.env.CHROMIUM_PATH;
const browser = await chromium.launch({
  ...(exe ? { executablePath: exe } : {}),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'],
});
let fails = 0;
const check = (ok, msg, extra = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}${extra ? ' ' + extra : ''}`);
};

async function open(w, h, query) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => { fails++; console.log('FAIL PAGEERROR', e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { page.errors.push(m.text()); console.log('console.error', m.text()); } });
  await page.goto(`${base}/${query}`);
  await page.waitForFunction(() => window.curveland && window.curveland.tiling);
  return { ctx, page };
}
const ready = (page, id) => page.waitForFunction((x) => window.curveland.state.preset === x && window.curveland.state.tiles[0].image !== null, id, { timeout: 40000 });
const info = (page) => page.evaluate(() => {
  const c = window.curveland;
  const s = c.state;
  const v = s.view;
  return {
    preset: s.preset, two: s.two, form: s.form, p: s.p, q: s.q, free: c.freeOn(), home: s.home,
    angle: ((2 * Math.atan2(v.a[1], v.a[0]) * 180) / Math.PI + 540) % 360 - 180, flip: !!v.flip,
    N: c.renderer.N, ed: document.getElementById('editorCanvas').width,
    arts: s.tiles.map((a) => ({ free: a.free, strokes: a.strokes.length, w: a.image && a.image.width, cx: a.image && a.image.cx, cy: a.image && a.image.cy, ang: a.image && a.image.angle, cw: a.image && a.image.canvas.width })),
    rows: c.freeSet() && c.freeSet().map((r) => r.free.length),
  };
});
// the examples sit in a collapsed list: press the button directly
const pick = (page, id) => page.evaluate((x) => document.querySelector(`.preset[data-id=${x}]`).click(), id);
const undo = async (page) => { await page.locator('#undoBtn').click(); await page.waitForTimeout(400); };
const settle = (page, ms = 1500) => page.waitForTimeout(ms);

// pixels of the disk canvas: a screenshot decoded in the page. Returns {mirror, magenta, ink}.
async function diskStats(page) {
  const png = (await page.locator('#disk').screenshot()).toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const n = 160; // small: the check is about the overall picture, not about single pixels
    const cv = document.createElement('canvas');
    cv.width = n; cv.height = n;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0, n, n);
    const d = g.getImageData(0, 0, n, n).data;
    let diff = 0, cnt = 0, magenta = 0, ink = 0, bright = 0;
    const R = (n / 2) * 0.8;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = x + 0.5 - n / 2, dy = y + 0.5 - n / 2;
        if (dx * dx + dy * dy > R * R) continue;
        const i = (y * n + x) * 4, j = (y * n + (n - 1 - x)) * 4;
        diff += Math.abs(d[i] - d[j]); cnt++;
        if (d[i] > 190 && d[i + 1] < 90 && d[i + 2] > 190) magenta++;
        if (d[i] < 60) ink++;
        if (d[i] > 200) bright++;
      }
    }
    return { mirror: diff / cnt, magenta, ink: ink / cnt, bright: bright / cnt };
  }, png);
}

// How much more symmetric the disk is as it stands than after a turn of 0.5 rad about the centre: the view is
// mirror symmetric only with the central angel upright (the picture is not exactly symmetric, so compare, do not threshold).
async function uprightness(page) {
  const here = await diskStats(page);
  await page.evaluate(async () => {
    const c = window.curveland;
    const m = await import('/src/geometry/hyperbolic.js');
    window.__keep = c.state.view;
    c.state.view = m.rotation(0.5).compose(c.state.view);
    c.requestFrame(false);
  });
  await settle(page, 1200);
  const turned = await diskStats(page);
  await page.evaluate(() => { const c = window.curveland; c.state.view = window.__keep; c.requestFrame(false); });
  await settle(page, 800);
  return { here: here.mirror, turned: turned.mirror, ratio: here.mirror / turned.mirror };
}


const CFG = {
  angeldevil: { rows: '[191,111,174,174,111]', nl: 'Engel en duivel', en: 'Angel and devil', home: 54, other: 'goddessbeast', upright: 'mirror' },
  goddessbeast: { rows: '[193,196,168,150,94]', nl: 'Maangodin en schaduwbeest', en: 'Moon goddess and shadow beast', home: 54, other: 'angeldevil', upright: 'reference' },
};
const homeOk = (a, c) => Math.abs(a.angle - c.home) < 1e-6 && !a.flip;

// Upright check. Angel and devil is left-right symmetric only when the angel stands upright, so compare with a turned view.
// For the goddess there is no mirror symmetry: compare the middle of the disk with a small grey reference of the intended view
// (tests-browser/ref-goddessbeast-centre.png), by normalised correlation; a turn by 0.5 rad scores far lower.
async function centreCorrelation(page) {
  const png = (await page.locator('#disk').screenshot()).toString('base64');
  return page.evaluate(async ({ b64, refUrl }) => {
    const load = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; };
    const gray = (img, sx, sy, sw, sh) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 96;
      const g = cv.getContext('2d'); g.drawImage(img, sx, sy, sw, sh, 0, 0, 96, 96);
      const d = g.getImageData(0, 0, 96, 96).data; const o = new Float64Array(96 * 96);
      for (let i = 0; i < o.length; i++) o[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
      const m = o.reduce((a, b) => a + b, 0) / o.length; const sd = Math.sqrt(o.reduce((a, b) => a + (b - m) ** 2, 0) / o.length) || 1;
      return o.map((v) => (v - m) / sd);
    };
    const shot = await load('data:image/png;base64,' + b64), ref = await load(refUrl);
    const f = 0.658, w = shot.width * f, h = shot.height * f;
    const a = gray(shot, (shot.width - w) / 2, (shot.height - h) / 2, w, h), r = gray(ref, 0, 0, ref.width, ref.height);
    let c = 0; for (let i = 0; i < a.length; i++) c += a[i] * r[i];
    return c / a.length;
  }, { b64: png, refUrl: `${base}/tests-browser/ref-goddessbeast-centre.png` });
}
async function upright(page, c) {
  if (c.upright === 'mirror') {
    const u = await uprightness(page);
    return { ok: u.ratio < 0.4, text: `${u.here.toFixed(1)} vs ${u.turned.toFixed(1)} when turned` };
  }
  const here = await centreCorrelation(page);
  await page.evaluate(async () => { const k = window.curveland; const m = await import('/src/geometry/hyperbolic.js'); window.__keep = k.state.view; k.state.view = m.rotation(0.5).compose(k.state.view); k.requestFrame(false); });
  await settle(page, 1200);
  const turned = await centreCorrelation(page);
  await page.evaluate(() => { const k = window.curveland; k.state.view = window.__keep; k.requestFrame(false); });
  await settle(page, 800);
  return { ok: here > 0.7 && here > turned + 0.3, text: `correlation ${here.toFixed(2)} vs ${turned.toFixed(2)} when turned` };
}

async function runOne(ID) {
  const C = CFG[ID];
  console.log('== ' + ID);
  for (const [w, h] of [[1440, 900], [375, 812]]) {
    const tag = `${w}px`;
    const { ctx, page } = await open(w, h, `?preset=${ID}&lang=nl`);
    // nothing half-loaded is ever shown: until both pictures are there the state is still the start state
    await ready(page, ID);
    await settle(page);
    const a = await info(page);
    check(a.two && a.form === 'poly' && a.p === 5 && a.q === 4 && a.free, `${tag}: deep link opens the {5,4} two-tile free preset`, JSON.stringify([a.two, a.form, a.p, a.q, a.free]));
    check(a.arts.every((x) => x.free && x.strokes === 0 && x.w === 2 && x.cx === 0 && x.cy === 0 && x.ang === 0 && x.cw >= 1024), `${tag}: both tiles carry their picture in the free frame`, JSON.stringify(a.arts));
    check(JSON.stringify(a.rows) === C.rows, `${tag}: five free sides`, JSON.stringify(a.rows));
    check(homeOk(a, C), `${tag}: the opening view is turned ${C.home} degrees`, String(a.angle));
    check(a.N === a.ed && a.N >= 1024, `${tag}: tile texture ${a.N} px, editor canvas ${a.ed} px`);
    const label = await page.locator(`.preset[data-id=${ID}] span`).textContent();
    check(label === C.nl, `${tag}: NL name in the examples list`, label);
    check(await page.locator(`.preset[data-id=${ID}]`).getAttribute('aria-pressed') === 'true', `${tag}: its button is pressed`);
    const s1 = await diskStats(page);
    const up = await upright(page, C);
    check(up.ok, `${tag}: the central figure stands upright`, up.text);
    check(s1.ink + s1.bright > 0.2, `${tag}: the disk shows the drawing`, `${s1.ink.toFixed(2)} ${s1.bright.toFixed(2)}`);
    if (w === 1440) {
      // no tile background shows: paint both backgrounds magenta and count magenta pixels in the disk
      const orig = await page.evaluate(() => window.curveland.state.tiles.map((t) => t.bg));
      await page.evaluate(() => { const c = window.curveland; c.state.tiles.forEach((t, i) => { t.bg = '#ff00ff'; c.renderer.setBackground('#ff00ff', i); }); c.requestFrame(false); });
      await settle(page);
      const m = await diskStats(page);
      check(m.magenta < 25, `${tag}: no tile background shows through`, String(m.magenta));
      await page.evaluate((bg) => { const c = window.curveland; c.state.tiles.forEach((t, i) => { t.bg = bg[i]; c.renderer.setBackground(t.bg, i); }); c.requestFrame(false); }, orig);
    }
    check(page.errors.length === 0, `${tag}: no console errors`);
    await ctx.close();
  }

  // ---------------------------------------------------------------- English name
  {
    const { ctx, page } = await open(1440, 900, `?preset=${ID}&lang=en`);
    await ready(page, ID);
    check((await page.locator(`.preset[data-id=${ID}] span`).textContent()) === C.en, 'EN name in the examples list');
    await ctx.close();
  }

  // ---------------------------------------------------------------- choosing it from the list, undo, switching
  {
    const { ctx, page } = await open(1440, 900, '?lang=nl');
    const start = await info(page);
    check(start.preset === 'sunflower' && start.angle === 0 && start.N === 1024, 'start: sunflower, upright view, 1024 texture');
    await pick(page, ID);
    await ready(page, ID);
    await settle(page);
    let a = await info(page);
    check(a.preset === ID && a.free && Math.abs(a.angle - C.home) < 1e-6, 'chosen from the list: preset, free frame, turned as intended');
    await undo(page);
    a = await info(page);
    check(a.preset === 'sunflower' && !a.two && a.angle === 0 && a.arts.every((x) => !x.w) && a.N === 1024 && a.rows === null, 'undo after choosing it: back to the sunflower, view and texture too', JSON.stringify([a.preset, a.two, a.angle, a.N, a.rows]));

    // switching to other examples and back
    await pick(page, ID);
    await ready(page, ID);
    for (const id of ['fishbird', 'ripples', 'triangle', 'sunflower', C.other]) {
      await pick(page, id);
      await page.waitForFunction((x) => window.curveland.state.preset === x, id);
      await settle(page, 500);
      a = await info(page);
      const toPair = id === C.other;
      check(a.preset === id && (toPair ? a.free && a.home !== 0 : a.angle === 0 && a.home === 0 && a.N === 1024 && !a.free), `from ${ID} to ${id}: upright view, plain texture`, JSON.stringify([a.angle, a.home, a.N, a.free]));
      await pick(page, ID);
      await ready(page, ID);
      await settle(page, 500);
      a = await info(page);
      check(a.preset === ID && a.free && a.arts.every((x) => x.free && x.w === 2) && Math.abs(a.angle - C.home) < 1e-6, `and back from ${id}: all there again`);
    }
    // quick double choice: the one that was clicked last wins, nothing half-loaded stays
    await page.evaluate((id) => {
      const c = window.curveland;
      c.loadPreset(c.PRESETS.find((p) => p.id === 'fishbird'));
      c.loadPreset(c.PRESETS.find((p) => p.id === id));
      c.loadPreset(c.PRESETS.find((p) => p.id === 'ripples'));
    }, ID);
    await settle(page, 2500);
    a = await info(page);
    check(a.preset === 'ripples' && a.angle === 0 && !a.free, 'choosing three in a row: the last one wins and the late picture load changes nothing', a.preset);

    // "Terug naar start" and "Ga naar" with the preset
    await pick(page, ID);
    await ready(page, ID);
    await settle(page, 800);
    await page.evaluate(() => document.getElementById('goCorner').click());
    await page.waitForTimeout(1500);
    const moved = await info(page);
    await page.locator('#backBtn').click();
    await page.waitForTimeout(500);
    a = await info(page);
    check(Math.abs(a.angle - C.home) < 1e-6, '"Terug naar start" returns to the upright view', `${a.angle.toFixed(1)} (after Ga naar kruispunt ${moved.angle.toFixed(1)})`);
    await page.evaluate(() => document.getElementById('goTile').click());
    await page.waitForTimeout(1500);
    const onTile = await info(page);
    // with two tiles "midden van tegel" may go to the middle of either tile; both are turned the same way, but only the
    // angel/devil view is symmetric whichever it is, so the goddess is checked by the turn alone
    const upT = C.upright === 'mirror' ? await upright(page, C) : { ok: Math.abs(onTile.angle - C.home) < 1e-6, text: 'same turn as the start view' };
    check(upT.ok, '"Ga naar midden van tegel" shows it upright as well', `${onTile.angle.toFixed(1)} deg, ${upT.text}`);

    // changing p/q or the layout leaves the turn behind
    await page.evaluate(() => window.curveland.setPQ(7, 3, 'p'));
    await page.waitForTimeout(500);
    a = await info(page);
    check(a.angle === 0 && a.home === 0, 'another p,q: no leftover turn');
    await undo(page);
    a = await info(page);
    check(a.preset === ID && Math.abs(a.angle - C.home) < 1e-6, 'undo of that: the pair is back and upright');
    await ctx.close();
  }

  // ---------------------------------------------------------------- texture size, drawing on top, undo, PNG, other modes
  {
    const { ctx, page } = await open(1440, 900, `?preset=${ID}&lang=en`);
    await ready(page, ID);
    await settle(page);
    const before = await diskStats(page);
    const a0 = await info(page);
    const big = a0.N;
    // a stroke in tile 1 on top of the picture
    await page.evaluate(() => { const c = window.curveland; c.state.color = '#ff00ff'; c.state.width = 40; });
    const r = await page.locator('#editorCanvas').boundingBox();
    const path = [[0.3, 0.5], [0.5, 0.35], [0.7, 0.5], [0.5, 0.65]].map(([u, v]) => [r.x + u * r.width, r.y + v * r.height]);
    await page.locator('#editor').scrollIntoViewIfNeeded();
    const rb = await page.locator('#editorCanvas').boundingBox();
    const p2 = [[0.3, 0.5], [0.5, 0.35], [0.7, 0.5], [0.5, 0.65]].map(([u, v]) => [rb.x + u * rb.width, rb.y + v * rb.height]);
    await page.mouse.move(...p2[0]);
    await page.mouse.down();
    for (const q of p2.slice(1)) await page.mouse.move(q[0], q[1], { steps: 4 });
    await page.mouse.up();
    await settle(page, 1200);
    let a = await info(page);
    check(a.arts[0].strokes === 1, 'a stroke on top of the picture is kept in tile 1', JSON.stringify(a.arts.map((x) => x.strokes)));
    check(a.N === big && a.free, 'the texture size is the same after drawing', String(a.N));
    const withStroke = await diskStats(page);
    check(withStroke.magenta > 50, 'the stroke shows in the disk', String(withStroke.magenta));
    await undo(page);
    a = await info(page);
    check(a.arts[0].strokes === 0 && a.arts[0].w === 2, 'undo removes the stroke and keeps the picture');
    const afterUndo = await diskStats(page);
    check(afterUndo.magenta < 25, 'and the stroke is gone from the disk', String(afterUndo.magenta));

    // a picture is not rescaled by the frame, also through straighten everything + undo
    await page.evaluate(() => window.curveland.setStep('shape'));
    await page.waitForTimeout(500);
    a = await info(page);
    check(a.arts.every((x) => x.free && x.w === 2 && x.cx === 0), 'shape step: pictures unchanged', JSON.stringify(a.arts));
    await page.evaluate(() => window.curveland.setStep('draw'));
    await page.waitForTimeout(500);
    await page.locator('#exportSummary').click();
    await page.locator('#exportSize').selectOption({ index: 0 });
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.locator('#exportBtn').click()]);
    const fs = await import('fs');
    const buf = fs.readFileSync(await dl.path());
    check(buf.length > 50000 && buf.slice(0, 4).toString('hex') === '89504e47', 'PNG export of the preset', `${dl.suggestedFilename()} ${buf.length} bytes`);
    const dims = [buf.readUInt32BE(16), buf.readUInt32BE(20)];
    check(dims[0] === 2048 && dims[1] === 2048, 'PNG size as chosen', dims.join('x'));

    // other modes still work: one tile, back to two tiles
    await page.evaluate(() => window.curveland.setLayout(false));
    await settle(page, 800);
    a = await info(page);
    const one = await diskStats(page);
    check(!a.two && a.N === 1024 && a.ed === 1024 && a.angle === 0 && one.ink + one.bright > 0.05, 'one-tile mode: plain texture, upright view, something drawn', JSON.stringify([a.N, a.angle]));
    await undo(page);
    await settle(page, 1000);
    a = await info(page);
    check(a.two && a.form === 'poly' && a.N === big && Math.abs(a.angle - C.home) < 1e-6 && a.arts.every((x) => x.free && x.w === 2), 'undo: two tiles, pictures, texture size and turn are back', JSON.stringify([a.two, a.N, a.angle, a.arts.map((x) => x.w)]));
    const back = await diskStats(page);
    check(Math.abs(back.mirror - before.mirror) < 2, 'and the disk looks as before', `${back.mirror.toFixed(2)} vs ${before.mirror.toFixed(2)}`);
    check(page.errors.length === 0, 'no console errors');
    await ctx.close();
  }

}

// ---------------------------------------------------------------- the two picture examples against each other
async function runPairs() {
  const { ctx, page } = await open(1440, 900, '?lang=nl');
  const imgNames = () => page.evaluate(() => window.curveland.state.tiles.map((t) => t.image && t.image.name).join());
  await pick(page, 'angeldevil');
  await ready(page, 'angeldevil');
  await settle(page, 800);
  check((await imgNames()) === 'angel.svg,devil.svg', 'pairs: angel and devil pictures in the tiles');
  await pick(page, 'goddessbeast');
  await ready(page, 'goddessbeast');
  await settle(page, 1200);
  let a = await info(page);
  check((await imgNames()) === 'goddess.webp,beast.webp' && a.free && Math.abs(a.angle - 54) < 1e-6 && JSON.stringify(a.rows) === CFG.goddessbeast.rows, 'pairs: from angel and devil straight to the goddess: her pictures and her sides, nothing of the other', JSON.stringify([a.rows, a.angle]));
  check((await upright(page, CFG.goddessbeast)).ok, 'pairs: the goddess is upright after switching from the angel');
  await undo(page);
  await settle(page, 1200);
  a = await info(page);
  check(a.preset === 'angeldevil' && (await imgNames()) === 'angel.svg,devil.svg' && JSON.stringify(a.rows) === CFG.angeldevil.rows && Math.abs(a.angle - 54) < 1e-6, 'pairs: undo returns to angel and devil with its pictures and sides', JSON.stringify([a.preset, a.rows]));
  await undo(page);
  a = await info(page);
  check(a.preset === 'sunflower' && a.rows === null && a.N === 1024 && a.angle === 0, 'pairs: undo once more returns to the sunflower');
  // quick succession: the last click wins, whichever pair it is
  for (const order of [['angeldevil', 'goddessbeast'], ['goddessbeast', 'angeldevil'], ['goddessbeast', 'fishbird', 'angeldevil', 'goddessbeast']]) {
    await page.evaluate((ids) => { const c = window.curveland; for (const id of ids) c.loadPreset(c.PRESETS.find((p) => p.id === id)); }, order);
    await settle(page, 4000);
    a = await info(page);
    const last = order[order.length - 1];
    const want = last === 'angeldevil' ? 'angel.svg,devil.svg' : 'goddess.webp,beast.webp';
    check(a.preset === last && (await imgNames()) === want && JSON.stringify(a.rows) === CFG[last].rows, `pairs: ${order.join(' > ')}: the last wins`, JSON.stringify([a.preset, a.rows]));
  }
  check(page.errors.length === 0, 'pairs: no console errors');
  await ctx.close();
}


if (which === 'all' || which === 'angeldevil') await runOne('angeldevil');
if (which === 'all' || which === 'goddessbeast') await runOne('goddessbeast');
if (which === 'all' || which === 'pairs') await runPairs();

await browser.close();
console.log(fails ? `${fails} FAILED` : 'OK');
process.exit(fails ? 1 : 0);

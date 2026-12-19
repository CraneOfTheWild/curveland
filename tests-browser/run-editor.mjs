// Free sides in the editors, in a real browser: the window fits the tile (all three forms, desktop and phone
// width), strokes / points / images stay aligned, and the fine-tuning actions with undo, a preset after free
// edits, the PNG export and touch input work. Usage: node tests-browser/run-editor.mjs <base-url>
// (local Playwright + Chromium like run-agree.mjs). Env: SHOTS=<dir> saves screenshots, SHOTS_ONLY=1 stops after them.
import { createRequire } from 'module';
const require = createRequire(process.env.PLAYWRIGHT_FROM || process.cwd() + '/package.json');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://127.0.0.1:8080';
const exe = process.env.CHROMIUM_PATH;
const shots = process.env.SHOTS || '';
const browser = await chromium.launch({
  ...(exe ? { executablePath: exe } : {}),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'],
});

let fails = 0;
const check = (ok, msg, extra = '') => {
  if (!ok) fails++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${msg}${extra ? ' ' + extra : ''}`);
};

// ---- helpers that run in the page
const setup = (page, form) => page.evaluate((f) => {
  const c = window.curveland;
  c.setPQ(6, 4, 'p');
  if (f === 'one') { c.setLayout(false); c.setMode('rotate'); } else { c.setLayout(true); c.setForm(f); }
  c.setStep('shape');
}, form);

const measure = (page) => page.evaluate(() => {
  const c = window.curveland;
  const g = c.freeGeomNow();
  const t = c.tiling;
  const out = [];
  for (let i = 0; i < (c.state.two ? 2 : 1); i++) {
    const cv = document.getElementById(i ? 'editorCanvas2' : 'editorCanvas');
    const r = cv.getBoundingClientRect();
    const box = cv.parentElement.getBoundingClientRect();
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const q of g.P[i] || g.P[0]) {
      const x = r.left + (q[0] / t.s + 1) / 2 * r.width;
      const y = r.top + (1 - q[1] / t.s) / 2 * r.height;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    const ids = i ? ['editorCanvas2', 'editorOverlay2', 'sketch1'] : ['editorCanvas', 'editorOverlay', 'sketch0'];
    const rects = ids.map((id) => { const q = document.getElementById(id).getBoundingClientRect(); return [q.left, q.top, q.width, q.height]; });
    const aligned = rects.every((q) => q.every((v, j) => Math.abs(v - rects[0][j]) < 0.6));
    out.push({
      fill: Math.max(x1 - x0, y1 - y0) / box.width, canvasW: r.width, boxW: box.width, aligned,
      inside: x0 >= box.left - 1 && x1 <= box.right + 1 && y0 >= box.top - 1 && y1 <= box.bottom + 1, rect: rects[0],
    });
  }
  return out;
});

const rowsInfo = (page) => page.evaluate(() => {
  const c = window.curveland;
  const f = c.freeSet();
  return f ? { n: f.reduce((a, r) => a + r.free.length, 0), rows: JSON.stringify(f), straight: f.every((r) => !r.free.length) } : { n: 0, rows: 'null', straight: true };
});

/** Side k of tile `tile` as client pixels (the curve as the editor shows it). */
const sidePx = (page, tile, k) => page.evaluate(async (a) => {
  const m = await import('/src/geometry/freetile.js');
  const c = window.curveland;
  const t = c.tiling;
  const form = c.state.two ? (c.state.form === 'tri' ? 'tri' : 'poly') : 'one';
  const g = c.freeGeomNow();
  const E = m.editMap(t, form, a.tile, a.k).toEd;
  const cv = document.getElementById(a.tile ? 'editorCanvas2' : 'editorCanvas');
  cv.parentElement.scrollIntoView({ block: 'end' });
  const r = cv.getBoundingClientRect();
  return g.curves[a.k].map((z) => { const w = E(z); return [r.left + (w[0] / t.s + 1) / 2 * r.width, r.top + (1 - w[1] / t.s) / 2 * r.height]; });
}, { tile, k });

/** A stroke that leaves side k at 25 %, bulges by `off` px and comes back at 45 % (one tile: inside the first half). */
async function strokePath(page, tile, k, off) {
  const c = await sidePx(page, tile, k);
  const n = c.length - 1;
  const A = c[Math.round(n * 0.25)];
  const B = c[Math.round(n * 0.45)];
  const dx = B[0] - A[0], dy = B[1] - A[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const M = [(A[0] + B[0]) / 2 + nx * off, (A[1] + B[1]) / 2 + ny * off];
  const path = [];
  for (let i = 0; i <= 14; i++) {
    const u = i / 14;
    path.push([(1 - u) * (1 - u) * A[0] + 2 * u * (1 - u) * M[0] + u * u * B[0], (1 - u) * (1 - u) * A[1] + 2 * u * (1 - u) * M[1] + u * u * B[1]]);
  }
  return path;
}

async function mouseStroke(page, path) {
  await page.mouse.move(...path[0]);
  await page.mouse.down();
  for (const p of path.slice(1)) await page.mouse.move(p[0], p[1], { steps: 2 });
  await page.mouse.up();
  await page.waitForTimeout(250);
}

async function touchStroke(page, cdp, path) {
  const pt = (p) => [{ x: p[0], y: p[1], id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(path[0]) });
  for (const p of path.slice(1)) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(p) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(250);
}

/** Draws a bulge on side 0 (either direction, growing) until one is accepted; returns true when the rows changed. */
async function drawBulge(page, tile, k, draw) {
  for (const off of [70, -70, 45, -45, 25, -25]) {
    const before = (await rowsInfo(page)).rows;
    await draw(await strokePath(page, tile, k, off));
    if ((await rowsInfo(page)).rows !== before) return true;
  }
  return false;
}


/** A spot on side 0 of tile 0 that is away from every point and corner (zooms in while the points are too dense). */
async function findGap(page, cornerR = 24) {
  for (let z = 0; z < 5; z++) {
    const line = await sidePx(page, 0, 0);
    const best = await page.evaluate(([c, cornerR]) => {
      const pts = [...document.querySelectorAll('#sketch0 .sk-pt')].map((e) => { const q = e.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; });
      const box = document.getElementById('editor').getBoundingClientRect();
      const stage = document.querySelector('.stage').getBoundingClientRect();
      let b = null;
      for (let i = 0; i < c.length; i++) {
        const [x, y] = c[i];
        if (x < box.left + 8 || x > box.right - 8 || y < (stage.left < box.right && stage.right > box.left ? Math.max(box.top, stage.bottom) : box.top) + 8 || y > box.bottom - 8) continue;
        const d = Math.min(...pts.map((p) => Math.hypot(p[0] - x, p[1] - y)), ...(window.curveland.state.two ? [c[0], c[c.length - 1]] : [c[0], c[c.length - 1], c[(c.length - 1) >> 1]]).map((p) => Math.hypot(p[0] - x, p[1] - y) - cornerR + 19), 99);
        if (!b || d > b.d) b = { d, p: c[i] };
      }
      return b;
    }, [line, cornerR]);
    if (best && best.d >= 19) return best.p;
    if (z === 0) { const h = await visibleHit(page, 0); if (h) await page.mouse.click(h[0], h[1]); } // choosing the side makes the zoom centre on it
    await page.locator('#zoomIn').dispatchEvent('click');
    await page.waitForTimeout(200);
  }
  throw new Error('no free spot on the line');
}

/** Centre of the first point handle that can be reached (inside the editor, not under the sticky disk). */
const visibleHit = (page, k = null) => page.evaluate((kk) => {
  document.getElementById('editor').scrollIntoView({ block: 'end' });
  const box = document.getElementById('editor').getBoundingClientRect();
  const st = document.querySelector('.stage').getBoundingClientRect();
  const top = (st.left < box.right && st.right > box.left ? Math.max(box.top, st.bottom) : box.top) + 6; // the disk is sticky above the editor on a phone
  for (const e of document.querySelectorAll(kk === null ? '#sketch0 .sk-hit' : `#sketch0 .sk-hit[data-k="${kk}"]`)) {
    const q = e.getBoundingClientRect();
    const x = q.x + q.width / 2, y = q.y + q.height / 2;
    if (x > box.left + 6 && x < box.right - 6 && y > top && y < box.bottom - 6) return [x, y];
  }
  return null;
}, k);

const undo = async (page) => { await page.locator('#undoBtn').click(); await page.waitForTimeout(250); };
const fineOn = async (page) => { if (!(await page.locator('#fineInput').isChecked())) await page.locator('label.lay:has(#fineInput)').click(); await page.waitForTimeout(150); };

async function newPage(w, h, touch = false) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, ...(touch ? { hasTouch: true, isMobile: false } : {}), acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { fails++; console.log('FAIL PAGEERROR', e.message); });
  page.on('console', (m) => { if (m.type() === 'error') console.log('console.error', m.text()); });
  await page.goto(`${base}/?lang=en`);
  await page.waitForFunction(() => window.curveland && window.curveland.tiling);
  await page.waitForTimeout(500);
  return { ctx, page };
}

const shot = async (page, name) => {
  if (!shots) return;
  await page.locator('#editors').scrollIntoViewIfNeeded();
  await page.locator('#editors').screenshot({ path: `${shots}/${name}.png` });
};

// ---------------------------------------------------------------- 1. the window fits the tile
for (const [w, h] of [[1440, 900], [375, 812]]) {
  for (const form of ['poly', 'tri', 'one']) {
    const { ctx, page } = await newPage(w, h);
    const tag = `${w} ${form}`;
    await setup(page, form);
    await page.waitForTimeout(400);
    await shot(page, `${process.env.TAG || 'after'}-${form}-${w}-shape`);
    let m = await measure(page);
    check(m.every((x) => x.fill > 0.65 && x.fill < 0.85), `${tag}: straight tile fills the window`, m.map((x) => x.fill.toFixed(2)).join(' '));
    check(m.every((x) => x.inside && x.aligned), `${tag}: tile inside the box, canvas and layers aligned`);
    if (m.length > 1) check(Math.abs(m[0].canvasW - m[1].canvasW) < 0.6, `${tag}: both tiles share one scale`, `${m[0].canvasW.toFixed(1)} ${m[1].canvasW.toFixed(1)}`);
    if (shots) {
      await page.evaluate(() => window.curveland.setStep('draw'));
      await page.waitForTimeout(300);
      await shot(page, `${process.env.TAG || 'after'}-${form}-${w}-draw-straight`);
      await page.evaluate(() => window.curveland.setStep('shape'));
    }
    const ok = await drawBulge(page, 0, 0, (path) => mouseStroke(page, path));
    check(ok, `${tag}: a stroke is accepted`);
    await shot(page, `${process.env.TAG || 'after'}-${form}-${w}-shape-drawn`);
    if (shots) {
      await page.evaluate(() => window.curveland.setStep('draw'));
      await page.waitForTimeout(300);
      await shot(page, `${process.env.TAG || 'after'}-${form}-${w}-draw-drawn`);
      await page.evaluate(() => window.curveland.setStep('shape'));
    }
    if (process.env.SHOTS_ONLY) { await ctx.close(); continue; }
    m = await measure(page);
    check(m.every((x) => x.fill > 0.6 && x.fill < 0.85 && x.inside && x.aligned), `${tag}: refit after the accepted stroke`, m.map((x) => x.fill.toFixed(2)).join(' '));
    if (m.length > 1) check(Math.abs(m[0].canvasW - m[1].canvasW) < 0.6, `${tag}: both tiles share one scale after the edit`);
    await ctx.close();
  }
}
if (process.env.SHOTS_ONLY) { await browser.close(); process.exit(0); }

// ---------------------------------------------------------------- 2. actions with undo, per form and width
for (const [w, h] of [[1440, 900], [375, 812]]) {
  for (const form of ['poly', 'tri', 'one']) {
    const { ctx, page } = await newPage(w, h);
    const tag = `${w} ${form}`;
    await setup(page, form);
    const k = 0;
    check(await drawBulge(page, 0, k, (path) => mouseStroke(page, path)), `${tag}: stroke accepted`);
    const afterStroke = await rowsInfo(page);
    await undo(page);
    check((await rowsInfo(page)).straight, `${tag}: undo of the stroke`);
    await drawBulge(page, 0, k, (path) => mouseStroke(page, path));
    await fineOn(page);

    // no refit during a drag: grab the first point, move it, compare the window while the button is still down
    await sidePx(page, 0, 0); // scrolls the editor below the sticky disk
    const hp = await visibleHit(page);
    const bb = { x: hp[0], y: hp[1], width: 0, height: 0 };
    const r0 = (await measure(page))[0].rect;
    await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await page.mouse.down();
    await page.mouse.move(bb.x + bb.width / 2 + 6, bb.y + bb.height / 2 + 6, { steps: 3 });
    await page.mouse.move(bb.x + bb.width / 2 + 10, bb.y + bb.height / 2 + 4, { steps: 3 });
    const rMid = (await measure(page))[0].rect;
    await page.mouse.up();
    await page.waitForTimeout(300);
    check(rMid.every((v, j) => Math.abs(v - r0[j]) < 0.6), `${tag}: no refit during a drag`);
    const afterDrag = await rowsInfo(page);
    await undo(page);
    check((await rowsInfo(page)).rows === afterStroke.rows, `${tag}: undo of the drag`);

    // tap the line to add a point
    const n0 = (await rowsInfo(page)).n;
    // a spot on the line away from existing points: the middle of the longest gap between sampled points
    const cand = await findGap(page);
    await page.mouse.click(cand[0], cand[1]);
    await page.waitForTimeout(300);
    const added = await rowsInfo(page);
    check(added.n > n0, `${tag}: tap on the line adds a point`, `${n0} -> ${added.n} ${await page.locator('#status').textContent()} @${cand.map(Math.round)}`);
    await undo(page);
    check((await rowsInfo(page)).n === n0, `${tag}: undo of the added point`);
    await page.mouse.click(cand[0], cand[1]);
    await page.waitForTimeout(300);
    await page.locator('#zoomReset').dispatchEvent('click'); // back to the fitted window for the next steps
    await page.waitForTimeout(200);

    // remove a point: pick the first one
    const n1 = (await rowsInfo(page)).n;
    const pb = await visibleHit(page);
    await page.mouse.click(pb[0], pb[1]);
    await page.waitForTimeout(200);
    check(await page.locator('#ptRemove').isEnabled(), `${tag}: remove button enabled for a chosen point`);
    await page.locator('#ptRemove').click();
    await page.waitForTimeout(300);
    const removed = await rowsInfo(page);
    check(removed.n < n1, `${tag}: remove a point`, `${n1} -> ${removed.n}`);
    await undo(page);
    check((await rowsInfo(page)).n === n1, `${tag}: undo of the removal`);

    // straighten this side
    const beforeSide = (await rowsInfo(page)).rows;
    const pb2 = await visibleHit(page); // selects the side again
    await page.mouse.click(pb2[0], pb2[1]);
    await page.locator('#sideReset').click();
    await page.waitForTimeout(300);
    const sideSt = await page.evaluate((kk) => window.curveland.freeSet()[kk].free.length, k);
    check(sideSt === 0, `${tag}: straighten this side`);
    await undo(page);
    check((await rowsInfo(page)).rows === beforeSide, `${tag}: undo of straighten side`);

    // straighten everything (from the fitted window: a zoom set by hand is kept)
    await page.locator('#zoomReset').dispatchEvent('click');
    await page.waitForTimeout(150);
    await page.locator('#shapeReset').click();
    await page.waitForTimeout(300);
    check((await rowsInfo(page)).straight, `${tag}: straighten everything`);
    const mm = await measure(page);
    check(mm.every((x) => x.fill > 0.65 && x.fill < 0.85), `${tag}: window refits to the straight tile`, mm.map((x) => x.fill.toFixed(2)).join(' '));
    await undo(page);
    check((await rowsInfo(page)).rows === beforeSide, `${tag}: undo of straighten everything`);

    // zoom out reaches the whole area, reset returns to the fit
    const fit = (await measure(page))[0].canvasW;
    for (let i = 0; i < 4; i++) await page.locator('#zoomOut').dispatchEvent('click');
    await page.waitForTimeout(200);
    const full = (await measure(page))[0];
    check(Math.abs(full.canvasW - full.boxW) < 1.5, `${tag}: zoom out shows the whole area`, `${full.canvasW.toFixed(0)} / ${full.boxW.toFixed(0)}`);
    await page.locator('#zoomReset').dispatchEvent('click');
    await page.waitForTimeout(200);
    check(Math.abs((await measure(page))[0].canvasW - fit) < 1.5, `${tag}: reset returns to the fit`);

    // preset after free edits, then undo
    await page.evaluate(() => { const c = window.curveland; c.loadPreset(c.PRESETS.find((p) => !p.two) || c.PRESETS[0]); });
    await page.waitForTimeout(500);
    const pre = await page.evaluate(() => { const c = window.curveland; return { step: c.state.step, preset: c.state.preset, free: c.freeOn() }; });
    check(pre.step === 'draw' && !pre.free, `${tag}: preset after free edits`, JSON.stringify(pre));
    await undo(page);
    await page.waitForTimeout(400);
    check((await rowsInfo(page)).rows === beforeSide, `${tag}: undo of the preset brings the free sides back`);

    // PNG
    await page.evaluate(() => window.curveland.setStep('draw'));
    await page.waitForTimeout(300);
    await page.locator('#exportSummary').click();
    await page.locator('#exportSize').selectOption({ index: 0 });
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.locator('#exportBtn').click()]);
    const path = await dl.path();
    const fs = await import('fs');
    const buf = fs.readFileSync(path);
    check(buf.length > 5000 && buf.slice(0, 4).toString('hex') === '89504e47', `${tag}: PNG export`, `${dl.suggestedFilename()} ${buf.length} bytes`);
    await ctx.close();
  }
}

// ---------------------------------------------------------------- 3. touch input
for (const [w, h] of [[375, 812], [1024, 768]]) {
  for (const form of ['poly', 'tri', 'one']) {
    const { ctx, page } = await newPage(w, h, true);
    const cdp = await ctx.newCDPSession(page);
    const tag = `touch ${w} ${form}`;
    await setup(page, form);
    const ok = await drawBulge(page, 0, 0, (path) => touchStroke(page, cdp, path));
    check(ok, `${tag}: a touch stroke is accepted`);
    await fineOn(page);
    const n0 = (await rowsInfo(page)).n;
    const cand = await findGap(page, 38);
    await page.touchscreen.tap(cand[0], cand[1]);
    await page.waitForTimeout(300);
    check((await rowsInfo(page)).n > n0, `${tag}: a tap adds a point`);
    // touch drag of the first point
    const pb = await visibleHit(page);
    const cx = pb[0], cy = pb[1];
    const before = (await rowsInfo(page)).rows;
    await touchStroke(page, cdp, [[cx, cy], [cx + 3, cy + 2], [cx + 7, cy + 4], [cx + 9, cy + 4]]);
    check((await rowsInfo(page)).rows !== before, `${tag}: a touch drag moves a point`);
    // pinch to zoom in
    const w0 = (await measure(page))[0].canvasW;
    const c0 = await page.evaluate(() => { const r = document.getElementById('editor').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    const two = (d) => [{ x: c0[0] - d, y: c0[1], id: 1 }, { x: c0[0] + d, y: c0[1], id: 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: two(20) });
    for (const d of [30, 45, 60, 75]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: two(d) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(300);
    check((await measure(page))[0].canvasW > w0 * 1.3, `${tag}: pinch zooms in`, `${w0.toFixed(0)} -> ${(await measure(page))[0].canvasW.toFixed(0)}`);
    // draw step: a touch stroke on the tile painting
    await page.evaluate(() => window.curveland.setStep('draw'));
    await page.waitForTimeout(300);
    const nBefore = await page.evaluate(() => window.curveland.art(0).strokes.length);
    const cb = await page.evaluate(() => { const r = document.getElementById('editorCanvas').getBoundingClientRect(); const b = document.getElementById('editor').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
    await touchStroke(page, cdp, [[cb[0] - 20, cb[1]], [cb[0] - 5, cb[1] + 6], [cb[0] + 10, cb[1] + 4], [cb[0] + 25, cb[1] - 6]]);
    check((await page.evaluate(() => window.curveland.art(0).strokes.length)) === nBefore + 1, `${tag}: a touch stroke paints`);
    await ctx.close();
  }
}

// ---------------------------------------------------------------- 4. undo of art across a frame toggle
{
  const { ctx, page } = await newPage(1024, 800);
  await page.evaluate(() => { const c = window.curveland; c.setPQ(6, 4, 'p'); c.setLayout(true); c.setForm('poly'); c.setStep('draw'); });
  // a picture in the legacy frame, then a free edit (frame toggles), then undo everything back
  const res = await page.evaluate(async () => {
    const c = window.curveland;
    const a = c.art(0);
    const cv = document.createElement('canvas'); cv.width = 40; cv.height = 40;
    a.image = { canvas: cv, name: 'x', cx: 0.2, cy: -0.1, width: 0.5, angle: 0 };
    a.strokes = [{ color: '#fff', width: 0.05, pts: [[0.1, 0.1], [0.3, 0.2]], batch: 'z' }];
    const free0 = !!a.free;
    document.getElementById('clearBtn').click(); // undo step captured in this frame
    const sFree = c.tiling.s;
    c.setStep('shape'); // the frame toggles: the (empty) art is rescaled, nothing to rescale yet
    const sShape = c.tiling.s;
    document.getElementById('undoBtn').click(); // undo the clear in the other frame
    const im = c.art(0).image;
    const st = c.art(0).strokes[0];
    return { free0, sFree, sShape, cx: im.cx, w: im.width, p: st.pts[1][0], wasS: sFree };
  });
  const f = res.sFree / res.sShape;
  check(Math.abs(res.cx - 0.2 * f) < 1e-9 && Math.abs(res.w - 0.5 * f) < 1e-9 && Math.abs(res.p - 0.3 * f) < 1e-9, 'undo of clear after a frame toggle is rescaled', JSON.stringify(res));
  await ctx.close();
}

await browser.close();
console.log(fails ? `FAIL (${fails})` : 'OK');
process.exit(fails ? 1 : 0);

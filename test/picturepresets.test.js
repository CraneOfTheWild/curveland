import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeFreeTiling, freeGeom, validateFree, isFree } from '../src/geometry/freetile.js';
import { PRESETS } from '../src/samples.js';
import { STRINGS } from '../src/i18n.js';
import { ANGELDEVIL_ROWS } from '../src/art/angeldevil.js';
import { GODDESSBEAST_ROWS } from '../src/art/goddessbeast.js';

// Examples that come with free sides and a picture per tile (src/art/).
const PAIRS = [
  { id: 'angeldevil', rows: ANGELDEVIL_ROWS, nl: 'Engel en duivel', en: 'Angel and devil', home: 54, maxKB: 400, vector: true },
  { id: 'goddessbeast', rows: GODDESSBEAST_ROWS, nl: 'Maangodin en schaduwbeest', en: 'Moon goddess and shadow beast', home: 54, maxKB: 600, vector: false },
];
const art = (f) => new URL(`../src/art/${f}`, import.meta.url);
const hex = /^#[0-9a-f]{6}$/i;

for (const pair of PAIRS) {
  const pr = PRESETS.find((x) => x.id === pair.id);

  test(`${pair.id}: a {5,4} two-tile polygon preset with free sides and two pictures`, () => {
    assert.ok(pr, 'preset exists');
    assert.deepEqual([pr.p, pr.q, pr.two, pr.form, pr.free], [5, 4, true, 'poly', true]);
    assert.equal(pr.rows, pair.rows);
    assert.equal(pr.files.length, 2);
    assert.equal(pr.bg.length, 2);
    for (const c of pr.bg) assert.match(c, hex);
    assert.equal(pr.home, pair.home);
    for (const f of pr.files) assert.ok(fs.statSync(art(f)).size > 1000, f);
    assert.equal(PRESETS.filter((x) => x.id === pair.id).length, 1);
  });

  test(`${pair.id}: the rows are valid free sides of {5,4}`, () => {
    const t = makeFreeTiling(5, 4);
    assert.equal(pair.rows.length, 5);
    for (const r of pair.rows) assert.ok(isFree(r) && r.free.length >= 3);
    const g = freeGeom(t, 'poly', pair.rows);
    const v = validateFree(g, { s: t.s });
    assert.ok(v.ok, JSON.stringify(v));
  });

  test(`${pair.id}: names in Dutch and English, and the pictures stay small`, () => {
    assert.equal(STRINGS.nl.preset[pair.id], pair.nl);
    assert.equal(STRINGS.en.preset[pair.id], pair.en);
    let total = 0;
    for (const f of pr.files) total += fs.statSync(art(f)).size;
    assert.ok(total < pair.maxKB * 1024, `pictures ${total} bytes`);
    if (pair.vector) for (const f of pr.files) assert.ok(!/<(image|script)/i.test(fs.readFileSync(art(f), 'utf8')), `${f}: only vector shapes`);
    else for (const f of pr.files) { const b = fs.readFileSync(art(f)); assert.equal(b.subarray(0, 4).toString(), 'RIFF', f); assert.equal(b.subarray(8, 12).toString(), 'WEBP', f); }
  });
}

test('the two pairs are separate examples next to the others', () => {
  assert.deepEqual(Object.keys(STRINGS.nl.preset).sort(), Object.keys(STRINGS.en.preset).sort());
  for (const p of PRESETS) assert.ok(STRINGS.nl.preset[p.id] && STRINGS.en.preset[p.id], p.id);
  for (const id of ['sunflower', 'kaleidoscope', 'ripples', 'stardust', 'fishbird', 'triangle']) assert.ok(PRESETS.some((x) => x.id === id), id);
  const files = PRESETS.flatMap((p) => p.files || []);
  assert.equal(new Set(files).size, files.length, 'no picture file is shared');
});

test('install script copies the pictures with src/', () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'curveland-site-'));
  try {
    fs.writeFileSync(path.join(site, 'hugo.toml'), '');
    execFileSync('sh', [new URL('../tools/install-to-site.sh', import.meta.url).pathname, site], { stdio: 'pipe' });
    for (const f of PRESETS.flatMap((p) => (p.files || []).map((x) => `art/${x}`))) {
      assert.ok(fs.existsSync(path.join(site, 'static/project/curveland/app/src', f)), f);
    }
  } finally {
    fs.rmSync(site, { recursive: true, force: true });
  }
});

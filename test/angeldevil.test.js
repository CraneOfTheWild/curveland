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

const pr = PRESETS.find((x) => x.id === 'angeldevil');
const art = (f) => new URL(`../src/art/${f}`, import.meta.url);

test('angel and devil preset: a {5,4} two-tile polygon preset with free sides and two pictures', () => {
  assert.ok(pr, 'preset exists');
  assert.deepEqual([pr.p, pr.q, pr.two, pr.form, pr.free], [5, 4, true, 'poly', true]);
  assert.equal(pr.rows, ANGELDEVIL_ROWS);
  assert.equal(pr.files.length, 2);
  assert.equal(pr.bg.length, 2);
  assert.equal(pr.home, 54);
  for (const f of pr.files) assert.ok(fs.statSync(art(f)).size > 1000, f);
  assert.equal(PRESETS.filter((x) => x.id === 'angeldevil').length, 1);
  for (const id of ['sunflower', 'kaleidoscope', 'ripples', 'stardust', 'fishbird', 'triangle']) assert.ok(PRESETS.some((x) => x.id === id), id);
});

test('angel and devil preset: the rows are valid free sides of {5,4}', () => {
  const t = makeFreeTiling(5, 4);
  assert.equal(ANGELDEVIL_ROWS.length, 5);
  for (const r of ANGELDEVIL_ROWS) assert.ok(isFree(r) && r.free.length >= 3);
  const g = freeGeom(t, 'poly', ANGELDEVIL_ROWS);
  const v = validateFree(g, { s: t.s });
  assert.ok(v.ok, JSON.stringify(v));
});

test('angel and devil preset: names in Dutch and English, and the pictures stay small', () => {
  assert.equal(STRINGS.nl.preset.angeldevil, 'Engel en duivel');
  assert.equal(STRINGS.en.preset.angeldevil, 'Angel and devil');
  assert.deepEqual(Object.keys(STRINGS.nl.preset).sort(), Object.keys(STRINGS.en.preset).sort());
  for (const p of PRESETS) assert.ok(STRINGS.nl.preset[p.id] && STRINGS.en.preset[p.id], p.id);
  let total = 0;
  for (const f of pr.files) total += fs.statSync(art(f)).size;
  assert.ok(total < 400 * 1024, `pictures ${total} bytes`);
  for (const f of pr.files) assert.ok(!/<(image|script)/i.test(fs.readFileSync(art(f), 'utf8')), `${f}: only vector shapes`);
});

test('install script copies the pictures with src/', () => {
  const site = fs.mkdtempSync(path.join(os.tmpdir(), 'curveland-site-'));
  try {
    fs.writeFileSync(path.join(site, 'hugo.toml'), '');
    execFileSync('sh', [new URL('../tools/install-to-site.sh', import.meta.url).pathname, site], { stdio: 'pipe' });
    for (const f of [...pr.files.map((x) => `art/${x}`), 'art/angeldevil.js']) {
      assert.ok(fs.existsSync(path.join(site, 'static/project/curveland/app/src', f)), f);
    }
  } finally {
    fs.rmSync(site, { recursive: true, force: true });
  }
});

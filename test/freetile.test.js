import test from 'node:test';
import assert from 'node:assert/strict';
import { hdist, rotation } from '../src/geometry/hyperbolic.js';
import { enumerateElements } from '../src/geometry/tiling.js';
import { makeTwoTiling, ownerOf, ownerOne, straightEdges, oneStraight } from '../src/geometry/twotile.js';
import { ownerTri, straightTri } from '../src/geometry/tripair.js';
import {
  makeFreeTiling, freeGeom, validateFree, ownerFree, ownersBrute, straightFree, toFreeRows, isFree, corners, formOf,
} from '../src/geometry/freetile.js';
import { freeExample } from '../src/geometry/freeexample.js';

let seed = 777;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const randPoint = (rmax = 0.9) => {
  const r = rmax * Math.sqrt(rnd());
  const a = rnd() * 2 * Math.PI;
  return [r * Math.cos(a), r * Math.sin(a)];
};

// {p,q} per form; the polygon form needs an even q
const CASES = [
  ['poly', 6, 4], ['poly', 4, 6], ['poly', 3, 8], ['poly', 5, 4],
  ['tri', 6, 4], ['tri', 4, 6], ['tri', 3, 8], ['tri', 5, 4], ['tri', 7, 3],
  ['one', 6, 4], ['one', 4, 6], ['one', 3, 8], ['one', 5, 4], ['one', 7, 3],
];
const SCALES = [1.2, 1, 0.8, 0.5, 0.3, 0.2, 0.1];

function example(form, p, q, side = 0) {
  const t = makeFreeTiling(p, q);
  const ex = freeExample(t, form, side, { scales: SCALES });
  assert.ok(ex, `${form} {${p},${q}} has an overhanging example`);
  return { t, ex, g: ex.geom };
}

for (const [form, p, q] of CASES) {
  test(`free ${form} {${p},${q}}: every point has exactly one owner (brute force)`, () => {
    const { g } = example(form, p, q);
    assert.ok(validateFree(g, { s: g.t.s }).ok);
    const want = form === 'one' ? p : 1;
    for (let i = 0; i < 120; i++) {
      const x = randPoint();
      const brute = ownersBrute(g, x);
      assert.equal(brute.length, want, `owners of ${x}`);
      const o = ownerFree(g, x);
      assert.ok(o.tile >= 0);
      assert.equal(o.tile, brute[0].tile);
    }
  });

  test(`free ${form} {${p},${q}}: ownership is invariant under the group`, () => {
    const { g } = example(form, p, q);
    const els = enumerateElements(g.t, g.f.mode, 1.6, 60);
    for (let i = 0; i < 60; i++) {
      const x = randPoint(0.8);
      const u = els[Math.floor(rnd() * els.length)];
      const y = u.apply(x);
      assert.equal(ownerFree(g, y).tile, ownerFree(g, x).tile);
      assert.equal(ownersBrute(g, y).length, ownersBrute(g, x).length);
    }
  });
}

test('free sides really overhang the old limit', () => {
  // the example side leaves the old kite: some outline point is outside the wedge of its own side
  const { g, t } = example('poly', 6, 4);
  const cs = corners(t, 'poly');
  const L = hdist(cs[0][0], cs[0][1]);
  let far = 0;
  for (const p of g.curves[0]) far = Math.max(far, Math.min(hdist(p, cs[0][0]), hdist(p, cs[0][1])));
  assert.ok(far > 0.5 * L, 'the cap reaches out past half a side length');
});

test('validateFree refuses a side that crosses itself', () => {
  const t = makeFreeTiling(6, 4);
  const [a, b] = corners(t, 'poly')[0];
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const n = [-(b[1] - a[1]), b[0] - a[0]];
  const at = (u, v) => [a[0] + (b[0] - a[0]) * u + n[0] * v, a[1] + (b[1] - a[1]) * u + n[1] * v];
  const rows = straightFree(6);
  rows[0] = { free: [at(0.3, 0.2), at(0.7, 0.2), at(0.7, -0.2), at(0.3, -0.2), at(0.5, 0.4), at(0.5, 0.3)] };
  const r = validateFree(freeGeom(t, 'poly', rows), { s: t.s });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'cross');
  assert.ok(m);
});

test('validateFree refuses a side that runs into another side', () => {
  // side 0 reaching across the tile into side 3
  const t = makeFreeTiling(6, 4);
  const cs = corners(t, 'poly');
  const rows = straightFree(6);
  rows[0] = { free: [cs[3][0], cs[3][1]].map((p) => [p[0] * 0.9, p[1] * 0.9]) };
  const r = validateFree(freeGeom(t, 'poly', rows), { s: t.s });
  assert.equal(r.ok, false);
});

test('validateFree refuses a side that touches an image of itself', () => {
  // a long bump far out: its image under a group element hits the original
  const t = makeFreeTiling(4, 6);
  const cs = corners(t, 'poly');
  const [a, b] = cs[0];
  const dx = b[0] - a[0]; const dy = b[1] - a[1];
  const rows = straightFree(4);
  const at = (u, v) => [a[0] + dx * u - dy * v, a[1] + dy * u + dx * v];
  rows[0] = { free: [at(0.3, 0.1), at(0.1, 2), at(0.9, 2), at(0.7, 0.1)] };
  assert.equal(validateFree(freeGeom(t, 'poly', rows), { s: t.s }).ok, false);
});

test('validateFree refuses a side leaving the texture domain', () => {
  const t = makeFreeTiling(6, 4);
  const cs = corners(t, 'poly');
  const rows = straightFree(6);
  rows[0] = { free: [[0.5 * (cs[0][0][0] + cs[0][1][0]), 0.99]] };
  const r = validateFree(freeGeom(t, 'poly', rows), { s: t.s });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'far');
});

test('validateFree accepts straight sides and interlocking examples in every form', () => {
  for (const [form, p, q] of CASES) {
    const t = makeFreeTiling(p, q);
    const n = form === 'tri' ? 3 : p;
    assert.ok(validateFree(freeGeom(t, form, straightFree(n)), { s: t.s }).ok, `${form} {${p},${q}} straight`);
    example(form, p, q, form === 'tri' ? 1 : 0);
  }
});

test('converted old rows give the same owner as the old code', () => {
  for (const [p, q] of [[6, 4], [4, 6], [5, 4], [3, 8], [7, 3]]) {
    const t = makeTwoTiling(p, q);
    const cases = [];
    if (q % 2 === 0) {
      const e = straightEdges(p);
      e[0] = [0.5, -0.4, 0.6]; e[1] = [-0.7, 0.3, 0.2]; e[2][1] = 0.8;
      cases.push(['poly', e, (x) => ownerOf(t, e, x)]);
    }
    const tr = straightTri();
    tr[0][1] = 0.6; tr[1][0] = -0.5; tr[2][2] = 0.4;
    cases.push(['tri', tr, (x) => ownerTri(t, tr, x)]);
    const on = oneStraight(p);
    on.forEach((row) => { row[0] = 0.5; row[1] = 0.3; row[3] = -0.3; row[4] = -0.5; });
    cases.push(['one', on, (x) => ownerOne(t, on, x)]);
    for (const [form, rows, old] of cases) {
      const g = freeGeom(t, form, toFreeRows(t, form, rows));
      assert.ok(g, `${form} {${p},${q}}`);
      let bad = 0;
      for (let i = 0; i < 300; i++) {
        const x = randPoint(0.85);
        const o = old(x);
        const f = ownerFree(g, x);
        if (form === 'one') {
          // the old code gives the point y of the tile; the art is the same up to a turn by 2A j
          const ok = f.tile === 0 && Array.from({ length: p }, (_, j) => rotation(2 * t.A * j).apply(f.w))
            .some((y) => Math.hypot(y[0] - o.y[0], y[1] - o.y[1]) < 1e-3);
          if (!ok) bad++;
        } else if (f.tile !== o.tile) bad++;
      }
      assert.ok(bad <= 2, `${form} {${p},${q}}: ${bad} of 300 owners differ`);
    }
  }
});

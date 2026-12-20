import test from 'node:test';
import assert from 'node:assert/strict';
import { kindOf, facts, sphereTiling, flatTiling, hyperbolicTiling, SPHERE_TILINGS, FLAT_TILINGS } from '../src/geometry/regular.js';
import { isHyperbolic } from '../src/geometry/tiling.js';
import { hdist, translation } from '../src/geometry/hyperbolic.js';
import { STRINGS } from '../src/i18n.js';

const dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

test('kinds over 3..7 x 3..7 agree with isHyperbolic and with q * angle vs 360', () => {
  for (let p = 3; p <= 7; p++) for (let q = 3; q <= 7; q++) {
    const total = q * (180 * (p - 2)) / p;
    const k = kindOf(p, q);
    assert.equal(k === 'hyperbolic', isHyperbolic(p, q), `{${p},${q}}`);
    assert.equal(k, total < 360 - 1e-9 ? 'elliptic' : total > 360 + 1e-9 ? 'hyperbolic' : 'flat', `{${p},${q}}`);
    assert.equal(facts(p, q).kind, k);
  }
  assert.equal(facts(5, 3).total, 324);
  assert.equal(facts(5, 3).angle, 108);
});

test('exactly five elliptic and three flat cells in 3..7', () => {
  const kinds = { elliptic: [], flat: [], hyperbolic: [] };
  for (let p = 3; p <= 7; p++) for (let q = 3; q <= 7; q++) kinds[kindOf(p, q)].push([p, q].join());
  assert.deepEqual(kinds.elliptic.sort(), SPHERE_TILINGS.map((x) => x.join()).sort());
  assert.deepEqual(kinds.flat.sort(), FLAT_TILINGS.map((x) => x.join()).sort());
});

for (const [p, q] of SPHERE_TILINGS) {
  test(`sphere {${p},${q}}`, () => {
    const f = facts(p, q);
    const t = sphereTiling(p, q);
    const V = t.vertices.length, E = t.edges.length, F = t.faces.length;
    assert.equal(V - E + F, 2);
    assert.equal(F, f.tiles);
    assert.equal(E, f.edges);
    assert.equal(V, f.vertices);
    assert.equal(F, 4 * q / (2 * p + 2 * q - p * q));
    for (const v of t.vertices) assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-12);
    const len = dist(t.vertices[t.edges[0][0]], t.vertices[t.edges[0][1]]);
    for (const [i, j] of t.edges) assert.ok(Math.abs(dist(t.vertices[i], t.vertices[j]) - len) < 1e-9);
    const count = new Array(V).fill(0);
    for (const face of t.faces) { assert.equal(face.length, p); for (const v of face) count[v]++; }
    assert.ok(count.every((c) => c === q));
    // consecutive corners are edges; faces are counter-clockwise seen from outside
    for (const face of t.faces) {
      for (let k = 0; k < p; k++) {
        const a = t.vertices[face[k]], b = t.vertices[face[(k + 1) % p]], c = t.vertices[face[(k + 2) % p]];
        assert.ok(Math.abs(dist(a, b) - len) < 1e-9);
        assert.ok(dot(cross(a, b), c) > 0, 'counter-clockwise');
        // spherical corner angle at b between the arcs to a and c = 360 / q
        const ta = a.map((x, i) => x - dot(a, b) * b[i]);
        const tc = c.map((x, i) => x - dot(c, b) * b[i]);
        const ang = Math.acos(dot(ta, tc) / Math.hypot(...ta) / Math.hypot(...tc)) * 180 / Math.PI;
        assert.ok(Math.abs(ang - 360 / q) < 1e-6, `angle ${ang}`);
      }
    }
  });
}

for (const [p, q] of FLAT_TILINGS) {
  test(`flat {${p},${q}}`, () => {
    const ext = 5;
    const t = flatTiling(p, q, ext);
    const key = (x, y) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
    const area = (c) => Math.abs(c.reduce((s, a, i) => { const b = c[(i + 1) % c.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
    const centers = new Set();
    const count = new Map();
    for (const tile of t.tiles) {
      assert.equal(tile.corners.length, p);
      const ck = key(...tile.center);
      assert.ok(!centers.has(ck), 'duplicate tile');
      centers.add(ck);
      for (let k = 0; k < p; k++) assert.ok(Math.abs(Math.hypot(tile.corners[k][0] - tile.corners[(k + 1) % p][0], tile.corners[k][1] - tile.corners[(k + 1) % p][1]) - 1) < 1e-9);
      for (const c of tile.corners) count.set(key(...c), (count.get(key(...c)) || 0) + 1);
    }
    for (const [x, y] of t.vertices) if (Math.abs(x) < ext - 1.5 && Math.abs(y) < ext - 1.5) assert.equal(count.get(key(x, y)), q, `vertex ${x},${y}`);
    assert.equal(count.get(key(0, 0)), q, 'origin is a vertex with q tiles');
    // area coverage: tiles that lie fully inside a square add up to the square's area (tiles tile it without gaps)
    const tileArea = area(t.tiles[0].corners);
    const inner = ext - 2;
    let sum = 0;
    for (const tile of t.tiles) {
      const [x, y] = tile.center;
      if (Math.abs(x) <= inner && Math.abs(y) <= inner) sum += tileArea;
    }
    // number of tile centres per unit area equals 1 / tileArea (lattice density)
    assert.ok(Math.abs(sum / ((2 * inner) ** 2) - 1) < 0.25, `density ${sum / (2 * inner) ** 2}`);
    // exact check: disjoint interiors, so a grid of sample points is covered exactly once
    const inside = (pt, c) => { let s = 0; for (let i = 0; i < c.length; i++) { const a = c[i], b = c[(i + 1) % c.length]; const cr = (b[0] - a[0]) * (pt[1] - a[1]) - (b[1] - a[1]) * (pt[0] - a[0]); if (Math.abs(cr) < 1e-9) return 0.5; s += cr > 0 ? 1 : -1; } return Math.abs(s) === c.length ? 1 : 0; };
    for (let x = -2.013; x < 2; x += 0.37) for (let y = -2.021; y < 2; y += 0.41) {
      let n = 0;
      for (const tile of t.tiles) n += inside([x, y], tile.corners);
      assert.equal(n, 1, `point ${x},${y} covered ${n} times`);
    }
  });
}

test('NL and EN have the same keys, also inside the new space strings', () => {
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(STRINGS.nl), keys(STRINGS.en));
  for (const k of keys(STRINGS.nl)) {
    const a = STRINGS.nl[k], b = STRINGS.en[k];
    assert.equal(typeof a, typeof b, k);
    if (a && typeof a === 'object' && !Array.isArray(a)) assert.deepEqual(keys(a), keys(b), k);
    if (Array.isArray(a)) assert.equal(a.length, b.length, k);
  }
});

test('no em dashes or forbidden names in the space strings', () => {
  const txt = JSON.stringify(STRINGS, (k, v) => (typeof v === 'function' ? v(5, 3, 'elliptic') : v));
  assert.ok(!/Flatland|Sphereland/.test(txt));
  for (const L of ['nl', 'en']) for (const [k, v] of Object.entries(STRINGS[L])) if (/^sp/.test(k)) assert.ok(!JSON.stringify(typeof v === 'function' ? [v(5, 3, 'elliptic', 12, 120)] : v).includes('\u2014'), k);
});

test('hyperbolic tilings: p corners, equal sides, no duplicates, q tiles at the origin, every point covered once', () => {
  // a point is inside a convex hyperbolic polygon when, for every side, it lies on the same side of the geodesic as the centre
  const side = (a, b, z) => { const t = translation(a).inverse(); const b1 = t.apply(b), z1 = t.apply(z); return Math.sign(b1[0] * z1[1] - b1[1] * z1[0]); };
  const covers = (tile, z) => tile.corners.every((a, i) => side(a, tile.corners[(i + 1) % tile.corners.length], z) === side(a, tile.corners[(i + 1) % tile.corners.length], tile.center));
  for (let p = 3; p <= 7; p++) for (let q = 3; q <= 7; q++) {
    if (kindOf(p, q) !== 'hyperbolic') continue;
    const t = hyperbolicTiling(p, q, 0.01);
    assert.ok(t.tiles.length > q, `{${p},${q}}`);
    const len = hdist(t.tiles[0].corners[0], t.tiles[0].corners[1]);
    for (const tile of t.tiles) {
      assert.equal(tile.corners.length, p);
      for (let i = 0; i < p; i++) assert.ok(Math.abs(hdist(tile.corners[i], tile.corners[(i + 1) % p]) - len) < 1e-6 * (1 + len), `{${p},${q}} side`);
    }
    const keys = new Set(t.tiles.map((x) => `${Math.round(x.center[0] * 1e6)},${Math.round(x.center[1] * 1e6)}`));
    assert.equal(keys.size, t.tiles.length, `{${p},${q}} duplicate centres`);
    assert.equal(t.tiles.filter((x) => x.corners.some((c) => Math.hypot(...c) < 1e-9)).length, q, `{${p},${q}} tiles at the origin`);
    for (let x = -0.4031; x < 0.45; x += 0.1237) for (let y = -0.3977; y < 0.45; y += 0.1573) {
      const n = t.tiles.filter((tile) => covers(tile, [x, y])).length;
      assert.equal(n, 1, `{${p},${q}} point ${x},${y} covered ${n} times`);
    }
  }
  assert.throws(() => hyperbolicTiling(4, 4));
  assert.throws(() => hyperbolicTiling(3, 5));
});

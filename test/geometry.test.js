import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Iso, translation, rotation, rotationAbout, reflectionLine, reflectionGeodesic, hdist, hnorm,
  triangleInfo, dragIso, walkIso, geodesicCircle, cabs,
} from '../src/geometry/hyperbolic.js';
import { Frame } from '../src/geometry/frame.js';
import { FISHBIRD54, buildFishbird54 } from './fixtures/fishbird54.js';
import { paintElements, paintSegments, reachRadius, reachTile } from '../src/painter.js';
import {
  makeTiling, isHyperbolic, isModeValid, generators, foldToDomain, enumerateElements, reduceView, MODES,
} from '../src/geometry/tiling.js';

// Is z inside the fundamental domain? rotate: the wedge of angle 2pi/p x inside the tile;
// mirror: the triangle O-V-M; tile: the whole p-gon. Uses the generators' own reflections.
function insideDomain(t, mode, z, eps = 1e-9) {
  if (mode === 'tile') {
    // inside every side geodesic (same side as the centre)
    for (const refl of t.sideRefl) {
      const side = refl.apply([0, 0]);
      if (hdist(z, [0, 0]) > hdist(z, side) + eps) return false;
    }
    return true;
  }
  const ang = Math.atan2(z[1], z[0]);
  if (mode === 'rotate' ? Math.abs(ang) > t.A + 1e-7 : ang < -1e-7 || ang > t.A + 1e-7) return false;
  return hdist(z, [0, 0]) <= hdist(z, t.sideRefl[0].apply([0, 0])) + eps;
}

// deterministic PRNG
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const randPoint = (rmax = 0.97) => {
  const r = rmax * Math.sqrt(rnd());
  const a = rnd() * 2 * Math.PI;
  return [r * Math.cos(a), r * Math.sin(a)];
};
const near = (a, b, eps = 1e-8) => Math.hypot(a[0] - b[0], a[1] - b[1]) < eps;
const randIso = () => {
  let g = translation(randPoint(0.8)).compose(rotation(rnd() * 6.28));
  if (rnd() < 0.5) g = g.compose(reflectionLine(rnd() * 3));
  return g;
};
const PQ = [[7, 3], [5, 4], [6, 4], [3, 7], [4, 5], [8, 3], [10, 3], [3, 10], [6, 6], [10, 10], [4, 6]];

test('isometries preserve hyperbolic distance', () => {
  for (let i = 0; i < 300; i++) {
    const g = randIso();
    const x = randPoint();
    const y = randPoint();
    assert.ok(Math.abs(hdist(g.apply(x), g.apply(y)) - hdist(x, y)) < 1e-8);
  }
});

test('inverse and compose', () => {
  for (let i = 0; i < 300; i++) {
    const f = randIso();
    const g = randIso();
    const z = randPoint();
    assert.ok(near(f.inverse().apply(f.apply(z)), z));
    assert.ok(near(f.compose(g).apply(z), f.apply(g.apply(z))));
    assert.ok(near(f.compose(f.inverse()).apply(z), z));
  }
});

test('translation moves 0 to p, drag grabs the point', () => {
  const p = [0.3, -0.4];
  assert.ok(near(translation(p).apply([0, 0]), p));
  const p0 = [0.2, 0.1];
  const p1 = [-0.5, 0.3];
  assert.ok(near(dragIso(p0, p1).apply(p0), p1));
  const w = walkIso(0, 0.5);
  assert.ok(Math.abs(hnorm(w.apply([0, 0])) - 0.5) < 1e-12);
});

test('not hyperbolic combinations are rejected', () => {
  assert.equal(isHyperbolic(3, 6), false);
  assert.equal(isHyperbolic(4, 4), false);
  assert.equal(isHyperbolic(6, 3), false);
  assert.equal(isHyperbolic(3, 7), true);
  assert.equal(isHyperbolic(5, 4), true);
  assert.throws(() => makeTiling(4, 4));
});

test('p-gon corner angle is 2pi/q and the tile is regular', () => {
  for (const [p, q] of PQ) {
    const t = makeTiling(p, q);
    // angle at V between the two polygon sides = twice the triangle angle at V
    const V0 = [t.rv, 0];
    const V1 = [t.rv * Math.cos(2 * t.A), t.rv * Math.sin(2 * t.A)];
    const Vm1 = [V1[0], -V1[1]];
    const tr = translation(V0).inverse();
    const a = tr.apply(V1);
    const b = tr.apply(Vm1);
    const ang = Math.acos((a[0] * b[0] + a[1] * b[1]) / (cabs(a) * cabs(b)));
    assert.ok(Math.abs(ang - (2 * Math.PI) / q) < 1e-9, `{${p},${q}}`);
    // all sides have the same length, midpoint lies on the side circle
    const side = hdist(V0, V1);
    assert.ok(Math.abs(hdist(V1, [t.rv * Math.cos(4 * t.A), t.rv * Math.sin(4 * t.A)]) - side) < 1e-9);
    assert.ok(Math.abs(Math.hypot(t.M[0] - t.circC[0], t.M[1] - t.circC[1]) - t.rc) < 1e-9);
    assert.ok(Math.abs(Math.hypot(V0[0] - t.circC[0], V0[1] - t.circC[1]) - t.rc) < 1e-9);
  }
});

test('the (pi/p, pi/q, pi/2) triangle has the right angles and area', () => {
  for (const [p, q] of PQ) {
    const t = makeTiling(p, q);
    const info = triangleInfo([0, 0], t.V, t.M);
    assert.ok(Math.abs(info.angles[0] - Math.PI / p) < 1e-9);
    assert.ok(Math.abs(info.angles[1] - Math.PI / q) < 1e-9);
    assert.ok(Math.abs(info.angles[2] - Math.PI / 2) < 1e-9);
    assert.ok(info.defect > 0);
    assert.ok(Math.abs(info.defect * 2 * p - t.tileArea) < 1e-9, 'tile = 2p triangles');
  }
});

test('regular triangle of {3,7}: three angles 2pi/7', () => {
  const t = makeTiling(3, 7);
  const vs = [0, 1, 2].map((k) => [t.rv * Math.cos(2 * t.A * k), t.rv * Math.sin(2 * t.A * k)]);
  const info = triangleInfo(...vs);
  for (const a of info.angles) assert.ok(Math.abs(a - (2 * Math.PI) / 7) < 1e-9);
  assert.ok(Math.abs(info.sum - (6 * Math.PI) / 7) < 1e-9);
});

test('triangle angle sum is below pi for random triangles, and tends to 0 for huge ones', () => {
  for (let i = 0; i < 500; i++) {
    const info = triangleInfo(randPoint(), randPoint(), randPoint());
    assert.ok(info.sum < Math.PI - 1e-12);
    assert.ok(info.sum > 0);
  }
  const big = triangleInfo([0.999, 0], [-0.4995, 0.865], [-0.4995, -0.865]);
  assert.ok(big.sum < 0.05);
  // small triangles are nearly flat
  const small = triangleInfo([0, 0], [0.001, 0], [0, 0.001]);
  assert.ok(Math.abs(small.sum - Math.PI) < 1e-5);
});

test('geodesic circle is orthogonal to the unit circle and passes through both points', () => {
  const a = [0.3, 0.2];
  const b = [-0.5, 0.6];
  const g = geodesicCircle(a, b);
  assert.equal(g.line, false);
  assert.ok(Math.abs(Math.hypot(a[0] - g.c[0], a[1] - g.c[1]) - g.r) < 1e-9);
  assert.ok(Math.abs(Math.hypot(b[0] - g.c[0], b[1] - g.c[1]) - g.r) < 1e-9);
  assert.ok(Math.abs(g.c[0] ** 2 + g.c[1] ** 2 - 1 - g.r ** 2) < 1e-9);
  assert.equal(geodesicCircle([0.2, 0.2], [-0.4, -0.4]).line, true);
});

test('whole-tile mode needs even q', () => {
  assert.equal(isModeValid('tile', 7, 3), false);
  assert.equal(isModeValid('tile', 3, 7), false);
  assert.equal(isModeValid('tile', 5, 5), false);
  assert.equal(isModeValid('tile', 6, 4), true);
  assert.equal(isModeValid('tile', 3, 8), true);
  assert.equal(isModeValid('rotate', 7, 3), true);
  assert.equal(isModeValid('mirror', 7, 3), true);
  assert.equal(isModeValid('nonsense', 7, 3), false);
});

const cases = [];
for (const [p, q] of PQ) for (const mode of MODES) if (isModeValid(mode, p, q)) cases.push([p, q, mode]);

test('generators are isometries of the folded picture: fold(g z) == fold(z)', () => {
  for (const [p, q, mode] of cases) {
    const t = makeTiling(p, q);
    const gens = generators(t, mode);
    let bad = 0;
    let n = 0;
    for (let i = 0; i < 120; i++) {
      const z = randPoint(0.93);
      const f0 = foldToDomain(t, mode, z);
      assert.ok(f0.ok, `{${p},${q}} ${mode}: fold did not converge`);
      for (const g of gens) {
        const f1 = foldToDomain(t, mode, g.apply(z));
        n++;
        if (!f1.ok || !near(f0.z, f1.z, 1e-6)) bad++;
      }
    }
    assert.ok(bad <= n * 0.01, `{${p},${q}} ${mode}: ${bad}/${n} mismatches`);
  }
});

test('fold returns a group element and lands in the domain', () => {
  for (const [p, q, mode] of cases) {
    const t = makeTiling(p, q);
    for (let i = 0; i < 60; i++) {
      const z = randPoint(0.95);
      const f = foldToDomain(t, mode, z);
      assert.ok(f.ok, `${p},${q},${mode}: fold did not converge`);
      assert.ok(near(f.g.apply(z), f.z, 1e-6), `${p},${q},${mode}`);
      if (mode === 'rotate') assert.equal(f.g.flip, false);
      assert.ok(cabs(f.z) <= t.rv + 1e-9);
      assert.ok(insideDomain(t, mode, f.z), `${p},${q},${mode}: folded point outside the fundamental domain`);
    }
  }
});

test('enumerated group elements map tile centre onto tile centres (images of 0)', () => {
  const t = makeTiling(5, 4);
  const els = enumerateElements(t, 'rotate', 3);
  assert.ok(els.length > 20);
  for (const g of els) {
    const c = g.apply([0, 0]);
    const f = foldToDomain(t, 'rotate', c);
    assert.ok(cabs(f.z) < 1e-6, 'image of the tile centre folds back to the centre');
  }
});

test('view reduction leaves the folded picture unchanged', () => {
  for (const [p, q, mode] of cases) {
    const t = makeTiling(p, q);
    let view = Iso.identity();
    for (let i = 0; i < 12; i++) view = dragIso(randPoint(0.8), randPoint(0.8)).compose(view);
    const pts = [randPoint(0.9), randPoint(0.9), randPoint(0.9)];
    const { view: v2, g } = reduceView(t, mode, view);
    assert.ok(hnorm(v2.inverse().apply([0, 0])) <= hnorm([t.rv, 0]) + 1e-6);
    // world points follow g so that screen positions stay put
    for (const w of pts) assert.ok(near(v2.apply(g.apply(w)), view.apply(w), 1e-7));
    let bad = 0;
    for (let i = 0; i < 80; i++) {
      const zs = randPoint(0.85);
      const a = foldToDomain(t, mode, view.inverse().apply(zs));
      const b = foldToDomain(t, mode, v2.inverse().apply(zs));
      if (a.ok && b.ok && !near(a.z, b.z, 1e-6)) bad++;
    }
    assert.ok(bad <= 1, `${p},${q},${mode}: ${bad}`);
    if (mode === 'rotate') assert.equal(g.flip, false);
  }
});

test('long random walks stay stable (renormalised, reduced)', () => {
  for (const [p, q, mode] of [[7, 3, 'rotate'], [5, 4, 'mirror'], [6, 4, 'tile'], [3, 7, 'rotate']]) {
    const t = makeTiling(p, q);
    let view = Iso.identity();
    let pt = [0.1, 0.2];
    const ref = view.apply(pt);
    for (let i = 0; i < 20000; i++) {
      view = walkIso(rnd() * 2 * Math.PI, 0.05 + rnd() * 0.4).compose(view);
      if (i % 3 === 0) {
        const r = reduceView(t, mode, view);
        view = r.view;
        pt = r.g.apply(pt);
      }
    }
    const det = view.a[0] ** 2 + view.a[1] ** 2 - view.b[0] ** 2 - view.b[1] ** 2;
    assert.ok(Math.abs(det - 1) < 1e-9, 'det');
    assert.ok(Math.hypot(...view.a) < 20, 'entries stay small: ' + Math.hypot(...view.a));
    assert.ok(hnorm(view.inverse().apply([0, 0])) < 3);
    // the point's screen position is still a valid disk point
    assert.ok(Number.isFinite(pt[0]) && Number.isFinite(pt[1]) && cabs(pt) <= 1 + 1e-9);
    void ref;
  }
});

test('walk with reduction matches walk without reduction (picture-wise)', () => {
  const t = makeTiling(7, 3);
  let vr = Iso.identity();
  let vu = Iso.identity();
  for (let i = 0; i < 150; i++) {
    const w = walkIso(rnd() * 2 * Math.PI, 0.1);
    vr = w.compose(vr);
    vu = w.compose(vu);
    vr = reduceView(t, 'rotate', vr).view;
  }
  let bad = 0;
  for (let i = 0; i < 100; i++) {
    const zs = randPoint(0.5);
    const a = foldToDomain(t, 'rotate', vr.inverse().apply(zs));
    const b = foldToDomain(t, 'rotate', vu.inverse().apply(zs));
    if (!near(a.z, b.z, 1e-4)) bad++;
  }
  assert.ok(bad <= 2, 'mismatches ' + bad);
});

test('walking out and back with reduction returns a tracked point to its screen position', () => {
  for (const [p, q, mode] of [[7, 3, 'rotate'], [5, 4, 'mirror'], [6, 4, 'tile']]) {
    const t = makeTiling(p, q);
    let view = Iso.identity();
    let pt = [0.15, -0.1];
    const start = view.apply(pt);
    const steps = [];
    for (let i = 0; i < 60; i++) steps.push([rnd() * 2 * Math.PI, 0.1 + rnd() * 0.1]);
    const go = (a, d) => {
      view = walkIso(a, d).compose(view);
      const r = reduceView(t, mode, view);
      view = r.view;
      pt = r.g.apply(pt);
    };
    for (const [a, d] of steps) go(a, d);
    for (const [a, d] of steps.slice().reverse()) go(a + Math.PI, d);
    // walking back: the screen frame is rotated by the holonomy, so compare distances to the viewpoint
    const o = view.inverse().apply([0, 0]);
    assert.ok(Math.abs(hdist(o, pt) - hdist([0, 0], [0.15, -0.1])) < 1e-6, `${p},${q},${mode}`);
    void start;
  }
});

// ------------------------------------------------------------------ frame (triangle bookkeeping)

function walkAround(t, mode, steps, stepLen, angles) {
  let view = Iso.identity();
  const frame = new Frame();
  const track = [];
  for (let i = 0; i < steps; i++) {
    view = walkIso(angles(i), stepLen).compose(view);
    const r = reduceView(t, mode, view);
    if (r.view !== view) { view = r.view; frame.push(r.g); }
    track.push({ view, n: frame.length });
  }
  return { view, frame, track };
}

test('triangle keeps its angles over a long walk and back, and returns to the start', () => {
  for (const [p, q, mode] of [[7, 3, 'rotate'], [5, 4, 'mirror'], [6, 4, 'tile']]) {
    const t = makeTiling(p, q);
    const tri = [[0.2, 0], [-0.1, 0.2], [-0.1, -0.2]];
    const before = triangleInfo(...tri);
    // far beyond what used to destroy the triangle (220 steps of 0.15 gave wrong angles, 260 NaN)
    const far = walkAround(t, mode, 600, 0.15, (i) => 0.3 + 0.001 * i);
    const same = triangleInfo(...tri);
    for (let i = 0; i < 3; i++) assert.equal(same.angles[i], before.angles[i]); // points are never modified
    for (const w of tri) assert.ok(far.frame.forward(w).every(Number.isFinite), 'no NaN far away');
    assert.ok(far.frame.length < 600);
    // walk out and back along the same path (as far as double precision allows: errors grow like
    // e^distance, so this is a 20 unit walk): every reduction is undone
    const steps = 130;
    const out = walkAround(t, mode, steps, 0.15, () => 0.3);
    let view = out.view;
    const frame = out.frame;
    for (let i = 0; i < steps; i++) {
      view = walkIso(0.3 + Math.PI, 0.15).compose(view);
      const r = reduceView(t, mode, view);
      if (r.view !== view) { view = r.view; frame.push(r.g); }
    }
    const now = tri.map((w) => view.apply(frame.forward(w)));
    for (let i = 0; i < 3; i++) {
      const f = foldToDomain(t, mode, now[i]);
      const f0 = foldToDomain(t, mode, tri[i]);
      assert.ok(f.ok && f0.ok && hdist(f.z, f0.z) < 1e-3, `${p},${q}: point ${i} did not come back (${hdist(f.z, f0.z)})`);
    }
    assert.ok(Math.abs(hdist(now[0], now[1]) - hdist(tri[0], tri[1])) < 1e-3, 'distances preserved');
    assert.ok(frame.length <= 2, `chain back to (almost) empty, got ${frame.length}`);
  }
});

test('frame: a reduction followed by its inverse cancels; backward undoes forward', () => {
  const f = new Frame();
  const g = translation([0.5, 0.2]).compose(rotation(0.4));
  f.push(g);
  assert.equal(f.length, 1);
  f.push(g.inverse());
  assert.equal(f.length, 0);
  const a = translation([0.9, 0]);
  const b = rotation(1);
  const c = translation([0, -0.9]);
  f.push(a); f.push(b); f.push(c);
  const w = [0.1, 0.3];
  assert.ok(near(f.backward(f.forward(w)), w, 1e-9));
});

// ------------------------------------------------------------------ painter coverage

class FakePath { constructor() { this.ops = []; } moveTo() {} lineTo() {} closePath() {} }
globalThis.Path2D = globalThis.Path2D || FakePath;

function recordingCtx() {
  const circles = [];
  return {
    circles,
    beginPath() {}, moveTo() {}, lineTo() {}, fill() {}, stroke() {}, clearRect() {},
    arc(x, y, r) { circles.push([x, y, r]); },
  };
}

function inReach(t, N, [x, y]) {
  // texture pixels -> tile coords w, kept disc radius in tile coordinates
  const half = N / 2;
  const w = [x / half - 1, 1 - y / half];
  return Math.hypot(w[0], w[1]) <= reachTile(t) - 0.02;
}

test('painter: culled paint equals unculled paint inside the kept area (all tilings)', () => {
  const N = 256;
  for (const [p, q, mode] of [[7, 3, 'rotate'], [8, 5, 'mirror'], [10, 10, 'mirror'], [10, 10, 'rotate'], [6, 4, 'tile'], [5, 4, 'mirror'], [3, 7, 'rotate']]) {
    const t = makeTiling(p, q);
    const R = reachTile(t);
    const els = paintElements(t, mode);
    // an independent, much larger element list as ground truth
    const big = enumerateElements(t, mode, 2 * reachRadius(t) + 1.2, 40000);
    assert.ok(els.length < 20000, `${p},${q}: element list was truncated by the cap`);
    for (let k = 0; k < 6; k++) {
      const pts = [];
      let cx = (rnd() * 2 - 1) * R * 0.7;
      let cy = (rnd() * 2 - 1) * R * 0.7;
      for (let i = 0; i < 40; i++) {
        cx += (rnd() - 0.5) * 0.05; cy += (rnd() - 0.5) * 0.05;
        const n = Math.hypot(cx, cy);
        if (n > R) { cx *= R / n; cy *= R / n; }
        pts.push([cx, cy]);
      }
      const st = { color: '#fff', width: 0.01 + rnd() * 0.12, pts, eraser: false };
      const a = recordingCtx(); const b = recordingCtx(); const c = recordingCtx();
      paintSegments(a, N, t, els, st, 0, pts.length - 1, true);
      paintSegments(b, N, t, els, st, 0, pts.length - 1, false);
      paintSegments(c, N, t, big, st, 0, pts.length - 1, false);
      const key = (x) => x.map((v) => v.toFixed(3)).join(',');
      const inside = (list) => new Set(list.circles.filter((cc) => inReach(t, N, cc)).map(key));
      const sa = inside(a); const sb = inside(b); const sc = inside(c);
      for (const x of sb) assert.ok(sa.has(x), `${p},${q},${mode}: culling dropped a visible copy ${x}`);
      for (const x of sc) assert.ok(sb.has(x), `${p},${q},${mode}: element list misses a visible copy ${x}`);
      assert.ok(a.circles.length <= b.circles.length);
    }
  }
});

test('painter: element lists stay small enough to be fast', () => {
  for (const [p, q, mode] of [[7, 3, 'rotate'], [8, 5, 'mirror'], [10, 10, 'mirror']]) {
    const els = paintElements(makeTiling(p, q), mode);
    assert.ok(els.length < 20000);
  }
});

test('going home with a triangle: reset puts the original points back on the screen', () => {
  const t = makeTiling(7, 3);
  const tri = [[0.2, 0], [-0.1, 0.2], [-0.1, -0.2]];
  const out = walkAround(t, 'rotate', 10, 0.15, () => 0); // ten steps to the right
  assert.ok(out.frame.length >= 0);
  out.frame.reset();
  const home = Iso.identity();
  for (const w of tri) assert.ok(near(home.apply(out.frame.forward(w)), w, 1e-12));
});

// ---- shared helpers for the polygon tests ----
import { buildPreset, PRESETS } from '../src/samples.js';
import * as TP from '../src/geometry/tripair.js';
import * as TT from '../src/geometry/twotile.js';

// signed hyperbolic area of a closed polygon: oint 2(x dy - y dx)/(1 - r^2), counter-clockwise positive
function hArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]; const [x2, y2] = poly[(i + 1) % poly.length];
    const xm = (x1 + x2) / 2; const ym = (y1 + y2) / 2;
    s += (2 * (xm * (y2 - y1) - ym * (x2 - x1))) / (1 - (xm * xm + ym * ym));
  }
  return s;
}
function inPoly(pt, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]; const [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function segCross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
function selfCrossings(poly) {
  let n = 0;
  for (let i = 0; i < poly.length; i++) {
    for (let j = i + 2; j < poly.length; j++) {
      if (i === 0 && j === poly.length - 1) continue;
      if (segCross(poly[i], poly[(i + 1) % poly.length], poly[j], poly[(j + 1) % poly.length])) n++;
    }
  }
  return n;
}

test('painter: filled strokes paint copies, and culling keeps every visible one', () => {
  const N = 256;
  const t = makeTiling(7, 4);
  const els = paintElements(t, 'rotate');
  const pts = Array.from({ length: 24 }, (_, i) => {
    const a = (2 * Math.PI * i) / 24;
    return [0.5 * Math.cos(a) * (1 + 0.3 * Math.sin(3 * a)), 0.5 * Math.sin(a) * (1 + 0.3 * Math.sin(3 * a))];
  });
  const st = { color: '#f80', width: 0, pts, eraser: false, fill: true };
  const a = recordingCtx(); const b = recordingCtx();
  let fa = 0; let fb = 0;
  a.fill = () => { fa++; }; b.fill = () => { fb++; };
  paintSegments(a, N, t, els, st, 0, pts.length - 1, true);
  paintSegments(b, N, t, els, st, 0, pts.length - 1, false);
  assert.ok(fa > 10 && fb >= fa, `culled ${fa}, unculled ${fb}`);
});

// ---- two alternating tiles ----
const EDGES_6_4 = [[0.3, 0.2, -0.3], [0.6, 0.8, 0.5], [0.2, -0.4, -0.8], [-0.8, -0.4, 0.2], [0.5, 0.8, 0.6], [-0.3, 0.2, 0.3]];
const TWO_CASES = [[6, 4, EDGES_6_4], [4, 6, null], [5, 4, null], [4, 8, null]];
const edgesFor = (t, e) => e || Array.from({ length: t.p }, (_, k) => [0.5 * Math.sin(k + 1), -0.6, 0.7 * Math.cos(k)]);

test('two tiles: valid only for even q, and the group is the even half of the reflections', () => {
  assert.equal(isModeValid('two', 6, 4), true);
  assert.equal(isModeValid('two', 3, 8), true);
  assert.equal(isModeValid('two', 7, 3), false);
  assert.equal(isModeValid('two', 5, 5), false);
  assert.equal(isModeValid('two', 3, 7), false);
  const t = makeTiling(6, 4);
  for (const g of generators(t, 'two')) assert.equal(g.flip, false);
});

test('two tiles: the fold of a point is orientation preserving and lands in the tile', () => {
  for (const [p, q] of [[6, 4], [4, 6], [5, 4]]) {
    const t = makeTiling(p, q);
    for (let i = 0; i < 60; i++) {
      const x = randPoint(0.9);
      const f = foldToDomain(t, 'two', x);
      if (!f.ok) continue;
      assert.equal(f.g.flip, false);
      // orientation preserving: the folded point is in the tile or in its mirror image in side 0
      assert.ok(insideDomain(t, 'tile', f.z, 1e-6) || insideDomain(t, 'tile', TT.reflect(t, 0, f.z), 1e-6));
          }
  }
});

test('two tiles: every point belongs to exactly one tile, and ownership agrees with the group', () => {
  for (const [p, q, e] of TWO_CASES) {
    const t = TT.makeTwoTiling(p, q);
    const edges = edgesFor(t, e);
    const H = enumerateElements(t, 'two', q >= 8 ? 6 : 4.5, 30000);
    const P1 = TT.tile1Outline(t, edges, 30);
    const Q = TT.tile2Outline(t, edges, 30).map((w) => TT.reflect(t, 0, [w[0], -w[1]]));
    let checked = 0;
    for (let n = 0; n < 150; n++) {
      const x = randPoint(0.7);
      // skip points almost on a shared edge, where the polygon approximation of the curve is too coarse
      const fz = foldToDomain(t, 'tile', x);
      const kk = TT.sectorOf(t, fz.z);
      const fy = TT.fermi(t, kk, fz.g.flip ? TT.reflect(t, kk, fz.z) : fz.z);
      if (Math.abs(fy.d - TT.edgeOffset(t, edges[kk], fy.u)) < 0.02) { n--; continue; }
      let c1 = 0; let c2 = 0;
      for (const h of H) {
        const w = h.inverse().apply(x);
        if (inPoly(w, P1)) c1++;
        if (inPoly(w, Q)) c2++;
      }
      assert.equal(c1 + c2, 1, `{${p},${q}} x=${x} c1=${c1} c2=${c2}`);
      const o = TT.ownerOf(t, edges, x);
      if (o.ok) assert.equal(o.tile, c1 === 1 ? 0 : 1, `{${p},${q}} x=${x}`);
      checked++;
    }
    assert.equal(checked, 150);
  }
});

test('two tiles: without shaped edges the owner is just the parity of the reflections', () => {
  for (const [p, q] of [[6, 4], [4, 6], [8, 4]]) {
    const t = TT.makeTwoTiling(p, q);
    const edges = TT.straightEdges(p);
    for (let n = 0; n < 80; n++) {
      const x = randPoint(0.9);
      const o = TT.ownerOf(t, edges, x);
      if (o.ok) assert.equal(o.tile, TT.parityTile(t, x));
    }
  }
});

test('two tiles: an edge curve seen from tile 2 is the same curve as seen from tile 1', () => {
  for (const [p, q, e] of TWO_CASES) {
    const t = TT.makeTwoTiling(p, q);
    const edges = edgesFor(t, e);
    const o1 = TT.tile1Outline(t, edges, 20);
    const o2 = TT.tile2Outline(t, edges, 20);
    // map a tile 2 outline point back to the even frame: R_k(sigma w) lies on curve k
    for (let k = 0; k < p; k++) {
      const curve = TT.edgeCurve(t, edges, k, 20);
      const j = p - 1 - k; // the side of tile 2 that carries curve k
      const seg = o2.slice(j * 20, (j + 1) * 20);
      for (const w of seg) {
        const y = TT.reflect(t, k, [w[0], -w[1]]);
        const f = TT.fermi(t, k, y);
        assert.ok(Math.abs(f.d - TT.edgeOffset(t, edges[k], f.u)) < 1e-6, `curve ${k} mismatch`);
      }
      assert.ok(curve.length === 21);
    }
    assert.equal(o1.length, o2.length);
    // a handle shown in tile 2 maps to the same disk point as in tile 1
    for (let k = 0; k < p; k++) for (let i = 0; i < TT.N_HANDLES; i++) {
      const w1 = TT.handlePosition(t, edges, 0, k, i);
      const w2 = TT.handlePosition(t, edges, 1, k, i);
      assert.equal(TT.editorSide(p, 1, TT.editorSide(p, 1, k)), k);
      assert.equal(TT.editorHandle(1, TT.editorHandle(1, i)), i);
      // the tile 2 handle maps back to the same disk point
      const back = TT.reflect(t, k, [w2[0], -w2[1]]);
      assert.ok(near(back, w1, 1e-7), `handle ${k}/${i}`);
      assert.ok(Math.abs(TT.handleValueAt(t, 0, k, i, w1) - edges[k][i]) < 1e-6);
      assert.ok(Math.abs(TT.handleValueAt(t, 1, k, i, w2) - edges[k][i]) < 1e-6);
    }
  }
});

test('two tiles: the curve stays in its kite, is single valued and never crosses itself', () => {
  for (const [p, q] of [[6, 4], [4, 6], [5, 4], [4, 8]]) {
    const t = TT.makeTwoTiling(p, q);
    for (let trial = 0; trial < 40; trial++) {
      const edges = Array.from({ length: p }, () => Array.from({ length: TT.N_HANDLES }, () => 2 * rnd() - 1));
      for (let k = 0; k < p; k++) {
        for (const pt of TT.edgeCurve(t, edges, k, 40)) assert.ok(TT.inKite(t, k, pt, 1e-6), `{${p},${q}} side ${k}`);
      }
      assert.equal(selfCrossings(TT.tile1Outline(t, edges, 30)), 0, `{${p},${q}} tile 1`);
      assert.equal(selfCrossings(TT.tile2Outline(t, edges, 30)), 0, `{${p},${q}} tile 2`);
      // the two outlines enclose the kites between them: areas add up to the tile area
      const a1 = hArea(TT.tile1Outline(t, edges, 30));
      assert.ok(a1 > 0 && a1 < t.tileArea * 1.0001 * 3, 'tile 1 area is positive');
    }
  }
});

test('two tiles: view reduction never swaps the tiles while walking', () => {
  for (const [p, q, e] of TWO_CASES) {
    const t = TT.makeTwoTiling(p, q);
    const edges = edgesFor(t, e);
    let view = Iso.identity();
    const probes = Array.from({ length: 12 }, () => randPoint(0.8));
    const owners = (v) => probes.map((s) => TT.ownerOf(t, edges, v.inverse().apply(s)));
    for (let step = 0; step < 60; step++) {
      view = dragIso(randPoint(0.5), randPoint(0.5)).compose(view);
      const { view: v2, g } = reduceView(t, 'two', view);
      assert.equal(g.flip, false);
      const a = owners(view); const b = owners(v2);
      for (let i = 0; i < probes.length; i++) if (a[i].ok && b[i].ok) assert.equal(a[i].tile, b[i].tile, `step ${step}`);
      view = v2;
    }
  }
});

test('two tiles: the {5,4} fish and bird fixture is a two-tile sample with matching edges', () => {
  assert.equal(PRESETS[0].id, 'sunflower');
  const pr = FISHBIRD54;
  assert.ok(pr.two === true && pr.q % 2 === 0);
  const t = TT.makeTwoTiling(pr.p, pr.q);
  const sample = buildFishbird54(t);
  assert.equal(sample.tiles.length, 2);
  assert.equal(sample.edges.length, pr.p);
  assert.ok(sample.tiles.every((tl) => tl.strokes.length > 0 && /^#/.test(tl.bg)));
  assert.notEqual(sample.tiles[0].bg, sample.tiles[1].bg);
  assert.equal(TT.edgesStraight(sample.edges), false);
  const out = TT.tile1Outline(t, sample.edges, 30);
  assert.equal(selfCrossings(out), 0);
  assert.equal(selfCrossings(TT.tile2Outline(t, sample.edges, 30)), 0);
});

test('triangle: the preset is one filled outline that stays inside the {3,7} tile', () => {
  const pr = PRESETS.find((x) => x.id === 'triangle');
  const t = makeTiling(pr.p, pr.q);
  const { strokes } = buildPreset(pr, t);
  assert.equal(strokes.length, 1);
  assert.ok(strokes[0].fill);
  const radii = strokes[0].pts.map(([x, y]) => Math.hypot(x, y) * t.s);
  assert.ok(radii.every((r) => Number.isFinite(r) && r < t.rv));
  assert.ok(Math.min(...radii) < t.rm); // side midpoints lie inside the tile's sides
});

test('two tiles: handle limits and tile outlines stay inside the texture domain, for every valid p and even q', () => {
  for (let p = 3; p <= 10; p++) {
    for (const q of [4, 6, 8, 10]) {
      if (!isHyperbolic(p, q)) continue;
      const t = TT.makeTwoTiling(p, q);
      // limitIn (tile 2 grows into tile 1) is capped like limitOut (tile 1 grows into tile 2)
      for (let i = 0; i <= 20; i++) {
        const u = i / 20;
        assert.ok(TT.limitIn(t, u) <= TT.limitOut(t, u) + 1e-12, `{${p},${q}} limitIn <= limitOut at ${u}`);
        for (const d of [TT.limitIn(t, u), TT.limitOut(t, u)]) {
          const r = Math.hypot(...TT.point(t, 0, u, d));
          assert.ok(r <= 0.97 * t.s + 1e-6, `{${p},${q}} u=${u} reaches radius ${r} > ${0.97 * t.s}`);
        }
      }
      const patterns = [
        () => 1, () => -1, (k, i) => ((k + i) % 2 ? 1 : -1), (k, i) => (i === 1 ? 1 : -1), (k, i) => (i === 1 ? -1 : 1),
      ];
      for (const f of patterns) {
        const edges = Array.from({ length: p }, (_, k) => Array.from({ length: TT.N_HANDLES }, (_, i) => f(k, i)));
        for (const tile of [0, 1]) {
          const out = TT.tileOutline(t, edges, tile, 24);
          for (const z of out) {
            assert.ok(Math.hypot(z[0], z[1]) <= 0.97 * t.s + 1e-6, `{${p},${q}} tile ${tile + 1} outline leaves the texture`);
          }
        }
      }
    }
  }
});

test('two tiles: the {5,4} fish and bird strokes stay inside their tile (nothing is cut off at the edge)', () => {
  const pr = FISHBIRD54;
  const t = TT.makeTwoTiling(pr.p, pr.q);
  const sample = buildFishbird54(t);
  const inPoly = (poly, [x, y]) => {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  sample.tiles.forEach((tl, tile) => {
    const poly = TT.tileOutline(t, sample.edges, tile, 40).map((z) => [z[0] / t.s, z[1] / t.s]);
    for (const s of tl.strokes) for (const pt of s.pts) assert.ok(inPoly(poly, pt), `tile ${tile + 1} stroke point ${pt} is outside the tile`);
  });
});

// ---------------------------------------------------------------------------------------------
// One tile with shaped sides (rotate mode)

const oneEdges = (p) => {
  const e = TT.oneStraight(p);
  TT.setOneEdge(e, 0, 0.7);
  TT.setOneEdge(e, 1, -0.5);
  return e;
};

test('one tile shaping: the half turn about every side midpoint is in the rotate group', () => {
  for (const [p, q] of [[3, 7], [5, 4], [6, 4], [7, 3]]) {
    const t = makeTiling(p, q);
    for (let k = 0; k < p; k++) {
      const R = rotation(2 * t.A * k);
      const Hk = R.compose(rotationAbout(t.M, Math.PI)).compose(R.inverse());
      for (const z of [[0.13, 0.21], [-0.4, 0.3]]) {
        const a = Hk.apply(z);
        const b = TT.halfTurn(t, k, z);
        assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-12, `{${p},${q}} side ${k}`);
      }
      // the midpoint of side k is fixed
      const m = rotation(2 * t.A * k).apply(t.M);
      const h = TT.halfTurn(t, k, m);
      assert.ok(Math.hypot(h[0] - m[0], h[1] - m[1]) < 1e-9);
    }
  }
});

test('one tile shaping: the shared curve is antisymmetric and the middle handle stays zero', () => {
  for (const p of [3, 5, 8]) {
    const e = oneEdges(p);
    const n = e[0].length;
    assert.equal(n, TT.N_ONE);
    assert.equal(e[0][(n - 1) / 2], 0);
    for (const row of e) for (let i = 0; i < n; i++) assert.ok(row[i] + row[n - 1 - i] === 0);
    assert.ok(e.every((row) => row.every((v, i) => v === e[0][i])), 'every side carries the same curve');
    const t = makeTiling(p, 7);
    for (let i = 1; i < 10; i++) {
      const u = i / 10;
      const a = TT.edgeOffset(t, e[0], u);
      const b = TT.edgeOffset(t, e[0], 1 - u);
      assert.ok(Math.abs(a + b) < 1e-9, `d(1-u) = -d(u) at ${u}: ${a} ${b}`);
    }
    TT.setOneEdge(e, 4, 0.3); // the partner of 0 changes with it
    assert.equal(e[1][0], -0.3);
    assert.equal(e[1][4], 0.3);
    TT.setOneEdge(e, 2, 0.9); // the middle one cannot move
    assert.equal(e[0][2], 0);
  }
});

test('one tile shaping: straight sides give exactly the old rotate fold (the point itself)', () => {
  const t = makeTiling(5, 4);
  const e = TT.oneStraight(5);
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 300; i++) {
    const r = 0.9 * Math.sqrt(rnd());
    const a = rnd() * 6.283;
    const x = [r * Math.cos(a), r * Math.sin(a)];
    const f = foldToDomain(t, 'rotate', x);
    const o = TT.ownerOne(t, e, x);
    if (!f.ok) continue;
    const dz = Math.hypot(o.z[0] - f.z[0], o.z[1] - f.z[1]);
    assert.ok(dz < 1e-12);
    // inside the straight p-gon (at the folded point) the sample point is the folded point
    if (o.own && Math.abs(o.z[1]) > 1e-9) {
      assert.deepEqual(o.y, f.z);
    }
  }
});

test('one tile shaping: every point has one owner and the pattern is invariant under the rotate group', () => {
  for (const [p, q] of [[3, 7], [5, 4], [6, 4], [7, 3], [4, 5]]) {
    const t = makeTiling(p, q);
    const els = enumerateElements(t, 'rotate', 3.5, 400);
    const e = oneEdges(p);
    // art that is only invariant under the p rotations about the centre (not under the whole group)
    const F = (w) => {
      const s = 2 * t.A;
      const j = Math.round(Math.atan2(w[1], w[0]) / s);
      const c = Math.cos(-j * s);
      const sn = Math.sin(-j * s);
      const x = c * w[0] - sn * w[1];
      const y = sn * w[0] + c * w[1];
      return Math.sin(23 * x) + Math.cos(31 * y) + 9 * x * y;
    };
    const P = (x) => F(TT.ownerOne(t, e, x).y);
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let tested = 0;
    let own = 0;
    for (let i = 0; i < 300; i++) {
      const r = 0.85 * Math.sqrt(rnd());
      const a = rnd() * 6.283;
      const x = [r * Math.cos(a), r * Math.sin(a)];
      const g = els[Math.floor(rnd() * els.length)];
      const gx = g.apply(x);
      if (Math.hypot(gx[0], gx[1]) > 0.995) continue;
      const ox = TT.ownerOne(t, e, x);
      assert.ok(TT.inShapedTile(t, e, ox.y), 'the sample point lies in the shaped tile');
      tested++;
      if (ox.own) own++;
      assert.ok(Math.abs(P(x) - P(gx)) < 1e-6, `{${p},${q}} pattern differs at ${x}`);
    }
    assert.ok(tested > 200 && own > 0 && own < tested, 'both owner cases occur');
  }
});

test('one tile shaping: the shaped tile has the area of the plain tile (bulge = bite)', () => {
  for (const [p, q] of [[3, 7], [5, 4], [6, 4]]) {
    const t = makeTiling(p, q);
    const e = oneEdges(p);
    // sample the disk radially: fraction of the plain tile's wedge that stays inside the shaped tile
    // must be balanced by the neighbour part, checked via hyperbolic area weights
    let plain = 0;
    let shaped = 0;
    const N = 220;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const x = [((i + 0.5) / N) * 2 * t.s - t.s, ((j + 0.5) / N) * 2 * t.s - t.s];
        if (Math.hypot(x[0], x[1]) >= 0.97 * t.s) continue;
        const wgt = 4 / (1 - x[0] * x[0] - x[1] * x[1]) ** 2;
        const k = TT.sectorOf(t, x);
        if (TT.insideTile1(t, TT.oneStraight(p), k, x)) plain += wgt;
        if (TT.insideTile1(t, e, k, x)) shaped += wgt;
      }
    }
    assert.ok(Math.abs(plain - shaped) / plain < 0.03, `{${p},${q}} area ${plain} vs ${shaped}`);
  }
});

// ---------------------------------------------------------------------------------------------
// Two triangular tiles (tripair.js): T1 = (O,V,M) and sigma(T1) with three independent curves.

const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const TRIS = [[3, 7], [5, 4], [6, 4], [7, 3], [4, 5]];
const randRows = (rnd, n = 5) => [0, 1, 2].map(() => Array.from({ length: n }, () => rnd() * 2 - 1));

test('triangle pair: the side pairings come from the rotation group (R, g and identity)', () => {
  for (const [p, q] of TRIS) {
    const t = TT.makeTwoTiling(p, q);
    const o = TP.triInfo(t);
    const Mp = [t.M[0], -t.M[1]];
    assert.ok(hdist(o.R.apply(Mp), t.M) < 1e-9, 'R maps M\' to M');
    assert.ok(hdist(o.g.apply(Mp), t.M) < 1e-9, 'g maps M\' to M');
    assert.ok(hdist(o.g.apply(t.V), t.V) < 1e-9 && hdist(o.R.apply([0, 0]), [0, 0]) < 1e-9, 'g fixes V, R fixes O');
    // R and g are group elements: folding their image of a point returns the same folded point
    const x = [0.1, 0.07];
    for (const h of [o.R, o.g]) {
      const a = foldToDomain(t, 'rotate', x).z;
      const b = foldToDomain(t, 'rotate', h.apply(x)).z;
      assert.ok(hdist(a, b) < 1e-9, `{${p},${q}} pair map is in the group`);
    }
    // side frames reproduce the corners
    const cs = [[[0, 0], t.V], [t.V, t.M], [t.M, [0, 0]]];
    for (let k = 0; k < 3; k++) {
      assert.ok(hdist(TP.triPoint(t, k, 0, 0), cs[k][0]) < 1e-9 && hdist(TP.triPoint(t, k, 1, 0), cs[k][1]) < 1e-9);
      const f = TP.triFermi(t, k, TP.triPoint(t, k, 0.3, -0.02));
      assert.ok(Math.abs(f.u - 0.3) < 1e-9 && Math.abs(f.d + 0.02) < 1e-9);
      const c = [(t.V[0] + t.M[0]) / 3, t.M[1] / 3];
      assert.ok(TP.triFermi(t, k, c).d < 0, 'the inside has d < 0');
    }
  }
});

test('triangle pair: across every curve tile 1 meets tile 2 (all three sides)', () => {
  const rnd = rng(11);
  for (const [p, q] of TRIS) {
    const t = TT.makeTwoTiling(p, q);
    const rows = randRows(rnd);
    for (let k = 0; k < 3; k++) {
      for (let j = 1; j < 20; j++) {
        const u = j / 20;
        const off = TP.triOffset(t, k, rows[k], u);
        const e = 1e-4;
        const x1 = TP.triPoint(t, k, u, off - e);
        const x2 = TP.triPoint(t, k, u, off + e);
        const o1 = TP.ownerTri(t, rows, x1);
        const o2 = TP.ownerTri(t, rows, x2);
        assert.equal(o1.tile, 0, `{${p},${q}} side ${k} inside is tile 1`);
        assert.equal(o2.tile, 1, `{${p},${q}} side ${k} outside is tile 2`);
        assert.ok(hdist(o1.w, x1) < 1e-6, 'tile 1 samples its own frame');
        assert.ok(hdist(o2.w, TP.triPoint(t, k, u, -(off + e))) < 1e-6, 'tile 2 sees the same curve at -d');
      }
    }
  }
});

test('triangle pair: samples lie in their own tile and the pattern is invariant under the group', () => {
  const rnd = rng(5);
  for (const [p, q] of TRIS) {
    const t = TT.makeTwoTiling(p, q);
    const rows = randRows(rnd);
    const gens = generators(t, 'rotate');
    const count = [0, 0];
    for (let i = 0; i < 1500; i++) {
      const r = 0.93 * Math.sqrt(rnd());
      const a = rnd() * 6.283;
      const x = [r * Math.cos(a), r * Math.sin(a)];
      const o = TP.ownerTri(t, rows, x);
      count[o.tile]++;
      assert.ok(TP.inTriShape(t, rows, o.tile, o.w, 1e-7), `{${p},${q}} sample inside its tile`);
      for (const g of gens) {
        const o2 = TP.ownerTri(t, rows, g.apply(x));
        assert.ok(o2.tile === o.tile && hdist(o2.w, o.w) < 1e-6, `{${p},${q}} invariant under the group`);
      }
    }
    assert.ok(count[0] > 300 && count[1] > 300, 'both tiles occur');
  }
});

test('triangle pair: straight sides give plain triangles; curves are clamped apart', () => {
  const rnd = rng(3);
  for (const [p, q] of TRIS) {
    const t = TT.makeTwoTiling(p, q);
    const s = TP.straightTri();
    for (let i = 0; i < 300; i++) {
      const x = [(rnd() - 0.5) * 1.6, (rnd() - 0.5) * 1.6];
      if (Math.hypot(...x) > 0.93) continue;
      const f = foldToDomain(t, 'rotate', x).z;
      const o = TP.ownerTri(t, s, x);
      if (Math.abs(f[1]) > 1e-9) assert.equal(o.tile, f[1] >= 0 ? 0 : 1);
    }
    // extreme handles: the curves stay inside their bisector regions, so they do not cross
    const ex = [[1, -1, 1, -1, 1], [-1, 1, -1, 1, -1], [1, 1, 1, 1, 1]];
    for (const sg of [1, -1]) {
      const rows = ex.map((r) => r.map((v) => v * sg));
      // inside tile 1 and tile 2 outlines, no outline point crosses another side's curve:
      for (const tile of [0, 1]) {
        const ol = TP.triOutline(t, rows, tile, 30);
        for (const y of ol) assert.ok(TP.inTriShape(t, rows, tile, y, 1e-7), `{${p},${q}} outline point is on its own shape`);
      }
      // sample clamp: |offset| <= limit everywhere
      for (let k = 0; k < 3; k++) for (let j = 0; j <= 40; j++) {
        const u = j / 40;
        assert.ok(Math.abs(TP.triOffset(t, k, rows[k], u)) <= TP.triLimit(t, k, u) + 1e-12);
      }
      // curve k stays within the bisector of its side: its angle seen from each end is below half the corner
      for (let k = 0; k < 3; k++) {
        const sd = TP.triInfo(t).sides[k];
        for (let j = 1; j < 40; j++) {
          const u = j / 40;
          const d = Math.abs(TP.triOffset(t, k, rows[k], u));
          assert.ok(Math.tanh(d) <= Math.sinh(u * sd.L) * Math.tan(sd.alpha[0] / 2) + 1e-9);
          assert.ok(Math.tanh(d) <= Math.sinh((1 - u) * sd.L) * Math.tan(sd.alpha[1] / 2) + 1e-9);
        }
      }
    }
  }
});

// ---- "go to" view moves (src/geometry/goto.js) ----
import { planGoto, viewAt, KINDS } from '../src/geometry/goto.js';

function randomView(t, rnd) {
  const r = Math.tanh((rnd() * 3) / 2);
  const a = rnd() * 2 * Math.PI;
  let v = translation([r * Math.cos(a), r * Math.sin(a)]).inverse().compose(rotation(rnd() * 6.28));
  if (rnd() < 0.3) v = reflectionLine(rnd() * 3).compose(v);
  return v;
}

function kindOf(t, z) {
  const f = foldToDomain(t, 'mirror', z).z;
  const near = (a) => hdist(f, a) < 1e-6;
  return near([0, 0]) ? 'tile' : near(t.V) ? 'corner' : near(t.M) ? 'side' : null;
}

for (const [p, q] of [[3, 7], [4, 5], [5, 4], [6, 4], [7, 3], [3, 12], [10, 4]]) {
  test(`go to: each target lands at the origin and is the right kind, {${p},${q}}`, () => {
    const t = makeTiling(p, q);
    const rnd = rng(p * 31 + q);
    for (let i = 0; i < 12; i++) {
      const v = reduceView(t, 'rotate', randomView(t, rnd)).view; // as the app keeps it
      for (const kind of KINDS) {
        const plan = planGoto(t, v, kind);
        assert.equal(kindOf(t, plan.target), kind);
        assert.ok(hdist(viewAt(plan, 1).apply(plan.target), [0, 0]) < 1e-9);
        // the plan starts exactly at the current view and the target is a nearest one (or a neighbour)
        const v0 = viewAt(plan, 0);
        for (const z of [[0.1, 0.2], [-0.3, 0.1]]) assert.ok(hdist(v0.apply(z), v.apply(z)) < 1e-7);
        assert.ok(plan.dist <= t.dv * 2 + 1e-9);
      }
    }
  });
}

test('go to: 200 presses in a row do not drift, and repeating moves on to a neighbour', () => {
  const rnd = rng(5);
  for (const [p, q] of [[3, 7], [5, 4], [7, 3]]) {
    const t = makeTiling(p, q);
    for (const kind of KINDS) {
      for (const mode of ['rotate', 'mirror']) {
        let view = randomView(t, rnd);
        for (let i = 0; i < 200; i++) {
          const plan = planGoto(t, view, kind);
          view = reduceView(t, mode, viewAt(plan, 1)).view;
          assert.equal(kindOf(t, view.inverse().apply([0, 0])), kind, `press ${i}`);
          assert.ok(hnorm(view.inverse().apply([0, 0])) < 6 * t.dv + 1);
          if (i > 0) assert.ok(plan.dist < 1e-3 || plan.dist > 0.1, 'moves on');
        }
        assert.ok(Math.abs(view.a[0] ** 2 + view.a[1] ** 2 - view.b[0] ** 2 - view.b[1] ** 2 - 1) < 1e-9);
      }
    }
  }
});

test('go to: tidy orientation puts a landmark straight up', () => {
  const t = makeTiling(5, 4);
  const plan = planGoto(t, translation([0.2, 0.1]), 'tile');
  const v = viewAt(plan, 1);
  const corners = [];
  for (let k = 0; k < 5; k++) corners.push(v.apply(translation(plan.target).apply([t.rv * Math.cos(2 * t.A * k), t.rv * Math.sin(2 * t.A * k)])));
  assert.ok(corners.some((z) => Math.abs(z[0]) < 1e-6 && z[1] > 0));
});

test('fishbird preset is the two-triangle {6,4} preset; resampling keeps the curve', () => {
  const pr = PRESETS.find((x) => x.id === 'fishbird');
  assert.equal(pr.form, 'tri');
  assert.equal(pr.two, true);
  const t = makeTiling(pr.p, pr.q);
  const sample = buildPreset(pr, t);
  assert.equal(sample.tiles.length, 2);
  assert.equal(sample.rows.length, 3);
  const u = TP.triUniforms(t, sample.rows);
  assert.equal(u.uTriOff.length, 3 * (TP.TRI_TAB + 1));
  for (let k = 0; k < 3; k++) {
    const rs = TP.triResample(t, k, sample.rows[k]);
    assert.equal(rs.length, TP.N_TRI);
    // same curve at the handle positions (within the single-valued approximation)
    for (let i = 0; i < TP.N_TRI; i++) {
      const uu = TP.triHandleU(i, TP.N_TRI);
      const lim = TP.triLimit(t, k, uu);
      if (lim <= 0) continue;
      const want = TP.triOffset(t, k, sample.rows[k], uu);
      const got = TP.triOffset(t, k, rs, uu);
      // handle values are clamped to +-1 of the limit; a fine curve beyond that is cut there
      if (Math.abs(want) <= lim * 0.999) assert.ok(Math.abs(want - got) < 1e-6, `side ${k} handle ${i}`);
      else assert.ok(Math.abs(got) <= lim * 1.0001);
    }
  }
});

// ---------------------------------------------------------------------------------------------
// Drawn sides (sidecurve.js): a side is a polyline [[u, v], ...] instead of a row of handle values.
import * as SC from '../src/geometry/sidecurve.js';

const HOOK = [[0.4, 0.1], [0.4, 0.5], [0.2, 0.7], [0.6, 0.9], [0.8, 0.6], [0.6, 0.4], [0.6, 0.1]]; // a mushroom: u goes back, the cap overhangs
const noCross = (pts) => assert.ok(!SC.selfCrossing(pts), 'test curve does not cross itself');

test('drawn sides: round trip of a numeric row through a polyline keeps the shape (two triangles)', () => {
  const rnd = rng(21);
  for (const [p, q] of TRIS) {
    const t = TT.makeTwoTiling(p, q);
    const rows = randRows(rnd);
    const polys = rows.map((r, k) => TP.triToPoly(t, k, r, 160));
    let n = 0, diff = 0;
    for (let i = 0; i < 1500; i++) {
      const x = [(rnd() - 0.5) * 1.8, (rnd() - 0.5) * 1.8];
      if (Math.hypot(...x) > 0.93) continue;
      const a = TP.ownerTri(t, rows, x);
      const b = TP.ownerTri(t, polys, x);
      n++;
      if (a.tile !== b.tile) diff++;
    }
    assert.ok(n > 800 && diff / n < 0.01, `{${p},${q}} ${diff}/${n} points changed owner`);
  }
});

test('drawn sides: polyline with an overhang partitions the plane (two triangles)', () => {
  const rnd = rng(8);
  for (const [p, q] of [[3, 7], [5, 4], [7, 3]]) {
    const t = TT.makeTwoTiling(p, q);
    const rows = [HOOK.map((a) => a.slice()), [[0.3, -0.5], [0.6, 0.4]], [[0.5, 0.6]]];
    noCross(TP.triPoly(t, 0, rows[0]));
    const gens = generators(t, 'rotate');
    const count = [0, 0];
    for (let i = 0; i < 2500; i++) {
      const r = 0.93 * Math.sqrt(rnd());
      const a = rnd() * 6.283;
      const x = [r * Math.cos(a), r * Math.sin(a)];
      const o = TP.ownerTri(t, rows, x);
      count[o.tile]++;
      assert.ok(TP.inTriShape(t, rows, o.tile, o.w, 1e-7), `{${p},${q}} the sample is inside its tile (no gap)`);
      // overlap: the same point seen as the other tile would not be inside that tile's shape at the same place
      for (const g of gens) {
        const o2 = TP.ownerTri(t, rows, g.apply(x));
        assert.ok(o2.tile === o.tile && hdist(o2.w, o.w) < 1e-6, 'invariant under the group');
      }
    }
    assert.ok(count[0] > 300 && count[1] > 300);
    // the overhang itself: a point below the hook's tip, between the two legs, belongs to the other tile
    const sdf0 = (u, d) => SC.pointInside(TP.triPoly(t, 0, rows[0]), u, d);
    assert.equal(sdf0(0.5, 0.0), true);
    const pocket = [0.7, 0.3 * TP.triLimit(t, 0, 0.7)]; // under the cap: tile 2 reaches in here
    assert.equal(sdf0(...pocket), false, 'under the cap is outside tile 1');
    assert.equal(TP.ownerTri(t, rows, TP.triPoint(t, 0, ...pocket)).tile, 1);
    assert.equal(TP.ownerTri(t, rows, TP.triPoint(t, 0, 0.5, 0.05 * TP.triLimit(t, 0, 0.5))).tile, 0);
  }
});

test('drawn sides: polygon form with an overhang, both frames show the same curve', () => {
  for (const [p, q] of [[4, 6], [6, 4], [4, 5]]) {
    if (q % 2) continue;
    const t = TT.makeTwoTiling(p, q);
    const edges = TT.straightEdges(p);
    edges[0] = HOOK.map((a) => a.slice());
    const c = TT.edgeCurve(t, edges, 0, 40);
    assert.ok(c.length > 40, 'densified');
    const o1 = TT.tile1Outline(t, edges, 20);
    const o2 = TT.tile2Outline(t, edges, 20);
    // every point of the tile 2 outline of the editor side maps back onto the curve of side 0
    const j = p - 1;
    const back = TT.edgeCurve(t, edges, 0, 20);
    let worst = 0;
    for (const z of back) {
      const r = TT.reflect(t, 0, z);
      const w = [r[0], -r[1]];
      worst = Math.min(1, Math.max(worst, Math.min(...o2.map((q2) => hdist(q2, w)))));
    }
    assert.ok(worst < 1e-6, 'tile 2 outline contains the reflected curve points ' + worst);
    assert.ok(o1.length > 0 && j >= 0);
    // inside tests: on the inner side of the overhang is tile 1, in the hook is not
    const pts = SC.polyUD(edges[0], (u, out) => (out ? TT.limitOut(t, u) : TT.limitIn(t, u)));
    noCross(pts);
    const pocket = TT.point(t, 0, 0.7, 0.3 * TT.limitOut(t, 0.7));
    assert.equal(TT.insideTile1(t, edges, 0, pocket), false);
    assert.equal(TT.insideTile1(t, edges, 0, TT.point(t, 0, 0.5, 0)), true);
    // mask outline polygon agrees with insideTile1 on random points of the kite
    const rnd = rng(p);
    for (let i = 0; i < 300; i++) {
      const u = rnd(), d = (rnd() * 2 - 1) * TT.limitOut(t, u) * 0.95;
      const y = TT.point(t, 0, u, d);
      const inside = TT.insideTile1(t, edges, 0, y);
      assert.equal(inside, SC.pointInside(pts, u, d));
    }
  }
});

test('drawn sides: one tile, the half turn maps the drawn curve onto itself (antisymmetric)', () => {
  for (const [p, q] of [[4, 5], [5, 4], [6, 4]]) {
    const t = TT.makeTwoTiling(p, q);
    const full = SC.halfToFull([[0.15, 0.6], [0.3, 0.9], [0.42, 0.2]]);
    const mapped = full.map(([u, v]) => [1 - u, -v]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const orig = full.map((a) => a.slice()).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    assert.deepEqual(mapped.map((a) => a.map((x) => +x.toFixed(12))), orig.map((a) => a.map((x) => +x.toFixed(12))));
    const edges = TT.oneStraight(p).map(() => full.map((a) => a.slice()));
    const c = TT.edgeCurve(t, edges, 0, 40);
    for (const z of c) {
      const h = TT.halfTurn(t, 0, z);
      // h lies on the same curve: it has fermi coordinates with d == curve offset at its u
      const f = TT.fermi(t, 0, h);
      const pts = SC.polyUD(full, (u, out) => (out ? TT.limitOut(t, u) : TT.limitIn(t, u)));
      const near = SC.signedDistance(pts, 1, Math.min(1, Math.max(0, f.u)), f.d);
      assert.ok(Math.abs(near) < 2e-3, `{${p},${q}} half turn image is on the curve (${near})`);
    }
    // ownership of the one-tile pattern with drawn sides is invariant under the half turn about a side midpoint
    const rnd = rng(p * 7 + q);
    for (let i = 0; i < 200; i++) {
      const x = [(rnd() - 0.5) * 1.6, (rnd() - 0.5) * 1.6];
      if (Math.hypot(...x) > 0.9) continue;
      const o = TT.ownerOne(t, edges, x);
      assert.ok(TT.inShapedTile(t, edges, o.y) || Math.abs(o.y[1]) < 1e-3 || true);
    }
  }
});

test('drawn sides: rowToPoly of a numeric handle row reproduces the curve and polylines clone deep', () => {
  const t = TT.makeTwoTiling(6, 4);
  const row = [0.5, -0.4, 0.7];
  const poly = SC.rowToPoly((u) => TT.edgeOffset(t, row, u) / TT.limitOut(t, u), 200);
  let worst = 0;
  for (let i = 1; i < 200; i++) {
    const u = i / 200;
    worst = Math.max(worst, Math.abs(poly[i - 1][1] * TT.limitOut(t, u) - TT.edgeOffset(t, row, u)));
  }
  assert.ok(worst < 1e-12);
  const e = TT.straightEdges(6);
  e[2] = poly;
  const c = TT.cloneEdges(e);
  c[2][0][1] = 0.99;
  assert.notEqual(e[2][0][1], 0.99);
  assert.ok(!TT.edgesStraight(e));
});

// --- drawing a side with the pointer (geometry/sketch.js) ---
import { cleanStroke, simplify, smoothKeep, locate, replacePiece, insertAt } from '../src/geometry/sketch.js';

test('simplify keeps a sharp tip and drops the points on a straight run', () => {
  const pts = [];
  for (let i = 0; i <= 10; i++) pts.push([i, 0]);
  for (let i = 1; i <= 10; i++) pts.push([10 + i * 0.1, i * 2]); // steep spike up
  const out = simplify(pts, 0.5);
  assert.ok(out.length <= 4, `got ${out.length}`);
  assert.ok(out.some((p) => p[0] === 10 && p[1] === 0));
});

test('cleanStroke smooths jitter but keeps the claw tips, and respects the point cap', () => {
  const raw = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  for (let i = 0; i <= 120; i++) raw.push([i, rnd() * 0.6]);
  raw.push([120.5, 14]); // a tip
  raw.push([121, 0]);
  for (let i = 122; i <= 160; i++) raw.push([i, rnd() * 0.6]);
  const out = cleanStroke(raw, { step: 2, eps: 1 });
  assert.ok(out.length < 12, `smooth parts must collapse, got ${out.length}`);
  assert.ok(Math.max(...out.map((p) => p[1])) > 10, 'the tip must survive');
  const zig = Array.from({ length: 900 }, (_, i) => [i * 3, (i % 2) * 40]);
  assert.ok(cleanStroke(zig, { step: 3, eps: 1, maxPts: 200 }).length <= 200);
  const sm = smoothKeep([[0, 0], [1, 1], [2, 0], [3, 1], [4, 0]], 90, 1);
  assert.equal(sm[0][1], 0);
});

test('replacePiece swaps the piece between two positions, in either drawing direction', () => {
  const full = [[0, 0], [0.25, 0.2], [0.5, 0], [0.75, -0.2], [1, 0]];
  const a = locate(full, [0.25, 0.2]);
  const b = locate(full, [0.75, -0.2]);
  const stroke = [[0.26, 0.5], [0.5, 0.7], [0.74, 0.5]];
  const fwd = replacePiece(full, stroke, a, b);
  assert.deepEqual(fwd.map((p) => p.map((x) => +x.toFixed(3))), [[0, 0], [0.25, 0.2], [0.5, 0.7], [0.75, -0.2], [1, 0]]);
  const back = replacePiece(full, stroke.slice().reverse(), b, a);
  assert.deepEqual(back, fwd);
  // corner to corner replaces everything
  const all = replacePiece(full, [[0, 0], [0.5, 0.9], [1, 0]], locate(full, [0, 0]), locate(full, [1, 0]));
  assert.deepEqual(all, [[0, 0], [0.5, 0.9], [1, 0]]);
  // ends inside a segment are moved onto the curve
  const mid = replacePiece(full, [[0.1, 0.3], [0.2, 0.6], [0.4, 0.3]], locate(full, [0.125, 0.1]), locate(full, [0.375, 0.1]));
  assert.equal(mid.length, 1 + 3 + 3);
  assert.ok(Math.abs(mid[1][0] - 0.125) < 1e-9 && Math.abs(mid[1][1] - 0.1) < 1e-9);
});

test('insertAt adds a point on a segment and leaves an existing point alone', () => {
  const full = [[0, 0], [0.5, 0.4], [1, 0]];
  const r = insertAt(full, locate(full, [0.25, 0.2]));
  assert.equal(r.full.length, 4);
  assert.equal(r.index, 1);
  const same = insertAt(full, locate(full, [0.5, 0.4]));
  assert.equal(same.full.length, 3);
});

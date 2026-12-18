import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Iso, translation, rotation, rotationAbout, reflectionLine, reflectionGeodesic, hdist, hnorm,
  triangleInfo, dragIso, walkIso, geodesicCircle, cabs,
} from '../src/geometry/hyperbolic.js';
import { Frame } from '../src/geometry/frame.js';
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

// ---- fish and bird preset ----
import { buildPreset, fishBirdGeometry, FISHBIRD, PRESETS } from '../src/samples.js';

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

test('fishbird: the preset exists and the default preset is unchanged', () => {
  assert.equal(PRESETS[0].id, 'sunflower');
  const pr = PRESETS.find((x) => x.id === 'fishbird');
  assert.ok(pr && pr.p === FISHBIRD.p && pr.q === FISHBIRD.q && pr.mode === 'rotate');
});

test('fishbird: the two outlines tile the kite and do not self-intersect', () => {
  const t = makeTiling(FISHBIRD.p, FISHBIRD.q);
  const g = fishBirdGeometry(t);
  const kiteArea = t.tileArea / t.p;
  const aFish = hArea(g.fish); const aBird = hArea(g.bird);
  assert.ok(aFish > 0 && aBird > 0, 'both outlines are counter-clockwise');
  assert.ok(Math.abs(aFish + aBird - kiteArea) < 2e-3 * kiteArea, `area ${aFish + aBird} vs kite ${kiteArea}`);
  assert.equal(selfCrossings(g.fish), 0);
  assert.equal(selfCrossings(g.bird), 0);
  assert.equal(segCross(g.fish[0], g.fish[1], g.bird[0], g.bird[1]), false);
});

test('fishbird: random points are covered by exactly one animal under the group', () => {
  const t = makeTiling(FISHBIRD.p, FISHBIRD.q);
  const g = fishBirdGeometry(t);
  const els = enumerateElements(t, 'rotate', 4, 20000);
  let tested = 0;
  for (let k = 0; k < 600; k++) {
    const z = randPoint(0.8);
    let count = 0;
    for (const e of els) {
      const w = e.inverse().apply(z);
      if (inPoly(w, g.fish)) count++;
      if (inPoly(w, g.bird)) count++;
    }
    assert.equal(count, 1, `point ${z} covered ${count} times`);
    tested++;
  }
  assert.equal(tested, 600);
});

test('painter: filled strokes paint copies, and culling keeps every visible one', () => {
  const N = 256;
  const t = makeTiling(7, 4);
  const els = paintElements(t, 'rotate');
  const g = fishBirdGeometry(t);
  const pts = g.fish.map((z) => [z[0] / t.s, z[1] / t.s]);
  const st = { color: '#f80', width: 0, pts, eraser: false, fill: true };
  const a = recordingCtx(); const b = recordingCtx();
  let fa = 0; let fb = 0;
  a.fill = () => { fa++; }; b.fill = () => { fb++; };
  paintSegments(a, N, t, els, st, 0, pts.length - 1, true);
  paintSegments(b, N, t, els, st, 0, pts.length - 1, false);
  assert.ok(fa > 10 && fb >= fa, `culled ${fa}, unculled ${fb}`);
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

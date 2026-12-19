// Original starter motifs. Strokes are in tile coordinates (texture square [-1,1]^2).
// The tile polygon has its corners at radius ~ t.rv / t.s in these coordinates.

import { translation, rotation, rotationAbout, hdist } from './geometry/hyperbolic.js';
import { triFermi, triLimit, triCurve } from './geometry/tripair.js';
import { ANGELDEVIL_ROWS } from './art/angeldevil.js';
import { GODDESSBEAST_ROWS } from './art/goddessbeast.js';

const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)];

function arc(r0, r1, a0, a1, n = 24, wob = 0, freq = 3) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const r = r0 + (r1 - r0) * u + wob * Math.sin(u * Math.PI * freq);
    pts.push(polar(r, a0 + (a1 - a0) * u));
  }
  return pts;
}

function lcg(seed) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const S = (color, width, pts) => ({ color, width, pts, eraser: false, batch: 'sample' });

const makers = {
  sunflower(t) {
    const Rv = t.rv / t.s;
    const Rm = t.rm / t.s;
    const out = [];
    const A = 2 * t.A;
    for (let k = 0; k < t.p; k++) {
      const a = A * k;
      out.push(S('#f9c74f', 0.075, [polar(0.16, a), polar(0.46 * Rm, a)]));
      out.push(S('#f3722c', 0.025, [polar(0.2, a), polar(0.42 * Rm, a)]));
      out.push(S('#f8961e', 0.022, arc(Rm * 0.72, Rm * 0.72, a + 0.18 * A, a + 0.82 * A, 20, 0.05, 2)));
      out.push(S('#90be6d', 0.06, [polar(Rm * 0.9, a + A / 2)]));
      out.push(S('#43aa8b', 0.05, [polar(Rv * 0.9, a)]));
    }
    out.push(S('#f94144', 0.18, [[0, 0]]));
    out.push(S('#ffe8a3', 0.08, [[0, 0]]));
    return { bg: '#14313b', strokes: out };
  },
  kaleidoscope(t) {
    const Rv = t.rv / t.s;
    const out = [];
    const cols = ['#e63946', '#2a9d8f', '#264653', '#e9c46a', '#f4a261'];
    const A = t.A;
    for (let j = 0; j < 5; j++) {
      const pts = [];
      for (let i = 0; i <= 30; i++) {
        const u = i / 30;
        const r = 0.1 + (Rv * 0.95 - 0.1) * u;
        const a = A * (0.5 + 0.38 * Math.sin(u * 6 + j * 1.3));
        pts.push(polar(r, a));
      }
      out.push(S(cols[j], 0.045 + (j % 2) * 0.02, pts));
    }
    out.push(S('#264653', 0.06, [polar(Rv * 0.55, A * 0.5)]));
    out.push(S('#e63946', 0.035, [polar(Rv * 0.8, A * 0.3)]));
    return { bg: '#f4ecd8', strokes: out };
  },
  // {6,4} in "tile" mode: opposite sides of the tile are glued, so a stroke that leaves through
  // one side midpoint comes back in through the opposite one. The wave runs straight through two
  // opposite side midpoints (perpendicular to both sides), and every ring stays inside the tile.
  ripples(t) {
    const Rm = t.rm / t.s;
    const out = [];
    const cols = ['#ffd166', '#06d6a0', '#118ab2', '#ef476f'];
    for (let i = 0; i < 4; i++) out.push(S(cols[i], 0.03, arc(0.12 * Rm + 0.17 * Rm * i, 0.12 * Rm + 0.17 * Rm * i, 0, 2 * Math.PI, 72)));
    const ax = t.A; // direction of the first side midpoint
    const wave = [];
    const n = 80;
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * 2 - 1; // -1 .. 1 across the tile
      const along = u * Rm * 1.04;
      const taper = (1 - u * u) ** 2;
      const off = 0.07 * Rm * Math.sin(u * 3 * Math.PI) * taper;
      wave.push([along * Math.cos(ax) - off * Math.sin(ax), along * Math.sin(ax) + off * Math.cos(ax)]);
    }
    out.push(S('#f4f1de', 0.035, wave));
    for (let i = 0; i < 7; i++) {
      const a = ax + 0.55 + 0.7 * i;
      out.push(S(cols[i % 4], 0.03 + 0.004 * i, [polar(Rm * (0.5 + 0.06 * (i % 3)), a)]));
    }
    return { bg: '#0b2545', strokes: out };
  },
  fishBird,
  // One plain triangle with straight (geodesic) sides, a little smaller than the tile so the
  // background shows as a line between the triangles.
  triangle(t) {
    const d = Math.tanh(2 * Math.atanh(t.rm) * 0.88); // tanh of the distance from centre to side
    const pts = [];
    for (let i = 0; i < t.p * 24; i++) {
      const a = (2 * t.A * i) / 24; // corner at 0, side midpoint at t.A
      const r = Math.atanh(d / Math.cos((a % (2 * t.A)) - t.A));
      pts.push(polar(Math.tanh(r / 2) / t.s, a));
    }
    return { bg: '#fbf3e0', strokes: [{ ...S('#d1495b', 0, pts), fill: true }] };
  },
  stardust(t) {
    const Rv = t.rv / t.s;
    const rnd = lcg(7);
    const out = [];
    const cols = ['#ffd6a5', '#fdffb6', '#caffbf', '#9bf6ff', '#bdb2ff', '#ffc6ff'];
    for (let i = 0; i < 26; i++) {
      const r = Math.sqrt(rnd()) * Rv * 0.7;
      const a = rnd() * 2 * Math.PI;
      out.push(S(cols[i % cols.length], 0.018 + rnd() * 0.05, [polar(r, a)]));
    }
    for (let j = 0; j < 3; j++) {
      out.push(S(cols[(j * 2 + 1) % 6], 0.015, arc(0.15 + 0.17 * j, 0.3 + 0.17 * j, j * 2, j * 2 + 2.2, 24, 0.03, 2)));
    }
    return { bg: '#1b1035', strokes: out };
  },
};

// ---------------------------------------------------------------------------------------------
// Fish and bird: two animals that interlock and fill the whole disk (rotate mode only).
//
// In rotate mode the domain is the kite O, M, V, M' (M' = mirror image of M). The kite is split by
// a curve c from O to V into an upper half (the fish) and a lower half (the bird). Two more curves
// are free: a from O to M and b from V to M. Their copies a2 = R^-1(a) (R = rotation about O by
// 2 pi / p) and b2 = (rotation about V)(b) bound the bird, so every edge between two animals is
// shared, and the fish (bounded by c, b, a) and the bird (bounded by c, a2, b2) tile the plane
// with no gaps. The curves are designed in a flat "design plane" (x along O to V, y to the left,
// unit = |OV|) and mapped into the disk with Fermi coordinates along the geodesic O V, so the
// copies are exact hyperbolic isometries of the drawn curves.

export const FISHBIRD = { p: 6, q: 4 };

function catmull(ctrl, per = 10) {
  const out = [];
  const n = ctrl.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)]; const p1 = ctrl[i]; const p2 = ctrl[i + 1]; const p3 = ctrl[Math.min(n - 1, i + 2)];
    for (let j = 0; j < per; j++) {
      const u = j / per; const u2 = u * u; const u3 = u2 * u;
      out.push([0, 1].map((k) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u3)));
    }
  }
  out.push(ctrl[n - 1]);
  return out;
}

/**
 * Design of the three free curves: offsets [u, off] from the chord (off > 0 is to the left).
 * a and c: the fish is wide near its head and narrow before its tail, where the bird's wings fit in.
 * b: the notch between the two tips of the fish tail, which is also the head of the next bird.
 */
const FB_DESIGN = {
  a: [[0, 0], [0.1, 0.005], [0.22, 0.045], [0.36, 0.06], [0.5, 0.025], [0.62, -0.06], [0.7, -0.105], [0.8, -0.085], [0.9, -0.035], [1, 0]],
  b: [[0, 0], [0.2, 0.03], [0.38, 0.04], [0.475, 0.06], [0.46, 0.13], [0.5, 0.19], [0.56, 0.215], [0.6, 0.3], [0.64, 0.215], [0.7, 0.19], [0.74, 0.13], [0.725, 0.06], [0.82, 0.04], [0.92, 0.02], [1, 0]],
  c: [[0, 0], [0.1, -0.005], [0.22, -0.045], [0.34, -0.055], [0.46, -0.015], [0.56, 0.045], [0.65, 0.07], [0.76, 0.055], [0.88, 0.025], [1, 0]],
};

export function fishBirdGeometry(t) {
  const L = t.dv;
  const rM = hdist([0, 0], t.M);
  const sM = Math.atanh(Math.tanh(rM) * Math.cos(t.A));
  const dM = Math.asinh(Math.sinh(rM) * Math.sin(t.A));
  const Md = [sM / L, dM / L]; // M in the design plane
  const toDisk = (x, y) => {
    const d = y * L;
    const g = translation([Math.tanh((x * L) / 2), 0])
      .compose(rotation(d >= 0 ? Math.PI / 2 : -Math.PI / 2))
      .compose(translation([Math.tanh(Math.abs(d) / 2), 0]));
    return g.apply([0, 0]);
  };
  const chord = (P, Q, offs) => {
    const dx = Q[0] - P[0]; const dy = Q[1] - P[1];
    const len = Math.hypot(dx, dy);
    const nx = -dy / len; const ny = dx / len;
    return catmull(offs.map(([u, o]) => [P[0] + u * dx + o * nx * len, P[1] + u * dy + o * ny * len]), 12);
  };
  const O2 = [0, 0]; const V2 = [1, 0];
  const a = chord(O2, Md, FB_DESIGN.a).map((q) => toDisk(q[0], q[1]));
  const b = chord(V2, Md, FB_DESIGN.b).map((q) => toDisk(q[0], q[1]));
  const c = chord(O2, V2, FB_DESIGN.c).map((q) => toDisk(q[0], q[1]));
  const R = rotation(2 * t.A);
  const Mm = [t.M[0], -t.M[1]];
  let rotV = rotationAbout(t.V, (2 * Math.PI) / t.q);
  if (hdist(rotV.apply(t.M), Mm) > 1e-6) rotV = rotationAbout(t.V, -(2 * Math.PI) / t.q);
  const a2 = a.map((z) => R.inverse().apply(z));
  const b2 = b.map((z) => rotV.apply(z));
  const rev = (l) => l.slice().reverse();
  const fish = [...c, ...b.slice(1), ...rev(a).slice(1, -1)];
  const bird = [...rev(c), ...a2.slice(1), ...rev(b2).slice(1, -1)];
  return { L, Md, toDisk, chord, a, b, c, a2, b2, R, rotV, fish, bird };
}

function fishBird(t) {
  const g = fishBirdGeometry(t);
  const sc = (pts) => pts.map((z) => [z[0] / t.s, z[1] / t.s]);
  // details: u = distance from O (1 = on the line between the two far corners), w = 0..1 across
  const at = (side) => ([u, w]) => g.toDisk(u * (1 - w + w * g.Md[0]), side * u * w * g.Md[1]);
  // the bird's head, placed relative to the chord V-M that curve b is drawn on
  const head = ([u, d]) => g.toDisk(1 + u * (g.Md[0] - 1) - d * g.Md[1], u * g.Md[1] + d * (g.Md[0] - 1));
  const ink = '#1a1c2c';
  const cream = '#fbeed0';
  const out = [];
  const pen = (side) => ({
    fill: (color, list) => out.push({ ...S(color, 0, sc(list.map(at(side)))), fill: true }),
    line: (color, w, list) => out.push(S(color, w, sc(catmull(list, 8).map(at(side))))),
    dot: (color, w, q) => out.push(S(color, w, sc([at(side)(q)]))),
  });
  const fish = pen(1);
  const bird = pen(-1);
  out.push({ ...S('#e8793a', 0, sc(g.fish)), fill: true });
  out.push({ ...S('#1f5f8b', 0, sc(g.bird)), fill: true });
  out.push({ ...S('#ffc845', 0, sc([[0.6, 0.3], [0.555, 0.21], [0.6, 0.19], [0.645, 0.21]].map(head))), fill: true });
  for (const k of ['a', 'b', 'c']) out.push(S(ink, 0.014, sc(g[k])));
  // fish, seen from the side: eye, gill, scales, tail rays
  fish.dot(cream, 0.062, [0.2, 0.64]);
  fish.dot(ink, 0.032, [0.2, 0.64]);
  fish.line(ink, 0.012, [[0.29, 0.02], [0.34, 0.5], [0.29, 0.98]]);
  for (const [u, ws] of [[0.4, [0.2, 0.5, 0.8]], [0.47, [0.35, 0.65]], [0.54, [0.5]]]) {
    for (const w of ws) fish.line(cream, 0.01, [[u, w - 0.11], [u + 0.045, w], [u, w + 0.11]]);
  }
  fish.line(ink, 0.009, [[0.77, 0.64], [0.85, 0.78], [0.92, 0.88]]);
  fish.line(ink, 0.009, [[0.75, 0.58], [0.82, 0.67], [0.89, 0.75]]);
  for (const m of [0, 1]) {
    const f = (w) => (m ? 1 - w : w);
    // bird, seen from above: wing feathers
    bird.line(cream, 0.011, [[0.93, f(0.36)], [0.9, f(0.2)], [0.93, f(0.07)]]);
    bird.line(cream, 0.01, [[0.87, f(0.36)], [0.82, f(0.2)], [0.82, f(0.04)]]);
    bird.line(cream, 0.01, [[0.81, f(0.37)], [0.75, f(0.22)], [0.73, f(0.04)]]);
    bird.line(cream, 0.01, [[0.74, f(0.39)], [0.68, f(0.27)], [0.65, f(0.12)]]);
  }
  for (const u of [0.535, 0.665]) {
    out.push(S(cream, 0.034, sc([head([u, 0.13])])), S(ink, 0.018, sc([head([u, 0.14])])));
  }
  bird.line(cream, 0.01, [[0.56, 0.5], [0.42, 0.5], [0.26, 0.5]]);
  return { bg: ink, strokes: out };
}


// Fish and bird as two triangular tiles (form "Driehoek"): the fish is tile 1, the bird is tile 2 and
// the three old outlines c (O to V), b (V to M) and a (O to M) are the three curves of the tiles.
// The curves are handed over as fine rows (FB_ROW values per side) so the outlines stay practically
// the old ones; the first drag of a handle on a side resamples that side to the usual 5 handles.
export const FB_ROW = 21;

// Row of normalised offsets d(u)/limit(u) at u = (i + 1) / (n + 1) for a polyline of disk points.
function rowOfPolyline(t, k, pts, n) {
  const f = pts.map((z) => triFermi(t, k, z));
  return Array.from({ length: n }, (_, i) => {
    const u = (i + 1) / (n + 1);
    const hits = [];
    for (let j = 0; j + 1 < f.length; j++) {
      const a = f[j];
      const b = f[j + 1];
      if ((a.u - u) * (b.u - u) <= 0 && a.u !== b.u) hits.push(a.d + ((u - a.u) / (b.u - a.u)) * (b.d - a.d));
    }
    hits.sort((x, y) => x - y);
    const d = hits.length ? hits[Math.floor(hits.length / 2)] : 0; // an overhang gives 3 crossings: take the middle
    return d / triLimit(t, k, u);
  });
}

function fishBirdTri(t) {
  const g = fishBirdGeometry(t);
  const sc = (pts) => pts.map((z) => [z[0] / t.s, z[1] / t.s]);
  const rows = [rowOfPolyline(t, 0, g.c, FB_ROW), rowOfPolyline(t, 1, g.b, FB_ROW), rowOfPolyline(t, 2, g.a, FB_ROW)];
  const ink = '#1a1c2c';
  const cream = '#fbeed0';
  const at = ([u, w]) => g.toDisk(u * (1 - w + w * g.Md[0]), u * w * g.Md[1]); // same place in the sigma frame
  const head = ([u, d]) => g.toDisk(1 + u * (g.Md[0] - 1) - d * g.Md[1], u * g.Md[1] + d * (g.Md[0] - 1));
  // the bird's head lies in the notch of curve b; seen from the bird (tile 2) it is sigma(g^-1 z)
  const toBird = (z) => { const q = g.rotV.apply(z); return [q[0], -q[1]]; };
  const fishS = [];
  const birdS = [];
  const pen = (out) => ({
    fill: (color, list) => out.push({ ...S(color, 0, sc(list.map(at))), fill: true }),
    line: (color, w, list) => out.push(S(color, w, sc(catmull(list, 8).map(at)))),
    dot: (color, w, q) => out.push(S(color, w, sc([at(q)]))),
  });
  const fish = pen(fishS);
  const bird = pen(birdS);
  // outlines in ink, along each tile's own outline
  const outline = (sign) => [0, 1, 2].map((k) => triCurve(t, rows, k, 80, sign));
  for (const c of outline(1)) fishS.push(S(ink, 0.014, sc(c)));
  for (const c of outline(-1)) birdS.push(S(ink, 0.014, sc(c)));
  fish.dot(cream, 0.062, [0.2, 0.64]);
  fish.dot(ink, 0.032, [0.2, 0.64]);
  fish.line(ink, 0.012, [[0.29, 0.02], [0.34, 0.5], [0.29, 0.98]]);
  for (const [u, ws] of [[0.4, [0.2, 0.5, 0.8]], [0.47, [0.35, 0.65]], [0.54, [0.5]]]) {
    for (const w of ws) fish.line(cream, 0.01, [[u, w - 0.11], [u + 0.045, w], [u, w + 0.11]]);
  }
  fish.line(ink, 0.009, [[0.77, 0.64], [0.85, 0.78], [0.92, 0.88]]);
  fish.line(ink, 0.009, [[0.75, 0.58], [0.82, 0.67], [0.89, 0.75]]);
  for (const m of [0, 1]) {
    const f = (w) => (m ? 1 - w : w);
    bird.line(cream, 0.011, [[0.93, f(0.36)], [0.9, f(0.2)], [0.93, f(0.07)]]);
    bird.line(cream, 0.01, [[0.87, f(0.36)], [0.82, f(0.2)], [0.82, f(0.04)]]);
    bird.line(cream, 0.01, [[0.81, f(0.37)], [0.75, f(0.22)], [0.73, f(0.04)]]);
    bird.line(cream, 0.01, [[0.74, f(0.39)], [0.68, f(0.27)], [0.65, f(0.12)]]);
  }
  bird.line(cream, 0.01, [[0.56, 0.5], [0.42, 0.5], [0.26, 0.5]]);
  // head of the bird: a yellow patch and two eyes, built where curve b makes its notch
  const hs = g.rotV.scaleAt(head([0.6, 0.2]));
  birdS.push({ ...S('#ffc845', 0, sc([[0.6, 0.3], [0.555, 0.21], [0.6, 0.19], [0.645, 0.21]].map((q) => toBird(head(q))))), fill: true });
  for (const u of [0.535, 0.665]) {
    birdS.push(S(cream, 0.034 * hs, sc([toBird(head([u, 0.13]))])), S(ink, 0.018 * hs, sc([toBird(head([u, 0.14]))])));
  }
  return { tiles: [{ bg: '#e8793a', strokes: fishS }, { bg: '#1f5f8b', strokes: birdS }], rows };
}

// Triangle-form presets: {tiles, rows} with rows = the three curves (see tripair.js).
const triMakers = { fishBirdTri };

// Two-tile presets: {tiles: [{bg, strokes}, {bg, strokes}], edges}. Strokes are in the tile
// coordinates of the editor of their own tile. Add a maker here and a PRESETS line with two: true.
const twoMakers = {};

export const PRESETS = [
  { id: 'sunflower', p: 7, q: 3, mode: 'rotate', maker: 'sunflower' },
  { id: 'kaleidoscope', p: 5, q: 4, mode: 'mirror', maker: 'kaleidoscope' },
  { id: 'ripples', p: 6, q: 4, mode: 'tile', maker: 'ripples' },
  { id: 'stardust', p: 3, q: 7, mode: 'rotate', maker: 'stardust' },
  { id: 'fishbird', p: FISHBIRD.p, q: FISHBIRD.q, two: true, form: 'tri', maker: 'fishBirdTri' },
  // Free sides and a picture per tile (src/art/): `rows` are the sides, `files` the pictures, `home` turns the
  // opening view by that many degrees so that the angel in the middle stands upright.
  { id: 'angeldevil', p: 5, q: 4, two: true, form: 'poly', free: true, rows: ANGELDEVIL_ROWS, files: ['angel.svg', 'devil.svg'], bg: ['#faf9f3', '#121114'], home: 54 },
  { id: 'goddessbeast', p: 5, q: 4, two: true, form: 'poly', free: true, rows: GODDESSBEAST_ROWS, files: ['goddess.webp', 'beast.webp'], bg: ['#c4d3d0', '#26170f'], home: 54 },
  { id: 'triangle', p: 3, q: 7, mode: 'rotate', maker: 'triangle' },
];

export function buildPreset(preset, t) {
  return (preset.form === 'tri' ? triMakers : preset.two ? twoMakers : makers)[preset.maker](t);
}

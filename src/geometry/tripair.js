// Two triangular tiles ("Driehoek" form of the two-tile layout). No DOM access.
//
// The rotation group G = pq2 of the {p,q} tiling has the fundamental kite K = T1 + sigma(T1), with
// T1 = (O, V, M) and sigma(y) = -y. A point of the plane is folded into K by G (foldToDomain, mode
// 'rotate'); lying in T1 (upper) or in sigma(T1) (lower) is the same two-colouring of all triangles
// of the tiling that the chessboard uses, and it also works for odd q.
//
// Tile 1 is T1 with its three sides replaced by curves, tile 2 is sigma(T1) with its three sides
// replaced by the same curves. Every side of a triangle borders a triangle of the other kind:
//   side 0 = O->V: T1 borders sigma(T1) directly (identity),
//   side 1 = V->M: T1 borders g(sigma T1), g = rotation about V by 2pi/q with g(M') = M,
//   side 2 = M->O: T1 borders R(sigma T1), R = rotation about O by 2A with R(M') = M.
// So there are three independent curves a (side 0), b (side 1), c (side 2). A curve is written in
// Fermi coordinates around its side geodesic (u from the first corner, d outward, d > 0 outside T1):
// tile 1 gains where d > 0 and tile 2 loses there (its own frame is sigma-reflected, so the same
// curve sits at -d). Each curve is clamped to the bisector triangle of its side (and to the texture
// domain), so curves never cross.
//
// Frames. Tile 1 art lives at the folded point z of an upper point. Tile 2 art lives at sigma(z) of a
// lower point, so both editors show the triangle (O, V, M).

import { foldToDomain } from './tiling.js';
import { translation, rotation, rotationAbout, hdist } from './hyperbolic.js';
import { isPoly, cloneRow, polyUD, densify, pointInside, signedDistance, sdfTable, rowToPoly } from './sidecurve.js';

export const N_TRI = 5; // handles per side
const GRID = 64;
const MARGIN = 0.9;
const VMAX = 1.35; // handles stop at +-1; a preset may carry a curve that goes a bit further (see samples.js)
const cache = new WeakMap();

const sigma = (z) => [z[0], -z[1]];

function midpoint(P0, P1) {
  const T = translation(P0);
  const w = T.inverse().apply(P1);
  const r = Math.hypot(w[0], w[1]);
  const D = 2 * Math.atanh(Math.min(r, 1 - 1e-16));
  const f = r > 0 ? Math.tanh(D / 4) / r : 0;
  return T.apply([w[0] * f, w[1] * f]);
}

/** Per-tiling data: corners, side frames, pair maps, limit tables. */
export function triInfo(t) {
  let o = cache.get(t);
  if (o) return o;
  const O = [0, 0];
  const Mp = sigma(t.M);
  const corners = [[O, t.V], [t.V, t.M], [t.M, O]];
  const angles = [[t.A, t.B], [t.B, Math.PI / 2], [Math.PI / 2, t.A]]; // interior angle at each end
  const R = rotation(2 * t.A);
  let g = rotationAbout(t.V, 2 * t.B);
  if (hdist(g.apply(Mp), t.M) > 1e-6) g = rotationAbout(t.V, -2 * t.B);
  const pair = [null, g, R]; // lower point -> T1 frame neighbour (null = identity)
  const pairInv = [null, g.inverse(), R.inverse()];
  const sides = corners.map(([P0, P1], k) => {
    const L = hdist(P0, P1);
    const m = midpoint(P0, P1);
    const Tm = translation(m);
    const w = Tm.inverse().apply(P1);
    const beta = Math.atan2(w[1], w[0]) - Math.PI / 2;
    const tau = Tm.compose(rotation(beta));
    return { L, tau, tauInv: tau.inverse(), alpha: angles[k] };
  });
  o = { sides, pair, pairInv, R, g, rcap: 0.97 * t.s, lim: [] };
  cache.set(t, o);
  for (let k = 0; k < 3; k++) {
    const sd = sides[k];
    const tab = [];
    for (let i = 0; i <= GRID; i++) {
      const u = i / GRID;
      const s0 = u * sd.L;
      const s1 = (1 - u) * sd.L;
      const b0 = Math.sinh(s0) * Math.tan(sd.alpha[0] / 2);
      const b1 = Math.sinh(s1) * Math.tan(sd.alpha[1] / 2);
      let hi = Math.atanh(Math.min(Math.min(b0, b1), 1 - 1e-9)) * MARGIN;
      const r = (d) => Math.max(Math.hypot(...triPoint(t, k, u, d)), Math.hypot(...triPoint(t, k, u, -d)));
      if (r(hi) > o.rcap) {
        let lo = 0;
        for (let it = 0; it < 40; it++) {
          const mid = (lo + hi) / 2;
          if (r(mid) > o.rcap) hi = mid; else lo = mid;
        }
        hi = lo;
      }
      tab.push(hi);
    }
    o.lim.push(tab);
  }
  return o;
}

/** Disk point of Fermi coordinates (u along side k, d outward distance) in the T1 frame. */
export function triPoint(t, k, u, d) {
  const sd = (cache.get(t) || triInfo(t)).sides[k];
  const s = (u - 0.5) * sd.L;
  const ch = Math.cosh(d);
  const X = Math.sinh(d);
  const Y = ch * Math.sinh(s);
  const Z = ch * Math.cosh(s);
  return sd.tau.apply([X / (1 + Z), Y / (1 + Z)]);
}

/** Fermi coordinates {u, d} of a disk point relative to side k. */
export function triFermi(t, k, y) {
  const sd = triInfo(t).sides[k];
  const w = sd.tauInv.apply(y);
  const n = 1 - (w[0] * w[0] + w[1] * w[1]);
  const X = (2 * w[0]) / n;
  const Y = (2 * w[1]) / n;
  const Z = (1 + w[0] * w[0] + w[1] * w[1]) / n;
  return { u: Math.atanh(Y / Z) / sd.L + 0.5, d: Math.asinh(X) };
}

/** Largest offset (either way) of side k at u. */
export function triLimit(t, k, u) {
  const tab = triInfo(t).lim[k];
  const x = Math.min(Math.max(u, 0), 1) * GRID;
  const i = Math.min(GRID - 1, Math.floor(x));
  const f = x - i;
  return tab[i] * (1 - f) + tab[i + 1] * f;
}

export const triHandleU = (i, n = N_TRI) => (i + 1) / (n + 1);

export const straightTri = (n = N_TRI) => [0, 1, 2].map(() => new Array(n).fill(0));
export const cloneTri = (e) => e.map(cloneRow);
// A row is either handle values (numbers) or a drawn polyline (see sidecurve.js).
export const triStraight = (e) => e.every((r) => (isPoly(r) ? false : r.every((v) => v === 0)));

/** Absolute (u, d) points of a polyline side (v may reach +-VMAX for a converted preset curve). */
export const triPoly = (t, k, row) => polyUD(row, (u) => triLimit(t, k, u), VMAX);

/** Offset d of the curve of side k at u from its normalised handle values v in [-1, 1]. */
export function triOffset(t, k, v, u) {
  const n0 = v.length;
  const d = [0, ...v.map((x, i) => Math.max(-VMAX, Math.min(VMAX, x)) * triLimit(t, k, triHandleU(i, n0))), 0];
  const n = d.length - 1;
  const x = Math.min(Math.max(u, 0), 1) * n;
  const j = Math.min(n - 1, Math.floor(x));
  const f = x - j;
  const m = (i) => {
    const a = Math.max(0, i - 1);
    const b = Math.min(n, i + 1);
    return (d[b] - d[a]) / (b - a);
  };
  const f2 = f * f;
  const f3 = f2 * f;
  const val = (2 * f3 - 3 * f2 + 1) * d[j] + (f3 - 2 * f2 + f) * m(j) + (-2 * f3 + 3 * f2) * d[j + 1] + (f3 - f2) * m(j + 1);
  const lim = triLimit(t, k, u) * Math.min(VMAX, Math.max(1, ...v.map(Math.abs)));
  return Math.max(-lim, Math.min(lim, val));
}

/** Curve of side k as disk points (T1 frame, tile 1). sign -1 gives tile 2 in its sigma frame. */
export function triCurve(t, rows, k, m = 40, sign = 1) {
  if (isPoly(rows[k])) return densify(triPoly(t, k, rows[k])).map(([u, d]) => triPoint(t, k, u, sign * d));
  const pts = [];
  for (let j = 0; j <= m; j++) {
    const u = j / m;
    pts.push(triPoint(t, k, u, sign * triOffset(t, k, rows[k], u)));
  }
  return pts;
}

/** Closed outline of a tile in its own (editor) frame: corner O, side 0 to V, side 1 to M, side 2 to O. */
export function triOutline(t, rows, tile, m = 40) {
  const sign = tile === 0 ? 1 : -1;
  const out = [];
  for (let k = 0; k < 3; k++) out.push(...triCurve(t, rows, k, m, sign).slice(0, -1));
  return out;
}

/** Handle position (disk point in the editor frame of the tile) and its inverse. */
export function triHandlePosition(t, rows, tile, k, i) {
  const n = rows[k].length;
  const u = triHandleU(i, n);
  const sign = tile === 0 ? 1 : -1;
  return triPoint(t, k, u, sign * triOffset(t, k, rows[k], u));
}

/** Normalised value v of handle i of side k when the pointer is at w (editor frame of the tile). */
export function triHandleValueAt(t, tile, k, i, w, n = N_TRI) {
  const u = triHandleU(i, n);
  const f = triFermi(t, k, w);
  const lim = triLimit(t, k, u);
  const d = tile === 0 ? f.d : -f.d;
  return lim > 0 ? Math.max(-1, Math.min(1, d / lim)) : 0;
}

/** Signed excess of the point (u, d) over the curve of side k: positive = the other tile's side of it. */
export function sideE(t, rows, k, upper, u, d) {
  if (isPoly(rows[k])) {
    const pts = triPoly(t, k, rows[k]);
    const L = triInfo(t).sides[k].L;
    const uu = Math.min(1, Math.max(0, u));
    return upper ? signedDistance(pts, L, uu, d) : -signedDistance(pts, L, uu, -d);
  }
  const off = triOffset(t, k, rows[k], u);
  return upper ? d - off : d + off;
}

/**
 * Which tile owns the plane point x, and where its art is sampled.
 * Returns {tile, w, side}: tile 0 samples tile 1 art at w (T1 frame), tile 1 samples tile 2 art at w
 * (sigma frame, so also in the T1-shaped triangle). side = the side whose curve decided (-1 = none).
 */
export function ownerTri(t, rows, x) {
  const o = triInfo(t);
  const z = foldToDomain(t, 'rotate', x).z;
  const upper = z[1] >= 0;
  const zs = upper ? z : sigma(z);
  let beyond = -1;
  let best = -Infinity;
  for (let k = 0; k < 3; k++) {
    const { u, d } = triFermi(t, k, zs);
    if (u < 0 || u > 1) continue;
    // upper: beyond when d > off (tile 1 lost the sliver); lower: beyond when d > -off
    const e = sideE(t, rows, k, upper, u, d);
    if (e > 0 && e > best) { best = e; beyond = k; }
  }
  if (upper) {
    if (beyond < 0) return { tile: 0, w: z, side: -1 };
    const pi = o.pairInv[beyond];
    return { tile: 1, w: sigma(pi ? pi.apply(z) : z), side: beyond };
  }
  if (beyond < 0) return { tile: 1, w: zs, side: -1 };
  const pr = o.pair[beyond];
  return { tile: 0, w: pr ? pr.apply(z) : z, side: beyond };
}

/** Is y (editor frame) inside the shape of tile 0 or 1? Used by tests. */
export function inTriShape(t, rows, tile, y, tol = 1e-9) {
  const sign = tile === 0 ? 1 : -1;
  for (let k = 0; k < 3; k++) {
    const { u, d } = triFermi(t, k, y);
    if (u < -tol || u > 1 + tol) {
      if (d > tol) return false;
      continue;
    }
    const uc = Math.min(Math.max(u, 0), 1);
    if (isPoly(rows[k])) {
      const pts = triPoly(t, k, rows[k]);
      if (sign > 0 ? !pointInside(pts, uc, d) : pointInside(pts, uc, -d)) return false;
      continue;
    }
    if (d > sign * triOffset(t, k, rows[k], uc) + tol) return false;
  }
  return true;
}

export const TRI_TAB = 128; // samples per side in the offset table handed to the shader
export const SDF_W = 512; // polyline sides: signed distance texture, SDF_W columns (u) by SDF_H rows (d) per side
export const SDF_H = 256;

/** Uniform values for the triangle form shader (offset tables, side frames, pair maps). */
export function triUniforms(t, rows) {
  const o = triInfo(t);
  const A = new Float32Array(6);
  const B = new Float32Array(6);
  const L = new Float32Array(3);
  const off = new Float32Array(3 * (TRI_TAB + 1));
  const poly = new Float32Array(3);
  const dmax = new Float32Array(3);
  const sdf = new Float32Array(3 * SDF_W * SDF_H);
  for (let k = 0; k < 3; k++) {
    const sd = o.sides[k];
    A.set(sd.tauInv.a, 2 * k);
    B.set(sd.tauInv.b, 2 * k);
    L[k] = sd.L;
    if (isPoly(rows[k])) {
      let lm = 0;
      for (let i = 0; i <= GRID; i++) lm = Math.max(lm, triLimit(t, k, i / GRID));
      poly[k] = 1;
      dmax[k] = lm * VMAX * 1.05 + 0.02;
      sdf.set(sdfTable(densify(triPoly(t, k, rows[k]), 0.01, 0.02), sd.L, dmax[k], SDF_W, SDF_H), k * SDF_W * SDF_H);
    } else {
      for (let i = 0; i <= TRI_TAB; i++) off[k * (TRI_TAB + 1) + i] = triOffset(t, k, rows[k], i / TRI_TAB);
      dmax[k] = 1;
    }
  }
  const gi = o.g.inverse();
  return { uTriA: A, uTriB: B, uTriL: L, uTriOff: off, uTriPoly: poly, uTriDmax: dmax, triSdf: rows.some(isPoly) ? sdf : null, uGa: o.g.a, uGb: o.g.b, uGia: gi.a, uGib: gi.b };
}

/** A row with more than N_TRI values (a preset's fine curve) as N_TRI handle values on the same curve. */
export function triResample(t, k, row) {
  if (row.length === N_TRI) return row.slice();
  return Array.from({ length: N_TRI }, (_, i) => {
    const u = triHandleU(i, N_TRI);
    const lim = triLimit(t, k, u);
    return lim > 0 ? Math.max(-1, Math.min(1, triOffset(t, k, row, u) / lim)) : 0;
  });
}

/** A numeric row (any length) as a polyline on the same curve, so editing it keeps its detail. */
export function triToPoly(t, k, row, count = 96) {
  const lim = (u) => triLimit(t, k, u);
  const off = (u) => (lim(u) > 0 ? triOffset(t, k, row, u) / lim(u) : 0);
  return rowToPoly(off, count);
}

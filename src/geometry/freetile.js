// Free sides: tile sides that may run anywhere as long as the tiling stays valid. No DOM access.
//
// A free side is stored as {free: [[x, y], ...]}: points of the disk in the frame of tile 1 (the
// absolute frame in which the plain tile is drawn), between the two corners of the side, which are
// implied. Neighbouring points are joined by hyperbolic geodesics, so the images of a side under the
// symmetry group are exact. {free: []} is the straight (geodesic) side. Nothing limits how far a side
// goes except validity: it must not cross itself or any image of any side under the group (touching in
// the shared corners is fine) and it must stay inside the texture domain.
//
// Three forms (the same three as the old limited sides):
//   'poly'  two tiles, polygon form (q even). Sides k = 0..p-1 from V_k to V_{k+1}. Group H.
//   'tri'   two tiles, triangle form. Sides a = O->V, b = V->M, c = M->O. Group pq2.
//   'one'   one tile, rotate mode. One stored side (side 0, V_0 -> V_1, antisymmetric under the half
//           turn about its midpoint M), the others are its rotations. Group pq2.
//
// Model. The tile outlines in the plane are polygons Q_0 (tile 1) and Q_1 (tile 2, 'poly' and 'tri'
// only); the plane is tiled by the images u(Q_k), u in the group. The art of tile k lives in an
// editor frame: w = A_k(u(x)) for the u that puts x into Q_k. P_k = A_k(Q_k) is the outline as the
// visitor sees it. A world point x is folded into the fundamental domain D with the usual fold
// (z = g(x)); the owner is then found among a short list of maps m = A_k o u: the point belongs
// to tile k when m(z) lies inside P_k. The list holds every group element for which u(D) can meet Q_k.
// The shader (render.js shadeFree) does the very same thing with the same list, so JS and GPU agree.

import { foldToDomain, enumerateElements } from './tiling.js';
import { Iso, hdist, hnorm, rotation, geodesicSample, translation } from './hyperbolic.js';
import { point, reflect, halfTurn, edgeCurve, makeTwoTiling } from './twotile.js';
import { triCurve } from './tripair.js';

export const FREE_N = 1024; // texels of the signed distance picture of one tile, per side
export const FREE_CAP = 192; // most candidate maps per tile kind
export const FREE_S = 0.95; // half size of the texture domain when a side needs more room than the old s

const cache = new WeakMap();
const sigma = (z) => [z[0], -z[1]];

/** The tiling with the texture domain widened to FREE_S (the art is rescaled by the app when this is switched on). */
export const makeFreeTiling = (p, q) => ({ ...makeTwoTiling(p, q), s: FREE_S });

export const isFree = (row) => !!row && !Array.isArray(row) && Array.isArray(row.free);
export const cloneFree = (row) => ({ free: row.free.map((p) => [p[0], p[1]]) });
export const straightFree = (n) => Array.from({ length: n }, () => ({ free: [] }));
export const anyFree = (rows) => rows.some(isFree);
export const freeRows = (rows) => rows.map(cloneFree);

export const formOf = (mode, shapedTri) => (mode === 'rotate' ? 'one' : shapedTri ? 'tri' : 'poly');
export const sideCount = (t, form) => (form === 'tri' ? 3 : t.p);

// ---------------------------------------------------------------------------------------------
// small plane helpers (disk coordinates, Euclidean arithmetic)

const sinh2h = (a, b) => {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return (dx * dx + dy * dy) / ((1 - a[0] * a[0] - a[1] * a[1]) * (1 - b[0] * b[0] - b[1] * b[1]));
}; // sinh^2 (d/2): monotone in the hyperbolic distance, no transcendental functions

/** Even-odd test of a closed polygon (list of points, last joins the first). */
export function inPoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function polyArea(poly) {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  return a / 2;
}

const bbox = (pts) => {
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (const p of pts) {
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
  }
  return [x0, y0, x1, y1];
};

/** Points of a side from corner P0 to corner P1 through the stored points, geodesic pieces, dense. */
export function denseSide(P0, mid, P1) {
  const ctl = [P0, ...mid, P1];
  const out = [P0];
  for (let i = 1; i < ctl.length; i++) {
    const a = ctl[i - 1];
    const b = ctl[i];
    const h = hdist(a, b);
    const e = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const n = Math.max(1, Math.ceil(Math.max(h / 0.04, e / 0.012)));
    const seg = n === 1 ? [a, b] : geodesicSample(a, b, n);
    for (let j = 1; j <= n; j++) out.push(seg[j]);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// forms: corners, frames, outlines

function frame(t, form) {
  let o = cache.get(t);
  if (!o) { o = {}; cache.set(t, o); }
  if (o[form]) return o[form];
  const O = [0, 0];
  let f;
  if (form === 'tri') {
    f = {
      corners: [[O, t.V], [t.V, t.M], [t.M, O]],
      A1: t.reflOV,
      mode: 'rotate',
      cD: [Math.tanh(t.dv / 4), 0],
      kinds: 2,
    };
    f.rD = Math.max(...[O, t.M, t.V, sigma(t.M)].map((c) => hdist(f.cD, c)));
  } else {
    const corners = [];
    for (let k = 0; k < t.p; k++) corners.push([point(t, k, 0, 0), point(t, k, 1, 0)]);
    f = { corners, mode: form === 'one' ? 'rotate' : 'two', kinds: form === 'one' ? 1 : 2 };
    if (form === 'poly') {
      f.A1 = t.reflOV.compose(t.sideRefl[0]);
      f.cD = t.M;
      f.rD = Math.max(...corners.map((c) => hdist(t.M, c[0])));
    } else {
      f.cD = [Math.tanh(t.dv / 4), 0];
      f.rD = Math.max(...[O, t.M, t.V, sigma(t.M)].map((c) => hdist(f.cD, c)));
    }
  }
  o[form] = f;
  return f;
}

/** Corner pairs [start, end] of the stored sides of a form. */
export const corners = (t, form) => frame(t, form).corners;

/** Rotate the stored points of side 0 into side k (one tile). */
export const rotatePts = (t, k, pts) => {
  const R = rotation(2 * t.A * k);
  return pts.map((p) => R.apply(p));
};

/** Stored points of every side from the rows (for 'one': the one stored side, rotated). */
function sidePoints(t, form, rows) {
  if (form === 'one') return Array.from({ length: t.p }, (_, k) => rotatePts(t, k, rows[0].free));
  return rows.map((r) => r.free);
}

/**
 * Everything the owner test needs for one set of free sides: dense curves, the outlines of both
 * tiles (absolute Q_k and editor P_k), the frames A_k and the candidate maps.
 */
export function freeGeom(t, form, rows) {
  const f = frame(t, form);
  const pts = sidePoints(t, form, rows);
  const curves = f.corners.map(([a, b], k) => denseSide(a, pts[k], b));
  const P0 = [];
  for (const c of curves) P0.push(...c.slice(0, -1));
  let P1 = null;
  if (form === 'poly') {
    P1 = [];
    for (let j = 0; j < t.p; j++) {
      const k = t.p - 1 - j;
      P1.push(...curves[k].map((z) => sigma(reflect(t, k, z))).reverse().slice(0, -1));
    }
  } else if (form === 'tri') {
    P1 = [];
    const maps = [t.reflOV, t.reflVM, t.reflOM];
    for (let k = 0; k < 3; k++) P1.push(...curves[k].map((z) => maps[k].apply(z)).slice(0, -1));
  }
  const A1 = f.A1 || null;
  const Q1 = P1 ? P1.map((z) => A1.inverse().apply(z)) : null;
  return { t, form, rows, f, curves, P: [P0, P1], Q: [P0, Q1], A: [Iso.identity(), A1], cand: null, box: null };
}

/** Closed outline of a tile in the frame the visitor draws it in. */
export const freeOutline = (g, tile) => g.P[tile] || g.P[0];

// ---------------------------------------------------------------------------------------------
// group elements (cached per tiling and mode, grown on demand)

function elementsWithin(t, mode, rmax) {
  let o = cache.get(t);
  if (!o) { o = {}; cache.set(t, o); }
  const key = 'els-' + mode;
  if (!o[key] || o[key].rmax < rmax) {
    const r = Math.max(rmax, o[key] ? o[key].rmax * 1.3 : 0, 2);
    o[key] = { rmax: r, list: enumerateElements(t, mode, r, 30000), cut: new Map() };
  }
  const lst = o[key].list;
  let n = 0;
  while (n < lst.length && hnorm(lst[n].apply([0, 0])) <= rmax) n++;
  return lst.slice(0, n);
}

// ---------------------------------------------------------------------------------------------
// candidate maps

/** Candidate maps of tile kind k: every u with u(D) possibly meeting Q_k, composed with A_k. */
export function candidates(g, kind) {
  if (!g.cand) g.cand = [null, null];
  if (g.cand[kind]) return g.cand[kind];
  const { t, f } = g;
  const Q = g.Q[kind];
  if (!Q) return (g.cand[kind] = []);
  let rq = 0;
  for (const p of Q) rq = Math.max(rq, hnorm(p));
  const els = elementsWithin(t, f.mode, rq + f.rD + hnorm(f.cD) + 0.1);
  const margin = f.rD + 0.03;
  const thr = Math.sinh(margin / 2) ** 2;
  const cx = Q.reduce((a, p) => a + p[0], 0) / Q.length;
  const cy = Q.reduce((a, p) => a + p[1], 0) / Q.length;
  const out = [];
  for (const u of els) {
    const c = u.apply(f.cD);
    let hit = inPoly(Q, c[0], c[1]);
    if (!hit) {
      for (const p of Q) {
        if (sinh2h(c, p) <= thr) { hit = true; break; }
      }
    }
    if (hit) out.push({ u, d: sinh2h(c, [cx, cy]) });
  }
  out.sort((a, b) => a.d - b.d);
  g.cand[kind] = out.map((e) => g.A[kind].compose(e.u));
  return g.cand[kind];
}

function boxes(g) {
  if (!g.box) g.box = g.P.map((p) => (p ? bbox(p) : null));
  return g.box;
}

/**
 * Which tile owns the world point x, and where its art is: {tile, w, ok}. w is in the editor frame of
 * the tile (disk units). tile -1: no candidate holds the point (it sits on a boundary).
 */
export function ownerFree(g, x) {
  const { z, ok } = foldToDomain(g.t, g.f.mode, x);
  const bb = boxes(g);
  for (let kind = 0; kind < g.f.kinds; kind++) {
    const P = g.P[kind];
    const b = bb[kind];
    for (const m of candidates(g, kind)) {
      const w = m.apply(z);
      if (w[0] < b[0] || w[0] > b[2] || w[1] < b[1] || w[1] > b[3]) continue;
      if (inPoly(P, w[0], w[1])) return { tile: kind, w, ok };
    }
  }
  return { tile: -1, w: z, ok };
}

/** Every (tile, w) that holds x, by brute force over the group elements (no fold, no short list). Tests. */
export function ownersBrute(g, x) {
  const { t, f } = g;
  let rq = 0;
  for (const P of g.Q) if (P) for (const p of P) rq = Math.max(rq, hnorm(p));
  const els = elementsWithin(t, f.mode, hnorm(x) + rq + 0.1);
  const out = [];
  for (const u of els) {
    const y = u.apply(x);
    for (let kind = 0; kind < f.kinds; kind++) {
      if (inPoly(g.Q[kind], y[0], y[1])) out.push({ tile: kind, w: g.A[kind].apply(y) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// validity

const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const EPS = 1e-10;

function segsTouch(a, b, c, d) {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (((o1 > EPS && o2 < -EPS) || (o1 < -EPS && o2 > EPS)) && ((o3 > EPS && o4 < -EPS) || (o3 < -EPS && o4 > EPS))) return true;
  const on = (p, q, r) => Math.abs(orient(p, q, r)) <= EPS
    && r[0] >= Math.min(p[0], q[0]) - 1e-9 && r[0] <= Math.max(p[0], q[0]) + 1e-9
    && r[1] >= Math.min(p[1], q[1]) - 1e-9 && r[1] <= Math.max(p[1], q[1]) + 1e-9;
  return on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b);
}

const same = (a, b, tol = 1e-7) => Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol;

/** Do the polylines A and B meet anywhere but in a shared end corner? self: A is B (adjacent pieces are fine). */
export function polylinesMeet(A, B, self = false) {
  const bA = bbox(A);
  const bB = bbox(B);
  if (bA[0] > bB[2] + 1e-9 || bB[0] > bA[2] + 1e-9 || bA[1] > bB[3] + 1e-9 || bB[1] > bA[3] + 1e-9) return false;
  const nA = A.length - 1;
  const nB = B.length - 1;
  for (let i = 0; i < nA; i++) {
    const a0 = A[i]; const a1 = A[i + 1];
    const ax0 = Math.min(a0[0], a1[0]) - 1e-9; const ax1 = Math.max(a0[0], a1[0]) + 1e-9;
    const ay0 = Math.min(a0[1], a1[1]) - 1e-9; const ay1 = Math.max(a0[1], a1[1]) + 1e-9;
    for (let j = self ? i + 2 : 0; j < nB; j++) {
      const b0 = B[j]; const b1 = B[j + 1];
      if (Math.max(b0[0], b1[0]) < ax0 || Math.min(b0[0], b1[0]) > ax1 || Math.max(b0[1], b1[1]) < ay0 || Math.min(b0[1], b1[1]) > ay1) continue;
      if (!segsTouch(a0, a1, b0, b1)) continue;
      // two end pieces that leave the same corner may share that corner
      const cornerPair = (i === 0 && j === 0 && same(A[0], B[0])) || (i === 0 && j === nB - 1 && same(A[0], B[nB]))
        || (i === nA - 1 && j === 0 && same(A[nA], B[0])) || (i === nA - 1 && j === nB - 1 && same(A[nA], B[nB]));
      if (cornerPair) {
        // only the corner itself may be shared: the pieces must not run along each other
        const c = i === 0 && (j === 0 ? same(A[0], B[0]) : same(A[0], B[nB])) ? A[0] : A[nA];
        const da = same(a0, c) ? a1 : a0;
        const db = same(b0, c) ? b1 : b0;
        const cr = Math.abs(orient(c, da, db));
        const l = Math.hypot(da[0] - c[0], da[1] - c[1]) * Math.hypot(db[0] - c[0], db[1] - c[1]);
        const dot = (da[0] - c[0]) * (db[0] - c[0]) + (da[1] - c[1]) * (db[1] - c[1]);
        if (!(cr < 1e-9 * l && dot > 0)) continue;
      }
      return true;
    }
  }
  return false;
}

function discOf(c) {
  let mx = 0; let my = 0;
  for (const p of c) { mx += p[0]; my += p[1]; }
  const m = [mx / c.length, my / c.length];
  let best = c[0]; let bd = Infinity;
  for (const p of c) { const d = sinh2h(m, p); if (d < bd) { bd = d; best = p; } }
  let r = 0;
  for (const p of c) r = Math.max(r, hdist(best, p));
  return { c: best, r };
}

/** Does the image of curve B under u coincide with curve A as a set (the half turn of a one-tile side)? */
function sameSet(A, Bt) {
  const near = (p, L) => {
    let m = Infinity;
    for (let i = 1; i < L.length; i++) {
      const a = L[i - 1]; const b = L[i];
      const vx = b[0] - a[0]; const vy = b[1] - a[1];
      const l2 = vx * vx + vy * vy;
      const tt = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)) : 0;
      m = Math.min(m, Math.hypot(p[0] - a[0] - tt * vx, p[1] - a[1] - tt * vy));
    }
    return m;
  };
  const pick = [0, 0.13, 0.31, 0.5, 0.69, 0.87, 1].map((f) => Bt[Math.round(f * (Bt.length - 1))]);
  return pick.every((p) => near(p, A) < 1e-4);
}

/**
 * Check a set of free sides. Returns {ok, reason, msg}. reason: 'cross' (a side meets itself, another
 * side or an image of a side under the group), 'far' (a side leaves the texture domain), 'turn' (the
 * outline of tile 1 runs the wrong way round), 'many' (too many group images touch the tile for the
 * renderer), 'cover' (the two tiles do not fill the plane exactly once).
 */
export function validateFree(g, { s = g.t.s, cover = 80 } = {}) {
  const { t, f, curves } = g;
  const lim = 0.97 * s;
  for (const P of g.P) {
    if (!P) continue;
    for (const p of P) if (Math.abs(p[0]) > lim || Math.abs(p[1]) > lim) return { ok: false, reason: 'far' };
  }
  if (polyArea(g.P[0]) <= 0) return { ok: false, reason: 'turn' };
  const orbit = g.form === 'one' ? [curves[0]] : curves;
  for (const c of orbit) if (polylinesMeet(c, c, true)) return { ok: false, reason: 'cross' };
  const discs = orbit.map(discOf);
  let rho = 0;
  for (let i = 0; i < orbit.length; i++) {
    for (let j = i; j < orbit.length; j++) rho = Math.max(rho, hnorm(discs[i].c) + hnorm(discs[j].c) + discs[i].r + discs[j].r);
  }
  const els = elementsWithin(t, f.mode, rho + 0.05);
  for (let i = 0; i < orbit.length; i++) {
    for (let j = i; j < orbit.length; j++) {
      const lim2 = discs[i].r + discs[j].r + 0.02;
      for (const u of els) {
        const isId = Math.abs(u.a[0] - 1) < 1e-9 && Math.abs(u.a[1]) < 1e-9 && Math.abs(u.b[0]) + Math.abs(u.b[1]) < 1e-9 && !u.flip;
        if (isId && i === j) continue;
        if (hdist(u.apply(discs[j].c), discs[i].c) > lim2) continue;
        const B = orbit[j].map((p) => u.apply(p));
        if (sameSet(orbit[i], B)) continue;
        if (polylinesMeet(orbit[i], B)) return { ok: false, reason: 'cross' };
      }
    }
  }
  for (let kind = 0; kind < f.kinds; kind++) {
    if (candidates(g, kind).length > FREE_CAP) return { ok: false, reason: 'many' };
  }
  if (cover > 0 && !coversPlane(g, cover)) return { ok: false, reason: 'cover' };
  return { ok: true };
}

/** Every one of a fixed pseudo random set of points of the disk is held by exactly one tile (one tile: p copies). */
export function coversPlane(g, count = 80) {
  const want = g.form === 'one' ? g.t.p : 1;
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const bb = boxes(g);
  for (let i = 0; i < count; i++) {
    const r = 0.1 + 0.8 * Math.sqrt(rnd());
    const a = rnd() * 2 * Math.PI;
    const x = [r * Math.cos(a), r * Math.sin(a)];
    const { z } = foldToDomain(g.t, g.f.mode, x);
    let n = 0;
    for (let kind = 0; kind < g.f.kinds; kind++) {
      const b = bb[kind];
      for (const m of candidates(g, kind)) {
        const w = m.apply(z);
        if (w[0] < b[0] || w[0] > b[2] || w[1] < b[1] || w[1] > b[3]) continue;
        if (inPoly(g.P[kind], w[0], w[1])) n++;
      }
    }
    if (n !== want) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// converting the old rows into free rows

function simplifyPts(pts, eps) {
  if (pts.length < 3) return pts;
  const a = pts[0];
  const b = pts[pts.length - 1];
  let imax = -1; let dmax = eps;
  const vx = b[0] - a[0]; const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const tt = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)) : 0;
    const d = Math.hypot(p[0] - a[0] - tt * vx, p[1] - a[1] - tt * vy);
    if (d > dmax) { dmax = d; imax = i; }
  }
  if (imax < 0) return [a, b];
  return [...simplifyPts(pts.slice(0, imax + 1), eps).slice(0, -1), ...simplifyPts(pts.slice(imax), eps)];
}

/** A dense curve (from corner to corner) as the stored interior points of a free row. */
export function freeFromCurve(curve, eps = 2e-4, cap = 300) {
  let e = eps;
  let s = simplifyPts(curve, e);
  while (s.length - 2 > cap) { e *= 1.5; s = simplifyPts(curve, e); }
  return { free: s.slice(1, -1).map((p) => [p[0], p[1]]) };
}

/** Make the stored points of a one-tile side antisymmetric: first half, midpoint, half turned second half. */
export function oneSide(t, half) {
  const h0 = (z) => halfTurn(t, 0, z);
  return { free: [...half.map((p) => [p[0], p[1]]), [t.M[0], t.M[1]], ...half.slice().reverse().map((p) => h0(p))] };
}

/**
 * Rows of the old kinds (handle values, [u, v] polylines) as free rows. t0 is the tiling the rows were
 * made for (its texture domain decides the old room). Free rows stay as they are.
 */
export function toFreeRows(t0, form, rows) {
  if (form === 'tri') return rows.map((r, k) => (isFree(r) ? cloneFree(r) : freeFromCurve(triCurve(t0, rows, k, 48))));
  if (form === 'one') {
    let r0;
    if (isFree(rows[0])) r0 = cloneFree(rows[0]);
    else {
      const c = edgeCurve(t0, rows, 0, 64);
      let im = 0;
      c.forEach((z, i) => { if (Math.hypot(z[0] - t0.M[0], z[1] - t0.M[1]) < Math.hypot(c[im][0] - t0.M[0], c[im][1] - t0.M[1])) im = i; });
      r0 = oneSide(t0, freeFromCurve(c.slice(0, im + 1)).free); // first half to the midpoint, the rest follows
    }
    return Array.from({ length: t0.p }, (_, k) => ({ free: rotatePts(t0, k, r0.free) }));
  }
  return rows.map((r, k) => (isFree(r) ? cloneFree(r) : freeFromCurve(edgeCurve(t0, rows, k, 48))));
}

// ---------------------------------------------------------------------------------------------
// data for the shader

/**
 * Signed distance picture of a closed polygon in the square [-s, s]^2: N x N texels, row 0 on top
 * (y = +s), value in disk units, positive outside, exact sign everywhere, exact distance within
 * `reach` of the outline and clamped to +-reach further away.
 */
export function rasterSdf(poly, s, N = FREE_N, out = null, rowOffset = 0) {
  const tex = (2 * s) / N;
  const reach = 4 * tex;
  const buf = out || new Float32Array(N * N);
  const base = rowOffset * N;
  const dist = new Float32Array(N * N).fill(reach * reach);
  const rows = Array.from({ length: N }, () => []);
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const ax = (a[0] / s + 1) * 0.5 * N - 0.5; const ay = (1 - a[1] / s) * 0.5 * N - 0.5; // texel coordinates of the centres
    const bx = (b[0] / s + 1) * 0.5 * N - 0.5; const by = (1 - b[1] / s) * 0.5 * N - 0.5;
    const rt = 4;
    const c0 = Math.max(0, Math.floor(Math.min(ax, bx) - rt)); const c1 = Math.min(N - 1, Math.ceil(Math.max(ax, bx) + rt));
    const r0 = Math.max(0, Math.floor(Math.min(ay, by) - rt)); const r1 = Math.min(N - 1, Math.ceil(Math.max(ay, by) + rt));
    const vx = bx - ax; const vy = by - ay;
    const l2 = vx * vx + vy * vy;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        let tt = l2 > 0 ? ((c - ax) * vx + (r - ay) * vy) / l2 : 0;
        tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
        const dx = c - ax - tt * vx; const dy = r - ay - tt * vy;
        const d2 = (dx * dx + dy * dy) * tex * tex;
        if (d2 < dist[r * N + c]) dist[r * N + c] = d2;
      }
    }
    // scan line crossings (row centres at integer texel coordinates)
    const ra = Math.max(0, Math.ceil(Math.min(ay, by))); const rb = Math.min(N - 1, Math.floor(Math.max(ay, by)));
    for (let r = ra; r <= rb; r++) {
      if ((ay > r) === (by > r)) continue;
      rows[r].push(ax + ((r - ay) * (bx - ax)) / (by - ay));
    }
  }
  for (let r = 0; r < N; r++) {
    const xs = rows[r].sort((p, q) => p - q);
    let j = 0;
    for (let c = 0; c < N; c++) {
      while (j < xs.length && xs[j] <= c) j++;
      const d = Math.sqrt(dist[r * N + c]);
      buf[base + r * N + c] = j % 2 === 1 ? -d : d;
    }
  }
  return buf;
}

/** Maps as texels: two RGBA32F texels per map ((a, b) and (flip)), kind 0 on row 0, kind 1 on row 1. */
export function packCandidates(g) {
  const out = new Float32Array(2 * FREE_CAP * 2 * 4);
  const n = [0, 0];
  for (let kind = 0; kind < 2; kind++) {
    const list = g.f.kinds > kind ? candidates(g, kind) : [];
    n[kind] = Math.min(list.length, FREE_CAP);
    for (let i = 0; i < n[kind]; i++) {
      const m = list[i];
      const o = (kind * 2 * FREE_CAP + 2 * i) * 4;
      out[o] = m.a[0]; out[o + 1] = m.a[1]; out[o + 2] = m.b[0]; out[o + 3] = m.b[1];
      out[o + 4] = m.flip ? 1 : 0;
    }
  }
  return { data: out, n };
}

/** Everything the renderer needs: signed distance pictures of both tile outlines, the maps and the counts. */
export function freeShaderData(g, s = g.t.s) {
  const N = FREE_N;
  const sdf = new Float32Array(N * N * 2);
  rasterSdf(g.P[0], s, N, sdf, 0);
  if (g.P[1]) rasterSdf(g.P[1], s, N, sdf, N);
  else sdf.fill((8 * s) / N, N * N);
  const { data, n } = packCandidates(g);
  return { sdf, cand: data, n, kinds: g.f.kinds, mode: g.f.mode, s };
}

// ---------------------------------------------------------------------------------------------
// editing helpers (the editors show tile 2 in a mirrored frame)

/** Point at fraction f (of the hyperbolic length) along the geodesic from a to b. */
export function geoAt(a, b, f) {
  if (f <= 0) return [a[0], a[1]];
  if (f >= 1) return [b[0], b[1]];
  const tr = translation(a);
  const w = tr.inverse().apply(b);
  const d = hnorm(w);
  const ang = Math.atan2(w[1], w[0]);
  const r = Math.tanh((d * f) / 2);
  return tr.apply([r * Math.cos(ang), r * Math.sin(ang)]);
}
/**
 * Map between the absolute frame of tile 1 (where rows live) and the frame an editor shows for a side:
 * tile 1 as it is, tile 2 mirrored across the side (polygon form: also flipped, as the editor draws it).
 */
export function editMap(t, form, tile, k) {
  if (!tile || form === 'one') return { toEd: (z) => z, toAbs: (z) => z };
  if (form === 'tri') {
    const m = [t.reflOV, t.reflVM, t.reflOM][k];
    const f = (z) => m.apply(z);
    return { toEd: f, toAbs: f };
  }
  return { toEd: (z) => sigma(reflect(t, k, z)), toAbs: (w) => reflect(t, k, sigma(w)) };
}

export const freeStraightRows = (t, form) => straightFree(form === 'tri' ? 3 : t.p);
export const freeIsStraight = (rows) => rows.every((r) => r.free.length === 0);

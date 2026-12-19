// Two alternating tiles ("chessboard") with freely shaped shared edges. No DOM access.
//
// The group is the orientation preserving half H of the reflection group of the p-gon P (q even).
// Folding a point x into P with reflections gives z and the parity of the number of reflections:
// even = tile 1, odd = tile 2. Without shaped edges tile 1 is P itself in every even copy and tile 2
// is P in every odd copy.
//
// A shaped edge is a curve c_k from corner V_k to corner V_{k+1} of side k, written in Fermi
// coordinates around the side geodesic (u along the side, 0..1, d = signed distance, d > 0 outward).
// It is a single-valued function d(u), so it cannot cross itself, and it is clamped to the kite
// "triangle (O, V_k, V_k+1) plus its reflection in side k", so different edges never meet except in
// the corners. The curve of an edge is stored for the even tile (tile 1): tile 1 is the region
// inside c_k near side k; its neighbour across side k (tile 2) gets the rest.
//
// Frames. Tile 1 art lives in the "even frame" E: the folded point z of an even copy. Tile 2 art
// lives in the frame S o R_k: for a point of an odd copy with folded point z in the wedge of side k,
// the neighbour across side k is even and sees the point at R_k(z) (R_k = reflection in side k).
// The tile 2 editor is shown with one fixed extra reflection (y -> -y) so that neither tile looks
// mirrored to the visitor; side k of tile 1 is then side p-1-k of tile 2 (and u runs backwards).

import { makeTiling, foldToDomain } from './tiling.js';
import { translation, rotation, hdist } from './hyperbolic.js';
import { isPoly, cloneRow, polyUD, densify, pointInside } from './sidecurve.js';

export const N_HANDLES = 3; // handles per shared edge of two tiles
// One tile (rotate mode): every side carries the same curve, antisymmetric around the side midpoint.
// ONE_FREE handles per half side are free, the middle handle is fixed at 0, so N_ONE = 2 * ONE_FREE + 1.
export const ONE_FREE = 2;
export const N_ONE = 2 * ONE_FREE + 1;
const MARGIN = 0.9; // a handle at +-1 sits at this fraction of the room the kite allows
const GRID = 64;
const cache = new WeakMap();

const sigma = (z) => [z[0], -z[1]];

/** Tiling for two-tile mode: a wider texture domain so that bulges into the neighbour fit. */
export function makeTwoTiling(p, q) {
  const t = makeTiling(p, q);
  const s = Math.min(0.95, Math.max(t.s, 0.95 * Math.tanh(t.dm)));
  return { ...t, s, s1: t.s };
}

export const straightEdges = (p, n = N_HANDLES) => Array.from({ length: p }, () => new Array(n).fill(0));
export const oneStraight = (p) => straightEdges(p, N_ONE);
export const cloneEdges = (e) => e.map(cloneRow);
// A row is either handle values (numbers) or a drawn polyline (see sidecurve.js).
export const edgesStraight = (e) => e.every((r) => (isPoly(r) ? false : r.every((v) => v === 0)));

/** Reflection in side k as a circle inversion (exact same arithmetic as the shader). */
export function reflect(t, k, z) {
  const c = t.sideCentres[k];
  const dx = z[0] - c[0];
  const dy = z[1] - c[1];
  const f = t.rc2 / (dx * dx + dy * dy);
  return [c[0] + dx * f, c[1] + dy * f];
}

function info(t) {
  let o = cache.get(t);
  if (o) return o;
  const L = 2 * hdist(t.M, t.V);
  const tau = [];
  const tauInv = [];
  for (let k = 0; k < t.p; k++) {
    const g = rotation((2 * k + 1) * t.A).compose(translation([t.rm, 0]));
    tau.push(g);
    tauInv.push(g.inverse());
  }
  const tanB = Math.tan(t.B);
  const dTri = (u) => {
    const h = Math.min(Math.sinh(u * L), Math.sinh((1 - u) * L)) * tanB;
    return Math.atanh(Math.min(h, 1 - 1e-9));
  };
  o = { L, tau, tauInv, dTri, rcap: 0.97 * t.s, outTab: null };
  cache.set(t, o);
  // room towards the neighbour: limited by the kite and by the texture domain
  const tab = [];
  for (let i = 0; i <= GRID; i++) {
    const u = i / GRID;
    let hi = dTri(u) * MARGIN;
    const r = (d) => Math.hypot(...point(t, 0, u, d));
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
  o.outTab = tab;
  return o;
}

/** Disk point of Fermi coordinates (u along side k, d outward distance). */
export function point(t, k, u, d) {
  const o = cache.get(t) || info(t);
  const s = (u - 0.5) * o.L;
  const ch = Math.cosh(d);
  const X = Math.sinh(d);
  const Y = ch * Math.sinh(s);
  const Z = ch * Math.cosh(s);
  return o.tau[k].apply([X / (1 + Z), Y / (1 + Z)]);
}

/** Fermi coordinates {u, d} of a disk point relative to side k. */
export function fermi(t, k, y) {
  const o = info(t);
  const w = o.tauInv[k].apply(y);
  const n = 1 - (w[0] * w[0] + w[1] * w[1]);
  const X = (2 * w[0]) / n;
  const Y = (2 * w[1]) / n;
  const Z = (1 + w[0] * w[0] + w[1] * w[1]) / n;
  return { u: Math.atanh(Y / Z) / o.L + 0.5, d: Math.asinh(X) };
}

/** Largest outward offset at u (towards the neighbour) and largest inward offset (into the tile). */
export function limitOut(t, u) {
  const o = info(t);
  const x = Math.min(Math.max(u, 0), 1) * GRID;
  const i = Math.min(GRID - 1, Math.floor(x));
  const f = x - i;
  return o.outTab[i] * (1 - f) + o.outTab[i + 1] * f;
}
// What tile 1 gives up inward, tile 2 gains outward in its own frame (a mirror image), so the
// same texture-domain cap applies: the kite is symmetric in u, so the table is the same.
export function limitIn(t, u) {
  return limitOut(t, u);
}

export const handleU = (i, n = N_HANDLES) => (i + 1) / (n + 1);

/** Offsets d_i of the handles of one edge from its normalised values v in [-1, 1]. */
export function handleOffsets(t, v) {
  return v.map((x, i) => {
    const c = Math.max(-1, Math.min(1, x));
    const u = handleU(i, v.length);
    return c >= 0 ? c * limitOut(t, u) : c * limitIn(t, u);
  });
}

/** Offset d of the curve of one edge at u (smooth through the handles, clamped to the kite). */
export function edgeOffset(t, v, u) {
  const d = [0, ...handleOffsets(t, v), 0];
  const n = d.length - 1; // knots at j / n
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
  return Math.max(-limitIn(t, u), Math.min(limitOut(t, u), val));
}

/** Room outward / inward at u, as the callback of sidecurve.js. */
const room = (t) => (u, out) => (out ? limitOut(t, u) : limitIn(t, u));

/** Disk points of a drawn side (densified in the Fermi frame so the straight pieces follow the geodesic frame). */
export function polyCurve(t, k, row) {
  return densify(polyUD(row, room(t))).map(([u, d]) => point(t, k, u, d));
}

/** The curve c_k as a list of disk points from V_k to V_{k+1}. */
export function edgeCurve(t, edges, k, m = 40) {
  if (isPoly(edges[k])) return polyCurve(t, k, edges[k]);
  const pts = [];
  for (let j = 0; j <= m; j++) {
    const u = j / m;
    pts.push(point(t, k, u, edgeOffset(t, edges[k], u)));
  }
  return pts;
}

/** Closed outline of tile 1 in its own frame (the shared edges, corner by corner). */
export function tile1Outline(t, edges, m = 40) {
  const out = [];
  for (let k = 0; k < t.p; k++) out.push(...edgeCurve(t, edges, k, m).slice(0, -1));
  return out;
}

/** Closed outline of tile 2 in the frame in which the visitor draws it. */
export function tile2Outline(t, edges, m = 40) {
  const out = [];
  for (let j = 0; j < t.p; j++) {
    const k = t.p - 1 - j;
    const c = edgeCurve(t, edges, k, m).map((z) => sigma(reflect(t, k, z))).reverse();
    out.push(...c.slice(0, -1));
  }
  return out;
}

export const tileOutline = (t, edges, tile, m) => (tile === 0 ? tile1Outline(t, edges, m) : tile2Outline(t, edges, m));

/** Side of tile `tile` (as the visitor sees it) that is side k of tile 1, and the handle index there. */
export const editorSide = (p, tile, k) => (tile === 0 ? k : p - 1 - k);
export const editorHandle = (tile, i) => (tile === 0 ? i : N_HANDLES - 1 - i);

/** Position of handle i of edge k in the frame of tile `tile`. */
export function handlePosition(t, edges, tile, k, i) {
  const u = handleU(i, edges[k].length);
  const P = point(t, k, u, edgeOffset(t, edges[k], u));
  return tile === 0 ? P : sigma(reflect(t, k, P));
}

/** Normalised value v for handle i of edge k when the pointer is at w in the frame of `tile`. */
export function handleValueAt(t, tile, k, i, w, n = N_HANDLES) {
  const y = tile === 0 ? w : reflect(t, k, sigma(w));
  const u = handleU(i, n);
  const d = fermi(t, k, y).d;
  const lim = d >= 0 ? limitOut(t, u) : limitIn(t, u);
  return Math.max(-1, Math.min(1, lim > 0 ? d / lim : 0));
}

/** Sector (side) of a point of the p-gon: side k owns the wedge between the rays to V_k and V_k+1. */
export function sectorOf(t, z) {
  let a = Math.atan2(z[1], z[0]);
  if (a < 0) a += 2 * Math.PI;
  return Math.min(t.p - 1, Math.floor(a / (2 * t.A)));
}

/** Is y (a point of the even frame near side k) inside tile 1? */
export function insideTile1(t, edges, k, y) {
  const f = fermi(t, k, y);
  if (isPoly(edges[k])) return pointInside(polyUD(edges[k], room(t)), Math.min(1, Math.max(0, f.u)), f.d);
  return f.d < edgeOffset(t, edges[k], f.u);
}

/**
 * Which tile owns the world point x and where its art is: {tile, w, k, odd}. w is the point in
 * the frame of the owning tile (the frame its drawing surface shows), in disk units.
 */
export function ownerOf(t, edges, x) {
  const { z, g, ok } = foldToDomain(t, 'tile', x);
  const odd = g.flip;
  const k = sectorOf(t, z);
  const y = odd ? reflect(t, k, z) : z;
  if (insideTile1(t, edges, k, y)) return { tile: 0, w: y, k, odd, ok };
  return { tile: 1, w: sigma(reflect(t, k, y)), k, odd, ok };
}

/** Tile of the world point x for the two tilings without shaped edges: parity only. */
export const parityTile = (t, x) => (foldToDomain(t, 'tile', x).g.flip ? 1 : 0);

/** Is the disk point q inside the kite of side k (triangle O, V_k, V_k+1 plus its reflection)? */
export function inKite(t, k, q, tol = 1e-9) {
  const c = t.sideCentres[k];
  const dx = q[0] - c[0];
  const dy = q[1] - c[1];
  const p = dx * dx + dy * dy < t.rc2 ? reflect(t, k, q) : q;
  let a = Math.atan2(p[1], p[0]);
  if (a < 0) a += 2 * Math.PI;
  const lo = 2 * t.A * k;
  const hi = 2 * t.A * (k + 1);
  const ok = (b) => b >= lo - tol && b <= hi + tol;
  return ok(a) || ok(a - 2 * Math.PI) || ok(a + 2 * Math.PI);
}

/** Fill the shape of tile 1 white on black into a square canvas context (N x N covering +-t.s). */
export function paintMask(ctx, N, t, edges) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, N, N);
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  tile1Outline(t, edges, 48).forEach((z, i) => {
    const x = ((z[0] / t.s + 1) * N) / 2;
    const y = ((1 - z[1] / t.s) * N) / 2;
    if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
  });
  ctx.closePath();
  ctx.fill();
}

// ---------------------------------------------------------------------------------------------
// One tile, rotate mode. The group is generated by R (rotation about the centre O by 2pi/p) and H
// (half turn about the midpoint M of side 0); it therefore contains the half turn H_k about the
// midpoint of every side k (H_k = R^k H R^-k). A shaped tile P' is invariant under R, so all p sides
// carry the same curve (in the Fermi frame of their own side), and P' and its neighbour H_k(P') share
// the curve, so H_k maps it onto itself: with H_k(u, d) = (1 - u, -d) this means d(1 - u) = -d(u).
// The fold of rotate mode lands in the kite K = T + mirror(T) around the corner V (angles -A..A).
// K touches only the half of side 0 next to V (z.y >= 0) and the half of side p-1 next to V
// (z.y < 0). A point of K that lies beyond the curve of that side belongs to the neighbour tile, and
// is sampled through H_k: the art of a tile is only valid inside the tile and is itself invariant
// under R, so any element of the orbit that lands in P' gives the same colour.

/** Set handle i of the curve (all sides) to v; the mirror handle gets -v, the middle one stays 0. */
export function setOneEdge(edges, i, v) {
  const n = edges[0].length;
  const j = n - 1 - i;
  const mid = (n - 1) / 2;
  if (i === mid) return;
  const c = Math.max(-1, Math.min(1, v));
  for (const row of edges) { row[i] = c; row[j] = -c; row[mid] = 0; }
}

/** Half turn about the midpoint of side k, as circle inversion followed by a line reflection (same arithmetic as the shader). */
export function halfTurn(t, k, z) {
  const r = reflect(t, k, z);
  const th = t.A * (1 + 2 * k);
  const c = Math.cos(2 * th);
  const s = Math.sin(2 * th);
  return [c * r[0] + s * r[1], s * r[0] - c * r[1]];
}

/**
 * Owner of the world point x for a shaped one-tile pattern (rotate mode): {y, k, own, z, g, ok}.
 * z is the point the usual rotate fold gives (in K); y is the point of the tile P' whose art is shown:
 * z itself when z lies inside P', otherwise its image under the half turn about the midpoint of side k.
 */
export function ownerOne(t, edges, x) {
  const { z, g, ok } = foldToDomain(t, 'rotate', x);
  const k = z[1] >= 0 ? 0 : t.p - 1;
  const own = insideTile1(t, edges, k, z);
  return { y: own ? z : halfTurn(t, k, z), z, k, own, g, ok };
}

/** Is y a point of the shaped tile P' (inside the curve of the side whose wedge holds it)? */
export function inShapedTile(t, edges, y) {
  return insideTile1(t, edges, sectorOf(t, y), y);
}

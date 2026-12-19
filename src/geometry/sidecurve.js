// Drawn sides ("polylines"). No DOM access.
//
// A side of a tile is either the old row of handle values (numbers, one smooth single-valued curve),
// or a polyline: an array of [u, v] pairs from the first corner to the second, end corners implied
// (the curve starts at u = 0, v = 0 and ends at u = 1, v = 0). u in 0..1 runs along the side, v in
// -1..1 is the offset divided by the room the kite allows there (positive = outward from tile 1,
// as with handle values). Segments are straight in (u, d) coordinates. u may go back (overhangs);
// the curve must not cross itself. At most MAX_POLY points.
//
// Tile 1 is the region on the inner side of the curve: the closed polygon
// (0,0) -> curve -> (1,0) -> (1,-F) -> (0,-F), tested with the even-odd rule.

export const MAX_POLY = 200;
const FLOOR = 50; // depth of the closing edge, far below any curve

export const isPoly = (row) => Array.isArray(row) && row.length > 0 && Array.isArray(row[0]);
export const cloneRow = (row) => (isPoly(row) ? row.map((p) => [p[0], p[1]]) : row.slice());
export const clamp1 = (v) => Math.max(-1, Math.min(1, v));

/** Absolute (u, d) points of a polyline row, end corners included. lim(u, outward) is the room. */
export function polyUD(row, lim, vmax = 1) {
  const pts = [[0, 0]];
  for (const [u0, v0] of row.slice(0, MAX_POLY)) {
    const u = Math.max(0, Math.min(1, u0));
    const v = Math.max(-vmax, Math.min(vmax, v0));
    pts.push([u, v * lim(u, v >= 0)]);
  }
  pts.push([1, 0]);
  return pts;
}

/** Subdivide long segments so that straight pieces stay close to the curved geodesic frame. */
export function densify(pts, du = 0.01, dd = 0.02) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]) / du, Math.abs(b[1] - a[1]) / dd)));
    for (let j = 1; j <= n; j++) out.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
  }
  return out;
}

/** Is the point (u, d) inside tile 1 (below the curve)? pts = polyUD(...). */
export function pointInside(pts, u, d) {
  let inside = false;
  const n = pts.length;
  const at = (i) => (i < n ? pts[i] : i === n ? [1, -FLOOR] : [0, -FLOOR]);
  for (let i = 0; i < n + 2; i++) {
    const a = at(i);
    const b = at((i + 1) % (n + 2));
    if ((a[1] > d) !== (b[1] > d)) {
      const x = a[0] + ((d - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
      if (x > u) inside = !inside;
    }
  }
  return inside;
}

function segDist2(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const l2 = vx * vx + vy * vy;
  let t = l2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const dx = px - (ax + t * vx);
  const dy = py - (ay + t * vy);
  return dx * dx + dy * dy;
}

/** Signed distance (positive outside tile 1) of (u, d) in the plane (s = u * L, d). */
export function signedDistance(pts, L, u, d) {
  let m = Infinity;
  for (let i = 1; i < pts.length; i++) {
    m = Math.min(m, segDist2(u * L, d, pts[i - 1][0] * L, pts[i - 1][1], pts[i][0] * L, pts[i][1]));
  }
  const dist = Math.sqrt(m);
  return pointInside(pts, u, d) ? -dist : dist;
}

/**
 * Signed distance table for the shader: W columns (u, texel centres) times H rows (d from -dmax to
 * dmax, row 0 = -dmax), in plane units (s = u * L, d), positive outside tile 1. The sign is exact
 * (a scan line per column counts crossings); the distance is exact within `reach` of the curve and
 * clamped to +-reach further away (the shader only needs the zero set and a thin band around it).
 */
export function sdfTable(pts, L, dmax, W, H, reach = 0.03) {
  const out = new Float32Array(W * H);
  const cu = W / L; // columns per plane unit along s
  const rd = H / (2 * dmax); // rows per unit of d
  out.fill(reach);
  const dist = new Float32Array(W * H).fill(reach);
  const cols = Array.from({ length: W }, () => []);
  for (let i = 1; i < pts.length; i++) {
    const [u0, d0] = pts[i - 1];
    const [u1, d1] = pts[i];
    const ax = u0 * L, bx = u1 * L;
    // distance band
    const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach) * cu));
    const c1 = Math.min(W - 1, Math.ceil((Math.max(ax, bx) + reach) * cu));
    const r0 = Math.max(0, Math.floor((Math.min(d0, d1) + dmax - reach) * rd));
    const r1 = Math.min(H - 1, Math.ceil((Math.max(d0, d1) + dmax + reach) * rd));
    for (let c = c0; c <= c1; c++) {
      const x = ((c + 0.5) / W) * L;
      for (let r = r0; r <= r1; r++) {
        const y = -dmax + ((r + 0.5) / H) * 2 * dmax;
        const m = Math.sqrt(segDist2(x, y, ax, d0, bx, d1));
        if (m < dist[r * W + c]) dist[r * W + c] = m;
      }
    }
    // scan line crossings
    const ca = Math.max(0, Math.ceil(Math.min(u0, u1) * W - 0.5));
    const cb = Math.min(W - 1, Math.floor(Math.max(u0, u1) * W - 0.5));
    for (let c = ca; c <= cb; c++) {
      const u = (c + 0.5) / W;
      if ((u0 > u) === (u1 > u)) continue;
      cols[c].push(d0 + ((u - u0) * (d1 - d0)) / (u1 - u0));
    }
  }
  for (let c = 0; c < W; c++) {
    const xs = cols[c].sort((a, b) => b - a); // from the top
    let j = 0;
    for (let r = H - 1; r >= 0; r--) {
      const y = -dmax + ((r + 0.5) / H) * 2 * dmax;
      while (j < xs.length && xs[j] > y) j++;
      out[r * W + c] = (j % 2 === 1 ? -1 : 1) * dist[r * W + c];
    }
  }
  return out;
}

const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Does the polyline cross itself (non-adjacent segments intersecting)? pts = polyUD(...). */
export function selfCrossing(pts, eps = 1e-12) {
  const n = pts.length - 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      const a = pts[i], b = pts[i + 1], c = pts[j], d = pts[j + 1];
      const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
      if (((o1 > eps && o2 < -eps) || (o1 < -eps && o2 > eps)) && ((o3 > eps && o4 < -eps) || (o3 < -eps && o4 > eps))) return true;
    }
  }
  return false;
}

/** Antisymmetric full side from its first half (one tile, rotate mode): the other half follows by (u, v) -> (1 - u, -v). */
export function halfToFull(half) {
  const h = half.map((p) => [p[0], p[1]]);
  const mid = h.length && Math.abs(h[h.length - 1][0] - 0.5) < 1e-9 && Math.abs(h[h.length - 1][1]) < 1e-9;
  const first = mid ? h : [...h, [0.5, 0]];
  const rest = h.slice().reverse().map(([u, v]) => [1 - u, -v]);
  return [...first, ...rest];
}

/** A handle row sampled as a polyline (v = offset / room), so a fine preset curve survives editing. */
export function rowToPoly(valueAt, count = 64) {
  const out = [];
  for (let i = 1; i < count; i++) out.push([i / count, valueAt(i / count)]);
  return out;
}

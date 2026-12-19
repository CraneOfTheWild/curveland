// Pure helpers for drawing a tile side with the pointer. No DOM access.
//
// Points are [x, y] pairs. "Polyline" below is an array of points; positions on a polyline are
// { i, t }: the point lies at fraction t of the segment from point i to point i + 1.

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Drop points closer than `step` to the previous kept point (the last point is always kept). */
export function thin(pts, step) {
  if (pts.length < 2) return pts.slice();
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) if (dist(pts[i], out[out.length - 1]) >= step) out.push(pts[i]);
  out.push(pts[pts.length - 1]);
  return out;
}

/** Resample at equal spacing along the path. */
export function resample(pts, step) {
  if (pts.length < 2) return pts.slice();
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = dist(a, b);
    let s = step - carry;
    while (s <= len) {
      const f = s / len;
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      s += step;
    }
    carry = len - (s - step);
  }
  const last = pts[pts.length - 1];
  if (dist(out[out.length - 1], last) > step * 0.3) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

/** Turning angle (degrees) at point i, looking `reach` points back and ahead. */
export function turnAt(pts, i, reach = 2) {
  const a = pts[Math.max(0, i - reach)];
  const b = pts[i];
  const c = pts[Math.min(pts.length - 1, i + reach)];
  const v1 = [b[0] - a[0], b[1] - a[1]];
  const v2 = [c[0] - b[0], c[1] - b[1]];
  const n = Math.hypot(...v1) * Math.hypot(...v2);
  if (n < 1e-12) return 0;
  return (Math.acos(Math.max(-1, Math.min(1, (v1[0] * v2[0] + v1[1] * v2[1]) / n))) * 180) / Math.PI;
}

/** Light smoothing: average each point with its neighbours, except at sharp points (claws, tips). */
export function smoothKeep(pts, sharpDeg = 45, passes = 2) {
  let cur = pts.map((p) => p.slice());
  for (let k = 0; k < passes; k++) {
    const sharp = cur.map((_, i) => i === 0 || i === cur.length - 1 || turnAt(cur, i) >= sharpDeg);
    cur = cur.map((p, i) => (sharp[i] ? p : [(cur[i - 1][0] + 2 * p[0] + cur[i + 1][0]) / 4, (cur[i - 1][1] + 2 * p[1] + cur[i + 1][1]) / 4]));
  }
  return cur;
}

function segDist(p, a, b) {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const l2 = vx * vx + vy * vy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * vx), p[1] - (a[1] + t * vy));
}

/** Douglas-Peucker: keeps the points that stick out by more than eps, so sharp tips stay. */
export function simplify(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let m = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(pts[i], pts[a], pts[b]);
      if (d > m) { m = d; at = i; }
    }
    if (m > eps) { keep[at] = true; stack.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** A raw pointer path as a clean stroke of at most maxPts points (units: whatever the points use, eps in the same). */
export function cleanStroke(raw, { step = 3, eps = 1.5, sharpDeg = 45, maxPts = 200 } = {}) {
  let pts = resample(thin(raw, step * 0.5), step);
  pts = smoothKeep(pts, sharpDeg);
  let out = simplify(pts, eps);
  let e = eps;
  while (out.length > maxPts) { e *= 1.4; out = simplify(pts, e); }
  return out;
}

/** Nearest position on the polyline to p: { i, t, dist, pt }. */
export function locate(poly, p) {
  let best = { i: 0, t: 0, dist: Infinity, pt: poly[0] };
  for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const vx = b[0] - a[0];
    const vy = b[1] - a[1];
    const l2 = vx * vx + vy * vy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2)) : 0;
    const q = [a[0] + t * vx, a[1] + t * vy];
    const d = dist(p, q);
    if (d < best.dist) best = { i, t, dist: d, pt: q };
  }
  return best;
}

const order = (pos) => pos.i + pos.t;
const lerpAt = (poly, pos) => {
  const a = poly[pos.i];
  const b = poly[Math.min(pos.i + 1, poly.length - 1)];
  return [a[0] + (b[0] - a[0]) * pos.t, a[1] + (b[1] - a[1]) * pos.t];
};

/**
 * Replace the piece of `full` between positions a and b by `stroke`. The stroke ends are moved onto
 * the curve (a and b, in whatever order; the stroke is turned around when needed). `full` includes
 * its two end points, which stay. Returns the new full polyline.
 */
export function replacePiece(full, stroke, a, b) {
  let s = stroke.map((p) => p.slice());
  let from = a;
  let to = b;
  if (order(a) > order(b)) { from = b; to = a; s = s.reverse(); }
  s[0] = lerpAt(full, from);
  s[s.length - 1] = lerpAt(full, to);
  const eps = 1e-9;
  const head = full.slice(0, from.t < eps ? from.i : from.i + 1);
  const tail = full.slice(to.t > 1 - eps ? to.i + 2 : to.i + 1);
  return [...head, ...s, ...tail];
}

/** Insert a point at position pos (no change when it is on an existing point). */
export function insertAt(full, pos, eps = 1e-6) {
  const a = full[pos.i];
  const b = full[pos.i + 1];
  if (!b) return { full: full.slice(), index: pos.i };
  const dd = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (pos.t * dd < eps) return { full: full.slice(), index: pos.i };
  if ((1 - pos.t) * dd < eps) return { full: full.slice(), index: pos.i + 1 };
  const out = full.slice();
  out.splice(pos.i + 1, 0, lerpAt(full, pos));
  return { full: out, index: pos.i + 1 };
}

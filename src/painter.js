// Paints vector strokes onto the stroke canvas, under every relevant group element,
// so a stroke that crosses a tile edge continues in the neighbouring copies.
// Stroke points live in tile coordinates w (the texture square [-1,1]^2, y up);
// the disk point is z = s * w.

import { hnorm, hdist } from './geometry/hyperbolic.js';
import { enumerateElements } from './geometry/tiling.js';

const MAXSEG = 0.03; // longest segment (tile units) before subdividing
const LIMIT = 0.9995;

/**
 * Hyperbolic radius R of the area around the tile centre that is kept correct: the p-gon plus a
 * margin (for bilinear and mip filtering at the domain edges), limited to the texture square.
 * Strokes are clamped to this disc by the editor (drawable disc), so a stroke point is always
 * within R of the centre and every copy that matters lands within R of the centre too.
 */
export function reachRadius(t) {
  return Math.min(t.dv + 0.4, hnorm([Math.min(t.s * Math.SQRT2, 0.97), 0]));
}

/** Euclidean disk radius of the drawable disc, in tile coordinates (texture square = +-1). */
export function reachTile(t) {
  return Math.tanh(reachRadius(t) / 2) / t.s;
}

/**
 * Group elements that can bring a stroke point (within R of the centre) to within R of the centre:
 * d(g0, 0) <= d(0, p) + d(g p, 0) <= 2R.
 */
export function paintElements(t, mode) {
  const els = enumerateElements(t, mode, 2 * reachRadius(t) + 0.05, 20000);
  return els;
}


/**
 * Elements whose copy of these stroke points can reach the kept disc. The copy of a bounding disc
 * (centre c, radius rho incl. the brush) lies in the disc around g(c) with the same radius.
 */
export function cullElements(t, elements, raw, width) {
  const R = reachRadius(t);
  const rz = Math.tanh(R / 2);
  const s = t.s;
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (const w of raw) {
    const x = w[0] * s; const y = w[1] * s;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const c = [(x0 + x1) / 2, (y0 + y1) / 2];
  let rho = 0;
  for (const w of raw) rho = Math.max(rho, hdist(c, [w[0] * s, w[1] * s]));
  rho += (width * s) / (1 - rz * rz) + 0.05;
  const lim = rho + R;
  return elements.filter((g) => hnorm(g.apply(c)) <= lim);
}

function mapPoint(g, s, w) {
  const z = [w[0] * s, w[1] * s];
  if (z[0] * z[0] + z[1] * z[1] >= LIMIT * LIMIT) return null;
  const o = g.apply(z);
  if (!(o[0] * o[0] + o[1] * o[1] < LIMIT * LIMIT)) return null;
  return { x: o[0] / s, y: o[1] / s, k: g.scaleAt(z) };
}

function subdivide(pts) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / MAXSEG));
    for (let j = 1; j <= n; j++) out.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
  }
  return out;
}

function style(ctx, st) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (st.eraser) {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = ctx.fillStyle = '#000';
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = ctx.fillStyle = st.color;
  }
}


/**
 * Draw a run of mapped points as a variable-width brush: a disc at every point plus a quad
 * between neighbours (fills, not strokes, so the width follows each point and joins stay smooth).
 */
function drawRun(ctx, m, width, half) {
  ctx.beginPath();
  const quads = new Path2D();
  let prev = null;
  let any = false;
  for (const q of m) {
    if (!q) { prev = null; continue; }
    const x = (q.x + 1) * half;
    const y = (1 - q.y) * half;
    const r = Math.max(0.2, (width * q.k * half) / 2);
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    any = true;
    if (prev) {
      const dx = x - prev.x;
      const dy = y - prev.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-6) {
        const nx = -dy / d;
        const ny = dx / d;
        quads.moveTo(prev.x - nx * prev.r, prev.y - ny * prev.r);
        quads.lineTo(x - nx * r, y - ny * r);
        quads.lineTo(x + nx * r, y + ny * r);
        quads.lineTo(prev.x + nx * prev.r, prev.y + ny * prev.r);
        quads.closePath();
      }
    }
    prev = { x, y, r };
  }
  if (!any) return;
  ctx.fill();
  ctx.fill(quads);
}

/**
 * Filled shape: the points form a closed outline, painted as a solid polygon under every element.
 * A copy that has a corner outside the disk is skipped as a whole (a partial polygon would be wrong).
 */
function paintFilled(ctx, half, s, keep, raw) {
  const closed = subdivide([...raw, raw[0]]);
  const margin = 1.15;
  for (const g of keep) {
    const m = closed.map((w) => mapPoint(g, s, w));
    if (m.some((q) => !q)) continue;
    if (!m.some((q) => Math.abs(q.x) < margin && Math.abs(q.y) < margin)) continue;
    const path = new Path2D();
    m.forEach((q, i) => {
      const x = (q.x + 1) * half;
      const y = (1 - q.y) * half;
      if (i) path.lineTo(x, y); else path.moveTo(x, y);
    });
    path.closePath();
    ctx.fill(path);
  }
}

/** Paint points pts[from-1..to] of a stroke (or its first dot) under all elements. */
export function paintSegments(ctx, N, t, elements, st, from, to, cull = true) {
  const half = N / 2;
  const s = t.s;
  if (st.fill) {
    // a filled shape is always painted whole (a fill stroke never grows point by point)
    if (st.pts.length < 3) return;
    style(ctx, st);
    paintFilled(ctx, half, s, cull ? cullElements(t, elements, st.pts, 0) : elements, st.pts);
    ctx.globalCompositeOperation = 'source-over';
    return;
  }
  const raw = st.pts.slice(Math.max(0, from - 1), to + 1);
  if (!raw.length) return;
  style(ctx, st);
  const pts = raw.length === 1 ? raw : subdivide(raw);
  const margin = 1.15;
  const keep = cull ? cullElements(t, elements, raw, st.width) : elements;
  for (const g of keep) {
    const m = pts.map((w) => mapPoint(g, s, w));
    // cull elements whose image misses the texture square
    let any = false;
    for (const q of m) {
      if (q && Math.abs(q.x) < margin && Math.abs(q.y) < margin) { any = true; break; }
    }
    if (!any) continue;
    drawRun(ctx, m, st.width, half);
  }
  ctx.globalCompositeOperation = 'source-over';
}

export function paintAll(ctx, N, t, elements, strokes) {
  ctx.clearRect(0, 0, N, N);
  for (const st of strokes) paintSegments(ctx, N, t, elements, st, 0, st.pts.length - 1);
}

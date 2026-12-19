// Drawing and fine-tuning a side of the tile (step "1 Shape").
//
// Freehand: draw a piece of an edge with the pointer; start and end on or near the same edge and the
// piece between is replaced. Fine-tune state: zoom, drag a point, tap the line to add a point, remove a
// point. The pure maths lives in geometry/sketch.js and geometry/sidecurve.js; this file is the glue
// between pointer events, the three forms (triangle pair, two polygons, one tile) and app.js.

import { point, fermi, reflect, limitOut, limitIn, edgeOffset, N_HANDLES, N_ONE, editorSide } from './geometry/twotile.js';
import { triPoint, triFermi, triLimit, triToPoly, triPoly, N_TRI } from './geometry/tripair.js';
import { isPoly, polyUD, selfCrossing, halfToFull, rowToPoly, MAX_POLY } from './geometry/sidecurve.js';
import { cleanStroke, locate, replacePiece, insertAt, simplify } from './geometry/sketch.js';
import { NS } from './editor.js';
import { corners, freeGeom, validateFree, oneSide, rotatePts, geoAt, editMap, cloneFree } from './geometry/freetile.js';
import { halfTurn } from './geometry/twotile.js';
import { hdist } from './geometry/hyperbolic.js';

const ZMAX = 10;
const EPS_POS = 1e-6;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function initShapeUi(api) {
  const $ = (id) => document.getElementById(id);
  const t = () => api.t();
  const tri = () => api.tri();
  const one = () => !api.state.two;
  const views = [{ z: 1, cx: 0, cy: 0 }, { z: 1, cx: 0, cy: 0 }];
  let fine = false;
  let selSide = null; // side last touched
  let selPt = null; // { k, idx } point chosen in the fine-tune state
  let active = null; // the gesture in progress

  // ---------------------------------------------------------------- geometry per form
  const room = (k, u, out) => (tri() ? triLimit(t(), k, u) : out ? limitOut(t(), u) : limitIn(t(), u));
  const sideOf = (tile, j) => (tri() ? j : editorSide(api.state.p, tile, j));
  const nSides = () => (tri() ? 3 : api.state.p);
  const udOf = (k, [u, v]) => [u, v * room(k, u, v >= 0)];
  const uvOf = (k, u, d) => {
    const r = room(k, clamp(u, 0, 1), d >= 0);
    return [clamp(u, 0, 1), r > 1e-9 ? clamp(d / r, -1, 1) : 0];
  };
  const sigma = (z) => [z[0], -z[1]];

  // ---------------------------------------------------------------- free sides
  // With free sides (freetile.js) a side is a list of points of the disk in the frame of tile 1, joined by geodesics.
  // The editors show tile 2 mirrored; editMap converts. One tile: side k is side 0 turned by 2A k.
  const free = () => api.free();
  const form = () => api.form();
  const edm = (tile, k) => editMap(t(), form(), tile, k);
  const cornersOf = (k) => corners(t(), form())[k];
  const rot = (k, pts) => rotatePts(t(), (api.state.p - k) % api.state.p, pts); // side k frame -> side 0 frame
  const unrot = (k, pts) => rotatePts(t(), k, pts); // side 0 frame -> side k frame
  const centreOf = (k) => unrot(k, [t().M])[0];
  const halfK = (k, z) => unrot(k, [halfTurn(t(), 0, rot(k, [z])[0])])[0]; // the half turn about the midpoint of side k
  const freeBase = (k) => [cornersOf(k)[0], ...editPts(k), one() ? centreOf(k) : cornersOf(k)[1]];
  /** The rows after side k got the points P (one tile: P is the first half, every side follows). */
  function rowsWith(k, P) {
    const rows = api.freeRows().map(cloneFree);
    if (one()) {
      const r0 = oneSide(t(), rot(k, P));
      return rows.map((_, j) => ({ free: rotatePts(t(), j, r0.free) }));
    }
    rows[k] = { free: P.map((q) => [q[0], q[1]]) };
    return rows;
  }
  const geoLerp = (full, pos) => geoAt(full[pos.i], full[Math.min(pos.i + 1, full.length - 1)], pos.t);
  /** replacePiece (sketch.js) with geodesic pieces between the points. */
  function replaceGeo(full, stroke, a, b) {
    let st = stroke.map((q) => q.slice());
    let from = a;
    let to = b;
    if (a.i + a.t > b.i + b.t) { from = b; to = a; st = st.reverse(); }
    st[0] = geoLerp(full, from);
    st[st.length - 1] = geoLerp(full, to);
    const eps = 1e-9;
    const head = full.slice(0, from.t < eps ? from.i : from.i + 1);
    const tail = full.slice(to.t > 1 - eps ? to.i + 2 : to.i + 1);
    return [...head, ...st, ...tail];
  }
  /** Is this set of rows allowed? Returns the refusal message or null. */
  function refusal(rows, cover = 80) {
    const v = validateFree(freeGeom(t(), form(), rows), { s: t().s, cover });
    if (v.ok) return null;
    return v.reason === 'far' ? api.T().sketchOut : v.reason === 'many' ? api.T().sketchFull : api.T().sketchCross;
  }
  // (u, d) of side k -> disk point in the editor frame of a tile, and back
  const toDisk = (tile, k, u, d) => {
    if (tri()) return triPoint(t(), k, u, (tile ? -1 : 1) * d);
    const P = point(t(), k, u, d);
    return tile ? sigma(reflect(t(), k, P)) : P;
  };
  const fromDisk = (tile, k, wz) => {
    if (tri()) {
      const f = triFermi(t(), k, wz);
      return [f.u, (tile ? -1 : 1) * f.d];
    }
    const f = fermi(t(), k, tile ? reflect(t(), k, sigma(wz)) : wz);
    return [f.u, f.d];
  };
  const box = (tile) => api.edCanvas(tile).getBoundingClientRect();
  const toPx = (tile, wz) => {
    const r = box(tile);
    const s = t().s;
    return [r.left + (wz[0] / s + 1) * 0.5 * r.width, r.top + (1 - wz[1] / s) * 0.5 * r.height];
  };
  const fromPx = (tile, p) => {
    const r = box(tile);
    const s = t().s;
    return [(((p[0] - r.left) / r.width) * 2 - 1) * s, (1 - ((p[1] - r.top) / r.height) * 2) * s];
  };
  const svgPt = (wz) => [wz[0] / t().s, -wz[1] / t().s];

  // ---------------------------------------------------------------- the editable points of a side
  const maxEdit = () => (free() ? (one() ? 150 : 300) : one() ? (MAX_POLY - 1) >> 1 : MAX_POLY);
  const straightNumeric = () => (tri() ? new Array(N_TRI).fill(0) : new Array(api.state.two ? N_HANDLES : N_ONE).fill(0));
  const isZero = (row) => row.every((v) => v === 0);

  /** The points the user edits: the whole side, or (one tile) its first half. Numeric rows are converted. */
  function editPts(k) {
    const row = api.rowOf(k);
    if (free()) {
      const L = row.free;
      return (one() ? L.slice(0, L.length >> 1) : L).map((q) => [q[0], q[1]]);
    }
    if (isPoly(row)) {
      if (!one()) return row.map((p) => p.slice());
      const m = (row.length - 1) >> 1;
      const centre = row.length % 2 === 1 && Math.abs(row[m][0] - 0.5) < 1e-6 && Math.abs(row[m][1]) < 1e-6;
      return (centre ? row.slice(0, m) : row.filter((p) => p[0] < 0.5 - 1e-9)).map((p) => p.slice());
    }
    if (isZero(row)) return [];
    // a numeric row (handles, or a preset's fine curve) as a polyline with only the points that matter
    const thin = (P, end) => simplify([[0, 0], ...P, [end, 0]], 0.004).slice(1, -1);
    if (tri()) return thin(triToPoly(t(), k, row, row.length === N_TRI ? 32 : 96), 1);
    const valueAt = (u) => {
      const out = edgeOffset(t(), row, u);
      const r = room(k, u, out >= 0);
      return r > 1e-9 ? clamp(out / r, -1, 1) : 0;
    };
    if (one()) return thin(Array.from({ length: 31 }, (_, i) => [(i + 1) / 64, valueAt((i + 1) / 64)]), 0.5);
    return thin(rowToPoly(valueAt, row.length === N_HANDLES ? 32 : 64), 1);
  }
  /** The row to store for edited points (a straight numeric row when nothing is left). */
  const rowFrom = (P) => (P.length === 0 ? straightNumeric() : one() ? halfToFull(P) : P.map((p) => p.slice()));
  const shownRow = (k) => {
    if (free()) return one() && !api.rowOf(k).free.length ? [centreOf(k)] : api.rowOf(k).free.map((q) => [q[0], q[1]]); // the centre of a one-tile side is always a vertex
    const P = editPts(k);
    return one() ? halfToFull(P) : P; // one tile: the centre of the side is always a vertex
  };
  const fullList = (k) => (free() ? [cornersOf(k)[0], ...shownRow(k), cornersOf(k)[1]] : [[0, 0], ...shownRow(k), [1, 0]]);

  function crosses(k, row) {
    if (!isPoly(row)) return false;
    const pts = tri() ? triPoly(t(), k, row) : polyUD(row, (u, out) => room(k, u, out));
    return selfCrossing(pts);
  }

  // ---------------------------------------------------------------- hit testing
  const tolPx = (e) => (e && e.pointerType === 'touch' ? 30 : 18);

  /** The displayed curve of side k in client px, sampled so that a position maps back to the stored points. */
  function sampled(tile, k) {
    const full = fullList(k);
    const out = [];
    if (free()) {
      const E = edm(tile, k).toEd;
      for (let i = 0; i + 1 < full.length; i++) {
        const n = Math.max(1, Math.ceil(hdist(full[i], full[i + 1]) / 0.05));
        for (let s = 0; s < n || (i + 2 === full.length && s === n); s++) out.push({ px: toPx(tile, E(geoAt(full[i], full[i + 1], s / n))), seg: i, f: s / n });
      }
      return { full, out };
    }
    for (let i = 0; i + 1 < full.length; i++) {
      const a = udOf(k, full[i]);
      const b = udOf(k, full[i + 1]);
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]) / 0.05, Math.abs(b[1] - a[1]) / 0.1)));
      for (let s = 0; s < n || (i + 2 === full.length && s === n); s++) {
        const f = s / n;
        out.push({ px: toPx(tile, toDisk(tile, k, a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f)), seg: i, f });
      }
    }
    return { full, out };
  }
  function locateOn(tile, k, p, tol) {
    const { full, out } = sampled(tile, k);
    const n = full.length;
    const corners = [[0, { i: 0, t: 0 }], [n - 1, { i: n - 2, t: 1 }]];
    if (one() && n > 2) corners.push([(n - 1) >> 1, { i: ((n - 1) >> 1) - 1, t: 1 }]); // the centre of the side
    for (const [idx, pos] of corners) {
      const c = free() ? toPx(tile, edm(tile, k).toEd(full[idx])) : toPx(tile, toDisk(tile, k, ...udOf(k, full[idx])));
      if (Math.hypot(c[0] - p[0], c[1] - p[1]) <= tol * 1.2) return { pos, dist: Math.hypot(c[0] - p[0], c[1] - p[1]), full };
    }
    const q = locate(out.map((s) => s.px), p);
    if (q.dist > tol) return null;
    const a = out[q.i];
    const b = out[q.i + 1] || a;
    const fb = b.seg === a.seg ? b.f : 1;
    return { pos: { i: a.seg, t: a.f + (fb - a.f) * q.t }, dist: q.dist, full };
  }

  // one tile: positions on the shown full side -> the first half (the second half is its mirror image)
  function halfPos(full, pos) {
    const m = (full.length - 3) >> 1; // points in a half
    const arc = pos.i + pos.t;
    if (arc < m + 1 - EPS_POS) return { half: 0, pos };
    if (arc > m + 1 + EPS_POS) return { half: 1, pos: { i: 2 * m + 1 - pos.i, t: 1 - pos.t } };
    return { half: -1, pos: { i: m, t: 1 } }; // the centre
  }

  // ---------------------------------------------------------------- actions
  function apply(k, P, before) {
    if (free()) {
      if (P.length > maxEdit()) { api.flash(api.T().sketchFull); return false; }
      const rows = rowsWith(k, P);
      const why = refusal(rows);
      if (why) { api.flash(why); return false; }
      api.pushUndo(before);
      api.setFreeRows(rows, false);
      selSide = k;
      return true;
    }
    const row = rowFrom(P);
    if (crosses(k, row)) { api.flash(api.T().sketchCross); return false; }
    if (isPoly(row) && row.length > MAX_POLY) { api.flash(api.T().sketchFull); return false; }
    api.pushUndo(before);
    api.setSide(k, row, false);
    selSide = k;
    return true;
  }

  function strokeDone(tile, raw, e) {
    const tol = tolPx(e);
    const clean = cleanStroke(raw, { step: 2, eps: 0.4, maxPts: 150 });
    if (clean.length < 2) return;
    let best = null;
    for (let j = 0; j < nSides(); j++) {
      const k = sideOf(tile, j);
      const a = locateOn(tile, k, clean[0], tol);
      const b = a && locateOn(tile, k, clean[clean.length - 1], tol);
      if (!a || !b) continue;
      const score = a.dist + b.dist;
      if (!best || score < best.score) best = { k, a, b, score };
    }
    if (!best) { api.flash(api.T().sketchFar); return; }
    const { k, a, b } = best;
    const before = api.snap();
    let mirror = false;
    let pa = a.pos;
    let pb = b.pos;
    let P = editPts(k);
    let base = free() ? freeBase(k) : [[0, 0], ...P, [one() ? 0.5 : 1, 0]];
    if (one()) {
      const ha = halfPos(a.full, a.pos);
      const hb = halfPos(a.full, b.pos);
      if (ha.half >= 0 && hb.half >= 0 && ha.half !== hb.half) { api.flash(api.T().sketchHalf); return; }
      mirror = (ha.half === 1) || (ha.half === -1 && hb.half === 1);
      pa = ha.pos;
      pb = hb.pos;
    }
    let stroke = clean.map((p) => {
      if (free()) {
        const z = edm(tile, k).toAbs(fromPx(tile, p));
        return mirror ? halfK(k, z) : z;
      }
      const [u, d] = fromDisk(tile, k, fromPx(tile, p));
      const uv = uvOf(k, u, d);
      return mirror ? [1 - uv[0], -uv[1]] : uv;
    });
    // fit the point cap: thin the stroke until the whole side is small enough
    const replace = free() ? replaceGeo : replacePiece;
    let result = replace(base, stroke, pa, pb);
    let eps = free() ? 0.002 : 0.004;
    while (result.length - 2 > maxEdit() && stroke.length > 2) {
      stroke = simplify(stroke, (eps *= 1.5));
      result = replace(base, stroke, pa, pb);
    }
    if (result.length - 2 > maxEdit()) { api.flash(api.T().sketchFull); return; }
    P = result.slice(1, -1);
    if (apply(k, P, before)) afterEdit();
  }

  function tapDone(tile, p, e) {
    const tol = tolPx(e);
    let best = null;
    for (let j = 0; j < nSides(); j++) {
      const k = sideOf(tile, j);
      const h = locateOn(tile, k, p, tol);
      if (h && (!best || h.dist < best.dist)) best = { k, h };
    }
    if (!best) { selSide = null; selPt = null; return afterEdit(); }
    selSide = best.k;
    selPt = null;
    if (fine) {
      const { k, h } = best;
      let pos = h.pos;
      if (one()) {
        const hp = halfPos(h.full, pos);
        if (hp.half < 0) return afterEdit();
        pos = hp.pos;
      }
      const P = editPts(k);
      const base = free() ? freeBase(k) : [[0, 0], ...P, [one() ? 0.5 : 1, 0]];
      if (free()) {
        if (pos.t < 1e-6 || pos.t > 1 - 1e-6) return afterEdit(); // on an existing point: nothing to add
        const q = geoLerp(base, pos);
        const withPt = base.slice();
        withPt.splice(pos.i + 1, 0, q);
        const before = api.snap();
        if (apply(k, withPt.slice(1, -1), before) && !one()) selPt = { k, idx: pos.i };
        return afterEdit();
      }
      const ins = insertAt(base, pos);
      if (ins.full.length === base.length) return afterEdit(); // on an existing point: nothing to add
      const [a, b] = [ins.full[ins.index - 1], ins.full[ins.index + 1]];
      const q = ins.full[ins.index];
      // keep the new point on the kite
      ins.full[ins.index] = [clamp(q[0], 0, 1), clamp(q[1], -1, 1)];
      const before = api.snap();
      if (a && b && apply(k, ins.full.slice(1, -1), before) && !one()) selPt = { k, idx: ins.index - 1 };
    }
    afterEdit();
  }

  function removePoint() {
    if (!selPt) return;
    const { k, idx } = selPt;
    const P = editPts(k);
    const m = P.length;
    let e = idx;
    if (one()) {
      if (idx === m) return; // the centre stays
      if (idx > m) e = 2 * m - idx;
    }
    if (e < 0 || e >= m) return;
    const before = api.snap();
    P.splice(e, 1);
    selPt = null;
    if (apply(k, P, before)) afterEdit();
  }

  function straightenSide() {
    if (selSide === null) return;
    const before = api.snap();
    api.pushUndo(before);
    api.straighten(selSide);
    afterEdit();
  }

  function afterEdit() {
    api.refresh();
  }

  // ---------------------------------------------------------------- the view (zoom and pan of the editors)
  // One view per tile editor (the two tiles show a side in mirrored places, so they pan separately but zoom together).
  /** The window of the editor square that is shown, for a base window { h, cx, cy } (triangle form zooms already). */
  function windowFor(tile, base) {
    const v = views[tile];
    if (Math.abs(v.z - 1) < 1e-9) return base;
    const h = Math.min(1, base.h / v.z);
    return { h, cx: clamp(v.cx, -1 + h, 1 - h), cy: clamp(v.cy, -1 + h, 1 - h) };
  }
  // free sides: the base window fits the tile, and zooming out may go on to the whole area (h = 1)
  const zmin = () => (free() ? api.baseWindow(0).h : 1);
  const sideMid = (tile) => {
    if (selSide === null) return null;
    const c = svgPt(toDisk(tile, selSide, 0.5, 0));
    return [c[0], -c[1]];
  };
  const setView = (tile, z, cx, cy, base) => {
    const v = views[tile];
    v.z = z;
    const h = Math.min(1, base.h / z);
    v.cx = clamp(cx, -1 + h, 1 - h);
    v.cy = clamp(cy, -1 + h, 1 - h);
  };
  // keep the disk point p0 (normalised, y up) at the box fraction (fx, fy) in `tile` when the zoom becomes z
  function zoomAt(tile, z, fx, fy, p0, base) {
    z = clamp(z, zmin(), ZMAX);
    const h = Math.min(1, base.h / z);
    setView(tile, z, p0[0] - (2 * fx - 1) * h, p0[1] + (2 * fy - 1) * h, base);
    const other = 1 - tile;
    const m = sideMid(other);
    const keep = windowFor(other, api.baseWindow(other));
    setView(other, z, m ? m[0] : keep.cx, m ? m[1] : keep.cy, base);
    for (const v of views) if (Math.abs(v.z - 1) < 1e-9) { v.z = 1; v.cx = v.cy = 0; }
    api.zoomed();
  }
  function zoomBy(f) {
    const z = clamp(views[0].z * f, zmin(), ZMAX);
    for (let tile = 0; tile < api.nTiles(); tile++) {
      const base = api.baseWindow(tile);
      const cur = windowFor(tile, base);
      const m = sideMid(tile) || [cur.cx, cur.cy];
      setView(tile, z, m[0], m[1], base);
    }
    for (const v of views) if (Math.abs(v.z - 1) < 1e-9) { v.z = 1; v.cx = v.cy = 0; }
    api.zoomed();
  }
  function resetView() {
    for (const v of views) { v.z = 1; v.cx = v.cy = 0; }
    api.zoomed();
  }
  const boxFrac = (tile, p) => {
    const r = api.edBox(tile).getBoundingClientRect();
    return [(p[0] - r.left) / r.width, (p[1] - r.top) / r.height];
  };
  const normAt = (tile, p) => {
    const w = fromPx(tile, p);
    return [w[0] / t().s, w[1] / t().s];
  };

  // ---------------------------------------------------------------- drawing the layer
  const el = (name, attrs) => {
    const n = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const pathOf = (pts) => pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(4)} ${q[1].toFixed(4)}`).join('');

  function render() {
    const sh = api.state.step === 'shape' && api.canShape();
    for (let tile = 0; tile < 2; tile++) {
      const svg = $('sketch' + tile);
      svg.replaceChildren();
      api.edBox(tile).classList.toggle('fine', sh && fine);
      if (!sh || tile >= api.nTiles()) continue;
      if (free()) svg.append(el('rect', { class: 'sk-lim', x: -0.97, y: -0.97, width: 1.94, height: 1.94 }));
      for (let j = 0; free() ? false : j < nSides(); j++) {
        const k = sideOf(tile, j);
        const up = [];
        const dn = [];
        for (let s = 0; s <= 24; s++) {
          const u = s / 24;
          up.push(svgPt(toDisk(tile, k, u, room(k, u, true))));
          dn.push(svgPt(toDisk(tile, k, u, -room(k, u, false))));
        }
        svg.append(el('path', { class: 'sk-kite', d: pathOf([...up, ...dn.reverse()]) + 'Z' }));
      }
      if (selSide !== null && free()) {
        const full = fullList(selSide);
        const E = edm(tile, selSide).toEd;
        const pts = [];
        for (let i = 0; i + 1 < full.length; i++) {
          const n = Math.max(1, Math.ceil(hdist(full[i], full[i + 1]) / 0.03));
          for (let q = 0; q < n; q++) pts.push(svgPt(E(geoAt(full[i], full[i + 1], q / n))));
        }
        pts.push(svgPt(E(full[full.length - 1])));
        svg.append(el('path', { class: 'sk-sel', d: pathOf(pts) }));
      } else if (selSide !== null) {
        const full = fullList(selSide).map((p) => udOf(selSide, p));
        const pts = [];
        for (let i = 0; i + 1 < full.length; i++) {
          const n = Math.max(1, Math.ceil(Math.max(Math.abs(full[i + 1][0] - full[i][0]) / 0.03, Math.abs(full[i + 1][1] - full[i][1]) / 0.06)));
          for (let s = 0; s < n; s++) pts.push([full[i][0] + ((full[i + 1][0] - full[i][0]) * s) / n, full[i][1] + ((full[i + 1][1] - full[i][1]) * s) / n]);
        }
        pts.push(full[full.length - 1]);
        svg.append(el('path', { class: 'sk-sel', d: pathOf(pts.map(([u, d]) => svgPt(toDisk(tile, selSide, u, d)))) }));
      }
      if (fine) {
        const r = 5 / ((api.edCanvas(tile).clientWidth || 300) / 2);
        for (let j = 0; j < nSides(); j++) {
          const k = sideOf(tile, j);
          const row = shownRow(k);
          const m = one() ? (row.length - 1) >> 1 : -1;
          row.forEach((uv, idx) => {
            const c = free() ? svgPt(edm(tile, k).toEd(uv)) : svgPt(toDisk(tile, k, ...udOf(k, uv)));
            const isSel = selPt && selPt.k === k && selPt.idx === idx;
            const centre = idx === m;
            svg.append(el('circle', { class: 'sk-hit', cx: c[0].toFixed(4), cy: c[1].toFixed(4), r: (3 * r).toFixed(4), 'data-k': k, 'data-i': idx, 'data-c': centre ? 1 : 0 }));
            svg.append(el('circle', { class: 'sk-pt' + (isSel ? ' sel' : '') + (centre ? ' centre' : ''), cx: c[0].toFixed(4), cy: c[1].toFixed(4), r: (centre ? 0.7 * r : r).toFixed(4) }));
          });
        }
      }
    }
    syncButtons();
  }

  function syncButtons() {
    const sh = api.state.step === 'shape' && api.canShape();
    $('fineInput').checked = fine;
    const zoomOk = fine || (sh && free()); // free sides: the zoom buttons also work without fine-tuning
    $('zoomIn').disabled = !zoomOk || views[0].z >= ZMAX;
    $('zoomOut').disabled = !zoomOk || views[0].z <= zmin() + 1e-9;
    $('zoomReset').disabled = !zoomOk || Math.abs(views[0].z - 1) < 1e-9;
    $('ptRemove').disabled = !(sh && fine && selPt && !(one() && selPt.idx === (shownRow(selPt.k).length - 1) >> 1));
    $('sideReset').disabled = !(sh && selSide !== null) || (selSide !== null && api.sideStraight(selSide));
  }

  // ---------------------------------------------------------------- pointer handling
  const ptrs = new Map();

  function attach(tile) {
    const svg = $('sketch' + tile);
    svg.addEventListener('contextmenu', (e) => { if (fine) e.preventDefault(); });
    const cancel = () => {
      if (active && active.preview) active.preview.remove();
      active = null;
    };
    svg.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse' && !(fine && (e.button === 1 || e.button === 2))) return;
      if (api.state.step !== 'shape') return;
      e.preventDefault();
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      svg.setPointerCapture(e.pointerId);
      if (ptrs.size === 2 && fine) {
        cancel();
        const [a, b] = [...ptrs.values()];
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        active = { kind: 'pinch', tile, dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z0: views[tile].z, p0: normAt(tile, mid), base: api.baseWindow(tile) };
        return;
      }
      if (ptrs.size > 1) return;
      if (fine && views[tile].z > 1 && (e.shiftKey || e.button === 1 || e.button === 2)) {
        const w = windowFor(tile, api.baseWindow(tile));
        active = { kind: 'pan', tile, id: e.pointerId, start: [e.clientX, e.clientY], c0: [w.cx, w.cy], h: w.h };
        return;
      }
      const hit = fine && e.target.closest && e.target.closest('[data-k]');
      if (hit) {
        const k = Number(hit.getAttribute('data-k'));
        const idx = Number(hit.getAttribute('data-i'));
        selSide = k;
        selPt = { k, idx };
        if (hit.getAttribute('data-c') === '1') { render(); return; }
        active = { kind: 'drag', tile, k, idx, id: e.pointerId, before: api.snap(), moved: false, e };
        render();
        return;
      }
      const preview = el('path', { class: 'sk-prev', d: '' });
      svg.append(preview);
      active = { kind: 'stroke', tile, id: e.pointerId, raw: [[e.clientX, e.clientY]], len: 0, preview, e };
    });

    svg.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (!active) return;
      if (active.kind === 'stroke' && e.pointerId === active.id) {
        const last = active.raw[active.raw.length - 1];
        const d = Math.hypot(e.clientX - last[0], e.clientY - last[1]);
        if (d < 1) return;
        active.len += d;
        active.raw.push([e.clientX, e.clientY]);
        if (active.len > 6) active.preview.setAttribute('d', pathOf(active.raw.map((p) => svgPt(fromPx(tile, p)))));
      } else if (active.kind === 'drag' && e.pointerId === active.id) {
        const k = active.k;
        if (free()) {
          const P = editPts(k);
          const m = P.length;
          let idx = active.idx;
          let z = edm(tile, k).toAbs(fromPx(tile, [e.clientX, e.clientY]));
          if (one() && idx > m) { idx = 2 * m - idx; z = halfK(k, z); }
          if (idx < 0 || idx >= P.length) return;
          P[idx] = z;
          const rows = rowsWith(k, P);
          const why = refusal(rows, 0); // the quick checks while dragging; the whole check follows on release
          if (why) {
            if (!active.warned) { active.warned = true; api.flash(why); }
            return;
          }
          active.warned = false;
          active.moved = true;
          active.last = rows;
          api.setFreeRows(rows, true);
          return;
        }
        const [u, d] = fromDisk(tile, k, fromPx(tile, [e.clientX, e.clientY]));
        let uv = uvOf(k, u, d);
        const P = editPts(k);
        const m = P.length;
        let idx = active.idx;
        if (one()) {
          if (idx > m) { idx = 2 * m - idx; uv = [1 - uv[0], -uv[1]]; }
        }
        if (idx < 0 || idx >= P.length) return;
        P[idx] = uv;
        const row = rowFrom(P);
        if (crosses(k, row)) {
          if (!active.warned) { active.warned = true; api.flash(api.T().sketchCross); }
          return;
        }
        active.warned = false;
        active.moved = true;
        api.setSide(k, row, true);
      } else if (active.kind === 'pan' && e.pointerId === active.id) {
        const r = api.edBox(tile).getBoundingClientRect();
        const base = api.baseWindow(tile);
        setView(tile, views[tile].z, active.c0[0] - ((e.clientX - active.start[0]) / r.width) * 2 * active.h, active.c0[1] + ((e.clientY - active.start[1]) / r.height) * 2 * active.h, base);
        api.zoomed();
      } else if (active.kind === 'pinch' && ptrs.size >= 2) {
        const [a, b] = [...ptrs.values()];
        const dist = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const f = boxFrac(tile, mid);
        zoomAt(tile, active.z0 * (dist / active.dist), f[0], f[1], active.p0, active.base);
      }
    });

    const finish = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (svg.hasPointerCapture && svg.hasPointerCapture(e.pointerId)) svg.releasePointerCapture(e.pointerId);
      const a = active;
      if (!a) return;
      if (a.kind === 'pinch') { if (ptrs.size < 2) active = null; return; }
      if (a.kind === 'pan') { active = null; return; }
      if (e.pointerId !== a.id) return;
      active = null;
      if (a.kind === 'stroke') {
        a.preview.remove();
        if (e.type === 'pointercancel') return;
        if (a.len < 6) tapDone(tile, a.raw[0], a.e);
        else strokeDone(tile, a.raw, a.e);
      } else if (a.kind === 'drag') {
        if (a.moved && free()) {
          const why = e.type === 'pointercancel' ? 'cancel' : refusal(a.last);
          if (why) { // not a valid set after all: back to the sides before the drag
            if (why !== 'cancel') api.flash(why);
            api.restore(a.before);
          } else {
            api.pushUndo(a.before);
            api.requestHq();
            api.refit();
          }
        } else if (a.moved && e.type !== 'pointercancel') {
          api.pushUndo(a.before);
          api.requestHq();
        }
        render();
      }
    };
    svg.addEventListener('pointerup', finish);
    svg.addEventListener('pointercancel', finish);
    svg.addEventListener('wheel', (e) => {
      if (!fine || api.state.step !== 'shape') return;
      e.preventDefault();
      const f = boxFrac(tile, [e.clientX, e.clientY]);
      zoomAt(tile, views[tile].z * Math.pow(1.0018, -e.deltaY), f[0], f[1], normAt(tile, [e.clientX, e.clientY]), api.baseWindow(tile));
    }, { passive: false });
  }
  attach(0);
  attach(1);

  // ---------------------------------------------------------------- buttons
  $('fineInput').addEventListener('change', () => {
    fine = $('fineInput').checked;
    selPt = null;
    if (!fine) for (const v of views) { v.z = 1; v.cx = v.cy = 0; }
    api.zoomed();
  });
  $('zoomIn').addEventListener('click', () => zoomBy(1.6));
  $('zoomOut').addEventListener('click', () => zoomBy(1 / 1.6));
  $('zoomReset').addEventListener('click', resetView);
  $('ptRemove').addEventListener('click', removePoint);
  $('sideReset').addEventListener('click', straightenSide);
  document.addEventListener('keydown', (e) => {
    if (!fine || api.state.step !== 'shape' || !selPt) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { e.preventDefault(); removePoint(); }
  });

  return {
    render,
    windowFor,
    /** forget selections and zoom (the tiling, the form or the step changed) */
    reset() {
      selSide = null; selPt = null; active = null; ptrs.clear();
      for (const v of views) { v.z = 1; v.cx = v.cy = 0; }
    },
    get fine() { return fine; },
    set fine(v) { fine = !!v; },
    get zoom() { return views[0].z; },
    setSelectedSide(k) { selSide = k; },
    sync: syncButtons,
  };
}

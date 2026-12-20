// The "three kinds of space" section: a table of tilings {p,q}, and a viewer card for the chosen one.
// Elliptic: a turnable sphere on a 2D canvas. Flat: a still tiling. Hyperbolic: the tiling in the
// Poincare disk (one marked point, its tiles numbered) and a button that shows it in the app (callback from app.js).
import { STRINGS } from './i18n.js';
import { geodesicSample } from './geometry/hyperbolic.js';
import { kindOf, facts, sphereTiling, flatTiling, hyperbolicTiling } from './geometry/regular.js';

const RANGE = [3, 4, 5, 6, 7];
const COL = { tile: 'rgba(127,211,200,.82)', hi: '#ff7a59', ink: '#1d2036', gold: '#f6c453', backEdge: 'rgba(246,240,226,.4)', ball: '#2a3060' };

const $ = (id) => document.getElementById(id);
let lang = 'nl';
let sel = { p: 5, q: 3 };
let opts = { onShow: () => {}, canShow: true };
let rot = identity();
let sphere = null; // cached sphereTiling for the current selection
let flat = null;
let hyper = null; // cached hyperbolicTiling
let ready = false;

function identity() { return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; }
const mul = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const apply = (R, v) => [R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2], R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2], R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2]];
const rotY = (t) => [[Math.cos(t), 0, Math.sin(t)], [0, 1, 0], [-Math.sin(t), 0, Math.cos(t)]];
const rotX = (t) => [[1, 0, 0], [0, Math.cos(t), -Math.sin(t)], [0, Math.sin(t), Math.cos(t)]];
const nrm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function orthonormalize(R) {
  const x = nrm(R[0]);
  const z = nrm(cross(x, R[1]));
  return [x, cross(z, x), z];
}

/** Rotation taking unit vector a to unit vector b (Rodrigues). */
function rotationTo(a, b) {
  const v = cross(a, b), c = dot(a, b), k = 1 / (1 + c);
  return [
    [c + v[0] * v[0] * k, v[0] * v[1] * k - v[2], v[0] * v[2] * k + v[1]],
    [v[0] * v[1] * k + v[2], c + v[1] * v[1] * k, v[1] * v[2] * k - v[0]],
    [v[0] * v[2] * k - v[1], v[1] * v[2] * k + v[0], c + v[2] * v[2] * k],
  ];
}

const T = () => STRINGS[lang];
const fmt = (x) => (Math.round(x * 10) / 10).toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { maximumFractionDigits: 1 });
const isWhole = (x) => Math.abs(x - Math.round(x)) < 1e-9;

// ------------------------------------------------------------------ table
function buildTable() {
  const L = T();
  const table = $('spTable');
  table.replaceChildren();
  table.setAttribute('aria-label', L.spTableLabel);
  const mk = (tag, attrs = {}, text) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; };
  const thead = mk('thead');
  const r1 = mk('tr');
  r1.append(mk('th', { scope: 'col', rowspan: '2', class: 'sp-corner' }, L.spRowHead), mk('th', { scope: 'colgroup', colspan: String(RANGE.length) }, L.spColHead));
  const r2 = mk('tr');
  for (const q of RANGE) r2.append(mk('th', { scope: 'col' }, String(q)));
  thead.append(r1, r2);
  const tbody = mk('tbody');
  for (const p of RANGE) {
    const tr = mk('tr');
    tr.append(mk('th', { scope: 'row' }, String(p)));
    for (const q of RANGE) {
      const kind = kindOf(p, q);
      const td = mk('td');
      const b = mk('button', { type: 'button', class: `sp-cell ${kind}`, 'data-p': String(p), 'data-q': String(q), 'aria-label': L.spCell(p, q, kind), 'aria-pressed': String(p === sel.p && q === sel.q) });
      b.append(mk('span', { class: 'pq', 'aria-hidden': 'true' }, `{${p},${q}}`), mk('span', { class: 'kd', 'aria-hidden': 'true' }, L.spKindsShort[kind]));
      b.addEventListener('click', () => select(p, q));
      td.append(b);
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  $('spLegend').replaceChildren(...['elliptic', 'flat', 'hyperbolic'].map((k) => {
    const li = mk('li');
    li.append(mk('span', { class: `sp-key ${k}`, 'aria-hidden': 'true' }), document.createTextNode(L.spKindsShort[k] === L.spKinds[k] ? L.spKinds[k] : `${L.spKindsShort[k]} = ${L.spKinds[k]}`));
    return li;
  }));
  $('spLegendH').textContent = L.spLegendH;
}

function select(p, q) {
  sel = { p, q };
  document.querySelectorAll('.sp-cell').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.p) === p && Number(b.dataset.q) === q)));
  resetView();
  renderCard();
}

function resetView() {
  sphere = null; flat = null; hyper = null;
  const { p, q } = sel;
  if (kindOf(p, q) === 'elliptic') {
    sphere = sphereTiling(p, q);
    rot = rotationTo(sphere.vertices[0], nrm([0.3, 0.22, 0.93]));
  } else if (kindOf(p, q) === 'flat') {
    flat = flatTiling(p, q, 5);
  } else {
    hyper = hyperbolicTiling(p, q, 0.006);
  }
}

// ------------------------------------------------------------------ card
function renderCard() {
  const L = T();
  const { p, q } = sel;
  const f = facts(p, q);
  $('spCardH').textContent = L.spCardH(p, q, f.kind);
  $('spCalc').textContent = L.spCalc(q, fmt(f.angle), fmt(f.total), isWhole(f.angle));
  $('spCmp').textContent = L.spCmp[f.cmp + 1];
  const facts_ = $('spFacts');
  facts_.replaceChildren();
  const text = { elliptic: L.spTextElliptic(f.tiles, fmt(f.sphereAngle)), flat: L.spTextFlat, hyperbolic: L.spTextHyper }[f.kind];
  if (f.kind === 'elliptic') {
    for (const s of [L.spTiles(f.tiles), L.spEdges(f.edges), L.spVertices(f.vertices), L.spSphereAngle(fmt(f.sphereAngle))]) { const li = document.createElement('li'); li.textContent = s; facts_.append(li); }
  }
  $('spText').textContent = text;
  const go = $('spGo');
  go.hidden = f.kind !== 'hyperbolic';
  go.textContent = L.spGo(p, q);
  go.disabled = !opts.canShow;
  const cv = $('spCanvas');
  const label = { elliptic: L.spPicSphere, flat: L.spPicFlat, hyperbolic: L.spPicHyper }[f.kind](p, q);
  cv.setAttribute('aria-label', f.kind === 'elliptic' ? `${label} ${L.spSphereHint}` : label);
  cv.classList.toggle('turn', f.kind === 'elliptic');
  if (f.kind === 'elliptic') cv.setAttribute('tabindex', '0'); else cv.removeAttribute('tabindex');
  $('spCap').textContent = { elliptic: L.spSphereHint, flat: L.spFlatHint, hyperbolic: L.spHyperHint }[f.kind];
  draw();
}

// ------------------------------------------------------------------ drawing
function sizeCanvas() {
  const cv = $('spCanvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(cv.clientWidth * dpr));
  if (cv.width !== w || cv.height !== w) { cv.width = w; cv.height = w; }
  return w;
}

function draw() {
  if (!ready) return;
  const S = sizeCanvas();
  const ctx = $('spCanvas').getContext('2d');
  ctx.clearRect(0, 0, S, S);
  ctx.fillStyle = COL.ink;
  ctx.fillRect(0, 0, S, S);
  const kind = kindOf(sel.p, sel.q);
  if (kind === 'elliptic') drawSphere(ctx, S);
  else if (kind === 'flat') drawFlat(ctx, S);
  else drawHyper(ctx, S);
}

function label(ctx, text, x, y, S) {
  ctx.font = `800 ${Math.round(S * 0.045)}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = S * 0.012; ctx.strokeStyle = 'rgba(246,240,226,.9)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = COL.ink;
  ctx.fillText(text, x, y);
}

/** Clip to the visible part of the half sphere { v : n.v >= 0 }, seen from the front (n a unit vector). */
function clipHalfSphere(ctx, n, c, rad) {
  const h = Math.hypot(n[0], n[1]);
  ctx.beginPath();
  if (h < 1e-9) { // its border is the rim itself: all or nothing
    if (n[2] > 0) ctx.arc(c, c, rad, 0, Math.PI * 2);
  } else {
    const N = 48;
    const d = [n[1] / h, -n[0] / h]; // where the border meets the rim (the other end is -d)
    const w = [(-n[0] * n[2]) / h, (-n[1] * n[2]) / h]; // frontmost point of the border
    const u = [n[0] / h, n[1] / h]; // middle of the rim part
    const to = (e, t) => ctx.lineTo(c + rad * (Math.cos(t) * d[0] + Math.sin(t) * e[0]), c - rad * (Math.cos(t) * d[1] + Math.sin(t) * e[1]));
    for (let i = 0; i <= N; i++) to(w, (Math.PI * i) / N);
    for (let i = N; i >= 0; i--) to(u, (Math.PI * i) / N);
    ctx.closePath();
  }
  ctx.clip();
}

function drawSphere(ctx, S) {
  const { vertices, edges, faces } = sphere;
  const c = S / 2, rad = S * 0.45;
  const rv = vertices.map((v) => apply(rot, v));
  const pt = (v) => [c + rad * v[0], c - rad * v[1]];
  const arc = (a, b, n) => { // points along the great circle arc between unit vectors a and b
    const w = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))), s = Math.sin(w);
    const out = [];
    for (let i = 0; i <= n; i++) { const t = i / n, ka = Math.sin((1 - t) * w) / s, kb = Math.sin(t * w) / s; out.push([ka * a[0] + kb * b[0], ka * a[1] + kb * b[1], ka * a[2] + kb * b[2]]); }
    return out;
  };
  // the ball
  ctx.beginPath(); ctx.arc(c, c, rad, 0, Math.PI * 2); ctx.fillStyle = COL.ball; ctx.fill();
  const lw = Math.max(1.5, S * 0.006);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  // back edges, faint, under the tiles
  ctx.strokeStyle = COL.backEdge; ctx.lineWidth = lw * 0.8;
  for (const [i, j] of edges) {
    const pts = arc(rv[i], rv[j], 20);
    ctx.beginPath(); let pen = false;
    for (let k = 0; k < pts.length; k++) {
      if (pts[k][2] < 0) { const [x, y] = pt(pts[k]); if (pen) ctx.lineTo(x, y); else ctx.moveTo(x, y); pen = true; } else pen = false;
    }
    ctx.stroke();
  }
  // which faces touch the marked vertex, numbered around it
  const mark = rv[0];
  const ref = Math.abs(vertices[0][2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e1 = nrm(cross(vertices[0], ref)), e2 = cross(vertices[0], e1);
  const centre = (face) => nrm(face.reduce((s, i) => [s[0] + vertices[i][0], s[1] + vertices[i][1], s[2] + vertices[i][2]], [0, 0, 0]));
  const around = faces.map((f, k) => ({ k, f })).filter((x) => x.f.includes(0))
    .map((x) => { const m = centre(x.f); return { ...x, a: Math.atan2(dot(m, e2), dot(m, e1)) }; })
    .sort((x, y) => x.a - y.a);
  const hiNo = new Map(around.map((x, n) => [x.k, n + 1]));
  // front faces: a face is the overlap of the half spheres on the inner side of its edges, so clip
  // to each of those in turn. This stays exact for faces that also reach round the back.
  faces.forEach((face, k) => {
    if (!face.some((i) => rv[i][2] > 0) && centre(face).reduce((s, x, i) => s + rot[2][i] * x, 0) < 0) return;
    ctx.save();
    for (let i = 0; i < face.length; i++) clipHalfSphere(ctx, nrm(cross(rv[face[i]], rv[face[(i + 1) % face.length]])), c, rad);
    ctx.fillStyle = hiNo.has(k) ? COL.hi : COL.tile;
    ctx.fillRect(0, 0, S, S);
    ctx.restore();
  });
  // front edges
  ctx.strokeStyle = COL.ink; ctx.lineWidth = lw * 1.4;
  for (const [i, j] of edges) {
    const pts = arc(rv[i], rv[j], 20);
    ctx.beginPath(); let pen = false;
    for (let k = 0; k < pts.length; k++) {
      if (pts[k][2] >= 0) { const [x, y] = pt(pts[k]); if (pen) ctx.lineTo(x, y); else ctx.moveTo(x, y); pen = true; } else pen = false;
    }
    ctx.stroke();
  }
  // soft light and the rim
  const g = ctx.createRadialGradient(c - rad * 0.35, c - rad * 0.4, rad * 0.1, c, c, rad);
  g.addColorStop(0, 'rgba(255,255,255,.14)'); g.addColorStop(.7, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(14,17,36,.28)');
  ctx.beginPath(); ctx.arc(c, c, rad, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(246,240,226,.6)'; ctx.lineWidth = lw; ctx.stroke();
  // numbers on the tiles around the marked point, then the marked point itself
  for (const x of around) {
    const m = apply(rot, centre(x.f));
    if (m[2] > 0.2) { const [px, py] = pt(m); label(ctx, String(hiNo.get(x.k)), px, py, S); }
  }
  if (mark[2] > 0) {
    const [mx, my] = pt(mark);
    ctx.beginPath(); ctx.arc(mx, my, S * 0.016, 0, Math.PI * 2); ctx.fillStyle = COL.gold; ctx.fill();
    ctx.lineWidth = lw; ctx.strokeStyle = COL.ink; ctx.stroke();
  }
}

function drawFlat(ctx, S) {
  const h = { '3,6': 2.7, '4,4': 2.5, '6,3': 2.5 }[`${sel.p},${sel.q}`];
  const k = S / (2 * h), c = S / 2;
  const P = ([x, y]) => [c + k * x, c - k * y];
  const lw = Math.max(1.5, S * 0.006);
  const hi = flat.tiles.filter((t) => t.corners.some(([x, y]) => Math.hypot(x, y) < 1e-6))
    .map((t) => ({ t, a: Math.atan2(t.center[1], t.center[0]) })).sort((a, b) => a.a - b.a);
  const hiSet = new Set(hi.map((x) => x.t));
  ctx.lineJoin = 'round';
  for (const t of flat.tiles) {
    ctx.beginPath();
    t.corners.forEach((v, i) => { const [x, y] = P(v); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
    ctx.closePath();
    ctx.fillStyle = hiSet.has(t) ? COL.hi : COL.tile; ctx.fill();
    ctx.strokeStyle = COL.ink; ctx.lineWidth = lw * 1.4; ctx.stroke();
  }
  hi.forEach((x, n) => { const [px, py] = P(x.t.center); label(ctx, String(n + 1), px, py, S); });
  ctx.beginPath(); ctx.arc(c, c, S * 0.016, 0, Math.PI * 2); ctx.fillStyle = COL.gold; ctx.fill();
  ctx.lineWidth = lw; ctx.strokeStyle = COL.ink; ctx.stroke();
}

function drawHyper(ctx, S) {
  const c = S / 2, rad = S * 0.45;
  const P = ([x, y]) => [c + rad * x, c - rad * y];
  const base = Math.max(1.5, S * 0.006) * 1.4;
  const size = (t) => { let m = 0; for (let i = 0; i < t.corners.length; i++) for (let j = i + 1; j < t.corners.length; j++) m = Math.max(m, Math.hypot(t.corners[i][0] - t.corners[j][0], t.corners[i][1] - t.corners[j][1])); return m * rad; };
  const hi = hyper.tiles.filter((t) => t.corners.some(([x, y]) => Math.hypot(x, y) < 1e-6))
    .map((t) => ({ t, a: Math.atan2(t.center[1], t.center[0]) })).sort((a, b) => a.a - b.a);
  const hiSet = new Set(hi.map((x) => x.t));
  ctx.save();
  ctx.beginPath(); ctx.arc(c, c, rad, 0, Math.PI * 2); ctx.clip();
  // tile colour everywhere first, so tiles too small to draw leave no ring of background at the rim
  ctx.fillStyle = COL.tile; ctx.fillRect(0, 0, S, S);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const path = (t) => {
    const n = t.corners.length;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = t.corners[i], b = t.corners[(i + 1) % n];
      const steps = Math.min(12, Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) * rad / 10)));
      const pts = steps === 1 ? [a, b] : geodesicSample(a, b, steps);
      pts.forEach((z, k) => { const [x, y] = P(z); if (i === 0 && k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
    }
    ctx.closePath();
  };
  ctx.fillStyle = COL.hi;
  for (const x of hi) { path(x.t); ctx.fill(); }
  ctx.strokeStyle = COL.ink;
  for (const t of hyper.tiles) {
    ctx.lineWidth = Math.min(base, size(t) * 0.07);
    path(t); ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(c, c, rad, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(246,240,226,.6)'; ctx.lineWidth = Math.max(1.5, S * 0.006); ctx.stroke();
  hi.forEach((x, n) => { const [px, py] = P(x.t.center); label(ctx, String(n + 1), px, py, S); });
  ctx.beginPath(); ctx.arc(c, c, S * 0.016, 0, Math.PI * 2); ctx.fillStyle = COL.gold; ctx.fill();
  ctx.lineWidth = Math.max(1.5, S * 0.006); ctx.strokeStyle = COL.ink; ctx.stroke();
}

// ------------------------------------------------------------------ turning the sphere
function turn(dx, dy) {
  rot = orthonormalize(mul(mul(rotY(dx), rotX(dy)), rot));
  draw();
}

function initSphereInput() {
  const cv = $('spCanvas');
  let drag = null;
  cv.addEventListener('pointerdown', (e) => {
    if (kindOf(sel.p, sel.q) !== 'elliptic') return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { cv.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const k = 1 / (cv.clientWidth * 0.45);
    turn((e.clientX - drag.x) * k, (e.clientY - drag.y) * k);
    drag.x = e.clientX; drag.y = e.clientY;
  });
  const end = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('keydown', (e) => {
    if (kindOf(sel.p, sel.q) !== 'elliptic') return;
    const step = 0.15;
    const m = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!m) return;
    e.preventDefault();
    turn(m[0], m[1]);
  });
}

// ------------------------------------------------------------------ public
/** opts: { onShow(p, q, message), canShow } where onShow shows {p,q} in the disk. */
export function initSpaces(o) {
  opts = { ...opts, ...o };
  ready = true;
  initSphereInput();
  $('spGo').addEventListener('click', () => opts.onShow(sel.p, sel.q, T().spGoDone(sel.p, sel.q)));
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => draw()).observe($('spPic'));
  else window.addEventListener('resize', draw);
  resetView();
  setSpacesLang(lang);
}

export function setSpacesLang(l) {
  lang = l;
  if (!ready) return;
  const L = T();
  $('spacesH').textContent = L.spTitle;
  $('spacesIntro').textContent = L.spIntro;
  $('spNote').textContent = L.spNote;
  buildTable();
  renderCard();
}

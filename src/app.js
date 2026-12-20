import { Iso, rotation, dragIso, walkIso, triangleInfo, geodesicCircle, cabs, hdist } from './geometry/hyperbolic.js';
import { Frame } from './geometry/frame.js';
import { makeTiling, isHyperbolic, isModeValid, reduceView, MODES, TWO } from './geometry/tiling.js';
import { makeTwoTiling, edgeCurve, reflect, straightEdges, oneStraight, setOneEdge, cloneEdges, edgesStraight, paintMask, N_HANDLES, N_ONE, editorSide, editorHandle, handlePosition, handleValueAt } from './geometry/twotile.js';
import { HyperRenderer, webgl2Available } from './render.js';
import { paintElements, paintSegments, paintAll, reachTile } from './painter.js';
import { PRESETS, buildPreset } from './samples.js';
import { STRINGS, NAMES, detectLang } from './i18n.js';
import { initSpaces, setSpacesLang } from './spaces.js';
import { toTileCoords, drawGuides, drawGuidesTwo, drawGuidesTri, drawGuidesFree, NS } from './editor.js';
import { planGoto, viewAt } from './geometry/goto.js';
import { isPoly } from './geometry/sidecurve.js';
import { initShapeUi } from './shapeui.js';
import { FREE_S, makeFreeTiling, cloneFree, freeGeom, freeOutline, freeShaderData, freeStraightRows, freeIsStraight, toFreeRows, editMap } from './geometry/freetile.js';
import { N_TRI, straightTri, cloneTri, triStraight, triOffset, triLimit, triPoint, triCurve, triHandleU, triHandleValueAt, triUniforms } from './geometry/tripair.js';

const $ = (id) => document.getElementById(id);
const N_TILE = 1024; // side of the tile textures
const N_TILE_FREE = 2048; // ... while free sides are in use: the tile then fills only part of the wider texture domain
let texN = N_TILE;
const DISK_FRAC = 0.965;
const SWATCHES = ['#ff7a59', '#f6c453', '#2fb8a8', '#3b82f6', '#9b5de5', '#f15bb5', '#ffffff', '#1d2036'];

const TILE_BG = ['#ffd9a8', '#bfe3f2'];
const blankArt = (bg) => ({ strokes: [], image: null, bg });
const IDENT = [Iso.identity()];
const PLAIN_TILE = '#6db3ae'; // the tile colour of the cards in spaces.js (COL.tile over COL.ink)
const isPlain = () => !state.two && !state.one.image && !state.one.strokes.length && state.one.bg === PLAIN_TILE;
const homeView = () => (state.home ? rotation(state.home) : Iso.identity());

// The art of the one-tile pattern (state.one) and of the two tiles (state.tiles) are kept apart,
// so switching between the layouts never loses work.
const state = {
  lang: 'en',
  p: 7, q: 3, mode: 'rotate',
  two: false, oneBack: null,
  form: 'poly', // the two-tile form: 'poly' (chessboard polygons, even q) or 'tri' (two triangles, any q)
  one: blankArt('#14313b'),
  polyTiles: [blankArt(TILE_BG[0]), blankArt(TILE_BG[1])],
  triTiles: [blankArt(TILE_BG[0]), blankArt(TILE_BG[1])],
  triRows: straightTri(), // the three curves of the triangle form (one row per side)
  edgeSets: {}, // shaped edges of the two tiles per p, so they survive a change of p and back
  oneSets: {}, // shaped sides of the one tile (rotate mode) per p; every side carries the same curve
  freeSets: {}, // free sides (geometry/freetile.js) per form, p and q: rows of absolute points, see freetile.js
  step: 'draw', // 'shape' or 'draw'
  imgTile: 0,
  tool: 'pen', color: '#ff7a59', width: 14,
  view: Iso.identity(),
  home: 0, // turn (radians) of the view the "home" button and a new tiling start from; set by a preset
  tri: [], placing: false,
  edges: false,
  preset: 'sunflower',
};
// The edges that are being shaped: the shared edges of two tiles, or the sides of the one tile.
// The art of the two tiles of the form that is shown.
Object.defineProperty(state, 'tiles', { get() { return this.form === 'tri' ? this.triTiles : this.polyTiles; } });
Object.defineProperty(state, 'edges2', {
  get() {
    if (this.two && this.form === 'tri') return this.triRows;
    if (this.two) return this.edgeSets[this.p] || (this.edgeSets[this.p] = straightEdges(this.p));
    return this.oneSets[this.p] || (this.oneSets[this.p] = oneStraight(this.p));
  },
  set(v) {
    if (this.two && this.form === 'tri') this.triRows = v;
    else (this.two ? this.edgeSets : this.oneSets)[this.p] = v;
  },
});
// Shaping works with two tiles and with one tile in rotate mode (mirror and tile mode sides lie on mirrors).
const canShape = () => state.two || state.mode === 'rotate';
// Free sides (ADR 0007): while the shape step is open, or once a side has been drawn freely, the tile frame has
// the wider texture domain FREE_S and the sides are rows of {free: points} in state.freeSets.
const formNow = () => (state.two ? (state.form === 'tri' ? 'tri' : 'poly') : 'one');
const freeKey = () => `${formNow()}:${state.p},${state.q}`;
const freeSet = () => state.freeSets[freeKey()] || null;
const freeActive = () => canShape() && !!freeSet() && !freeIsStraight(freeSet());
const freeOn = () => canShape() && (state.step === 'shape' || freeActive());
let curFree = false; // the frame the tiling t was made for
let geomCache = null;
const freeGeomNow = () => {
  const rows = freeSet();
  if (!geomCache || geomCache.rows !== rows || geomCache.t !== t) geomCache = { rows, t, g: freeGeom(t, formNow(), rows) };
  return geomCache.g;
};
const freeTilings = new Map();
const cloneFreeSets = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.map(cloneFree)]));
// One tile with a curved side: the art is then only invariant under the p rotations about the centre.
const shapedOne = () => !state.two && state.mode === 'rotate' && (freeActive() || !edgesStraight(state.edges2));
// Triangle form: two tiles that are the halves of the rotate-mode kite; needs no mask (the shader works it out).
const tri = () => state.two && state.form === 'tri';
const needsEven = () => state.two && state.form === 'poly';
const usesMask = () => !freeActive() && ((state.two && !tri()) || shapedOne());
const renderShape = () => (tri() ? 'tri' : shapedOne());
const edgesAreStraight = () => (freeSet() ? freeIsStraight(freeSet()) : tri() ? triStraight(state.triRows) : edgesStraight(state.edges2));
const cloneE = (e) => e.map((r) => r.slice());
const straightLegacy = () => (tri() ? straightTri() : state.two ? straightEdges(state.p) : oneStraight(state.p));
const legacyTiling = () => (needsEven() ? makeTwoTiling(state.p, state.q) : makeTiling(state.p, state.q));
const tilingNow = () => {
  if (!freeOn()) return legacyTiling();
  const key = `${state.p},${state.q}`;
  if (!freeTilings.has(key)) freeTilings.set(key, makeFreeTiling(state.p, state.q));
  return freeTilings.get(key);
};
// Free rows exist whenever the free frame is on; old rows (numbers, polylines) are converted once, with the old tiling.
function ensureFree() {
  if (!freeOn() || freeSet()) return;
  const t0 = legacyTiling();
  const form = formNow();
  const legacyStraight = tri() ? triStraight(state.triRows) : edgesStraight(state.edges2);
  if (legacyStraight) state.freeSets[freeKey()] = freeStraightRows(t0, form);
  else {
    state.freeSets[freeKey()] = toFreeRows(t0, form, state.edges2);
    state.edges2 = straightLegacy();
  }
}
// Leaving the shape step with only straight free sides: back to the old frame (and the old rows, all straight).
function settleFree() {
  const f = freeSet();
  if (f && state.step !== 'shape' && freeIsStraight(f)) delete state.freeSets[freeKey()];
}
// The art is stored relative to the texture domain: rescale when the frame changes.
const frameFactor = (from, to) => (!!from === !!to ? 1 : to ? legacyTiling().s / FREE_S : FREE_S / legacyTiling().s);
const scaleStrokes = (strokes, f) => (f === 1 ? strokes : strokes.map((st) => ({ ...st, pts: st.pts.map((q) => [q[0] * f, q[1] * f]), width: st.width * f })));
const scaleImage = (im, f) => (im && f !== 1 ? { ...im, cx: im.cx * f, cy: im.cy * f, width: im.width * f } : im);
function rescaleArts() {
  for (let i = 0; i < nTiles(); i++) {
    const a = art(i);
    if (!!a.free === curFree) continue;
    const f = frameFactor(a.free, curFree);
    a.strokes = scaleStrokes(a.strokes, f);
    a.image = scaleImage(a.image, f);
    a.free = curFree;
  }
}
const TRI_COLORS_SIDES = ['#ff7a59', '#2fb8a8', '#f6c453'];
let renderShaped = false;
const cloneSets = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, cloneEdges(v)]));
const art = (i = 0) => (state.two ? state.tiles[i] : state.one);
const nTiles = () => (state.two ? 2 : 1);
const effMode = () => (state.two ? TWO : state.mode);
const rotateLike = () => (tri() ? 'rotate' : effMode());
let t = makeTiling(7, 3);
let elements = [];
let renderer = null;
let strokeCanvases = [];
let strokeCtxs = [];
// 2D context for a canvas that is uploaded to WebGL. Firefox (seen in 159, Linux, Intel) swaps red and blue when it
// uploads a large GPU-backed canvas; willReadFrequently keeps the canvas in main memory, where the colours are right.
const ctx2d = (c) => c.getContext('2d', { willReadFrequently: true });
let maskCanvas = null;
let maskCtx = null;
const history = [];
let batchCounter = 0;
let glOk = true;
const tf = new Frame(); // reductions applied to the triangle's world points (see frame.js)
const MIN_TRI_DIST = 0.08; // hyperbolic distance: closer points make a degenerate triangle

const nf = {};
function fmt(x, digits = 1) {
  const key = state.lang + digits;
  if (!nf[key]) nf[key] = new Intl.NumberFormat(state.lang, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return nf[key].format(x);
}
const screenOf = (w) => state.view.apply(tf.forward(w));
const worldOf = (z) => tf.backward(state.view.inverse().apply(z));

// ---------------------------------------------------------------- language
const T = () => STRINGS[state.lang];

function setText(id, text) { const el = $(id); if (el) el.textContent = text; }

function applyLang() {
  const L = T();
  document.documentElement.lang = state.lang;
  document.title = L.docTitle;
  setText('appName', NAMES[state.lang]);
  setText('tagline', state.two ? L.taglineTwo : L.tagline);
  setText('explainLink', L.explain);
  setText('langLabel', L.langLabel);
  document.querySelectorAll('.lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === state.lang)));
  $('disk').setAttribute('aria-label', L.stageLabel);
  setText('walkHint', L.walkHint);
  setText('backBtn', L.backToStart);
  setText('goTitle', L.goTitle);
  setText('goTile', L.goTile);
  setText('goCorner', L.goCorner);
  setText('goSide', L.goSide);
  setText('edgesLbl', L.showFigure(state.p, tri()));
  setText('exportSummary', L.exportTitle);
  setText('exportSizeLbl', L.exportSize);
  setText('exportBtn', L.exportBtn);
  setText('tab-draw', L.tabDraw);
  setText('tab-tiles', L.tabTiles);
  setText('tab-measure', L.tabMeasure);
  $('noGl').textContent = L.noWebgl;
  const names = { pen: L.toolPen, eraser: L.toolEraser, image: L.toolImage };
  document.querySelectorAll('.tool[data-tool]').forEach((b) => { b.querySelector('span').textContent = names[b.dataset.tool]; });
  $('undoBtn').querySelector('span').textContent = L.undo;
  $('clearBtn').querySelector('span').textContent = L.clear;
  setText('colorLbl', L.color);
  setText('customLbl', '+');
  $('colorInput').setAttribute('aria-label', L.color);
  setText('bgLbl', L.background);
  setText('widthLbl', L.width);
  setText('uploadBtn', L.upload);
  setText('uploadDrop', L.uploadDrop);
  setText('uploadPrivacy', L.uploadPrivacy);
  setText('imgSizeLbl', L.imgSize);
  setText('imgRotLbl', L.imgRotate);
  setText('imgRemove', L.imgRemove);
  setText('imgFill', L.imgFill);
  setText('presetsH', L.presets);
  setText('pLbl', L.corners + ' (p)');
  setText('qLbl', L.meet + ' (q)');
  setText('tilingNote', L.tilingNote);
  setText('symH', L.symmetry);
  setText('triH', L.triTitle);
  setText('triIntro', L.triIntro);
  setText('triClear', L.triClear);
  setText('triTip', L.triTip);
  setText('explainH', L.explainTitle);
  setText('paperH', L.paperTitle);
  setText('paperIntro', L.paperIntro);
  setText('paperRule', L.paperRule);
  ['five', 'six', 'seven'].forEach((k, i) => {
    const c = L.paperCards[i];
    setText(`paper-${k}-h`, c.h);
    setText(`paper-${k}-sum`, c.sum);
    setText(`paper-${k}-txt`, c.txt);
    setText(`paper-${k}-cap`, c.cap);
    document.querySelector(`.pcard.${k} svg`).setAttribute('aria-label', c.label);
  });
  setText('paperStepsH', L.paperStepsH);
  $('paperSteps').replaceChildren(...L.paperSteps.map((s) => Object.assign(document.createElement('li'), { textContent: s })));
  setText('paperTip', L.paperTip);
  setText('paperHonest', L.paperHonest);
  setText('paperGoText', L.paperGoText);
  setText('paperGo', L.paperGo);
  setSpacesLang(state.lang);
  setText('footer', L.footer);
  $('blocks').innerHTML = '';
  for (const [h, p] of L.blocks) {
    const d = document.createElement('div');
    const h3 = document.createElement('h3');
    h3.textContent = h;
    const para = document.createElement('p');
    para.textContent = p;
    d.append(h3, para);
    $('blocks').append(d);
  }
  buildPresets();
  syncTilingUi();
  syncLayoutUi();
  buildHandles();
  syncTriangleUi();
  document.querySelector('a.skip').textContent = state.lang === 'nl' ? 'Naar de bediening' : 'Skip to controls';
  if (!glOk) disableControls();
}

function disableControls() {
  document.querySelectorAll('#panel button:not([role=tab]), #panel input, #panel select, .stage-bar button, .stage-bar input, .stage-bar select, .stage-bar summary').forEach((el) => {
    el.disabled = true;
    if (el.tagName === 'SUMMARY') el.setAttribute('aria-disabled', 'true');
  });
  const ex = $('exportBox');
  if (ex) ex.open = false;
}

function setLang(l, save = true) {
  state.lang = l;
  if (save) { try { localStorage.setItem('curveland.lang', l); } catch { /* private mode */ } }
  applyLang();
}

// ---------------------------------------------------------------- status toast
let flashTimer = 0;
function flash(text) {
  const s = $('status');
  s.textContent = text;
  s.classList.add('on');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => s.classList.remove('on'), 2800);
}

// ---------------------------------------------------------------- rendering schedule
let rafId = 0;
let hqTimer = 0;
const dirtyEd = [true, true]; // the editor picture of tile i must be read back from the renderer
let fastNext = false;
let holdFrames = false; // an example with pictures is loading: draw nothing rather than a half-loaded state
let hqForced = false; // a full-quality frame was asked for: a fast request in the same frame must not downgrade it

const markEditors = () => { dirtyEd[0] = true; dirtyEd[1] = true; };
const edCanvas = (i) => $(i ? 'editorCanvas2' : 'editorCanvas');
const edOverlay = (i) => $(i ? 'editorOverlay2' : 'editorOverlay');
const edBox = (i) => $(i ? 'editor2' : 'editor');

function requestFrame(fast = false) {
  if (fast) {
    if (!hqForced) fastNext = true;
    clearTimeout(hqTimer);
    hqTimer = setTimeout(() => requestFrame(false), 180);
  } else {
    hqForced = true;
    fastNext = false;
    clearTimeout(hqTimer);
  }
  if (!rafId) rafId = requestAnimationFrame(frame);
}

let editorBuf = new Uint8ClampedArray(texN * texN * 4);
function frame() {
  rafId = 0;
  if (!glOk || holdFrames) return;
  const ss = fastNext && !hqForced ? 1 : 2;
  fastNext = false;
  hqForced = false;
  try {
    renderer.draw(state.view, { ss, diskFrac: DISK_FRAC, edges: state.step === 'shape' && canShape(), figure: state.edges, plain: isPlain() });
    for (let i = 0; i < nTiles(); i++) {
      if (!dirtyEd[i]) continue;
      dirtyEd[i] = false;
      renderer.readTile(editorBuf, i);
      edCanvas(i).getContext('2d').putImageData(new ImageData(editorBuf, texN, texN), 0, 0);
    }
  } catch (e) {
    console.error(e);
  }
  updateOverlay();
}

function tileChanged(i = 0, fast = true) {
  dirtyEd[i] = true;
  renderer.touchStrokes(i);
  requestFrame(fast);
}

// ---------------------------------------------------------------- tiling / group
// Strokes of a one-tile pattern are painted under the group; in two-tile mode every stroke is
// painted once, directly, in its own tile.
function paintStroke(i, st, from, to) {
  if (state.two) paintSegments(strokeCtxs[i], texN, t, IDENT, st, from, to, false);
  else paintSegments(strokeCtxs[0], texN, t, elements, st, from, to);
}

function repaintStrokes(only) {
  for (let i = 0; i < nTiles(); i++) {
    if (only !== undefined && only !== i) continue;
    if (state.two) {
      const ctx = strokeCtxs[i];
      ctx.clearRect(0, 0, texN, texN);
      for (const st of art(i).strokes) paintSegments(ctx, texN, t, IDENT, st, 0, st.pts.length - 1, false);
    } else {
      paintAll(strokeCtxs[0], texN, t, elements, art(0).strokes);
    }
    renderer.touchStrokes(i);
  }
}

function placementOf(i = 0) {
  const im = art(i).image;
  return im ? { cx: im.cx, cy: im.cy, angle: im.angle, width: im.width } : { cx: 0, cy: 0, angle: 0, width: 1 };
}

function rebuildMask() {
  paintMask(maskCtx, texN, t, state.edges2);
  renderer.setMask(maskCanvas);
}

// Group elements that paint a stroke: the whole group, or (one tile, shaped sides) only the p rotations
// about the centre, so the art of the shaped tile is not also copied by the half turns.
function paintingElements() {
  if (state.two) return [];
  if (shapedOne()) return Array.from({ length: t.p }, (_, j) => rotation(2 * t.A * j));
  return paintElements(t, state.mode);
}

// When the first side gets a curve (or the last one is made straight again) the stroke canvases change
// meaning: repaint them and tell the renderer.
function syncFreeData() {
  renderer.setFree(freeActive() ? freeShaderData(freeGeomNow(), t.s) : null);
}

function syncShaped() {
  if (tri()) return;
  const sh = shapedOne();
  if (sh === renderShaped) return;
  renderShaped = sh;
  elements = paintingElements();
  renderer.setTiling(t, effMode(), sh);
  repaintStrokes();
}

// Hand everything the renderer needs for the current layout to it (also after a lost context).
function syncRenderer() {
  renderShaped = shapedOne();
  renderer.setTiling(t, effMode(), renderShape());
  if (tri()) renderer.setTri(triUniforms(t, state.triRows));
  syncFreeData();
  for (let i = 0; i < nTiles(); i++) {
    const a = art(i);
    renderer.setBackground(a.bg, i);
    renderer.setStrokes(strokeCanvases[i], i);
    renderer.setImage(a.image ? a.image.canvas : null, i);
    renderer.setPlacement(placementOf(i), i);
  }
  if (usesMask()) rebuildMask();
}

// Anything that rebuilds the editors (undo, layout, p/q) ends a drag that is still going on.
function endDrags() {
  editorPointer = null;
  drawing = null;
  imgDrag = null;
  shapeDrag = null;
}

// The tile texture is larger while free sides are in use (the tile then fills only part of the texture domain,
// so the lines would be soft). Returns true when the size changed; the canvases are then empty and must be repainted.
function syncTexN() {
  const want = freeActive() ? Math.min(N_TILE_FREE, renderer.limits().maxTexture) : N_TILE;
  if (want === texN) return false;
  texN = want;
  for (const c of [...strokeCanvases, maskCanvas, edCanvas(0), edCanvas(1)]) { c.width = texN; c.height = texN; }
  editorBuf = new Uint8ClampedArray(texN * texN * 4);
  renderer.setTileSize(texN);
  return true;
}
// After a change of the size outside applyTiling.
function refreshTex() {
  if (!syncTexN()) return;
  syncRenderer();
  repaintStrokes();
  markEditors();
  requestFrame(false);
}

function applyTiling({ resetView = true } = {}) {
  endDrags();
  if (needsEven()) {
    if (!isModeValid(TWO, state.p, state.q)) state.q = evenQ(state.p, state.q);
  } else if (!state.two && !isModeValid(state.mode, state.p, state.q)) state.mode = 'rotate';
  settleFree();
  ensureFree();
  fitCache = null;
  t = tilingNow();
  curFree = freeOn();
  rescaleArts();
  syncTexN();
  elements = paintingElements();
  syncRenderer();
  repaintStrokes();
  if (resetView) { cancelGo(); state.view = homeView(); tf.reset(); }
  else reduceNow();
  syncTilingUi();
  syncLayoutUi();
  buildHandles();
  drawEditorGuides();
  syncTriangleUi();
  markEditors();
  requestFrame(false);
}

function drawEditorGuides() {
  for (let i = 0; i < nTiles(); i++) {
    const a = art(i);
    const im = a.image ? { ...a.image, aspect: a.image.canvas.height / a.image.canvas.width } : null;
    const frame = state.tool === 'image' && state.imgTile === i;
    if (freeOn() && freeSet()) {
      const g = freeGeomNow();
      const sides = tri() ? g.curves.map((c, k) => c.map(editMap(t, 'tri', i, k).toEd)) : null;
      drawGuidesFree(edOverlay(i), t, freeOutline(g, i), sides, TRI_COLORS_SIDES, im, frame);
    } else if (tri()) {
      const sign = i === 0 ? 1 : -1;
      const sides = [0, 1, 2].map((k) => triCurve(t, state.triRows, k, 32, sign));
      drawGuidesTri(edOverlay(i), t, sides, TRI_COLORS_SIDES, im, frame);
    } else if (state.two || (state.mode === 'rotate' && (shapedOne() || state.step === 'shape'))) drawGuidesTwo(edOverlay(i), t, state.edges2, i, im, frame);
    else drawGuides(edOverlay(i), t, state.mode, im, frame);
  }
  zoomEditors();
  positionHandles();
  if (shapeUi) shapeUi.render();
}

// The triangle form fills only a part of the tile square: show that part large. The canvas and both
// svg layers are enlarged and shifted inside the (clipping) editor box; coordinates stay the same.
function triWindow() {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < 3; k++) {
    for (let j = 0; j <= 24; j++) {
      const u = j / 24;
      const lim = triLimit(t, k, u);
      for (const d of [-lim, 0, lim]) {
        const q = triPoint(t, k, u, d);
        x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]);
        y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
      }
    }
  }
  let h = Math.min(1, Math.max(x1 - x0, y1 - y0) / (2 * t.s) * 1.08 + 0.02);
  const cx = Math.max(-1 + h, Math.min(1 - h, (x0 + x1) / (2 * t.s)));
  const cy = Math.max(-1 + h, Math.min(1 - h, (y0 + y1) / (2 * t.s)));
  return { h, cx, cy };
}

// Free sides: show the tile's current outline large (about FIT_FILL of the window), the same scale for both tiles.
// The fit is kept while the user draws or drags and renewed after an accepted edit; zooming out shows the whole area.
const FIT_FILL = 0.76;
let fitCache = null;
const invalidateFit = () => { if (!shapeUi || Math.abs(shapeUi.zoom - 1) < 1e-9) fitCache = null; };
function freeFit() {
  const key = `${freeKey()}|${nTiles()}`;
  if (fitCache && fitCache.key === key && fitCache.t === t) return fitCache;
  const g = freeGeomNow();
  const boxes = [];
  for (let i = 0; i < nTiles(); i++) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const q of freeOutline(g, i)) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    boxes.push([x0, x1, y0, y1]);
  }
  const half = Math.max(...boxes.map(([x0, x1, y0, y1]) => Math.max(x1 - x0, y1 - y0))) / (2 * t.s);
  const h = Math.min(1, Math.max(0.15, half / FIT_FILL));
  const at = (c) => Math.max(-1 + h, Math.min(1 - h, c / t.s));
  fitCache = { key, t, h, c: boxes.map(([x0, x1, y0, y1]) => ({ cx: at((x0 + x1) / 2), cy: at((y0 + y1) / 2) })) };
  return fitCache;
}
function freeWindow(i) {
  const f = freeFit();
  return { h: f.h, ...(f.c[i] || f.c[0]) };
}
const baseWindow = (i = 0) => (freeOn() && freeSet() ? freeWindow(i) : tri() ? triWindow() : { h: 1, cx: 0, cy: 0 });
const editorWindow = (i = 0) => (shapeUi && state.step === 'shape' && canShape() ? shapeUi.windowFor(i, baseWindow(i)) : baseWindow(i));

function zoomEditors() {
  for (let i = 0; i < 2; i++) {
    const w = editorWindow(i);
    const els = [edCanvas(i), edOverlay(i), $('sketch' + i), $('handles' + i)];
    for (const el of els) {
      if (!tri() && w.h >= 1) { el.style.cssText = ''; continue; }
      const size = 100 / w.h;
      el.style.inset = 'auto';
      el.style.width = el.style.height = size.toFixed(3) + '%';
      el.style.left = (50 - ((w.cx + 1) / 2) * size).toFixed(3) + '%';
      el.style.top = (50 - ((1 - w.cy) / 2) * size).toFixed(3) + '%';
    }
  }
}

function reduceNow() {
  const r = reduceView(t, rotateLike(), state.view);
  if (r.view !== state.view) {
    state.view = r.view;
    tf.push(r.g);
  }
}

function minOther(x) {
  for (let y = 3; y <= 10; y++) if (isHyperbolic(x, y)) return y;
  return 10;
}

// Nearest even q (two-tile mode needs an even number of tiles around a corner), the lower one on a tie.
function evenQ(p, q) {
  const c = [4, 6, 8, 10].filter((x) => isHyperbolic(p, x));
  c.sort((a, b) => Math.abs(a - q) - Math.abs(b - q) || a - b);
  return c.length ? c[0] : 4;
}

function setPQ(p, q, which) {
  if (!isHyperbolic(p, q)) {
    if (which === 'p') { q = minOther(p); flash(T().flashQ(q)); }
    else { p = minOther(q); flash(T().flashP(p)); }
  }
  if (needsEven() && q % 2) {
    const q2 = evenQ(p, q);
    flash(T().twoQOnlyEven(q2));
    q = q2;
  }
  const before = snapshot();
  const same = p === state.p && q === state.q;
  state.p = p;
  state.q = q;
  state.preset = null;
  if (!same) state.home = 0;
  if (!same) history.push(() => restore(before));
  applyTiling();
}

function setMode(m) {
  if (!isModeValid(m, state.p, state.q)) return;
  if (m === state.mode) return;
  const before = snapshot();
  state.mode = m;
  state.preset = null;
  history.push(() => restore(before));
  applyTiling({ resetView: false });
}

// One tile <-> two tiles. Nothing is lost: the art of both layouts is kept apart, and the change
// goes into the undo history.
function setLayout(two, { record = true } = {}) {
  if (two === state.two) return;
  const before = snapshot();
  state.preset = null;
  state.home = 0;
  if (two) {
    state.two = true;
    state.oneBack = null;
    if (state.tiles.every((a) => !a.strokes.length && !a.image)) state.step = 'shape'; // blank start
    if (needsEven() && state.q % 2) {
      const q2 = evenQ(state.p, state.q);
      flash(T().twoOddQ(state.q, q2));
      state.oneBack = { from: [state.p, state.q], to: [state.p, q2] };
      state.q = q2;
    }
  } else {
    state.two = false;
    const b = state.oneBack;
    state.oneBack = null;
    if (b && state.p === b.to[0] && state.q === b.to[1] && isModeValid(state.mode, b.from[0], b.from[1])) {
      state.q = b.from[1];
      flash(T().twoQBack(state.q));
    }
  }
  if (record) history.push(() => restore(before));
  applyTiling();
}

// Triangle <-> polygon form of the two tiles. The art of both forms is kept apart; the polygon form
// needs an even q.
function setForm(f, { record = true } = {}) {
  if (f === state.form) return;
  const before = snapshot();
  state.form = f;
  state.preset = null;
  state.home = 0;
  if (needsEven() && state.q % 2) {
    const q2 = evenQ(state.p, state.q);
    flash(T().twoOddQ(state.q, q2));
    state.oneBack = { from: [state.p, state.q], to: [state.p, q2] };
    state.q = q2;
  } else if (tri() && state.oneBack && state.p === state.oneBack.to[0] && state.q === state.oneBack.to[1]) {
    state.q = state.oneBack.from[1]; // the odd q the polygon form took away comes back
    state.oneBack = null;
    flash(T().twoQBack(state.q));
  }
  if (state.tiles.every((a) => !a.strokes.length && !a.image)) state.step = 'shape'; // blank start
  if (record) history.push(() => restore(before));
  applyTiling({ resetView: false });
}

function syncTilingUi() {
  const L = T();
  const pSel = $('pSel');
  const qSel = $('qSel');
  if (!pSel.options.length) {
    for (let i = 3; i <= 10; i++) { pSel.add(new Option(String(i), String(i))); qSel.add(new Option(String(i), String(i))); }
  }
  pSel.value = String(state.p);
  qSel.value = String(state.q);
  for (const o of qSel.options) o.disabled = needsEven() && Number(o.value) % 2 === 1;
  setText('tilingInfo', L.tilingInfo(state.p, state.q));
  setText('edgesLbl', L.showFigure(state.p, tri()));
  setText('tilingNote', L.tilingNote + (needsEven() ? ' ' + L.twoQNote : ''));
  const names = [[L.modeRotate, L.modeRotateDesc], [L.modeMirror, L.modeMirrorDesc], [L.modeTile, L.modeTileDesc]];
  document.querySelectorAll('.mode').forEach((el, i) => {
    const m = MODES[i];
    const ok = isModeValid(m, state.p, state.q);
    el.querySelector('input').checked = state.mode === m;
    el.querySelector('input').disabled = !ok;
    el.classList.toggle('disabled', !ok);
    el.querySelector('.mt').textContent = names[i][0];
    el.querySelector('.md').textContent = ok ? names[i][1] : L.modeTileOdd;
  });
  document.querySelectorAll('.preset').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === state.preset)));
}

// Everything in the Draw and Pattern tabs that depends on one tile / two tiles.
function syncLayoutUi() {
  const L = T();
  const two = state.two;
  document.body.classList.toggle('two', two);
  setText('tagline', two ? L.taglineTwo : L.tagline);
  setText('layoutLbl', L.layoutTitle);
  setText('layoutOneLbl', L.layoutOne);
  setText('layoutTwoLbl', L.layoutTwo);
  setText('layoutDesc', two ? L.layoutTwoDesc : L.layoutOneDesc);
  document.querySelectorAll('input[name=layout]').forEach((r) => { r.checked = (r.value === 'two') === two; });
  $('formPick').hidden = !two;
  setText('formLbl', L.formLbl);
  setText('formTriLbl', L.formTri);
  setText('formPolyLbl', L.formPoly);
  setText('formDesc', tri() ? L.formDescTri : L.formDescPoly);
  document.querySelectorAll('input[name=form]').forEach((r) => { r.checked = r.value === state.form; });
  $('card1').hidden = !two;
  for (let i = 0; i < 2; i++) {
    $('cardLbl' + i).hidden = !two;
    setText('cardLbl' + i, L.tileName(i + 1));
    $('tileCtl' + i).hidden = !two;
    setText('tileBgLbl' + i, L.tileBg(i + 1));
    $('bgInput' + i).setAttribute('aria-label', L.tileBg(i + 1));
    $('bgInput' + i).value = state.tiles[i].bg;
    setText('tileUp' + i, L.tileUpload(i + 1));
    setText('tileRm' + i, L.tileRemove(i + 1));
    edCanvas(i).setAttribute('aria-label', two ? L.editorLabelTwo(i + 1) : L.editorLabel);
  }
  $('bgInput').value = state.one.bg;
  $('bgField').hidden = two;
  $('uploadBtn').hidden = two;
  syncStepUi();
  setText('editorHint', tri() ? L.editorHintTri : two ? L.editorHintTwo : L.editorHint);
  $('modes').hidden = two;
  $('twoSymNote').hidden = !two;
  setText('twoSymNote', L.twoSymNote);
  syncImageUi();
}

function buildPresets() {
  const box = $('presets');
  box.innerHTML = '';
  for (const pr of PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset';
    b.dataset.id = pr.id;
    b.innerHTML = '<span></span><small></small>';
    b.firstChild.textContent = T().preset[pr.id];
    b.lastChild.textContent = `{${pr.p},${pr.q}}`;
    b.addEventListener('click', () => loadPreset(pr));
    box.append(b);
  }
}

const copyArt = (a) => ({ strokes: a.strokes.slice(), image: a.image && { ...a.image }, bg: a.bg, free: !!a.free });
const putArt = (a, c) => { a.strokes = c.strokes.slice(); a.image = c.image && { ...c.image }; a.bg = c.bg; a.free = !!c.free; };

function snapshot() {
  return {
    two: state.two, form: state.form, triRows: cloneTri(state.triRows),
    p: state.p, q: state.q, mode: state.mode, preset: state.preset, home: state.home,
    oneBack: state.oneBack && { from: state.oneBack.from.slice(), to: state.oneBack.to.slice() },
    edgeSets: cloneSets(state.edgeSets),
    oneSets: cloneSets(state.oneSets),
    freeSets: cloneFreeSets(state.freeSets),
    arts: [copyArt(state.one), ...state.polyTiles.map(copyArt), ...state.triTiles.map(copyArt)],
  };
}

function restore(sn) {
  state.two = sn.two;
  state.form = sn.form;
  state.triRows = cloneTri(sn.triRows);
  state.p = sn.p; state.q = sn.q; state.mode = sn.mode; state.preset = sn.preset; state.home = sn.home;
  state.oneBack = sn.oneBack && { from: sn.oneBack.from.slice(), to: sn.oneBack.to.slice() };
  state.edgeSets = cloneSets(sn.edgeSets);
  state.oneSets = cloneSets(sn.oneSets);
  state.freeSets = cloneFreeSets(sn.freeSets);
  putArt(state.one, sn.arts[0]);
  putArt(state.polyTiles[0], sn.arts[1]);
  putArt(state.polyTiles[1], sn.arts[2]);
  putArt(state.triTiles[0], sn.arts[3]);
  putArt(state.triTiles[1], sn.arts[4]);
  applyTiling();
}

// An example that comes with pictures (pr.files, in src/art/) is loaded first; it is shown once all of them are there.
const presetPics = new Map(); // preset id -> Promise of its canvases
let presetWait = null; // the id of the example that is being waited for
function loadPicture(url, size) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = size; c.height = size;
      ctx2d(c).drawImage(img, 0, 0, size, size);
      resolve(c);
    };
    img.onerror = () => reject(new Error(`cannot load ${url}`));
    img.src = url;
  });
}
function presetPictures(pr) {
  if (!presetPics.has(pr.id)) {
    const size = Math.min(N_TILE_FREE, renderer.limits().maxTexture);
    const p = Promise.all(pr.files.map((f) => loadPicture(new URL(`./art/${f}`, import.meta.url).href, size)));
    p.catch(() => presetPics.delete(pr.id)); // a failed load may be tried again
    presetPics.set(pr.id, p);
  }
  return presetPics.get(pr.id);
}

function loadPreset(pr, record = true) {
  presetWait = pr.files ? pr.id : null;
  if (pr.files) {
    presetPictures(pr).then((canvases) => {
      if (presetWait !== pr.id) return; // another example was chosen in the meantime
      presetWait = null;
      holdFrames = false;
      applyPreset(pr, record, canvases);
    }, () => {
      if (presetWait !== pr.id) return;
      presetWait = null;
      holdFrames = false;
      flash(T().imgBad);
      if (!record) loadPreset(PRESETS[0], false); // a deep link that failed: the default example
      else requestFrame(false);
    });
    return;
  }
  applyPreset(pr, record);
}

function applyPreset(pr, record, canvases) {
  const before = snapshot();
  state.p = pr.p; state.q = pr.q; state.preset = pr.id; state.oneBack = null;
  state.home = ((pr.home || 0) * Math.PI) / 180;
  if (pr.free) {
    // free sides and one picture per tile, both in the free frame (a.free), placed over the whole texture domain
    state.two = true;
    state.form = 'poly';
    state.freeSets[freeKey()] = pr.rows.map(cloneFree);
    pr.files.forEach((f, i) => putArt(state.tiles[i], { strokes: [], image: { canvas: canvases[i], name: f, cx: 0, cy: 0, angle: 0, width: 2 }, bg: pr.bg[i], free: true }));
  } else if (pr.two && pr.form === 'tri') {
    state.two = true;
    state.form = 'tri';
    const sample = buildPreset(pr, makeTiling(pr.p, pr.q));
    sample.tiles.forEach((tl, i) => putArt(state.triTiles[i], { strokes: tl.strokes.map((s) => ({ ...s })), image: null, bg: tl.bg }));
    state.triRows = cloneE(sample.rows);
  } else if (pr.two) {
    state.two = true;
    state.form = 'poly';
    const sample = buildPreset(pr, makeTwoTiling(pr.p, pr.q));
    sample.tiles.forEach((tl, i) => putArt(state.tiles[i], { strokes: tl.strokes.map((s) => ({ ...s })), image: null, bg: tl.bg }));
    state.edges2 = cloneEdges(sample.edges);
  } else {
    state.two = false;
    state.mode = pr.mode;
    state.oneSets[pr.p] = oneStraight(pr.p); // presets are drawn for straight sides
    const sample = buildPreset(pr, makeTiling(pr.p, pr.q));
    putArt(state.one, { strokes: sample.strokes.map((s) => ({ ...s })), image: null, bg: sample.bg });
  }
  if (!pr.free) delete state.freeSets[freeKey()];
  state.step = 'draw'; // a preset comes with a picture
  if (record) history.push(() => restore(before));
  applyTiling();
}

// ---------------------------------------------------------------- editor interaction
let drawing = null;
let imgDrag = null;

function setTool(tool) {
  state.tool = tool;
  document.querySelectorAll('.tool[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
  for (let i = 0; i < 2; i++) {
    edBox(i).classList.toggle('move', tool === 'image');
  }
  drawEditorGuides();
}

// The two steps above the drawing surface: 1 Shape (drag the sides of the tile) and 2 Draw.
function setStep(step) {
  if (state.step === step) return;
  state.step = step;
  if (shapeUi) shapeUi.reset();
  if (freeOn() !== curFree) applyTiling({ resetView: false });
  else refreshTex();
  syncStepUi();
  drawEditorGuides();
  requestFrame(false);
}

function syncStepUi() {
  const L = T();
  const shape = state.step === 'shape';
  document.body.classList.toggle('step-shape', shape);
  document.querySelectorAll('input[name=step]').forEach((r) => { r.checked = r.value === state.step; });
  setText('stepShapeLbl', L.stepShape);
  setText('stepDrawLbl', L.stepDraw);
  $('stepSwitch').setAttribute('aria-label', L.stepLabel);
  const can = canShape();
  $('shapeBox').hidden = !(shape && can);
  $('shapeBlocked').hidden = !(shape && !can);
  for (let i = 0; i < 2; i++) edBox(i).classList.toggle('shape', shape && can);
  setText('shapeHint', (tri() ? L.shapeHintTri : state.two ? L.shapeHintTwo(state.p) : L.shapeHintOne(state.p)) + ' ' + L.shapeDraw);
  for (const [id, key] of [['fineLbl', 'fineLbl'], ['sideReset', 'shapeSideReset'], ['ptRemove', 'ptRemove']]) setText(id, L[key]);
  for (const [id, key] of [['zoomIn', 'zoomInLbl'], ['zoomOut', 'zoomOutLbl'], ['zoomReset', 'zoomResetLbl']]) $(id).setAttribute('aria-label', L[key]);
  setText('shapeBlockedText', L.shapeBlocked);
  setText('shapeToRotate', L.shapeToRotate);
  setText('shapeToTwo', L.shapeToTwo);
  setText('shapeReset', L.shapeReset);
  $('shapeReset').disabled = edgesAreStraight();
  if (state.tool === 'image' && shape) setTool('pen');
}

// Strokes are kept inside the disc the painter keeps correct (see painter.js reachRadius).
function clampReach(w) {
  const R = state.two ? 0.985 : reachTile(t);
  const n = Math.hypot(w[0], w[1]);
  return n > R ? [(w[0] / n) * R, (w[1] / n) * R] : w;
}

let editorPointer = null;

function initEditorCanvas(i) {
  const cv = edCanvas(i);
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (editorPointer !== null) return; // a second finger is ignored
    if (state.step === 'shape') return;
    if (state.tool === 'image' && !art(i).image) return; // nothing to move: do not draw
    const a = art(i);
    editorPointer = e.pointerId;
    cv.setPointerCapture(e.pointerId);
    const w = clampReach(toTileCoords(cv, e));
    if (state.tool === 'image' && a.image) {
      imgDrag = { i, w, cx: a.image.cx, cy: a.image.cy };
      if (state.imgTile !== i) { state.imgTile = i; syncImageUi(); drawEditorGuides(); }
      return;
    }
    const batch = 'b' + (++batchCounter);
    const st = {
      color: state.color, width: state.width / 300, eraser: state.tool === 'eraser',
      pts: [w], batch,
    };
    a.strokes.push(st);
    drawing = { st, last: w, i };
    paintStroke(i, st, 0, 0);
    history.push(() => { a.strokes = a.strokes.filter((s) => s.batch !== batch); repaintStrokes(i); tileChanged(i, false); });
    tileChanged(i);
    if (state.preset) { state.preset = null; syncTilingUi(); }
  });
  cv.addEventListener('pointermove', (e) => {
    if (e.pointerId !== editorPointer) return;
    if (imgDrag && imgDrag.i === i && art(i).image) {
      const w = toTileCoords(cv, e);
      const im = art(i).image;
      im.cx = imgDrag.cx + (w[0] - imgDrag.w[0]);
      im.cy = imgDrag.cy + (w[1] - imgDrag.w[1]);
      imageChanged();
      return;
    }
    if (!drawing || drawing.i !== i) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) {
      const w = clampReach(toTileCoords(cv, ev));
      if (Math.hypot(w[0] - drawing.last[0], w[1] - drawing.last[1]) < 0.004) continue;
      drawing.st.pts.push(w);
      drawing.last = w;
      const k = drawing.st.pts.length - 1;
      paintStroke(i, drawing.st, k, k);
    }
    tileChanged(i);
  });
  const end = (e) => {
    if (e.pointerId !== editorPointer) return;
    editorPointer = null;
    if (drawing || imgDrag) { drawing = null; imgDrag = null; requestFrame(false); }
    if (cv.hasPointerCapture(e.pointerId)) cv.releasePointerCapture(e.pointerId);
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('lostpointercapture', end);
  cv.addEventListener('wheel', (e) => {
    const im = art(i).image;
    if (state.tool !== 'image' || !im) return;
    e.preventDefault();
    if (state.imgTile !== i) { state.imgTile = i; syncImageUi(); }
    im.width = Math.min(10, Math.max(0.1, im.width * Math.exp(-e.deltaY * 0.001)));
    $('imgSize').value = String(Math.round(im.width * 100));
    imageChanged();
  }, { passive: false });
}

function initEditor() {
  initEditorCanvas(0);
  initEditorCanvas(1);
  shapeUi = initShapeUi({
    state, t: () => t, tri, nTiles, edCanvas, edBox, T, flash, canShape,
    rowOf: (k) => (freeSet() ? freeSet()[k] : tri() ? state.triRows[k] : state.edges2[k]),
    free: () => freeOn() && !!freeSet(), form: formNow, freeRows: () => freeSet(),
    setFreeRows, restore: (sn) => { shapeRestore(sn); edgesChanged(false); },
    snap: shapeSnap,
    pushUndo: (before) => history.push(() => { shapeRestore(before); edgesChanged(false); }),
    setSide, straighten: straightenSide, sideStraight,
    baseWindow, window: editorWindow,
    zoomed: () => { if (Math.abs(shapeUi.zoom - 1) < 1e-9) fitCache = null; zoomEditors(); positionHandles(); shapeUi.render(); },
    refresh: () => shapeUi.render(),
    refit: () => { invalidateFit(); zoomEditors(); positionHandles(); shapeUi.render(); },
    requestHq: () => requestFrame(false),
  });

  // tools
  document.querySelectorAll('.tool[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $('undoBtn').addEventListener('click', () => { const u = history.pop(); if (u) u(); });
  $('clearBtn').addEventListener('click', () => {
    const n = nTiles();
    const arts = [...Array(n).keys()].map(art);
    if (arts.every((a) => !a.strokes.length && !a.image)) return;
    const saved = arts.map((a) => ({ strokes: a.strokes, image: a.image, free: !!a.free })); // in the frame of this moment
    arts.forEach((a) => { a.strokes = []; a.image = null; });
    history.push(() => {
      arts.forEach((a, i) => {
        const f = frameFactor(saved[i].free, a.free); // the frame may have toggled since
        a.strokes = scaleStrokes(saved[i].strokes, f);
        a.image = scaleImage(saved[i].image, f);
      });
      repaintStrokes(); syncImage(); markEditors(); requestFrame(false);
    });
    repaintStrokes();
    syncImage();
    markEditors();
    requestFrame(false);
  });
  const sw = $('swatches');
  for (const c of SWATCHES) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'swatch'; b.style.background = c; b.setAttribute('aria-label', c);
    b.setAttribute('aria-pressed', String(c === state.color));
    b.addEventListener('click', () => setColor(c));
    sw.append(b);
  }
  $('colorInput').addEventListener('input', (e) => setColor(e.target.value));
  $('bgInput').addEventListener('input', (e) => setBg(0, e.target.value));
  $('bgInput0').addEventListener('input', (e) => setBg(0, e.target.value));
  $('bgInput1').addEventListener('input', (e) => setBg(1, e.target.value));
  $('widthInput').addEventListener('input', (e) => { state.width = Number(e.target.value); });
  $('widthInput').value = String(state.width);
  if (state.tool === 'eraser') setTool('pen');

  // layout and edge shaping
  document.querySelectorAll('input[name=layout]').forEach((r) => r.addEventListener('change', () => setLayout(r.value === 'two')));
  document.querySelectorAll('input[name=step]').forEach((r) => r.addEventListener('change', () => setStep(r.value)));
  document.querySelectorAll('input[name=form]').forEach((r) => r.addEventListener('change', () => setForm(r.value)));
  $('shapeToRotate').addEventListener('click', () => setMode('rotate'));
  $('shapeToTwo').addEventListener('click', () => setLayout(true));
  $('shapeReset').addEventListener('click', () => {
    if (edgesAreStraight()) return;
    const before = shapeSnap();
    if (freeSet()) state.freeSets[freeKey()] = freeStraightRows(t, formNow());
    state.edges2 = straightLegacy();
    history.push(() => { shapeRestore(before); edgesChanged(false); });
    edgesChanged(false);
  });
  const ro = new ResizeObserver(() => { positionHandles(); if (shapeUi) shapeUi.render(); });
  ro.observe($('editor'));
  ro.observe($('editor2'));

  // upload
  $('uploadBtn').addEventListener('click', () => { uploadTarget = 0; $('fileInput').click(); });
  for (let i = 0; i < 2; i++) {
    $('tileUp' + i).addEventListener('click', () => { uploadTarget = i; $('fileInput').click(); });
    $('tileRm' + i).addEventListener('click', () => removeImage(i, true));
  }
  $('fileInput').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadImageFile(f, uploadTarget); e.target.value = ''; });
  // a file dropped anywhere else must not make the browser navigate away from the page
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => { if (hasFiles(e)) e.preventDefault(); });
  const dropOn = (el, target) => {
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drop'); });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('drop');
      const f = e.dataTransfer && e.dataTransfer.files[0];
      if (f) loadImageFile(f, target());
    });
  };
  dropOn($('editor'), () => 0);
  dropOn($('editor2'), () => 1);
  dropOn($('uploadBox'), () => (state.two ? state.imgTile : 0));
  $('imgSize').addEventListener('input', (e) => { const im = art(state.imgTile).image; if (im) { im.width = Number(e.target.value) / 100; imageChanged(); } });
  $('imgRot').addEventListener('input', (e) => { const im = art(state.imgTile).image; if (im) { im.angle = (Number(e.target.value) * Math.PI) / 180; imageChanged(); } });
  $('imgRemove').addEventListener('click', () => removeImage(state.imgTile, true));
  $('imgFill').addEventListener('click', () => {
    const im = art(state.imgTile).image;
    if (!im) return;
    const a = art(state.imgTile);
    const prev = { cx: im.cx, cy: im.cy, angle: im.angle, width: im.width };
    const was = !!a.free;
    Object.assign(im, fillPlacement(im.canvas));
    history.push(() => { if (a.image) { Object.assign(a.image, scaleImage(prev, frameFactor(was, a.free))); syncImage(); } });
    syncImage();
  });
}

let uploadTarget = 0;

function setBg(i, hex) {
  art(i).bg = hex;
  renderer.setBackground(hex, i);
  dirtyEd[i] = true;
  requestFrame(true);
}

function setColor(c) {
  state.color = c;
  if (state.tool === 'eraser') setTool('pen');
  $('colorInput').value = c;
  document.querySelectorAll('.swatch').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('aria-label') === c)));
}

// ---------------------------------------------------------------- shaping the shared edges
// Each tile shows handles on its own outline. A handle slides along the normal of the edge (see
// twotile.js); tile 2 sees every edge the other way round, so its side and handle numbers are mirrored.
let handleEls = [[], []];
let shapeUi = null; // freehand drawing and fine-tuning of the sides (shapeui.js)
let shapeDrag = null;
let lastEdit = null;

function buildHandles() {
  const n = rowLen();
  if (shapeUi) shapeUi.reset();
  for (let tile = 0; tile < 2; tile++) {
    const svg = $('handles' + tile);
    svg.replaceChildren();
    handleEls[tile] = [];
    if (tile >= nTiles()) continue;
    const hl = document.createElementNS(NS, 'path');
    hl.setAttribute('class', 'edgehl');
    hl.setAttribute('fill', 'none');
    svg.append(hl);
    for (let j = 0; j < (tri() ? 3 : state.p); j++) {
      for (let idx = 0; idx < n; idx++) {
        if (!state.two && idx === (n - 1) / 2) continue; // the middle of a side of the one tile stays put
        const g = document.createElementNS(NS, 'g');
        g.setAttribute('class', 'hnd');
        g.setAttribute('role', 'slider');
        g.setAttribute('tabindex', '0');
        g.setAttribute('aria-valuemin', '-100');
        g.setAttribute('aria-valuemax', '100');
        g.setAttribute('aria-orientation', 'horizontal');
        const hit = document.createElementNS(NS, 'circle');
        hit.setAttribute('class', 'hit');
        const vis = document.createElementNS(NS, 'circle');
        vis.setAttribute('class', 'vis');
        g.append(hit, vis);
        const k = sideOf(tile, j);
        const i = handleOf(tile, idx);
        g.addEventListener('pointerenter', () => setHl(k, i, 'hover'));
        g.addEventListener('pointerleave', () => clearHl('hover'));
        g.addEventListener('focus', () => setHl(k, i, 'focus'));
        g.addEventListener('blur', () => clearHl('focus'));
        g.addEventListener('keydown', (e) => onHandleKey(e, tile, j, idx));
        g.addEventListener('pointerdown', (e) => onHandleDown(e, tile, j, idx, g));
        svg.append(g);
        handleEls[tile].push({ g, hit, vis, j, idx, k, i });
      }
    }
  }
  hl = { hover: null, focus: null, drag: null };
  positionHandles();
}

// Number of handles on one edge: 3 on a shared edge of two tiles, 5 (4 movable) on a side of the one tile.
const rowLen = () => (tri() ? N_TRI : state.two ? N_HANDLES : N_ONE);
// Side and handle of the shared edge that handle (j, idx) of an editor stands for (the triangle form has no mirroring).
const sideOf = (tile, j) => (tri() ? j : editorSide(state.p, tile, j));
const handleOf = (tile, idx) => (tri() ? idx : editorHandle(tile, idx));
// Normalised value of handle i of side k (a preset's finer curve is read at the handle's place).
function edgeVal(k, i) {
  if (!tri()) return isPoly(state.edges2[k]) ? 0 : state.edges2[k][i];
  const row = state.triRows[k];
  if (isPoly(row) || row.length !== N_TRI) return 0;
  return row[i];
}
// The handles that move together with handle i: the same handle on every side and, because the curve is
// antisymmetric about the side midpoint, the mirrored handle on every side (one tile only).
const linked = (k, i, k2, i2) => (state.two ? k === k2 && i === i2 : i2 === i || i2 === rowLen() - 1 - i);

// Linked highlight: the handle under the pointer / focus / drag, and the same edge in both tiles.
let hl = { hover: null, focus: null, drag: null };
function setHl(k, i, src) {
  hl[src] = { k, i };
  applyHl();
}
function clearHl(src) {
  hl[src] = null;
  applyHl();
}
function applyHl() {
  const cur = hl.drag || hl.hover || hl.focus;
  for (let tile = 0; tile < 2; tile++) {
    const path = handleEls[tile].length ? $('handles' + tile).querySelector('.edgehl') : null;
    for (const h of handleEls[tile]) {
      h.g.classList.toggle('link', !!cur && linked(cur.k, cur.i, h.k, h.i));
      h.g.classList.toggle('sameedge', !!cur && (!state.two || h.k === cur.k));
    }
    if (!path) continue;
    if (!cur) { path.removeAttribute('d'); continue; }
    const sides = state.two ? [cur.k] : Array.from({ length: state.p }, (_, k) => k);
    path.setAttribute('d', sides.map((k) => {
      if (tri()) {
        const pts = triCurve(t, state.triRows, k, 48, tile === 0 ? 1 : -1).map((z) => [z[0] / t.s, -z[1] / t.s]);
        return 'M' + pts.map((q) => q[0].toFixed(4) + ' ' + q[1].toFixed(4)).join('L');
      }
      const pts = edgeCurve(t, state.edges2, k, 48).map((z) => {
        const w = tile === 0 ? z : [reflect(t, k, z)[0], -reflect(t, k, z)[1]];
        return [w[0] / t.s, -w[1] / t.s];
      });
      return 'M' + pts.map((q) => q[0].toFixed(4) + ' ' + q[1].toFixed(4)).join('L');
    }).join(''));
  }
}

// Where handle i of side k sits in the editor of a tile (tile 2 is edited in the mirrored frame).
function triPos(tile, k, i) {
  const u = triHandleU(i, N_TRI);
  return triPoint(t, k, u, (tile === 0 ? 1 : -1) * triOffset(t, k, state.triRows[k], u));
}

function positionHandles() {
  const L = T();
  for (let tile = 0; tile < nTiles(); tile++) {
    const size = edCanvas(tile).clientWidth || 300;
    const unit = size / 2;
    const rv = 5.5 / unit;
    const rowOfHandle = (h) => (tri() ? state.triRows[h.k] : state.edges2[h.k]);
    const hidden = (h) => { if (freeOn()) return true; const r = rowOfHandle(h); return isPoly(r) || (tri() && r.length !== N_TRI); }; // drawn or fine sides have no coarse handles
    const pos = handleEls[tile].map((h) => (hidden(h) ? [0, 0] : tri() ? triPos(tile, h.k, h.i) : handlePosition(t, state.edges2, tile, editorSide(state.p, tile, h.j), editorHandle(tile, h.idx))));
    // touch target: as large as fits (at most 22 px) without reaching into the next handle,
    // so the circles never overlap and a touch always lands on the nearest handle
    const rhOf = (n) => {
      let m = Infinity;
      pos.forEach((q, b) => { if (b !== n) m = Math.min(m, Math.hypot(pos[n][0] - q[0], pos[n][1] - q[1]) / t.s); });
      return Math.max(rv * 1.2, Math.min(22 / unit, m / 2 - 0.5 / unit));
    };
    let n = 0;
    for (const h of handleEls[tile]) {
      const rh = rhOf(n++);
      h.g.style.display = hidden(h) ? 'none' : '';
      const k = h.k;
      const i = h.i;
      const P = pos[n - 1];
      const cx = P[0] / t.s;
      const cy = -P[1] / t.s;
      h.hit.setAttribute('cx', cx.toFixed(4)); h.hit.setAttribute('cy', cy.toFixed(4)); h.hit.setAttribute('r', rh.toFixed(4));
      h.vis.setAttribute('cx', cx.toFixed(4)); h.vis.setAttribute('cy', cy.toFixed(4)); h.vis.setAttribute('r', rv.toFixed(4));
      const shown = tile === 0 ? edgeVal(k, i) : -edgeVal(k, i);
      const pct = Math.round(shown * 100);
      h.g.setAttribute('aria-valuenow', String(pct));
      h.g.setAttribute('aria-valuetext', L.handleValue(pct));
      h.g.setAttribute('aria-label', tri() ? L.handleLabelTri(tile + 1, h.j + 1, h.idx + 1) : state.two ? L.handleLabel(tile + 1, h.j + 1, h.idx + 1) : L.handleLabelOne(h.j + 1, h.i + 1));
    }
  }
  applyHl();
}

function edgesChanged(fast = true) {
  if (!fast) invalidateFit();
  if (freeOn() !== curFree) { applyTiling({ resetView: false }); return; }
  if (!fast) refreshTex();
  ensureFree();
  syncShaped();
  syncFreeData();
  if (tri()) renderer.setTri(triUniforms(t, state.triRows));
  if (usesMask()) rebuildMask();
  $('shapeReset').disabled = edgesAreStraight();
  drawEditorGuides();
  requestFrame(fast);
}

function setEdgeValue(k, i, v) {
  const c = Math.max(-1, Math.min(1, v));
  if (edgeVal(k, i) === c) return false;
  if (tri()) {
    if (state.triRows[k].length !== N_TRI) return false; // a fine curve is edited by drawing or fine-tuning (shapeui.js), never squeezed into 5 handles
    state.triRows[k][i] = c;
  } else if (state.two) state.edges2[k][i] = c;
  else setOneEdge(state.edges2, i, c); // the same curve on every side, antisymmetric about the midpoint
  if (state.preset) { state.preset = null; syncTilingUi(); }
  edgesChanged(true);
  return true;
}

// Set side k to a drawn polyline (see geometry/sidecurve.js). One tile: the same antisymmetric curve on every side.
function setSide(k, poly, fast = true) {
  const row = isPoly(poly) ? poly.map((a) => [a[0], a[1]]) : poly.slice();
  if (tri()) state.triRows[k] = row;
  else if (state.two) state.edges2[k] = row;
  else state.edges2 = state.edges2.map(() => row.map((a) => a.slice()));
  if (state.preset) { state.preset = null; syncTilingUi(); }
  edgesChanged(fast);
}

// What an undo step of the shape editing holds: the old rows and the free sides of this form, p and q.
const shapeSnap = () => ({ e: cloneEdges(state.edges2), f: freeSet() && freeSet().map(cloneFree), key: freeKey() });
function shapeRestore(sn) {
  state.edges2 = sn.e;
  if (sn.f) state.freeSets[sn.key] = sn.f.map(cloneFree);
  else delete state.freeSets[sn.key];
}

// Replace the free sides (from shapeui.js; geometry already checked).
function setFreeRows(rows, fast = true) {
  state.freeSets[freeKey()] = rows;
  if (state.preset) { state.preset = null; syncTilingUi(); }
  edgesChanged(fast);
}

// Make side k straight again (one tile: every side, they are all the same).
function straightenSide(k) {
  if (freeSet()) {
    const rows = freeSet().map(cloneFree);
    if (state.two) rows[k] = { free: [] };
    else rows.forEach((r) => { r.free = []; });
    setFreeRows(rows, false);
    return;
  }
  if (tri()) state.triRows[k] = new Array(N_TRI).fill(0);
  else if (state.two) state.edges2[k] = new Array(N_HANDLES).fill(0);
  else state.edges2 = oneStraight(state.p);
  if (state.preset) { state.preset = null; syncTilingUi(); }
  edgesChanged(false);
}
const sideStraight = (k) => { if (freeSet()) return freeSet()[k].free.length === 0; const r = tri() ? state.triRows[k] : state.edges2[k]; return !isPoly(r) && r.every((v) => v === 0); };

function onHandleKey(e, tile, j, idx) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const dirs = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 };
  const k = sideOf(tile, j);
  const i = handleOf(tile, idx);
  const sgn = tile === 0 ? 1 : -1;
  let target;
  if (e.key in dirs) target = edgeVal(k, i) + dirs[e.key] * sgn * (e.shiftKey ? 0.2 : 0.05);
  else if (e.key === 'Home') target = 0;
  else return;
  e.preventDefault();
  const before = cloneEdges(state.edges2);
  if (!setEdgeValue(k, i, target)) return;
  const now = performance.now();
  const key = state.two ? `${k}:${i}` : `one:${i}`;
  const top = history[history.length - 1];
  if (lastEdit && lastEdit.key === key && now - lastEdit.time < 900 && top === lastEdit.fn) { lastEdit.time = now; return; }
  const fn = () => { state.edges2 = before; edgesChanged(false); };
  history.push(fn);
  lastEdit = { key, time: now, fn };
}

function onHandleDown(e, tile, j, idx, g) {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  if (editorPointer !== null) return;
  editorPointer = e.pointerId;
  g.setPointerCapture(e.pointerId);
  g.focus({ preventScroll: true });
  e.preventDefault();
  setHl(sideOf(tile, j), handleOf(tile, idx), 'drag');
  shapeDrag = { tile, k: sideOf(tile, j), i: handleOf(tile, idx), before: cloneEdges(state.edges2), moved: false, g };
  const move = (ev) => {
    if (ev.pointerId !== editorPointer || !shapeDrag) return;
    const w = toTileCoords(edCanvas(tile), ev);
    const wz = [w[0] * t.s, w[1] * t.s];
    const v = tri() ? triHandleValueAt(t, tile, shapeDrag.k, shapeDrag.i, wz, N_TRI) : handleValueAt(t, tile, shapeDrag.k, shapeDrag.i, wz, rowLen());
    if (!shapeDrag.moved && edgeVal(shapeDrag.k, shapeDrag.i) === v) return;
    if (!shapeDrag.moved) {
      shapeDrag.moved = true;
      const before = shapeDrag.before;
      history.push(() => { state.edges2 = before; edgesChanged(false); });
    }
    setEdgeValue(shapeDrag.k, shapeDrag.i, v);
  };
  const end = (ev) => {
    if (ev.pointerId !== editorPointer) return;
    editorPointer = null;
    shapeDrag = null;
    clearHl('drag');
    g.removeEventListener('pointermove', move);
    g.removeEventListener('pointerup', end);
    g.removeEventListener('pointercancel', end);
    if (g.hasPointerCapture(ev.pointerId)) g.releasePointerCapture(ev.pointerId);
    requestFrame(false);
  };
  g.addEventListener('pointermove', move);
  g.addEventListener('pointerup', end);
  g.addEventListener('pointercancel', end);
}

function imageChanged() {
  const i = state.imgTile;
  renderer.setPlacement(placementOf(i), i);
  drawEditorGuides();
  dirtyEd[i] = true;
  requestFrame(true);
}

// Placement that covers the whole fundamental tile: the image is at least as large as the
// circle through the corners of the tile polygon (so no background shows inside the tile).
function fillPlacement(canvas, two = state.two, tt = t) {
  const aspect = canvas.height / canvas.width; // height / width
  const need = two ? 1.95 : (2 * tt.rv) / tt.s * 1.03; // diameter of that circle, in tile units
  const width = Math.min(10, Math.max(need, need / aspect));
  return { cx: 0, cy: 0, angle: 0, width };
}

function loadImageFile(file, tile = 0) {
  $('uploadErr').hidden = true;
  const a = art(tile); // the artwork the picture is meant for, fixed now, not when it has loaded
  const url = URL.createObjectURL(file);
  const img = new Image();
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  img.onload = () => {
    URL.revokeObjectURL(url);
    let nw = img.naturalWidth;
    let nh = img.naturalHeight;
    if (isSvg) {
      // an SVG may have no size of its own, or a tiny one: give it a sensible raster size
      if (!nw || !nh) { nw = 1024; nh = 1024; }
      const k = 1024 / Math.max(nw, nh);
      if (k > 1) { nw = Math.round(nw * k); nh = Math.round(nh * k); }
    }
    if (!nw || !nh) { imageBad(); return; }
    const max = 2048;
    const sc = Math.min(1, max / Math.max(nw, nh));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(nw * sc));
    c.height = Math.max(1, Math.round(nh * sc));
    try { ctx2d(c).drawImage(img, 0, 0, c.width, c.height); } catch { imageBad(); return; }
    const visible = art(tile) === a; // the layout may have been switched while it loaded
    const prev = a.image;
    // the placement is for the layout the artwork belongs to, which may not be the one on screen
    const forTwo = a !== state.one;
    a.image = { canvas: c, name: file.name, ...fillPlacement(c, forTwo, forTwo || visible ? t : makeTiling(state.p, state.q)) };
    const was = !!a.free;
    history.push(() => { a.image = scaleImage(prev, frameFactor(was, a.free)); syncImage(); });
    if (visible) {
      state.imgTile = tile;
      syncImage();
      setTool('image');
    } else flash(T().imgOtherLayout);
  };
  const imageBad = () => {
    $('uploadErr').textContent = T().imgBad;
    $('uploadErr').hidden = false;
  };
  img.onerror = () => { URL.revokeObjectURL(url); imageBad(); };
  img.src = url;
}

function removeImage(tile, record) {
  const a = art(tile);
  if (!a.image) return;
  const prev = a.image;
  a.image = null;
  const was = !!a.free;
  if (record) history.push(() => { a.image = scaleImage(prev, frameFactor(was, a.free)); syncImage(); });
  syncImage();
}

// Buttons and sliders that belong to the picture of the tile the visitor last worked on.
function syncImageUi() {
  const two = state.two;
  const withImg = [...Array(nTiles()).keys()].filter((i) => art(i).image);
  if (!two) state.imgTile = 0;
  else if (!withImg.includes(state.imgTile) && withImg.length) state.imgTile = withImg[0];
  const im = art(state.imgTile).image;
  $('toolImage').hidden = !withImg.length;
  $('imageControls').hidden = !im;
  $('imgForNote').hidden = !(two && im);
  setText('imgForNote', T().imgFor(state.imgTile + 1));
  for (let i = 0; i < 2; i++) $('tileRm' + i).hidden = !(two && state.tiles[i].image);
  if (!withImg.length && state.tool === 'image') setTool('pen');
  if (im) {
    $('imgSize').value = String(Math.round(im.width * 100));
    $('imgRot').value = String(Math.round((im.angle * 180) / Math.PI));
  }
}

function syncImage() {
  for (let i = 0; i < nTiles(); i++) {
    const a = art(i);
    renderer.setImage(a.image ? a.image.canvas : null, i);
    renderer.setPlacement(placementOf(i), i);
  }
  syncImageUi();
  drawEditorGuides();
  markEditors();
  requestFrame(false);
}


// ---------------------------------------------------------------- disk geometry helpers
let diskSize = 600;
function diskPoint(e) {
  const r = $('overlay').getBoundingClientRect();
  const R = (r.width / 2) * DISK_FRAC;
  return [(e.clientX - r.left - r.width / 2) / R, -(e.clientY - r.top - r.height / 2) / R];
}
const toPx = (z) => {
  const R = (diskSize / 2) * DISK_FRAC;
  return [diskSize / 2 + z[0] * R, diskSize / 2 - z[1] * R];
};

// ---------------------------------------------------------------- walking + triangle
let walk = null;
let handleDrag = -1;

let diskPointer = null;

// A new triangle point (screen position z) may not sit on top of another one.
function tooClose(z, skip = -1) {
  return state.tri.some((w, i) => i !== skip && hdist(z, screenOf(w)) < MIN_TRI_DIST);
}

function initDisk() {
  const ov = $('overlay');
  // keep the browser from moving the focus away from the disk when it is clicked
  ov.addEventListener('mousedown', (e) => { e.preventDefault(); $('disk').focus({ preventScroll: true }); });
  ov.addEventListener('pointerdown', (e) => {
    if (diskPointer !== null) return; // a second finger is ignored
    cancelGo();
    const target = e.target;
    $('disk').focus({ preventScroll: true });
    const z = diskPoint(e);
    if (target.dataset && target.dataset.handle !== undefined) {
      diskPointer = e.pointerId;
      ov.setPointerCapture(e.pointerId);
      handleDrag = Number(target.dataset.handle);
      ov.classList.add('dragging');
      return;
    }
    if (state.placing) {
      if (cabs(z) < 0.98) {
        if (tooClose(z)) { flash(T().triClose); return; }
        state.tri.push(worldOf(z));
        if (state.tri.length >= 3) state.placing = false;
        syncTriangleUi();
        requestFrame(false);
      }
      return;
    }
    if (cabs(z) < 0.995) {
      diskPointer = e.pointerId;
      ov.setPointerCapture(e.pointerId);
      walk = { p: z };
      ov.classList.add('dragging');
    }
  });
  ov.addEventListener('pointermove', (e) => {
    if (e.pointerId !== diskPointer) return;
    if (handleDrag >= 0) {
      let z = diskPoint(e);
      const n = cabs(z);
      if (n > 0.985) z = [(z[0] / n) * 0.985, (z[1] / n) * 0.985];
      if (tooClose(z, handleDrag)) return; // dropping onto another point would be degenerate
      state.tri[handleDrag] = worldOf(z);
      syncTriangleUi();
      updateOverlay();
      return;
    }
    if (!walk) return;
    let z = diskPoint(e);
    const n = cabs(z);
    if (n > 0.995) z = [(z[0] / n) * 0.995, (z[1] / n) * 0.995];
    state.view = dragIso(walk.p, z).compose(state.view);
    walk.p = z;
    reduceNow();
    requestFrame(true);
  });
  const end = (e) => {
    if (e.pointerId !== diskPointer) return;
    diskPointer = null;
    if (walk || handleDrag >= 0) requestFrame(false);
    walk = null; handleDrag = -1;
    ov.classList.remove('dragging');
    if (ov.hasPointerCapture(e.pointerId)) ov.releasePointerCapture(e.pointerId);
  };
  ov.addEventListener('pointerup', end);
  ov.addEventListener('pointercancel', end);
  ov.addEventListener('lostpointercapture', end);

  // arrow keys walk only while the disk itself has the keyboard focus
  $('disk').addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const dirs = { ArrowRight: 0, ArrowUp: Math.PI / 2, ArrowLeft: Math.PI, ArrowDown: -Math.PI / 2 };
    if (e.key in dirs) {
      e.preventDefault();
      cancelGo();
      state.view = walkIso(dirs[e.key], e.shiftKey ? 0.4 : 0.15).compose(state.view);
      reduceNow();
      requestFrame(true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      goHome();
    }
  });
  $('backBtn').addEventListener('click', goHome);
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => goTo(b.dataset.go)));
  $('edgesChk').addEventListener('change', (e) => { state.edges = e.target.checked; requestFrame(false); });

  const ro = new ResizeObserver(() => resizeDisk());
  ro.observe($('diskWrap'));

  $('triPlace').addEventListener('click', () => {
    state.tri = [];
    state.placing = true;
    syncTriangleUi();
    requestFrame(false);
  });
  $('triClear').addEventListener('click', () => { state.tri = []; state.placing = false; syncTriangleUi(); requestFrame(false); });
}

// ---- "Go to": slide the view to the nearest tile centre / crossing / middle of a side ----
let goAnim = null;
function cancelGo() {
  if (!goAnim) return;
  cancelAnimationFrame(goAnim.raf);
  goAnim = null;
}
function goTo(kind) {
  cancelGo();
  const plan = planGoto(t, state.view, kind);
  if (!plan) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ms = Math.min(700, 250 + plan.dist * 250);
  if (reduce || plan.dist < 1e-6) {
    state.view = viewAt(plan, 1);
    reduceNow();
    requestFrame(false);
    return;
  }
  const t0 = performance.now();
  const step = (now) => {
    const x = Math.min(1, (now - t0) / ms);
    const e = x * x * (3 - 2 * x);
    state.view = viewAt(plan, e);
    if (x >= 1) {
      goAnim = null;
      reduceNow();
      requestFrame(false);
      return;
    }
    requestFrame(true);
    goAnim.raf = requestAnimationFrame(step);
  };
  goAnim = { raf: 0 };
  goAnim.raf = requestAnimationFrame(step);
}

function goHome() {
  cancelGo();
  state.view = homeView();
  tf.reset(); // the triangle's points are in original coordinates: it is back where it was placed
  requestFrame(false);
}

function resizeDisk() {
  const wrap = $('diskWrap');
  const cssW = wrap.clientWidth;
  if (!cssW) return;
  diskSize = cssW;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  let px = Math.round(cssW * dpr);
  px = Math.min(px, 2400);
  const cv = $('disk');
  if (cv.width !== px) { cv.width = px; cv.height = px; }
  $('overlay').setAttribute('viewBox', `0 0 ${cssW} ${cssW}`);
  requestFrame(false);
}

const TRI_COLORS = ['#ff7a59', '#2fb8a8', '#f6c453'];

function arcPath(z1, z2) {
  const [x1, y1] = toPx(z1);
  const [x2, y2] = toPx(z2);
  const g = geodesicCircle(z1, z2);
  if (g.line) return `M${x1} ${y1}L${x2} ${y2}`;
  const R = (diskSize / 2) * DISK_FRAC;
  const [cx, cy] = toPx(g.c);
  const r = g.r * R;
  const cross = (x1 - cx) * (y2 - cy) - (y1 - cy) * (x2 - cx);
  return `M${x1} ${y1}A${r} ${r} 0 0 ${cross > 0 ? 1 : 0} ${x2} ${y2}`;
}

function updateOverlay() {
  const ov = $('overlay');
  ov.classList.toggle('placing', state.placing);
  const scr = state.tri.map(screenOf);
  let h = '';
  if (scr.length === 3) {
    for (let i = 0; i < 3; i++) {
      const d = arcPath(scr[i], scr[(i + 1) % 3]);
      h += `<path class="side" d="${d}"/><path class="side2" d="${d}"/>`;
    }
    const info = triangleInfo(...state.tri);
    const px = scr.map(toPx);
    const cen = [(px[0][0] + px[1][0] + px[2][0]) / 3, (px[0][1] + px[1][1] + px[2][1]) / 3];
    for (let i = 0; i < 3; i++) {
      const dx = cen[0] - px[i][0];
      const dy = cen[1] - px[i][1];
      const n = Math.hypot(dx, dy) || 1;
      const k = Math.min(42, n * 0.6);
      h += `<text x="${px[i][0] + (dx / n) * k}" y="${px[i][1] + (dy / n) * k + 4}" text-anchor="middle">${fmt((info.angles[i] * 180) / Math.PI)}°</text>`;
    }
  }
  scr.forEach((z, i) => {
    const [x, y] = toPx(z);
    if (cabs(z) < 0.999) h += `<circle class="handle" data-handle="${i}" cx="${x}" cy="${y}" r="${state.placing ? 7 : 10}" style="fill:${TRI_COLORS[i]}"/>`;
  });
  ov.innerHTML = h;
}

function syncTriangleUi() {
  const L = T();
  const out = $('triOut');
  $('triPlace').textContent = state.placing ? L.triPlacing(state.tri.length + 1) : L.triPlace;
  $('triPlace').disabled = false;
  $('triClear').disabled = !state.tri.length && !state.placing;
  if (state.tri.length < 3) {
    out.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = state.placing ? L.triPlacing(state.tri.length + 1) : L.triEmpty;
    out.append(p);
    return;
  }
  const info = triangleInfo(...state.tri);
  if (info.degenerate) {
    out.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'note';
    p.textContent = L.triClose;
    out.append(p);
    return;
  }
  const deg = (r) => fmt((r * 180) / Math.PI) + '°';
  const rows = info.angles.map((a, i) => `<div class="r"><span><i class="sw" style="background:${TRI_COLORS[i]}"></i>${L.triAngle} ${'ABC'[i]}</span><b>${deg(a)}</b></div>`);
  rows.push(`<div class="r"><span>${L.triSum}</span><b>${deg(info.sum)}</b></div>`);
  rows.push(`<div class="r big"><span>${L.triDeficit}</span><b>${deg(info.defect)}</b></div>`);
  out.innerHTML = rows.join('');
  const ratio = info.area / t.tileArea;
  const tiles = fmt(ratio, ratio < 10 ? 2 : 1);
  const p = document.createElement('p');
  p.className = 'note';
  p.textContent = L.triTiles(tiles);
  out.append(p);
}

// ---------------------------------------------------------------- export
const EXPORT_SIZES = [2048, 4096, 8192];
function initExport() {
  const sel = $('exportSize');
  let maxSize = 4096;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    const lim = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_TEXTURE_SIZE), Math.min(...gl.getParameter(gl.MAX_VIEWPORT_DIMS)));
    maxSize = lim;
  } catch { /* handled elsewhere */ }
  for (const s of EXPORT_SIZES) {
    if (s <= maxSize) sel.add(new Option(`${s} × ${s}`, String(s)));
  }
  $('exportBtn').addEventListener('click', () => exportPng(Number(sel.value)));
}

async function exportPng(size) {
  const L = T();
  flash(L.exporting);
  $('exportBtn').disabled = true;
  await new Promise((r) => setTimeout(r, 30));
  let r2 = null;
  try {
    const cv = document.createElement('canvas');
    cv.width = size; cv.height = size;
    const N = Math.min(size >= 4096 ? 4096 : 2048, renderer.limits().maxTexture);
    r2 = new HyperRenderer(cv, { N, preserve: true });
    r2.setTiling(t, effMode(), renderShape());
    if (tri()) r2.setTri(triUniforms(t, state.triRows));
    if (freeActive()) r2.setFree(freeShaderData(freeGeomNow(), t.s));
    for (let i = 0; i < nTiles(); i++) {
      const a = art(i);
      const sc = document.createElement('canvas');
      sc.width = N; sc.height = N;
      if (state.two) {
        const ctx = ctx2d(sc);
        for (const st of a.strokes) paintSegments(ctx, N, t, IDENT, st, 0, st.pts.length - 1, false);
      } else {
        paintAll(ctx2d(sc), N, t, elements, a.strokes);
      }
      r2.setBackground(a.bg, i);
      r2.setStrokes(sc, i);
      r2.setImage(a.image ? a.image.canvas : null, i);
      r2.setPlacement(placementOf(i), i);
    }
    if (usesMask()) {
      const mc = document.createElement('canvas');
      mc.width = N; mc.height = N;
      paintMask(ctx2d(mc), N, t, state.edges2);
      r2.setMask(mc);
    }
    r2.draw(state.view, { ss: size >= 8192 ? 1 : 2, diskFrac: 1, edges: false, figure: state.edges, plain: isPlain() });
    const gl = r2.gl;
    if (gl.getError() !== gl.NO_ERROR) throw new Error('GL error');
    if (gl.drawingBufferWidth !== size || gl.drawingBufferHeight !== size) throw new Error('drawing buffer smaller than requested');
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    if (!blob) throw new Error('no blob');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `curveland-${state.p}-${state.q}-${effMode()}-${size}.png`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    flash('PNG ' + size + ' px');
  } catch (e) {
    console.error(e);
    flash(L.exportFail);
  } finally {
    if (r2) r2.destroy();
    $('exportBtn').disabled = false;
  }
}

// ---------------------------------------------------------------- tabs, wiring
function initTabs() {
  const tabs = [...document.querySelectorAll('#tabs [role=tab]')];
  const select = (tab, focus) => {
    for (const b of tabs) {
      const on = b === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      $('pane-' + b.dataset.pane).hidden = !on;
    }
    if (focus) tab.focus();
  };
  tabs.forEach((b, i) => {
    b.addEventListener('click', () => select(b));
    b.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); select(tabs[(i + 1) % tabs.length], true); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); select(tabs[(i + tabs.length - 1) % tabs.length], true); }
    });
  });
}

// Show the tiling {p,q} in the disk (used by the paper section and the three-kinds-of-space section).
function showInDisk(p, q, message) {
  // Always plain tiles in the colour of the card, never the drawing that happens to be there.
  // That drawing comes back with one undo.
  const before = snapshot();
  presetWait = null; // an example that is still loading may not replace it
  holdFrames = false;
  state.two = false;
  state.p = p; state.q = q; state.mode = 'rotate';
  state.preset = null; state.oneBack = null; state.home = 0;
  state.oneSets[p] = oneStraight(p);
  delete state.freeSets[freeKey()];
  putArt(state.one, { strokes: [], image: null, bg: PLAIN_TILE });
  state.step = 'draw';
  history.push(() => restore(before));
  applyTiling();
  const plan = planGoto(t, state.view, 'corner'); // a crossing in the middle, as on the card
  if (plan) { state.view = viewAt(plan, 1); reduceNow(); }
  state.edges = true;
  $('edgesChk').checked = true;
  requestFrame(false);
  flash(message);
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('diskWrap').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
}

function initTilingUi() {
  $('paperGo').addEventListener('click', () => showInDisk(3, 7, T().paperGoDone));
  $('pSel').addEventListener('change', (e) => setPQ(Number(e.target.value), state.q, 'p'));
  $('qSel').addEventListener('change', (e) => setPQ(state.p, Number(e.target.value), 'q'));
  document.querySelectorAll('.mode input').forEach((inp, i) => inp.addEventListener('change', () => setMode(MODES[i])));
}

function main() {
  let stored = null;
  try { stored = localStorage.getItem('curveland.lang'); } catch { /* ignore */ }
  const params = new URLSearchParams(location.search);
  state.lang = detectLang(location.search, stored, navigator.language);
  document.querySelectorAll('.lang button').forEach((b) => b.addEventListener('click', () => setLang(b.dataset.lang)));
  initTabs();
  initTilingUi();
  glOk = webgl2Available();
  initSpaces({ onShow: showInDisk, canShow: glOk });
  if (!glOk) {
    $('noGl').hidden = false;
    document.querySelectorAll('.disk-wrap canvas').forEach((c) => (c.hidden = true));
    applyLang();
    return;
  }
  strokeCanvases = [0, 1].map(() => {
    const c = document.createElement('canvas');
    c.width = N_TILE; c.height = N_TILE;
    return c;
  });
  strokeCtxs = strokeCanvases.map(ctx2d);
  maskCanvas = document.createElement('canvas');
  maskCanvas.width = N_TILE; maskCanvas.height = N_TILE;
  maskCtx = ctx2d(maskCanvas);
  renderer = new HyperRenderer($('disk'), { N: N_TILE, onRestore: () => { syncRenderer(); markEditors(); requestFrame(false); } });
  initEditor();
  initDisk();
  initExport();
  applyLang();
  // optional deep link: ?preset=ripples or ?p=5&q=4&mode=mirror (p, q kept within 3..10)
  const pre = PRESETS.find((x) => x.id === params.get('preset')) || PRESETS[0];
  if (pre.files) holdFrames = true; // nothing is drawn until its pictures are there
  loadPreset(pre, false);
  const num = (k) => { const v = parseInt(params.get(k), 10); return Number.isFinite(v) ? Math.min(10, Math.max(3, v)) : null; };
  const pp = num('p');
  const qq = num('q');
  let changed = false;
  if (!pre.files && pp !== null && qq !== null && isHyperbolic(pp, qq)) { state.p = pp; state.q = qq; state.preset = null; changed = true; }
  const mode = PRESETS.some((x) => x.id === params.get('preset')) ? null : params.get('mode'); // a named preset wins
  if (changed) {
    if (needsEven() && state.q % 2) {
      const q2 = evenQ(state.p, state.q);
      flash(T().twoQOnlyEven(q2));
      state.q = q2;
    }
    applyTiling();
  }
  if (mode === TWO) {
    if (params.get('form') === 'tri') state.form = 'tri';
    setLayout(true, { record: false });
  }
  else if (MODES.includes(mode) && isModeValid(mode, state.p, state.q) && (mode !== state.mode || state.two)) {
    state.two = false; state.mode = mode; state.preset = null;
    applyTiling();
  }
  resizeDisk();
  window.curveland = { state, art, get tiling() { return t; }, get renderer() { return renderer; }, requestFrame, setPQ, setMode, setLayout, setForm, setEdgeValue, setSide, setStep, canShape, shapedOne, freeOn, freeSet, freeGeomNow, applyTiling, loadPreset, PRESETS, reachTile };
}

main();

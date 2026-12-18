import { Iso, dragIso, walkIso, triangleInfo, geodesicCircle, cabs, hdist } from './geometry/hyperbolic.js';
import { Frame } from './geometry/frame.js';
import { makeTiling, isHyperbolic, isModeValid, reduceView, MODES } from './geometry/tiling.js';
import { HyperRenderer, webgl2Available } from './render.js';
import { paintElements, paintSegments, paintAll, reachTile } from './painter.js';
import { PRESETS, buildPreset } from './samples.js';
import { STRINGS, NAMES, detectLang } from './i18n.js';
import { initSpaces, setSpacesLang } from './spaces.js';
import { toTileCoords, drawGuides } from './editor.js';

const $ = (id) => document.getElementById(id);
const N_TILE = 1024;
const DISK_FRAC = 0.965;
const SWATCHES = ['#ff7a59', '#f6c453', '#2fb8a8', '#3b82f6', '#9b5de5', '#f15bb5', '#ffffff', '#1d2036'];

const state = {
  lang: 'en',
  p: 7, q: 3, mode: 'rotate',
  bg: '#14313b',
  strokes: [],
  image: null,
  tool: 'pen', color: '#ff7a59', width: 14,
  view: Iso.identity(),
  tri: [], placing: false,
  edges: false,
  preset: 'sunflower',
};
let t = makeTiling(7, 3);
let elements = [];
let renderer = null;
let strokeCanvas = null;
let strokeCtx = null;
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
  setText('tagline', L.tagline);
  setText('explainLink', L.explain);
  setText('langLabel', L.langLabel);
  document.querySelectorAll('.lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === state.lang)));
  $('disk').setAttribute('aria-label', L.stageLabel);
  setText('walkHint', L.walkHint);
  setText('backBtn', L.backToStart);
  setText('edgesLbl', L.showEdges);
  setText('exportSummary', L.exportTitle);
  setText('exportSizeLbl', L.exportSize);
  setText('exportBtn', L.exportBtn);
  setText('tab-draw', L.tabDraw);
  setText('tab-tiles', L.tabTiles);
  setText('tab-measure', L.tabMeasure);
  $('noGl').textContent = L.noWebgl;
  $('editorCanvas').setAttribute('aria-label', L.editorLabel);
  setText('editorHint', L.editorHint);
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
let dirtyEditor = true;
let fastNext = false;
let hqForced = false; // a full-quality frame was asked for: a fast request in the same frame must not downgrade it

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

const editorBuf = new Uint8ClampedArray(N_TILE * N_TILE * 4);
function frame() {
  rafId = 0;
  if (!glOk) return;
  const ss = fastNext && !hqForced ? 1 : 2;
  fastNext = false;
  hqForced = false;
  try {
    renderer.draw(state.view, { ss, diskFrac: DISK_FRAC, edges: state.edges });
    if (dirtyEditor) {
      dirtyEditor = false;
      renderer.readTile(editorBuf);
      const ctx = $('editorCanvas').getContext('2d');
      ctx.putImageData(new ImageData(editorBuf, N_TILE, N_TILE), 0, 0);
    }
  } catch (e) {
    console.error(e);
  }
  updateOverlay();
}

function tileChanged(fast = true) {
  dirtyEditor = true;
  renderer.touchStrokes();
  requestFrame(fast);
}

// ---------------------------------------------------------------- tiling / group
function repaintStrokes() {
  paintAll(strokeCtx, N_TILE, t, elements, state.strokes);
  renderer.touchStrokes();
}

function placementOf() {
  const im = state.image;
  return im ? { cx: im.cx, cy: im.cy, angle: im.angle, width: im.width } : { cx: 0, cy: 0, angle: 0, width: 1 };
}

function applyTiling({ resetView = true } = {}) {
  if (!isModeValid(state.mode, state.p, state.q)) state.mode = 'rotate';
  t = makeTiling(state.p, state.q);
  elements = paintElements(t, state.mode);
  renderer.setTiling(t, state.mode);
  repaintStrokes();
  if (resetView) { state.view = Iso.identity(); tf.reset(); }
  else reduceNow();
  drawEditorGuides();
  syncTilingUi();
  syncTriangleUi();
  dirtyEditor = true;
  requestFrame(false);
}

function drawEditorGuides() {
  const im = state.image ? { ...state.image, aspect: state.image.canvas.height / state.image.canvas.width } : null;
  drawGuides($('editorOverlay'), t, state.mode, im, state.tool === 'image');
}

function reduceNow() {
  const r = reduceView(t, state.mode, state.view);
  if (r.view !== state.view) {
    state.view = r.view;
    tf.push(r.g);
  }
}

function minOther(x) {
  for (let y = 3; y <= 10; y++) if (isHyperbolic(x, y)) return y;
  return 10;
}

function setPQ(p, q, which) {
  if (!isHyperbolic(p, q)) {
    if (which === 'p') { q = minOther(p); flash(T().flashQ(q)); }
    else { p = minOther(q); flash(T().flashP(p)); }
  }
  state.p = p;
  state.q = q;
  state.preset = null;
  applyTiling();
}

function setMode(m) {
  if (!isModeValid(m, state.p, state.q)) return;
  state.mode = m;
  state.preset = null;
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
  setText('tilingInfo', L.tilingInfo(state.p, state.q));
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

function snapshot() {
  return { strokes: state.strokes, image: state.image, bg: state.bg, p: state.p, q: state.q, mode: state.mode, preset: state.preset };
}

function restore(sn) {
  state.strokes = sn.strokes;
  state.image = sn.image;
  state.bg = sn.bg;
  state.p = sn.p; state.q = sn.q; state.mode = sn.mode; state.preset = sn.preset;
  $('bgInput').value = sn.bg;
  renderer.setBackground(sn.bg);
  syncImage();
  applyTiling();
}

function loadPreset(pr, record = true) {
  const before = snapshot();
  state.p = pr.p; state.q = pr.q; state.mode = pr.mode; state.preset = pr.id;
  const tt = makeTiling(pr.p, pr.q);
  const sample = buildPreset(pr, tt);
  state.strokes = sample.strokes.map((s) => ({ ...s }));
  state.bg = sample.bg;
  $('bgInput').value = sample.bg;
  state.image = null;
  syncImage();
  if (record) history.push(() => restore(before));
  renderer.setBackground(state.bg);
  applyTiling();
}

// ---------------------------------------------------------------- editor interaction
let drawing = null;
let imgDrag = null;

function setTool(tool) {
  state.tool = tool;
  document.querySelectorAll('.tool[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
  $('editor').classList.toggle('move', tool === 'image');
  drawEditorGuides();
}

// Strokes are kept inside the disc the painter keeps correct (see painter.js reachRadius).
function clampReach(w) {
  const R = reachTile(t);
  const n = Math.hypot(w[0], w[1]);
  return n > R ? [(w[0] / n) * R, (w[1] / n) * R] : w;
}

let editorPointer = null;

function initEditor() {
  const cv = $('editorCanvas');
  cv.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (editorPointer !== null) return; // a second finger is ignored
    editorPointer = e.pointerId;
    cv.setPointerCapture(e.pointerId);
    const w = clampReach(toTileCoords(cv, e));
    if (state.tool === 'image' && state.image) {
      imgDrag = { w, cx: state.image.cx, cy: state.image.cy };
      return;
    }
    const batch = 'b' + (++batchCounter);
    const st = {
      color: state.color, width: state.width / 300, eraser: state.tool === 'eraser',
      pts: [w], batch,
    };
    state.strokes.push(st);
    drawing = { st, last: w };
    paintSegments(strokeCtx, N_TILE, t, elements, st, 0, 0);
    history.push(() => { state.strokes = state.strokes.filter((s) => s.batch !== batch); repaintStrokes(); tileChanged(false); });
    tileChanged();
  });
  cv.addEventListener('pointermove', (e) => {
    if (e.pointerId !== editorPointer) return;
    if (imgDrag && state.image) {
      const w = toTileCoords(cv, e);
      state.image.cx = imgDrag.cx + (w[0] - imgDrag.w[0]);
      state.image.cy = imgDrag.cy + (w[1] - imgDrag.w[1]);
      imageChanged();
      return;
    }
    if (!drawing) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) {
      const w = clampReach(toTileCoords(cv, ev));
      if (Math.hypot(w[0] - drawing.last[0], w[1] - drawing.last[1]) < 0.004) continue;
      drawing.st.pts.push(w);
      drawing.last = w;
      const i = drawing.st.pts.length - 1;
      paintSegments(strokeCtx, N_TILE, t, elements, drawing.st, i, i);
    }
    tileChanged();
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
    if (state.tool !== 'image' || !state.image) return;
    e.preventDefault();
    state.image.width = Math.min(10, Math.max(0.1, state.image.width * Math.exp(-e.deltaY * 0.001)));
    $('imgSize').value = String(Math.round(state.image.width * 100));
    imageChanged();
  }, { passive: false });

  // tools
  document.querySelectorAll('.tool[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $('undoBtn').addEventListener('click', () => { const u = history.pop(); if (u) u(); });
  $('clearBtn').addEventListener('click', () => {
    if (!state.strokes.length && !state.image) return;
    const savedStrokes = state.strokes;
    const savedImage = state.image;
    state.strokes = [];
    state.image = null;
    history.push(() => { state.strokes = savedStrokes; state.image = savedImage; repaintStrokes(); syncImage(); tileChanged(false); });
    repaintStrokes();
    syncImage();
    tileChanged(false);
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
  $('bgInput').addEventListener('input', (e) => { state.bg = e.target.value; renderer.setBackground(state.bg); dirtyEditor = true; requestFrame(true); });
  $('widthInput').addEventListener('input', (e) => { state.width = Number(e.target.value); });
  $('widthInput').value = String(state.width);
  if (state.tool === 'eraser') setTool('pen');

  // upload
  $('uploadBtn').addEventListener('click', () => $('fileInput').click());
  $('fileInput').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) loadImageFile(f); e.target.value = ''; });
  // a file dropped anywhere else must not make the browser navigate away from the page
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => { if (hasFiles(e)) e.preventDefault(); });
  for (const el of [$('editor'), $('uploadBox')]) {
    el.addEventListener('dragover', (e) => { e.preventDefault(); $('editor').classList.add('drop'); });
    el.addEventListener('dragleave', () => $('editor').classList.remove('drop'));
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      $('editor').classList.remove('drop');
      const f = e.dataTransfer && e.dataTransfer.files[0];
      if (f) loadImageFile(f);
    });
  }
  $('imgSize').addEventListener('input', (e) => { if (state.image) { state.image.width = Number(e.target.value) / 100; imageChanged(); } });
  $('imgRot').addEventListener('input', (e) => { if (state.image) { state.image.angle = (Number(e.target.value) * Math.PI) / 180; imageChanged(); } });
  $('imgRemove').addEventListener('click', () => removeImage(true));
  $('imgFill').addEventListener('click', () => {
    const im = state.image;
    if (!im) return;
    const prev = { cx: im.cx, cy: im.cy, angle: im.angle, width: im.width };
    Object.assign(im, fillPlacement(im.canvas));
    history.push(() => { if (state.image === im) { Object.assign(im, prev); syncImage(); } });
    syncImage();
  });
}

function setColor(c) {
  state.color = c;
  if (state.tool === 'eraser') setTool('pen');
  $('colorInput').value = c;
  document.querySelectorAll('.swatch').forEach((b) => b.setAttribute('aria-pressed', String(b.getAttribute('aria-label') === c)));
}

function imageChanged() {
  renderer.setPlacement(placementOf());
  drawEditorGuides();
  dirtyEditor = true;
  requestFrame(true);
}

// Placement that covers the whole fundamental tile: the image is at least as large as the
// circle through the corners of the tile polygon (so no background shows inside the tile).
function fillPlacement(canvas) {
  const aspect = canvas.height / canvas.width; // height / width
  const need = (2 * t.rv) / t.s * 1.03; // diameter of that circle, in tile units
  const width = Math.min(10, Math.max(need, need / aspect));
  return { cx: 0, cy: 0, angle: 0, width };
}

function loadImageFile(file) {
  $('uploadErr').hidden = true;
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
    try { c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); } catch { imageBad(); return; }
    const prev = state.image;
    state.image = { canvas: c, name: file.name, ...fillPlacement(c) };
    history.push(() => { state.image = prev; syncImage(); });
    syncImage();
    setTool('image');
  };
  const imageBad = () => {
    $('uploadErr').textContent = T().imgBad;
    $('uploadErr').hidden = false;
  };
  img.onerror = () => { URL.revokeObjectURL(url); imageBad(); };
  img.src = url;
}

function removeImage(record) {
  if (!state.image) return;
  const prev = state.image;
  state.image = null;
  if (record) history.push(() => { state.image = prev; syncImage(); });
  syncImage();
}

function syncImage() {
  const im = state.image;
  $('toolImage').hidden = !im;
  $('imageControls').hidden = !im;
  if (!im && state.tool === 'image') setTool('pen');
  renderer.setImage(im ? im.canvas : null);
  renderer.setPlacement(placementOf());
  if (im) {
    $('imgSize').value = String(Math.round(im.width * 100));
    $('imgRot').value = String(Math.round((im.angle * 180) / Math.PI));
  }
  drawEditorGuides();
  dirtyEditor = true;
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
      state.view = walkIso(dirs[e.key], e.shiftKey ? 0.4 : 0.15).compose(state.view);
      reduceNow();
      requestFrame(true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      goHome();
    }
  });
  $('backBtn').addEventListener('click', goHome);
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

function goHome() {
  state.view = Iso.identity();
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
    const sc = document.createElement('canvas');
    sc.width = N; sc.height = N;
    paintAll(sc.getContext('2d'), N, t, elements, state.strokes);
    r2.setTiling(t, state.mode);
    r2.setBackground(state.bg);
    r2.setStrokes(sc);
    r2.setImage(state.image ? state.image.canvas : null);
    r2.setPlacement(placementOf());
    r2.draw(state.view, { ss: size >= 8192 ? 1 : 2, diskFrac: 1, edges: state.edges });
    const gl = r2.gl;
    if (gl.getError() !== gl.NO_ERROR) throw new Error('GL error');
    if (gl.drawingBufferWidth !== size || gl.drawingBufferHeight !== size) throw new Error('drawing buffer smaller than requested');
    const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
    if (!blob) throw new Error('no blob');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `curveland-${state.p}-${state.q}-${state.mode}-${size}.png`;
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
  setPQ(p, q, 'q');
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
  strokeCanvas = document.createElement('canvas');
  strokeCanvas.width = N_TILE; strokeCanvas.height = N_TILE;
  strokeCtx = strokeCanvas.getContext('2d');
  renderer = new HyperRenderer($('disk'), { N: N_TILE, onRestore: () => { renderer.setTiling(t, state.mode); renderer.setBackground(state.bg); renderer.setStrokes(strokeCanvas); renderer.setImage(state.image ? state.image.canvas : null); renderer.setPlacement(placementOf()); dirtyEditor = true; requestFrame(false); } });
  renderer.setStrokes(strokeCanvas);
  initEditor();
  initDisk();
  initExport();
  applyLang();
  // optional deep link: ?preset=ripples or ?p=5&q=4&mode=mirror (p, q kept within 3..10)
  const pre = PRESETS.find((x) => x.id === params.get('preset')) || PRESETS[0];
  loadPreset(pre, false);
  const num = (k) => { const v = parseInt(params.get(k), 10); return Number.isFinite(v) ? Math.min(10, Math.max(3, v)) : null; };
  const pp = num('p');
  const qq = num('q');
  let changed = false;
  if (pp !== null && qq !== null && isHyperbolic(pp, qq)) { state.p = pp; state.q = qq; state.preset = null; changed = true; }
  const mode = params.get('mode');
  if (MODES.includes(mode) && isModeValid(mode, state.p, state.q) && mode !== state.mode) { state.mode = mode; state.preset = null; changed = true; }
  if (changed) applyTiling();
  resizeDisk();
  window.curveland = { state, get tiling() { return t; }, get renderer() { return renderer; }, requestFrame, setPQ, setMode, loadPreset, PRESETS, reachTile };
}

main();

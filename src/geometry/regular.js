// Regular tilings {p,q} of the sphere (elliptic) and the plane (flat). Pure maths, no DOM.
// p = corners per tile, q = tiles meeting at each point.

export const SPHERE_TILINGS = [[3, 3], [3, 4], [3, 5], [4, 3], [5, 3]];
export const FLAT_TILINGS = [[3, 6], [4, 4], [6, 3]];

/** 'elliptic' when (p-2)(q-2) < 4, 'flat' when = 4, 'hyperbolic' when > 4. */
export function kindOf(p, q) {
  const k = (p - 2) * (q - 2);
  return k < 4 ? 'elliptic' : k === 4 ? 'flat' : 'hyperbolic';
}

/** Numbers behind the explanation for one {p,q}. Angles in degrees. */
export function facts(p, q) {
  const kind = kindOf(p, q);
  const angle = (180 * (p - 2)) / p; // interior angle of a flat regular p-gon
  const total = q * angle;
  const cmp = Math.abs(total - 360) < 1e-9 ? 0 : total < 360 ? -1 : 1;
  const out = { p, q, kind, angle, total, cmp };
  if (kind === 'elliptic') {
    out.tiles = Math.round((4 * q) / (2 * p + 2 * q - p * q));
    out.sphereAngle = 360 / q;
  }
  return out;
}

const PHI = (1 + Math.sqrt(5)) / 2;
const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function rawVertices(p, q) {
  const key = `${p},${q}`;
  const signs = (n) => { let out = [[]]; for (let i = 0; i < n; i++) out = out.flatMap((a) => [[...a, 1], [...a, -1]]); return out; };
  const cube = signs(3);
  if (key === '3,3') return [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
  if (key === '3,4') return [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  if (key === '4,3') return cube;
  if (key === '3,5' || key === '5,3') {
    const cyc = (a, b) => [[0, a, b], [b, 0, a], [a, b, 0]]; // cyclic permutations of (0, a, b)
    const ico = [];
    for (const [s1, s2] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) ico.push(...cyc(s1, s2 * PHI));
    if (key === '3,5') return ico;
    const dod = [...cube];
    for (const [s1, s2] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) dod.push(...cyc(s1 / PHI, s2 * PHI));
    return dod;
  }
  throw new Error(`{${p},${q}} is not a tiling of the sphere`);
}

/**
 * The tiling {p,q} of the unit sphere (one of the five Platonic solids).
 * Returns { p, q, vertices: unit vectors, edges: [i,j] (i<j), faces: arrays of vertex
 * indices, ordered counter-clockwise seen from outside }.
 */
export function sphereTiling(p, q) {
  const vertices = rawVertices(p, q).map(norm);
  const n = vertices.length;
  let minD = Infinity;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) minD = Math.min(minD, Math.hypot(...vertices[i].map((x, k) => x - vertices[j][k])));
  const nbr = vertices.map(() => []);
  const edges = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (Math.abs(Math.hypot(...vertices[i].map((x, k) => x - vertices[j][k])) - minD) < 1e-6) { nbr[i].push(j); nbr[j].push(i); edges.push([i, j]); }
  }
  // sort neighbours counter-clockwise around each vertex (seen from outside)
  for (let v = 0; v < n; v++) {
    const a = vertices[v];
    const ref = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const e1 = norm(cross(a, ref));
    const e2 = cross(a, e1);
    const ang = (j) => { const d = vertices[j]; return Math.atan2(dot(d, e2), dot(d, e1)); };
    nbr[v].sort((x, y) => ang(x) - ang(y));
  }
  // trace faces: arriving at b from a, leave towards the neighbour just before a (counter-clockwise order)
  const seen = new Set();
  const faces = [];
  for (const [i, j] of edges) {
    for (const [s, t] of [[i, j], [j, i]]) {
      if (seen.has(`${s}>${t}`)) continue;
      const face = [];
      let a = s, b = t;
      while (!seen.has(`${a}>${b}`)) {
        seen.add(`${a}>${b}`);
        face.push(a);
        const ring = nbr[b];
        const next = ring[(ring.indexOf(a) + ring.length - 1) % ring.length];
        a = b; b = next;
      }
      faces.push(face);
    }
  }
  return { p, q, vertices, edges, faces };
}

/**
 * The flat tiling {p,q} (one of {3,6}, {4,4}, {6,3}) with edge length 1, one vertex at the
 * origin. Covers the square [-extent, extent]^2: every tile meeting it is included.
 * Returns { p, q, tiles: [{ center, corners: [[x,y]...] }], vertices: [[x,y]...] }.
 */
export function flatTiling(p, q, extent) {
  const s3 = Math.sqrt(3);
  const key = `${p},${q}`;
  const tiles = [];
  const R = Math.ceil(extent * 2) + 4;
  let shift;
  if (key === '4,4') {
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      tiles.push({ center: [i, j], corners: [[i + .5, j + .5], [i - .5, j + .5], [i - .5, j - .5], [i + .5, j - .5]] });
    }
    shift = [.5, .5];
  } else if (key === '3,6') {
    const P = (i, j) => [i + j / 2, (j * s3) / 2]; // triangular lattice point
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i, j + 1), d = P(i + 1, j + 1);
      const mid = (...pts) => [pts.reduce((s, x) => s + x[0], 0) / 3, pts.reduce((s, x) => s + x[1], 0) / 3];
      tiles.push({ center: mid(a, b, c), corners: [a, b, c] });
      tiles.push({ center: mid(b, d, c), corners: [b, d, c] });
    }
    shift = [0, 0];
  } else if (key === '6,3') {
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) {
      const c = [s3 * (i + j / 2), 1.5 * j];
      const corners = [];
      for (let k = 0; k < 6; k++) { const a = (Math.PI / 3) * k + Math.PI / 6; corners.push([c[0] + Math.cos(a), c[1] + Math.sin(a)]); }
      tiles.push({ center: c, corners });
    }
    shift = [s3 / 2, .5]; // corner of the hexagon centred at the origin
  } else throw new Error(`{${p},${q}} is not a flat regular tiling`);
  const out = [];
  for (const t of tiles) {
    const corners = t.corners.map(([x, y]) => [x - shift[0], y - shift[1]]);
    const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
    if (Math.max(...xs) < -extent || Math.min(...xs) > extent || Math.max(...ys) < -extent || Math.min(...ys) > extent) continue;
    out.push({ center: [t.center[0] - shift[0], t.center[1] - shift[1]], corners });
  }
  const vk = new Map();
  for (const t of out) for (const [x, y] of t.corners) vk.set(`${Math.round(x * 1000)},${Math.round(y * 1000)}`, [x, y]);
  return { p, q, tiles: out, vertices: [...vk.values()] };
}

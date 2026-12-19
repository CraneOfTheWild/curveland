// Regular hyperbolic tilings {p,q} and their symmetry groups. No DOM access.
//
// Conventions: the central p-gon is centred on the origin, vertex V on the
// positive real axis, edge midpoint M at angle pi/p. The fundamental triangle
// T = (O, V, M) has angles pi/p, pi/q, pi/2.
//
// Modes:
//   'rotate' group pq2  (orientation preserving), domain = kite T + mirror(T)
//   'mirror' group *pq2 (all reflections of the triangle), domain = T
//   'tile'   reflections in the sides of the p-gon only (q even), domain = p-gon
//   'two'    the orientation preserving half of 'tile' (q even): tiles alternate like a chessboard,
//            domain = p-gon + its mirror image across side 0. Handled by the two-tile code
//            (twotile.js); here it only provides the group, the fold and the view reduction.

import {
  Iso, cexp, hdist, hnorm, reflectionLine, reflectionGeodesic, rotation, rotationAbout,
  translation, geodesicSample,
} from './hyperbolic.js';

export const MODES = ['rotate', 'mirror', 'tile'];
export const TWO = 'two';

export const isHyperbolic = (p, q) => Number.isInteger(p) && Number.isInteger(q) && p >= 3 && q >= 3 && (p - 2) * (q - 2) > 4;

export function isModeValid(mode, p, q) {
  if (mode === TWO) return q % 2 === 0;
  if (!MODES.includes(mode)) return false;
  if (mode === 'tile') return q % 2 === 0;
  return true;
}

export function makeTiling(p, q) {
  if (!isHyperbolic(p, q)) throw new Error(`{${p},${q}} is not a hyperbolic tiling`);
  const A = Math.PI / p;
  const B = Math.PI / q;
  const dv = Math.acosh((Math.cos(A) / Math.sin(A)) * (Math.cos(B) / Math.sin(B)));
  const dm = Math.acosh(Math.cos(B) / Math.sin(A));
  const rv = Math.tanh(dv / 2);
  const rm = Math.tanh(dm / 2);
  // geodesic circle through the edge midpoint M, orthogonal to the unit circle
  const cc = (rm + 1 / rm) / 2;
  const rc = (1 / rm - rm) / 2;
  const rc2 = rc * rc;
  const V = [rv, 0];
  const M = [rm * Math.cos(A), rm * Math.sin(A)];
  // half-size of the square texture domain, in disk units
  const s = Math.min(rv * 1.12, (1 + rv) / 2);
  const sideCentres = [];
  const sideRefl = [];
  for (let k = 0; k < p; k++) {
    const ang = A + 2 * A * k;
    sideCentres.push([cc * Math.cos(ang), cc * Math.sin(ang)]);
    sideRefl.push(reflectionGeodesic([rm * Math.cos(ang), rm * Math.sin(ang)]));
  }
  return {
    p, q, A, B, dv, dm, rv, rm, cc, rc, rc2, s, V, M,
    circC: sideCentres[0],
    sideCentres, sideRefl,
    reflOV: reflectionLine(0),
    reflOM: reflectionLine(A),
    reflVM: sideRefl[0],
    tileArea: (p - 2) * Math.PI - (p * 2 * Math.PI) / q,
  };
}

export function generators(t, mode) {
  if (mode === 'mirror') return [t.reflOV, t.reflOM, t.reflVM];
  if (mode === 'rotate') return [rotation(2 * t.A), rotationAbout(t.M, Math.PI)];
  if (mode === 'tile') return t.sideRefl.slice();
  if (mode === TWO) return t.sideRefl.slice(1).map((r) => t.sideRefl[0].compose(r));
  throw new Error('unknown mode ' + mode);
}

const TOL = 1 - 1e-12;

/**
 * Fold z into the fundamental domain of the group.
 * Returns {z, g, ok}: g is a group element with g(z0) = z.
 * (rotate: z lies in the kite T + mirror(T); mirror: in T; tile: in the p-gon; two: g is
 * orientation preserving and z lies in the p-gon or in its mirror image across side 0.)
 */
export function foldToDomain(t, mode, z0, maxIter = 600) {
  let z = [z0[0], z0[1]];
  let g = Iso.identity();
  if (mode === 'tile' || mode === TWO) {
    for (let it = 0; it < maxIter; it++) {
      let changed = false;
      for (let k = 0; k < t.p; k++) {
        const c = t.sideCentres[k];
        const dx = z[0] - c[0];
        const dy = z[1] - c[1];
        const d2 = dx * dx + dy * dy;
        if (d2 < t.rc2 * TOL) {
          const f = t.rc2 / d2;
          z = [c[0] + dx * f, c[1] + dy * f];
          g = t.sideRefl[k].compose(g);
          changed = true;
        }
      }
      if (!changed) {
        if (mode === TWO && g.flip) {
          // keep only orientation preserving elements: land in the p-gon or its mirror image across side 0
          const r = t.sideRefl[0];
          return { z: r.apply(z), g: r.compose(g), ok: true };
        }
        return { z, g, ok: true };
      }
    }
    return { z, g, ok: false };
  }
  const w = 2 * t.A;
  const cw = Math.cos(w);
  const sw = Math.sin(w);
  const c = t.circC;
  for (let it = 0; it < maxIter; it++) {
    const a = Math.atan2(z[1], z[0]);
    const m = Math.floor(a / w);
    const tt = a - m * w;
    if (m !== 0) {
      const co = Math.cos(-m * w);
      const si = Math.sin(-m * w);
      z = [co * z[0] - si * z[1], si * z[0] + co * z[1]];
      g = rotation(-m * w).compose(g);
    }
    if (tt > t.A) {
      z = [cw * z[0] + sw * z[1], sw * z[0] - cw * z[1]];
      g = t.reflOM.compose(g);
    }
    const dx = z[0] - c[0];
    const dy = z[1] - c[1];
    const d2 = dx * dx + dy * dy;
    if (d2 < t.rc2 * TOL) {
      const f = t.rc2 / d2;
      z = [c[0] + dx * f, c[1] + dy * f];
      g = t.reflVM.compose(g);
    } else {
      if (mode === 'rotate' && g.flip) {
        z = [z[0], -z[1]];
        g = t.reflOV.compose(g);
      }
      return { z, g, ok: true };
    }
  }
  return { z, g, ok: false };
}

/** All group elements g with d(g(0),0) <= rmax (found by breadth first search). */
export function enumerateElements(t, mode, rmax, cap = 6000) {
  const gens = generators(t, mode);
  const explore = rmax + 1.5;
  const seen = new Map();
  const id = Iso.identity();
  seen.set(id.key(), id);
  let frontier = [id];
  while (frontier.length && seen.size < cap * 3) {
    const next = [];
    for (const g of frontier) {
      for (const h of gens) {
        const n = h.compose(g);
        const k = n.key();
        if (seen.has(k)) continue;
        if (hnorm(n.apply([0, 0])) > explore) continue;
        seen.set(k, n);
        next.push(n);
      }
    }
    frontier = next;
  }
  const out = [];
  for (const g of seen.values()) if (hnorm(g.apply([0, 0])) <= rmax) out.push(g);
  out.sort((x, y) => hnorm(x.apply([0, 0])) - hnorm(y.apply([0, 0])));
  return out.slice(0, cap);
}

/** Outline of the tile polygon, as a closed list of disk points. */
export function tilePolygon(t, n = 16) {
  const vs = [];
  for (let k = 0; k < t.p; k++) vs.push([t.rv * Math.cos(2 * t.A * k), t.rv * Math.sin(2 * t.A * k)]);
  const pts = [];
  for (let k = 0; k < t.p; k++) pts.push(...geodesicSample(vs[k], vs[(k + 1) % t.p], n).slice(0, -1));
  return pts;
}

/** Outline of the fundamental region of a mode, as a closed list of disk points. */
export function domainOutline(t, mode, n = 16) {
  const O = [0, 0];
  const Vm = [t.V[0], -0];
  if (mode === 'tile' || mode === TWO) return tilePolygon(t, n);
  const Mp = [t.M[0], -t.M[1]];
  if (mode === 'mirror') {
    return [O, ...geodesicSample(O, t.M, 2).slice(1, -1), t.M, ...geodesicSample(t.M, Vm, n).slice(1, -1), Vm];
  }
  return [
    O, t.M, ...geodesicSample(t.M, Vm, n).slice(1, -1), Vm,
    ...geodesicSample(Vm, Mp, n).slice(1, -1), Mp,
  ];
}

/**
 * Reduce a view (world -> screen isometry) so that its viewpoint returns to the
 * fundamental domain. Returns {view, g}: new view = view o g^-1, and world points
 * must be mapped by g to stay put on screen. The picture does not change.
 */
export function reduceView(t, mode, view) {
  const w0 = view.inverse().apply([0, 0]);
  const { g, ok } = foldToDomain(t, mode, w0);
  if (!ok) return { view, g: Iso.identity() };
  return { view: view.compose(g.inverse()), g };
}

export { hdist, hnorm, translation, cexp };

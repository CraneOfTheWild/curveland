// "Go to" moves of the view: to the nearest tile centre, crossing (tile corner) or middle of a
// side. Pure geometry, no DOM. A view is the isometry plane -> screen (see Frame in frame.js);
// the plane is the one the tiling is drawn in, so its special points are the orbit of O, V, M
// under the three mirrors of the triangle O-V-M.
import { Iso, translation, rotation, reflectionLine, hdist, cabs } from './hyperbolic.js';

export const KINDS = ['tile', 'corner', 'side'];
// which kind of point is used as the tidy-orientation landmark for each kind
const LANDMARK = { tile: 'corner', corner: 'tile', side: 'tile' };
const HERE = 1e-4; // closer than this (hyperbolic distance) counts as "already there"

const norm2pi = (a) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** Special points of the tiling near c: [{kind, z}] (found by reflecting the seeds, breadth first). */
export function specialPoints(t, c, radius = Math.min(2.6 * t.dv + 0.6, 7.5)) {
  const seeds = [['tile', [0, 0]], ['corner', t.V.slice()], ['side', t.M.slice()]];
  const mirrors = [t.reflOV, t.reflOM, t.reflVM];
  const seen = new Map();
  const key = (kind, z) => `${kind}${Math.round(z[0] * 1e6)},${Math.round(z[1] * 1e6)}`;
  let frontier = [];
  for (const [kind, z] of seeds) {
    seen.set(key(kind, z), { kind, z });
    frontier.push({ kind, z });
  }
  // the seeds can be far from c: grow in the whole disk of that radius around the origin first
  // and around c, keeping only points within the radius of c or of the origin
  const keep = (z) => hdist(z, c) <= radius || hdist(z, [0, 0]) <= radius;
  while (frontier.length) {
    const next = [];
    for (const p of frontier) {
      for (const m of mirrors) {
        const z = m.apply(p.z);
        const k = key(p.kind, z);
        if (seen.has(k) || !keep(z)) continue;
        const q = { kind: p.kind, z };
        seen.set(k, q);
        next.push(q);
      }
    }
    frontier = next;
  }
  return [...seen.values()].filter((p) => hdist(p.z, c) <= radius);
}

/** Rotation part of a view seen from its viewpoint: {c, flip, ang} with view = rho(flip, ang) o T(c)^-1. */
function split(view) {
  const c = view.inverse().apply([0, 0]);
  const rho = view.compose(translation(c));
  const ang = 2 * Math.atan2(rho.a[1], rho.a[0]);
  return { c, flip: rho.flip, ang };
}

const rho = (flip, ang) => (flip ? reflectionLine(ang / 2) : rotation(ang));

/**
 * Plan a move to the nearest point of `kind` from `view`. If the view already is on such a point,
 * the nearest other one is chosen (a neighbour), so repeated presses walk on.
 * Returns {target, c0, flip, ang0, ang1, dist}; `viewAt(plan, s)` gives the view at s in [0, 1].
 */
export function planGoto(t, view, kind) {
  const { c: c0, flip, ang: ang0 } = split(view);
  const pts = specialPoints(t, c0);
  const of = pts.filter((p) => p.kind === kind).map((p) => ({ ...p, d: hdist(p.z, c0) }));
  of.sort((a, b) => a.d - b.d);
  if (!of.length) return null;
  let target = of[0];
  if (target.d < HERE) {
    // already there: nearest other point; ties go to the one nearest to straight up on the screen
    const rest = of.slice(1);
    const dmin = rest[0].d;
    const ties = rest.filter((p) => p.d < dmin + 1e-6);
    const up = (p) => {
      const s = view.apply(p.z);
      return Math.abs(norm2pi(Math.atan2(s[1], s[0]) - Math.PI / 2));
    };
    ties.sort((a, b) => up(a) - up(b));
    target = ties[0];
  }
  // tidy orientation: a landmark of the other kind straight up, with the smallest turn
  const N = target.z;
  const T = translation(N).inverse();
  const landmarks = pts.filter((p) => p.kind === LANDMARK[kind]).map((p) => ({ z: p.z, d: hdist(p.z, N) }));
  let ang1 = ang0;
  if (landmarks.length) {
    const dmin = Math.min(...landmarks.map((p) => p.d));
    let best = Infinity;
    for (const p of landmarks) {
      if (p.d > dmin + 1e-6) continue;
      const w = T.apply(p.z);
      const alpha = Math.atan2(w[1], w[0]);
      // rotation: arg(w) + ang = pi/2, mirror (z -> e^{i ang} conj z): ang - arg(w) = pi/2
      const want = flip ? Math.PI / 2 + alpha : Math.PI / 2 - alpha;
      const turn = norm2pi(want - ang0);
      if (Math.abs(turn) < Math.abs(best)) best = turn;
    }
    ang1 = ang0 + best;
  }
  return { target: N, kind, c0, flip, ang0, ang1, dist: hdist(c0, N) };
}

/** The view at fraction s of the plan: the viewpoint slides along the geodesic c0 -> target. */
export function viewAt(plan, s) {
  const { c0, target: N, flip, ang0, ang1 } = plan;
  if (s >= 1) return rho(flip, ang1).compose(translation(N).inverse());
  // point at hyperbolic fraction s of the way: move c0 by the translation taking c0 to origin,
  // scale along the ray, and move back
  const T0 = translation(c0).inverse();
  const e = T0.apply(N);
  const d = 2 * Math.atanh(Math.min(cabs(e), 1 - 1e-15));
  const r = Math.tanh((s * d) / 2);
  const dir = cabs(e) > 0 ? [e[0] / cabs(e), e[1] / cabs(e)] : [0, 0];
  const P = translation(c0).apply([dir[0] * r, dir[1] * r]);
  return rho(flip, ang0 + s * (ang1 - ang0)).compose(translation(P).inverse());
}

export { Iso };

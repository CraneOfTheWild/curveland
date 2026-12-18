// Pure hyperbolic geometry on the Poincare disk. No DOM access.
// Points are complex numbers stored as [re, im] with |z| < 1.
// Isometries are z -> M(z) or z -> M(conj z), with M an SU(1,1) Moebius map
// z -> (a z + b) / (conj(b) z + conj(a)), |a|^2 - |b|^2 = 1.

export const cmul = (p, q) => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]];
export const cadd = (p, q) => [p[0] + q[0], p[1] + q[1]];
export const csub = (p, q) => [p[0] - q[0], p[1] - q[1]];
export const cconj = (p) => [p[0], -p[1]];
export const cabs = (p) => Math.hypot(p[0], p[1]);
export const cneg = (p) => [-p[0], -p[1]];
export const cexp = (t) => [Math.cos(t), Math.sin(t)];

export class Iso {
  constructor(a = [1, 0], b = [0, 0], flip = false) {
    this.a = a;
    this.b = b;
    this.flip = flip;
  }

  static identity() {
    return new Iso();
  }

  apply(z) {
    const x = z[0];
    const y = this.flip ? -z[1] : z[1];
    const [ar, ai] = this.a;
    const [br, bi] = this.b;
    const nr = ar * x - ai * y + br;
    const ni = ar * y + ai * x + bi;
    const dr = br * x + bi * y + ar;
    const di = br * y - bi * x - ai;
    const d2 = dr * dr + di * di;
    return [(nr * dr + ni * di) / d2, (ni * dr - nr * di) / d2];
  }

  /** Conformal factor |dg/dz| at z (Euclidean scale change on the disk). */
  scaleAt(z) {
    const x = z[0];
    const y = this.flip ? -z[1] : z[1];
    const [ar, ai] = this.a;
    const [br, bi] = this.b;
    const dr = br * x + bi * y + ar;
    const di = br * y - bi * x - ai;
    return 1 / (dr * dr + di * di);
  }

  /** this o g  (apply g first). */
  compose(g) {
    let ga = g.a;
    let gb = g.b;
    if (this.flip) {
      ga = cconj(ga);
      gb = cconj(gb);
    }
    const a = cadd(cmul(this.a, ga), cmul(this.b, cconj(gb)));
    const b = cadd(cmul(this.a, gb), cmul(this.b, cconj(ga)));
    return new Iso(a, b, this.flip !== g.flip).normalized();
  }

  inverse() {
    if (!this.flip) return new Iso(cconj(this.a), cneg(this.b), false);
    return new Iso(this.a, cneg(cconj(this.b)), true);
  }

  /** Restore |a|^2 - |b|^2 = 1 (guards against drift). */
  normalized() {
    const n = this.a[0] ** 2 + this.a[1] ** 2 - this.b[0] ** 2 - this.b[1] ** 2;
    const s = 1 / Math.sqrt(n);
    return new Iso([this.a[0] * s, this.a[1] * s], [this.b[0] * s, this.b[1] * s], this.flip);
  }

  /** Key for de-duplicating group elements (sign of (a,b) is irrelevant). */
  key() {
    let { a, b } = this;
    const lead = Math.abs(a[0]) > 1e-9 ? a[0] : a[1];
    const sg = lead < 0 ? -1 : 1;
    const r = (v) => Math.round(v * sg * 1e5) + 0;
    return `${r(a[0])},${r(a[1])},${r(b[0])},${r(b[1])},${this.flip ? 1 : 0}`;
  }
}

/** Translation taking 0 to p along the geodesic. */
export function translation(p) {
  const s = 1 / Math.sqrt(1 - (p[0] * p[0] + p[1] * p[1]));
  return new Iso([s, 0], [p[0] * s, p[1] * s], false);
}

/** Rotation about the origin by theta. */
export function rotation(theta) {
  return new Iso([Math.cos(theta / 2), Math.sin(theta / 2)], [0, 0], false);
}

export function rotationAbout(c, theta) {
  const t = translation(c);
  return t.compose(rotation(theta)).compose(t.inverse());
}

/** Reflection in the diameter through the origin at angle phi. */
export function reflectionLine(phi) {
  return new Iso([Math.cos(phi), Math.sin(phi)], [0, 0], true);
}

/**
 * Reflection in the geodesic whose point nearest the origin is m (m != 0).
 * The geodesic is perpendicular to the ray through m.
 */
export function reflectionGeodesic(m) {
  const t = translation(m);
  const phi = Math.atan2(m[1], m[0]) + Math.PI / 2;
  return t.compose(reflectionLine(phi)).compose(t.inverse());
}

export function hdist(z1, z2) {
  const dn = Math.hypot(z1[0] - z2[0], z1[1] - z2[1]);
  const dd = Math.hypot(1 - (z1[0] * z2[0] + z1[1] * z2[1]), z1[0] * z2[1] - z1[1] * z2[0]);
  return 2 * Math.atanh(Math.min(dn / dd, 1 - 1e-16));
}

/** Hyperbolic distance of z from the origin. */
export const hnorm = (z) => 2 * Math.atanh(Math.min(cabs(z), 1 - 1e-16));

/** Isometry moving the grabbed disk point p0 to p1 (a drag). */
export function dragIso(p0, p1) {
  return translation(p1).compose(translation(p0).inverse());
}

/** Move the viewpoint by hyperbolic distance dist in direction angle (picture slides the other way). */
export function walkIso(angle, dist) {
  const r = Math.tanh(dist / 2);
  return translation([-r * Math.cos(angle), -r * Math.sin(angle)]);
}

/** Interior angle at vertex A of triangle A,B,C, in radians. */
export function angleAt(A, B, C) {
  const t = translation(A).inverse();
  const b = t.apply(B);
  const c = t.apply(C);
  const cr = b[0] * c[0] + b[1] * c[1];
  const n = Math.hypot(b[0], b[1]) * Math.hypot(c[0], c[1]);
  if (n === 0) return 0;
  return Math.acos(Math.max(-1, Math.min(1, cr / n)));
}

/** Angles, angle sum, defect (pi - sum, which equals the area on the curvature -1 plane). */
export function triangleInfo(A, B, C) {
  // Two coincident corners make one side zero long and the angles meaningless:
  // report that instead of a false 180 degree defect.
  const degenerate = hdist(A, B) < 1e-6 || hdist(B, C) < 1e-6 || hdist(C, A) < 1e-6;
  const angles = [angleAt(A, B, C), angleAt(B, C, A), angleAt(C, A, B)];
  const sum = angles[0] + angles[1] + angles[2];
  if (degenerate) return { angles, sum: NaN, defect: NaN, area: NaN, degenerate: true };
  return { angles, sum, defect: Math.PI - sum, area: Math.PI - sum, degenerate: false };
}

/**
 * Geodesic through z1 and z2 as a Euclidean circle {c, r} orthogonal to the unit
 * circle, or {line: true} if it is a diameter.
 */
export function geodesicCircle(z1, z2) {
  const k1 = (1 + z1[0] ** 2 + z1[1] ** 2) / 2;
  const k2 = (1 + z2[0] ** 2 + z2[1] ** 2) / 2;
  const det = z1[0] * z2[1] - z1[1] * z2[0];
  if (Math.abs(det) < 1e-12) return { line: true };
  const cx = (k1 * z2[1] - k2 * z1[1]) / det;
  const cy = (z1[0] * k2 - z2[0] * k1) / det;
  return { line: false, c: [cx, cy], r: Math.sqrt(Math.max(cx * cx + cy * cy - 1, 0)) };
}

/** n+1 points along the geodesic from z1 to z2 (equally spaced in hyperbolic length). */
export function geodesicSample(z1, z2, n = 24) {
  const t = translation(z1);
  const w = t.inverse().apply(z2);
  const d = hnorm(w);
  const ang = Math.atan2(w[1], w[0]);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const r = Math.tanh((d * i) / n / 2);
    pts.push(t.apply([r * Math.cos(ang), r * Math.sin(ang)]));
  }
  return pts;
}

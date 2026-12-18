// GLSL side of the hyperbolic geometry: must stay in step with tiling.js foldToDomain.
// Part of the geometry module so that other geometries can bring their own.

export const FOLD_GLSL = /* glsl */ `
#define MAXIT 64
uniform int uMode;        // 0 rotate, 1 mirror, 2 tile
uniform int uP;
uniform float uPiP;       // pi/p
uniform vec2 uRefl;       // (cos 2pi/p, sin 2pi/p)
uniform vec2 uCircC;      // centre of the geodesic circle through V and M
uniform float uCircR2;    // its radius squared
uniform float uCc;        // distance of the side-circle centres from the origin

// Reflect/rotate z into the fundamental triangle T of the *pq2 group.
// odd: an odd number of reflections was used.
bool foldMirror(inout vec2 z, out bool odd) {
  odd = false;
  float w = 2.0 * uPiP;
  for (int i = 0; i < MAXIT; i++) {
    float a = atan(z.y, z.x);
    float m = floor(a / w);
    float t = a - m * w;
    if (m != 0.0) {
      float k = -m * w;
      float c = cos(k), s = sin(k);
      z = vec2(c * z.x - s * z.y, s * z.x + c * z.y);
    }
    if (t > uPiP) {
      z = vec2(uRefl.x * z.x + uRefl.y * z.y, uRefl.y * z.x - uRefl.x * z.y);
      odd = !odd;
    }
    vec2 d = z - uCircC;
    float d2 = dot(d, d);
    if (d2 < uCircR2) {
      z = uCircC + uCircR2 * d / d2;
      odd = !odd;
    } else {
      return true;
    }
  }
  return false;
}

// Reflect z into the p-gon using reflections in its sides (even q).
bool foldTile(inout vec2 z) {
  for (int i = 0; i < MAXIT; i++) {
    bool changed = false;
    for (int k = 0; k < 12; k++) {
      if (k >= uP) break;
      float ang = uPiP * (1.0 + 2.0 * float(k));
      vec2 c = uCc * vec2(cos(ang), sin(ang));
      vec2 d = z - c;
      float d2 = dot(d, d);
      if (d2 < uCircR2) {
        z = c + uCircR2 * d / d2;
        changed = true;
      }
    }
    if (!changed) return true;
  }
  return false;
}

// Returns the point of the texture domain that stands for z.
// zt: the folded point inside T / polygon (before the rotate-mode half-turn trick), used for tile edges.
vec2 domainPoint(vec2 z, out bool ok, out vec2 zt) {
  bool odd = false;
  if (uMode == 2) ok = foldTile(z); else ok = foldMirror(z, odd);
  zt = z;
  if (uMode == 0 && odd) z.y = -z.y;
  return z;
}

// approximate distance (disk units) from the folded point to the nearest tile edge
float edgeDistance(vec2 zt) {
  if (uMode == 2) {
    float best = 1e9;
    for (int k = 0; k < 12; k++) {
      if (k >= uP) break;
      float ang = uPiP * (1.0 + 2.0 * float(k));
      vec2 c = uCc * vec2(cos(ang), sin(ang));
      best = min(best, length(zt - c) - sqrt(uCircR2));
    }
    return best;
  }
  return length(zt - uCircC) - sqrt(uCircR2);
}
`;

/** Uniform values for FOLD_GLSL. */
export function foldUniforms(t, mode) {
  return {
    uMode: mode === 'rotate' ? 0 : mode === 'mirror' ? 1 : 2,
    uP: t.p,
    uPiP: t.A,
    uRefl: [Math.cos(2 * t.A), Math.sin(2 * t.A)],
    uCircC: t.circC,
    uCircR2: t.rc2,
    uCc: t.cc,
  };
}

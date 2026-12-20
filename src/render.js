// WebGL2 renderer: composes the tile texture on the GPU (background + folded image
// + vector strokes painted by the 2D painter) and draws the Poincare disk by folding
// every pixel back into the fundamental domain.

import { FOLD_GLSL, foldUniforms } from './geometry/hyperbolic.glsl.js';

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const DISK_FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uTex;
uniform sampler2D uTex2;   // two-tile mode: art of tile 2
uniform sampler2D uMask;   // two-tile mode: 1 where the point of the even frame belongs to tile 1
uniform float uHalf;       // disk radius in pixels
uniform vec2 uCenter;      // disk centre in pixels
uniform vec2 uVa;          // inverse view (screen -> world): a, b, flip
uniform vec2 uVb;
uniform int uVflip;
uniform float uS;          // half size of the texture domain (disk units)
uniform float uTexelZ;     // disk units per texel at lod 0
uniform float uMaxLod;
uniform float uFadeA;
uniform float uFadeB;
uniform int uSS;
uniform float uEdges;
uniform float uFigure;
uniform float uPlain; // 1: plain tiles, so dark lines that go on almost to the rim
uniform vec2 uTriA[3];     // triangle form: Moebius map (a, b) of each side frame, disk -> Fermi frame
uniform vec2 uTriB[3];
uniform float uTriL[3];    // side lengths
uniform float uTriOff[387]; // curve offsets d(u) of the three sides, 129 samples each
uniform float uTriPoly[3];  // 1 where the side is a drawn polyline (read from uTriSdf instead of uTriOff)
uniform float uTriDmax[3];  // d range of the signed distance band of a polyline side
uniform sampler2D uTriSdf;
uniform int uFree;         // 1: free sides (freetile.js): the owner comes from a short list of maps and two signed distance pictures
uniform int uFreeN0;       // number of maps of tile 1 / of tile 2
uniform int uFreeN1;
uniform sampler2D uFreeSdf;  // 1024 x 2048, R16F: tile 1 on top, tile 2 below, in the editor frame [-uS, uS]^2, positive outside
uniform sampler2D uFreeCand; // 2 x 192 maps per row (a, b) and (flip), row 0 = tile 1, row 1 = tile 2
uniform vec2 uGa;          // rotation g about V (pairs side 1) and its inverse, as (a, b) of a Moebius map
uniform vec2 uGb;
uniform vec2 uGia;
uniform vec2 uGib;
${FOLD_GLSL}
out vec4 outColor;

vec2 cmul(vec2 a, vec2 b) { return vec2(a.x*b.x - a.y*b.y, a.x*b.y + a.y*b.x); }
vec2 cdiv(vec2 a, vec2 b) { return vec2(a.x*b.x + a.y*b.y, a.y*b.x - a.x*b.y) / dot(b, b); }
vec2 viewInv(vec2 zs) {
  if (uVflip == 1) zs.y = -zs.y;
  vec2 num = cmul(uVa, zs) + uVb;
  vec2 den = cmul(vec2(uVb.x, -uVb.y), zs) + vec2(uVa.x, -uVa.y);
  return cdiv(num, den);
}

// Ink for the tile edge lines: dark on light pixels, white on dark ones (always readable).
vec3 edgeInk(vec3 col, float line) {
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 ink = lum > 0.5 ? vec3(0.07, 0.08, 0.13) : vec3(1.0);
  return mix(col, ink, clamp(line, 0.0, 1.0));
}

// Two alternating tiles: fold into the p-gon, count reflections (odd = tile 2), find the side
// whose wedge holds the point, go to the frame of the even tile and let the mask decide who owns
// the point. Tile 2 art is read in its own frame (one extra reflection y -> -y).
vec4 shadeTwo(vec2 w, float r2, float px, float edgeA) {
  vec2 z = w;
  bool odd;
  bool ok = foldTilePar(z, odd);
  int k = sideOf(z);
  vec2 y = odd ? reflectSide(z, k) : z;
  vec2 z2 = reflectSide(y, k);
  float den = max(1.0 - r2, 1e-6);
  float f1 = (1.0 - dot(y, y)) / den;
  float f2 = (1.0 - dot(z2, z2)) / den;
  float lod1 = clamp(log2(max(px * f1 / uTexelZ, 1e-6)) + 0.35, 0.0, uMaxLod);
  float lod2 = clamp(log2(max(px * f2 / uTexelZ, 1e-6)) + 0.35, 0.0, uMaxLod);
  vec2 uv1 = vec2(y.x, -y.y) / (2.0 * uS) + 0.5;
  vec2 uv2 = vec2(z2.x, z2.y) / (2.0 * uS) + 0.5;
  float m = textureLod(uMask, uv1, lod1).r;
  vec3 col = mix(textureLod(uTex2, uv2, lod2).rgb, textureLod(uTex, uv1, lod1).rgb, m);
  float am = textureLod(uMask, vec2(0.5), uMaxLod).r;
  vec3 avg = mix(textureLod(uTex2, vec2(0.5), uMaxLod).rgb, textureLod(uTex, vec2(0.5), uMaxLod).rgb, am);
  float fade = ok ? smoothstep(uFadeA, uFadeB, mix(lod2, lod1, m)) : 1.0;
  if (uEdges > 0.5) {
    float mb = textureLod(uMask, uv1, lod1 + 1.6).r;
    float line = smoothstep(0.0, 0.8, 1.0 - abs(2.0 * mb - 1.0)) * (1.0 - fade) * 0.85;
    col = edgeInk(col, line);
  }
  col = mix(col, avg, fade);
  return vec4(col * edgeA, edgeA);
}


vec2 isoApply(vec2 a, vec2 b, vec2 z) {
  return cdiv(cmul(a, z) + b, cmul(vec2(b.x, -b.y), z) + vec2(a.x, -a.y));
}

// Fermi coordinates (u along side k from its first corner, d outward) of a point of the T1 frame.
bool triFermi(int k, vec2 zs, out float u, out float d) {
  vec2 w = isoApply(uTriA[k], uTriB[k], zs);
  float n = max(1.0 - dot(w, w), 1e-9);
  float X = 2.0 * w.x / n;
  float Y = 2.0 * w.y / n;
  float Z = (1.0 + dot(w, w)) / n;
  u = atanh(clamp(Y / Z, -0.999999, 0.999999)) / uTriL[k] + 0.5;
  d = asinh(X);
  return u >= 0.0 && u <= 1.0;
}

float triOff(int k, float u) {
  float x = clamp(u, 0.0, 1.0) * 128.0;
  int i = min(int(x), 127);
  float f = x - float(i);
  return mix(uTriOff[k * 129 + i], uTriOff[k * 129 + i + 1], f);
}

// Polyline sides: signed distance texture, three bands (one per side) of 512 x 256 texels.
// S > 0 outside tile 1; beyond the d range of the band the sign is that of d.
float triSdf(int k, float u, float d) {
  float dm = uTriDmax[k];
  float yy = clamp((0.5 + 0.5 * d / dm) * 256.0, 0.5, 255.5);
  float xx = clamp(u * 512.0, 0.5, 511.5);
  float S = texture(uTriSdf, vec2(xx / 512.0, (float(k) * 256.0 + yy) / 768.0)).r;
  return S + (d - clamp(d, -dm, dm));
}

float triE(int k, bool upper, float u, float d) {
  if (uTriPoly[k] > 0.5) return upper ? triSdf(k, u, d) : -triSdf(k, u, -d);
  float off = triOff(k, u);
  return upper ? d - off : d + off;
}


// Two triangular tiles: fold with the rotation group (z in T1 or sigma(T1), lower = tile 2 kind),
// find the side whose curve cuts the point off, and read the art of the other tile through the
// pair map of that side (identity, g about V, rotation about O). Same rule as ownerTri in tripair.js.
vec4 shadeTri(vec2 w, float r2, float px, float edgeA) {
  vec2 z = w;
  bool odd;
  bool ok = foldMirror(z, odd);
  if (odd) z.y = -z.y;
  bool upper = z.y >= 0.0;
  vec2 zs = vec2(z.x, upper ? z.y : -z.y);
  int beyond = -1;
  float best = 0.0;
  float dist = 1e9;
  for (int k = 0; k < 3; k++) {
    float u, d;
    if (triFermi(k, zs, u, d)) {
      float e = triE(k, upper, u, d);
      if (e > best) { best = e; beyond = k; }
      dist = min(dist, abs(e));
    }
  }
  vec2 s;
  bool tile2;
  if (upper) {
    tile2 = beyond >= 0;
    s = z;
    if (beyond == 1) s = isoApply(uGia, uGib, z);
    else if (beyond == 2) s = cmul(z, vec2(uRefl.x, -uRefl.y));
    if (tile2) s.y = -s.y;
  } else {
    tile2 = beyond < 0;
    s = zs;
    if (beyond == 1) s = isoApply(uGa, uGb, z);
    else if (beyond == 2) s = cmul(z, uRefl);
    else if (beyond == 0) s = z;
  }
  float den = max(1.0 - r2, 1e-6);
  float f1 = (1.0 - dot(s, s)) / den;
  float lod = clamp(log2(max(px * f1 / uTexelZ, 1e-6)) + 0.35, 0.0, uMaxLod);
  vec2 uv = vec2(s.x, -s.y) / (2.0 * uS) + 0.5;
  vec3 col = tile2 ? textureLod(uTex2, uv, lod).rgb : textureLod(uTex, uv, lod).rgb;
  vec3 avg = 0.5 * (textureLod(uTex2, vec2(0.5), uMaxLod).rgb + textureLod(uTex, vec2(0.5), uMaxLod).rgb);
  float fade = ok ? smoothstep(uFadeA, uFadeB, lod) : 1.0;
  if (uEdges > 0.5) {
    float e = dist * den / (2.0 * px); // distance to the nearest curve in pixels
    float line = (1.0 - smoothstep(0.6, 1.8, e)) * (1.0 - fade) * 0.9;
    col = edgeInk(col, line);
  }
  col = mix(col, avg, fade);
  return vec4(col * edgeA, edgeA);
}

// One tile with shaped sides (rotate mode): fold like the plain rotate mode (z lies in the kite
// around the corner V), then the mask says whether z is inside the shaped tile. If not, the point
// belongs to the neighbour across side k and is read through the half turn about that side's midpoint.
vec4 shadeShaped(vec2 w, float r2, float px, float edgeA) {
  vec2 z = w;
  bool odd;
  bool ok = foldMirror(z, odd);
  if (odd) z.y = -z.y;
  int k = z.y >= 0.0 ? 0 : uP - 1;
  vec2 h = halfTurnSide(z, k);
  float den = max(1.0 - r2, 1e-6);
  float f1 = (1.0 - dot(z, z)) / den;
  float f2 = (1.0 - dot(h, h)) / den;
  float lod1 = clamp(log2(max(px * f1 / uTexelZ, 1e-6)) + 0.35, 0.0, uMaxLod);
  float lod2 = clamp(log2(max(px * f2 / uTexelZ, 1e-6)) + 0.35, 0.0, uMaxLod);
  vec2 uv1 = vec2(z.x, -z.y) / (2.0 * uS) + 0.5;
  vec2 uv2 = vec2(h.x, -h.y) / (2.0 * uS) + 0.5;
  float m = textureLod(uMask, uv1, lod1).r;
  vec3 col = mix(textureLod(uTex, uv2, lod2).rgb, textureLod(uTex, uv1, lod1).rgb, m);
  vec3 avg = textureLod(uTex, vec2(0.5), uMaxLod).rgb;
  float fade = ok ? smoothstep(uFadeA, uFadeB, mix(lod2, lod1, m)) : 1.0;
  if (uEdges > 0.5) {
    float mb = textureLod(uMask, uv1, lod1 + 1.6).r;
    float line = smoothstep(0.0, 0.8, 1.0 - abs(2.0 * mb - 1.0)) * (1.0 - fade) * 0.85;
    col = edgeInk(col, line);
  }
  col = mix(col, avg, fade);
  return vec4(col * edgeA, edgeA);
}

// Free sides: fold into the domain (the p-gon with its mirror image across side 0, or the kite), then try
// the maps of tile 1 in turn: the first whose image lies inside the outline owns the point. Otherwise the
// maps of tile 2, the one that is deepest inside (smallest S) when none is strictly inside, so no gaps appear.
// Same rule as ownerFree in freetile.js.
const int FREE_CAP = 192;
const float FREE_N = 1024.0;
float freeSdf(int kind, vec2 w) {
  vec2 q = vec2(w.x, -w.y) / (2.0 * uS) + 0.5;
  q = clamp(q, vec2(0.5 / FREE_N), vec2(1.0 - 0.5 / FREE_N));
  return texture(uFreeSdf, vec2(q.x, (float(kind) + q.y) * 0.5)).r;
}
vec2 freeMap(int kind, int i, vec2 z) {
  vec4 ab = texelFetch(uFreeCand, ivec2(2 * i, kind), 0);
  if (texelFetch(uFreeCand, ivec2(2 * i + 1, kind), 0).x > 0.5) z.y = -z.y;
  return isoApply(ab.xy, ab.zw, z);
}
vec4 shadeFree(vec2 w0, float r2, float px, float edgeA) {
  vec2 z = w0;
  bool odd;
  bool ok;
  if (uMode == 3 && uShaped != 2) {
    ok = foldTilePar(z, odd);
    if (odd) z = reflectSide(z, 0);
  } else {
    ok = foldMirror(z, odd);
    if (odd) z.y = -z.y;
  }
  int kind = -1;
  vec2 wb = z;
  float sb = 1e9;
  vec2 w0b = z;
  float s0b = 1e9;
  for (int i = 0; i < FREE_CAP; i++) {
    if (i >= uFreeN0) break;
    vec2 w = freeMap(0, i, z);
    if (abs(w.x) >= uS || abs(w.y) >= uS) continue;
    float S = freeSdf(0, w);
    if (S < s0b) { s0b = S; w0b = w; }
    if (S < 0.0) { kind = 0; wb = w; sb = S; break; }
  }
  if (kind < 0) {
    float best = 1e9;
    vec2 wbest = z;
    bool have = false;
    for (int i = 0; i < FREE_CAP; i++) {
      if (i >= uFreeN1) break;
      vec2 w = freeMap(1, i, z);
      if (abs(w.x) >= uS || abs(w.y) >= uS) continue;
      float S = freeSdf(1, w);
      if (S < best) { best = S; wbest = w; have = true; }
      if (S < 0.0) break;
    }
    if (have) { kind = 1; wb = wbest; sb = best; }
    else { kind = 0; wb = w0b; sb = s0b; }
  }
  float den = max(1.0 - r2, 1e-6);
  float f1 = (1.0 - dot(wb, wb)) / den;
  float lod = clamp(log2(max(px * f1 / uTexelZ, 1e-6)) + 0.35, 0.0, uMaxLod);
  vec2 uv = vec2(wb.x, -wb.y) / (2.0 * uS) + 0.5;
  vec3 col = kind == 0 ? textureLod(uTex, uv, lod).rgb : textureLod(uTex2, uv, lod).rgb;
  vec3 avg = uFreeN1 > 0 ? 0.5 * (textureLod(uTex2, vec2(0.5), uMaxLod).rgb + textureLod(uTex, vec2(0.5), uMaxLod).rgb)
                         : textureLod(uTex, vec2(0.5), uMaxLod).rgb;
  float fade = ok ? smoothstep(uFadeA, uFadeB, lod) : 1.0;
  if (uEdges > 0.5) {
    float e = abs(sb) / max(f1 * px, 1e-9); // distance to the outline in pixels
    float line = (1.0 - smoothstep(0.6, 1.8, e)) * (1.0 - fade) * 0.9;
    col = edgeInk(col, line);
  }
  col = mix(col, avg, fade);
  return vec4(col * edgeA, edgeA);
}

// colour (rgb) and coverage (a) of one sample
vec4 shadeBase(vec2 zs, float px);

// The plain regular figure (p-gon, or the triangles of the pq2 group for two triangular tiles) drawn with
// its straight sides over everything: a light line with a thin dark casing, thinner towards the rim.
vec4 shade(vec2 zs, float px) {
  vec4 c = shadeBase(zs, px);
  if (uFigure < 0.5 || c.a <= 0.0) return c;
  float r2 = dot(zs, zs);
  vec2 z = viewInv(zs);
  bool odd;
  bool ok = uMode == 2 ? foldTile(z) : foldMirror(z, odd);
  if (!ok) return c;
  float d;
  if (uMode == 2) {
    d = 1e9;
    for (int k = 0; k < 12; k++) {
      if (k >= uP) break;
      float ang = uPiP * (1.0 + 2.0 * float(k));
      vec2 cc = uCc * vec2(cos(ang), sin(ang));
      d = min(d, abs(length(z - cc) - sqrt(uCircR2)));
    }
  } else {
    d = abs(length(z - uCircC) - sqrt(uCircR2));
    if (uMode == 3 && uShaped == 2) { // the triangles: also the two mirror lines through the centre
      d = min(d, abs(z.y));
      d = min(d, abs(z.x * sin(uPiP) - z.y * cos(uPiP)));
    }
  }
  float den = max(1.0 - r2, 1e-6);
  float e = d * den / (max(1.0 - dot(z, z), 1e-6) * px); // distance in pixels
  // size of the tile here in pixels (the folded frame spans about +-uS): the lines thin out and fade
  // where tiles are only a few pixels wide, so near the rim they do not merge into a white band
  float tilePx = uS / max((1.0 - dot(z, z)) / den * px, 1e-9);
  float sizeFade = smoothstep(14.0, 50.0, tilePx);
  float wd = mix(0.35, 1.0, smoothstep(0.0, 0.35, den)) * (1.0 - smoothstep(0.985, 0.999, sqrt(r2))) * mix(0.4, 1.0, smoothstep(30.0, 130.0, tilePx));
  if (uPlain > 0.5) {
    float w = min(1.7, 0.03 * tilePx);
    float ink = (1.0 - smoothstep(w, w + 0.9, e)) * smoothstep(2.0, 12.0, tilePx);
    return vec4(mix(c.rgb, vec3(0.114, 0.125, 0.212) * c.a, ink), c.a);
  }
  float core = 1.0 - smoothstep(0.9 * wd, 0.9 * wd + 0.9, e);
  float cas = 1.0 - smoothstep(1.4 * wd, 1.4 * wd + 1.1, e);
  float a = (uEdges > 0.5 ? 0.6 : 1.0) * sizeFade; // while shaping, the plain figure is fainter than the bent outline
  vec3 col = c.a > 0.0 ? c.rgb / c.a : c.rgb;
  col = mix(col, vec3(0.07, 0.08, 0.13), cas * 0.75 * a);
  col = mix(col, vec3(1.0), core * 0.95 * a);
  return vec4(col * c.a, c.a);
}

vec4 shadeBase(vec2 zs, float px) {
  float r2 = dot(zs, zs);
  float edgeA = clamp((1.0 - sqrt(r2)) / px + 0.5, 0.0, 1.0);
  if (edgeA <= 0.0) return vec4(0.0);
  vec2 w = viewInv(zs);
  if (uFree == 1) return shadeFree(w, r2, px, edgeA);
  if (uMode == 3) return uShaped == 2 ? shadeTri(w, r2, px, edgeA) : shadeTwo(w, r2, px, edgeA);
  if (uMode == 0 && uShaped == 1) return shadeShaped(w, r2, px, edgeA);
  bool ok;
  vec2 zt;
  vec2 q = domainPoint(w, ok, zt);
  // fold is an isometry: |d zf| / (1-|zf|^2) = |d zs| / (1-|zs|^2)
  float factor = (1.0 - dot(zt, zt)) / max(1.0 - r2, 1e-6);
  float lod = log2(max(px * factor / uTexelZ, 1e-6)) + 0.35;
  vec2 uv = vec2(q.x, -q.y) / (2.0 * uS) + 0.5;
  vec3 col = textureLod(uTex, uv, clamp(lod, 0.0, uMaxLod)).rgb;
  vec3 avg = textureLod(uTex, vec2(0.5), uMaxLod).rgb;
  float fade = ok ? smoothstep(uFadeA, uFadeB, lod) : 1.0;
  if (uEdges > 0.5) {
    float e = edgeDistance(zt) / max(px * factor, 1e-9);
    float line = (1.0 - smoothstep(0.4, 1.4, abs(e))) * (1.0 - fade) * 0.55;
    col = mix(col, vec3(1.0), line);
  }
  col = mix(col, avg, fade);
  return vec4(col * edgeA, edgeA);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  float px = 1.0 / uHalf;
  vec4 acc = vec4(0.0);
  float n = float(uSS);
  for (int i = 0; i < 4; i++) {
    if (i >= uSS) break;
    for (int j = 0; j < 4; j++) {
      if (j >= uSS) break;
      vec2 o = vec2((float(i) + 0.5) / n - 0.5, (float(j) + 0.5) / n - 0.5);
      vec2 zs = (frag + o - uCenter) / uHalf;
      acc += shade(zs, px);
    }
  }
  outColor = acc / (n * n);
}`;

const IMAGE_FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uImg;
uniform float uN;
uniform float uS;
uniform vec2 uImgC;       // image centre in tile coordinates
uniform vec2 uImgRot;     // (cos, sin) of the image angle
uniform float uImgW;      // image width in tile units
uniform float uImgAspect; // height / width
uniform float uTexPerW;   // image texels per tile unit
${FOLD_GLSL}
out vec4 outColor;
void main() {
  vec2 f = gl_FragCoord.xy;
  vec2 w = vec2(f.x / uN * 2.0 - 1.0, 1.0 - f.y / uN * 2.0);
  vec2 z = w * uS;
  float z2 = dot(z, z);
  if (z2 >= 0.995) { outColor = vec4(0.0); return; }
  bool ok;
  vec2 zt;
  vec2 q = domainPoint(z, ok, zt);
  if (!ok) { outColor = vec4(0.0); return; }
  float factor = (1.0 - dot(zt, zt)) / (1.0 - z2);
  vec2 d = q / uS - uImgC;
  vec2 l = vec2(uImgRot.x * d.x + uImgRot.y * d.y, -uImgRot.y * d.x + uImgRot.x * d.y);
  vec2 uv = vec2(l.x / uImgW + 0.5, 0.5 - l.y / (uImgW * uImgAspect));
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { outColor = vec4(0.0); return; }
  float lod = log2(max(2.0 / uN * factor * uTexPerW, 1.0));
  outColor = textureLod(uImg, uv, lod);
}`;

const STROKE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uStrokes;
uniform float uN;
out vec4 outColor;
void main() { outColor = textureLod(uStrokes, gl_FragCoord.xy / uN, 0.0); }`;

const INT_UNIFORMS = new Set(['uMode', 'uP', 'uShaped', 'uVflip', 'uSS', 'uFree', 'uFreeN0', 'uFreeN1']);
const VEC2_ARRAYS = new Set(['uTriA', 'uTriB']);
const FLOAT_ARRAYS = new Set(['uTriL', 'uTriOff', 'uTriPoly', 'uTriDmax']);

export function webgl2Available() {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

export class HyperRenderer {
  /**
   * @param canvas target canvas
   * @param opts {N: tile texture size, preserve: keep drawing buffer (for export), onRestore}
   *
   * Art lives in slots: slot 0 is the one tile of the one-tile modes (and tile 1 in two-tile mode),
   * slot 1 is tile 2. Each slot has a background colour, an image and a stroke canvas.
   */
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.N = opts.N || 1024;
    this.preserve = !!opts.preserve;
    this.onRestore = opts.onRestore || (() => {});
    this.state = { tiling: null, mode: 'rotate', edges: false, maskCanvas: null };
    this.slotState = [0, 1].map(() => ({
      bg: '#ffffff', strokesCanvas: null, image: null, imageSize: [1, 1], placement: { cx: 0, cy: 0, angle: 0, width: 1.2 },
    }));
    this.lost = false;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this._init();
      this.onRestore();
    });
    this._init();
  }

  _init() {
    const gl = this.canvas.getContext('webgl2', {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
      preserveDrawingBuffer: this.preserve,
    });
    if (!gl) throw new Error('WebGL2 not available');
    this.gl = gl;
    this.programs = {
      disk: this._program(DISK_FRAG),
      image: this._program(IMAGE_FRAG),
      stroke: this._program(STROKE_FRAG),
    };
    this.vao = gl.createVertexArray();
    this.slots = [0, 1].map(() => this._slot());
    this.maskTex = this._simpleTex(true);
    this.dirtyMask = true;
    this.sdfTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.sdfTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array(1));
    this.dirtySdf = false;
    this.freeSdfTex = this._dataTex();
    this.freeCandTex = this._dataTex();
    this.dirtyFree = true;
  }

  // One slot: the composed tile texture (N x N, mipmapped) with its framebuffer, and the textures it is built from.
  _slot() {
    const gl = this.gl;
    const N = this.N;
    const levels = Math.floor(Math.log2(N)) + 1;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, N, N);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, strokeTex: this._simpleTex(false), imgTex: this._simpleTex(true), dirtyTile: true, dirtyStrokes: true, dirtyImage: true };
  }

  /** Change the size of the composed tile textures (the caller then hands over stroke canvases of the same size). */
  setTileSize(N) {
    if (N === this.N) return;
    const gl = this.gl;
    for (const sl of this.slots) {
      gl.deleteTexture(sl.tex);
      gl.deleteFramebuffer(sl.fbo);
      gl.deleteTexture(sl.strokeTex);
      gl.deleteTexture(sl.imgTex);
    }
    this.N = N;
    this.slots = [0, 1].map(() => this._slot());
  }

  get twoTiles() { return this.state.mode === 'two'; }

  _dataTex() {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  _simpleTex(mip) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  _program(frag) {
    const gl = this.gl;
    const mk = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, frag));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    p.uniforms = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      p.uniforms[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name);
    }
    return p;
  }

  _set(prog, values) {
    const gl = this.gl;
    for (const [name, v] of Object.entries(values)) {
      const loc = prog.uniforms[name];
      if (loc === undefined) continue;
      if (VEC2_ARRAYS.has(name)) gl.uniform2fv(loc, v);
      else if (FLOAT_ARRAYS.has(name)) gl.uniform1fv(loc, v);
      else if (INT_UNIFORMS.has(name)) gl.uniform1i(loc, v);
      else if (Array.isArray(v)) (v.length === 2 ? gl.uniform2f(loc, v[0], v[1]) : gl.uniform3f(loc, v[0], v[1], v[2]));
      else gl.uniform1f(loc, v);
    }
  }

  setTiling(t, mode, shaped = false) {
    this.state.tiling = t;
    this.state.mode = mode;
    this.state.shaped = mode === 'rotate' ? shaped === true : mode === 'two' && shaped === 'tri' ? 'tri' : false;
    for (const sl of this.slots) sl.dirtyTile = true;
  }

  setBackground(hex, slot = 0) {
    this.slotState[slot].bg = hex;
    this.slots[slot].dirtyTile = true;
  }

  /** Canvas with the vector strokes (transparent background, premultiplied by the browser). */
  setStrokes(canvas, slot = 0) {
    this.slotState[slot].strokesCanvas = canvas;
    this.slots[slot].dirtyStrokes = true;
    this.slots[slot].dirtyTile = true;
  }

  touchStrokes(slot = 0) {
    this.slots[slot].dirtyStrokes = true;
    this.slots[slot].dirtyTile = true;
  }

  setImage(source, slot = 0) {
    const ss = this.slotState[slot];
    ss.image = source;
    ss.imageSize = source ? [source.width, source.height] : [1, 1];
    this.slots[slot].dirtyImage = true;
    this.slots[slot].dirtyTile = true;
  }

  setPlacement(pl, slot = 0) {
    this.slotState[slot].placement = { ...pl };
    this.slots[slot].dirtyTile = true;
  }

  /** Two-tile mode: canvas that is white where the even frame belongs to tile 1 (see twotile.js). */
  setMask(canvas) {
    this.state.maskCanvas = canvas;
    this.dirtyMask = true;
  }

  /** Triangle form: uniform values from triUniforms() (offset tables and pair maps). */
  setTri(u) {
    this.state.tri = u;
    this.dirtySdf = !!u.triSdf;
  }

  /** Free sides: data from freeShaderData() in freetile.js, or null for none. */
  setFree(data) {
    this.state.free = data || null;
    this.dirtyFree = !!data;
  }

  setEdges(on) {
    this.state.edges = !!on;
  }

  /** Build the tile texture(s) (cheap enough to do on every change). */
  compose() {
    if (this.lost || !this.state.tiling) return;
    this._composeSlot(0);
    if (this.twoTiles) this._composeSlot(1);
    const gl = this.gl;
    if (this.dirtySdf && this.state.tri && this.state.tri.triSdf) {
      gl.bindTexture(gl.TEXTURE_2D, this.sdfTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 512, 768, 0, gl.RED, gl.FLOAT, this.state.tri.triSdf);
      this.dirtySdf = false;
    }
    if (this.dirtyFree && this.state.free) {
      const fr = this.state.free;
      const N = 1024;
      gl.bindTexture(gl.TEXTURE_2D, this.freeSdfTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, N, 2 * N, 0, gl.RED, gl.FLOAT, fr.sdf);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, this.freeCandTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 2 * 192, 2, 0, gl.RGBA, gl.FLOAT, fr.cand);
      this.dirtyFree = false;
    }
    if (this.dirtyMask && this.state.maskCanvas) {
      gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.state.maskCanvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      this.dirtyMask = false;
    }
  }

  _composeSlot(i) {
    const gl = this.gl;
    const st = this.state;
    const sl = this.slots[i];
    const ss = this.slotState[i];
    if (!sl.dirtyTile) return;
    const N = this.N;
    if (sl.dirtyStrokes && ss.strokesCanvas) {
      gl.bindTexture(gl.TEXTURE_2D, sl.strokeTex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ss.strokesCanvas);
      sl.dirtyStrokes = false;
    }
    if (sl.dirtyImage) {
      if (ss.image) {
        gl.bindTexture(gl.TEXTURE_2D, sl.imgTex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ss.image);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      sl.dirtyImage = false;
    }
    const fu = foldUniforms(st.tiling, st.mode, st.shaped);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sl.fbo);
    gl.viewport(0, 0, N, N);
    const bg = hexToRgb(ss.bg);
    gl.disable(gl.BLEND);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    if (ss.image) {
      const pr = this.programs.image;
      gl.useProgram(pr);
      const pl = ss.placement;
      const [iw, ih] = ss.imageSize;
      this._set(pr, {
        ...fu, uN: N, uS: st.tiling.s, uImgC: [pl.cx, pl.cy], uImgRot: [Math.cos(pl.angle), Math.sin(pl.angle)],
        uImgW: pl.width, uImgAspect: ih / iw, uTexPerW: iw / pl.width,
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sl.imgTex);
      gl.uniform1i(pr.uniforms.uImg, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (ss.strokesCanvas) {
      const pr = this.programs.stroke;
      gl.useProgram(pr);
      this._set(pr, { uN: N });
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sl.strokeTex);
      gl.uniform1i(pr.uniforms.uStrokes, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, sl.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    sl.dirtyTile = false;
  }

  /** Read back the composed tile texture of a slot (top row first) for the editor view. */
  readTile(target, slot = 0) {
    const gl = this.gl;
    this.compose();
    const N = this.N;
    const buf = target || new Uint8ClampedArray(N * N * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.slots[slot].fbo);
    gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return buf;
  }

  /**
   * Draw the disk. view: Iso world -> screen. diskFrac: disk radius as a fraction of half the canvas.
   */
  draw(view, { ss = 2, diskFrac = 1, edges = this.state.edges, figure = false, plain = false } = {}) {
    const gl = this.gl;
    const st = this.state;
    if (this.lost || !st.tiling) return;
    this.compose();
    const cv = this.canvas;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const inv = view.inverse();
    const half = (Math.min(cv.width, cv.height) / 2) * diskFrac;
    const lg = Math.log2(this.N);
    const pr = this.programs.disk;
    gl.useProgram(pr);
    this._set(pr, {
      ...foldUniforms(st.tiling, st.mode, st.shaped),
      uHalf: half, uCenter: [cv.width / 2, cv.height / 2],
      uVa: inv.a, uVb: inv.b, uVflip: inv.flip ? 1 : 0,
      uS: st.tiling.s, uTexelZ: (2 * st.tiling.s) / this.N, uMaxLod: lg,
      uFadeA: lg - 3.8, uFadeB: lg - 0.8, uSS: ss, uEdges: edges ? 1 : 0, uFigure: figure ? 1 : 0, uPlain: plain ? 1 : 0,
      ...(st.shaped === 'tri' && st.tri ? st.tri : {}),
      uFree: st.free ? 1 : 0, uFreeN0: st.free ? st.free.n[0] : 0, uFreeN1: st.free ? st.free.n[1] : 0,
    });
    const two = this.twoTiles;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.slots[0].tex);
    gl.uniform1i(pr.uniforms.uTex, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.slots[two ? 1 : 0].tex);
    gl.uniform1i(pr.uniforms.uTex2, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.uniform1i(pr.uniforms.uMask, 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.sdfTex);
    gl.uniform1i(pr.uniforms.uTriSdf, 3);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.freeSdfTex);
    gl.uniform1i(pr.uniforms.uFreeSdf, 4);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.freeCandTex);
    gl.uniform1i(pr.uniforms.uFreeCand, 5);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  limits() {
    const gl = this.gl;
    const vp = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    return {
      maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      maxRenderbuffer: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
      maxViewport: Math.min(vp[0], vp[1]),
    };
  }

  destroy() {
    const gl = this.gl;
    const ext = gl && gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
  }
}

// Original starter motifs. Strokes are in tile coordinates (texture square [-1,1]^2).
// The tile polygon has its corners at radius ~ t.rv / t.s in these coordinates.

const polar = (r, a) => [r * Math.cos(a), r * Math.sin(a)];

function arc(r0, r1, a0, a1, n = 24, wob = 0, freq = 3) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const r = r0 + (r1 - r0) * u + wob * Math.sin(u * Math.PI * freq);
    pts.push(polar(r, a0 + (a1 - a0) * u));
  }
  return pts;
}

function lcg(seed) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const S = (color, width, pts) => ({ color, width, pts, eraser: false, batch: 'sample' });

const makers = {
  sunflower(t) {
    const Rv = t.rv / t.s;
    const Rm = t.rm / t.s;
    const out = [];
    const A = 2 * t.A;
    for (let k = 0; k < t.p; k++) {
      const a = A * k;
      out.push(S('#f9c74f', 0.075, [polar(0.16, a), polar(0.46 * Rm, a)]));
      out.push(S('#f3722c', 0.025, [polar(0.2, a), polar(0.42 * Rm, a)]));
      out.push(S('#f8961e', 0.022, arc(Rm * 0.72, Rm * 0.72, a + 0.18 * A, a + 0.82 * A, 20, 0.05, 2)));
      out.push(S('#90be6d', 0.06, [polar(Rm * 0.9, a + A / 2)]));
      out.push(S('#43aa8b', 0.05, [polar(Rv * 0.9, a)]));
    }
    out.push(S('#f94144', 0.18, [[0, 0]]));
    out.push(S('#ffe8a3', 0.08, [[0, 0]]));
    return { bg: '#14313b', strokes: out };
  },
  kaleidoscope(t) {
    const Rv = t.rv / t.s;
    const out = [];
    const cols = ['#e63946', '#2a9d8f', '#264653', '#e9c46a', '#f4a261'];
    const A = t.A;
    for (let j = 0; j < 5; j++) {
      const pts = [];
      for (let i = 0; i <= 30; i++) {
        const u = i / 30;
        const r = 0.1 + (Rv * 0.95 - 0.1) * u;
        const a = A * (0.5 + 0.38 * Math.sin(u * 6 + j * 1.3));
        pts.push(polar(r, a));
      }
      out.push(S(cols[j], 0.045 + (j % 2) * 0.02, pts));
    }
    out.push(S('#264653', 0.06, [polar(Rv * 0.55, A * 0.5)]));
    out.push(S('#e63946', 0.035, [polar(Rv * 0.8, A * 0.3)]));
    return { bg: '#f4ecd8', strokes: out };
  },
  // {6,4} in "tile" mode: opposite sides of the tile are glued, so a stroke that leaves through
  // one side midpoint comes back in through the opposite one. The wave runs straight through two
  // opposite side midpoints (perpendicular to both sides), and every ring stays inside the tile.
  ripples(t) {
    const Rm = t.rm / t.s;
    const out = [];
    const cols = ['#ffd166', '#06d6a0', '#118ab2', '#ef476f'];
    for (let i = 0; i < 4; i++) out.push(S(cols[i], 0.03, arc(0.12 * Rm + 0.17 * Rm * i, 0.12 * Rm + 0.17 * Rm * i, 0, 2 * Math.PI, 72)));
    const ax = t.A; // direction of the first side midpoint
    const wave = [];
    const n = 80;
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * 2 - 1; // -1 .. 1 across the tile
      const along = u * Rm * 1.04;
      const taper = (1 - u * u) ** 2;
      const off = 0.07 * Rm * Math.sin(u * 3 * Math.PI) * taper;
      wave.push([along * Math.cos(ax) - off * Math.sin(ax), along * Math.sin(ax) + off * Math.cos(ax)]);
    }
    out.push(S('#f4f1de', 0.035, wave));
    for (let i = 0; i < 7; i++) {
      const a = ax + 0.55 + 0.7 * i;
      out.push(S(cols[i % 4], 0.03 + 0.004 * i, [polar(Rm * (0.5 + 0.06 * (i % 3)), a)]));
    }
    return { bg: '#0b2545', strokes: out };
  },
  stardust(t) {
    const Rv = t.rv / t.s;
    const rnd = lcg(7);
    const out = [];
    const cols = ['#ffd6a5', '#fdffb6', '#caffbf', '#9bf6ff', '#bdb2ff', '#ffc6ff'];
    for (let i = 0; i < 26; i++) {
      const r = Math.sqrt(rnd()) * Rv * 0.7;
      const a = rnd() * 2 * Math.PI;
      out.push(S(cols[i % cols.length], 0.018 + rnd() * 0.05, [polar(r, a)]));
    }
    for (let j = 0; j < 3; j++) {
      out.push(S(cols[(j * 2 + 1) % 6], 0.015, arc(0.15 + 0.17 * j, 0.3 + 0.17 * j, j * 2, j * 2 + 2.2, 24, 0.03, 2)));
    }
    return { bg: '#1b1035', strokes: out };
  },
};

export const PRESETS = [
  { id: 'sunflower', p: 7, q: 3, mode: 'rotate', maker: 'sunflower' },
  { id: 'kaleidoscope', p: 5, q: 4, mode: 'mirror', maker: 'kaleidoscope' },
  { id: 'ripples', p: 6, q: 4, mode: 'tile', maker: 'ripples' },
  { id: 'stardust', p: 3, q: 7, mode: 'rotate', maker: 'stardust' },
];

export function buildPreset(preset, t) {
  return makers[preset.maker](t);
}

// Regression fixture: the {5,4} two-tile fish and bird (Veelhoek form) that used to be a shipped preset.
// It is no longer in the preset list; tests build it from here.
import { tileOutline } from '../../src/geometry/twotile.js';

const S = (color, width, pts) => ({ color, width, pts, eraser: false, batch: 'sample' });

// Two-tile presets: {tiles: [{bg, strokes}, {bg, strokes}], edges}. Strokes are in the tile
// coordinates of the editor of their own tile.
const twoMakers = {
  // Tile 1 is a fish (head to the right, forked tail to the left), tile 2 a bird seen from above
  // (beak to the right, wings up and down, tail to the left). Everything here can also be done by
  // hand: shaped edges, a background colour and pen strokes.
  fishBird(t) {
    const line = (col, w, pts) => S(col, w, pts);
    const fillPoly = (col, pts) => ({ ...S(col, 0, pts), fill: true });
    const arcPts = (cx, cy, r, a0, a1, n = 10) =>
      Array.from({ length: n + 1 }, (_, i) => {
        const a = a0 + ((a1 - a0) * i) / n;
        return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      });
    const edges = [[0.5, 0.4, 0.2], [0.2, -0.5, -0.8], [0.3, -0.9, 0.3], [-0.8, -0.5, 0.2], [0.2, 0.4, 0.5]];
    // an outline a little inside the tile edge: it keeps neighbours apart and is never cut off
    const inset = (tile, d) => {
      const o = tileOutline(t, edges, tile, 24).map((z) => [z[0] / t.s, z[1] / t.s]);
      const n = o.length;
      let area = 0;
      for (let i = 0; i < n; i++) area += o[i][0] * o[(i + 1) % n][1] - o[(i + 1) % n][0] * o[i][1];
      const sgn = area > 0 ? 1 : -1; // counter-clockwise outline: the inside is on the left
      const out = o.map((z, i) => {
        const a = o[(i + n - 1) % n];
        const b = o[(i + 1) % n];
        const tx = b[0] - a[0];
        const ty = b[1] - a[1];
        const l = Math.hypot(tx, ty) || 1;
        return [z[0] - (sgn * ty * d) / l, z[1] + (sgn * tx * d) / l];
      });
      // at a sharp tip the offset can overshoot: pull such points back towards the middle
      const inside = (pt) => {
        let c = false;
        for (let i = 0, j = n - 1; i < n; j = i++) {
          if ((o[i][1] > pt[1]) !== (o[j][1] > pt[1]) && pt[0] < ((o[j][0] - o[i][0]) * (pt[1] - o[i][1])) / (o[j][1] - o[i][1]) + o[i][0]) c = !c;
        }
        return c;
      };
      const fixed = out.map((z, i) => {
        let f = 1;
        let r = z;
        while (f > 0.05 && !inside(r)) { f *= 0.8; r = [o[i][0] + (z[0] - o[i][0]) * f, o[i][1] + (z[1] - o[i][1]) * f]; }
        return r;
      });
      return [...fixed, fixed[0]];
    };
    const fish = [
      line('#a9471a', 0.024, inset(0, 0.045)),
      line('#b4501a', 0.022, arcPts(0.42, 0, 0.28, 1.95, 4.33, 12)), // gill
      line('#c9622a', 0.018, [[0.14, 0.55], [0.1, 0.3]]), // fin lines
      line('#c9622a', 0.018, [[0.14, -0.55], [0.1, -0.3]]),
      line('#c9622a', 0.018, [[-0.52, 0.28], [-0.3, 0.2]]), // tail lines
      line('#c9622a', 0.018, [[-0.52, -0.28], [-0.3, -0.2]]),
      line('#f6c453', 0.016, arcPts(0.02, 0.13, 0.08, 0, Math.PI, 6)), // scales
      line('#f6c453', 0.016, arcPts(0.02, -0.13, 0.08, 0, Math.PI, 6)),
      line('#f6c453', 0.016, arcPts(0.18, 0, 0.08, 0, Math.PI, 6)),
      line('#a9471a', 0.024, [[0.66, -0.03], [0.56, -0.06]]), // mouth
      S('#fff4e0', 0.085, [[0.52, 0.14]]), // eye
      S('#1b1b1b', 0.04, [[0.53, 0.14]]),
    ];
    const bird = [
      line('#1d4468', 0.03, inset(1, 0.045)),
      fillPoly('#7db4de', [[0.22, 0.1], [0.12, 0.4], [-0.08, 0.62], [-0.4, 0.5], [-0.3, 0.2], [-0.05, 0.1]]), // wings
      fillPoly('#7db4de', [[0.22, -0.1], [0.12, -0.4], [-0.08, -0.62], [-0.4, -0.5], [-0.3, -0.2], [-0.05, -0.1]]),
      line('#2a5f93', 0.02, [[0.0, 0.14], [-0.1, 0.5]]), // wing feathers
      line('#2a5f93', 0.02, [[-0.1, 0.14], [-0.22, 0.45]]),
      line('#2a5f93', 0.02, [[-0.2, 0.14], [-0.33, 0.36]]),
      line('#2a5f93', 0.02, [[0.0, -0.14], [-0.1, -0.5]]),
      line('#2a5f93', 0.02, [[-0.1, -0.14], [-0.22, -0.45]]),
      line('#2a5f93', 0.02, [[-0.2, -0.14], [-0.33, -0.36]]),
      line('#7db4de', 0.07, [[-0.3, 0.0], [-0.66, 0.07]]), // tail feathers
      line('#7db4de', 0.07, [[-0.3, 0.0], [-0.86, 0.0]]),
      line('#7db4de', 0.07, [[-0.3, 0.0], [-0.66, -0.07]]),
      line('#2a5f93', 0.015, [[-0.45, 0.0], [-0.8, 0.0]]),
      S('#2f6fa8', 0.3, [[0.34, 0.0]]), // head
      fillPoly('#f2a516', [[0.46, 0.07], [0.64, 0.0], [0.46, -0.07]]), // beak
      line('#8a5a00', 0.012, [[0.46, 0.07], [0.64, 0.0], [0.46, -0.07]]),
      S('#ffffff', 0.065, [[0.34, 0.1]]), // eyes
      S('#ffffff', 0.065, [[0.34, -0.1]]),
      S('#111111', 0.032, [[0.355, 0.1]]),
      S('#111111', 0.032, [[0.355, -0.1]]),
    ];
    return {
      tiles: [{ bg: '#e8793a', strokes: fish }, { bg: '#e9f4fb', strokes: bird }],
      edges,
    };
  },
};

export const FISHBIRD54 = { id: 'fishbird', p: 5, q: 4, two: true, maker: 'fishBird' };
export const buildFishbird54 = (t) => twoMakers.fishBird(t);

// Strongly overhanging free sides for tests and demos: a mushroom (neck, wider cap) on one side
// of a form, the largest one that keeps the tiling valid. No DOM access.

import { corners, freeGeom, validateFree, straightFree, oneSide, rotatePts, FREE_S, sideCount, makeFreeTiling } from './freetile.js';

// (along, out) in units of the side length: neck at 0.35, cap out to 0.85 and wider than the neck
const CAP = [[0.4, 0.3], [0.28, 0.55], [0.38, 0.85], [0.62, 0.85], [0.72, 0.55], [0.6, 0.3]];
// one tile: first half only (the second half follows by the half turn); ends at the midpoint
const HALF = [[0.12, 0.25], [0.02, 0.5], [0.14, 0.7], [0.34, 0.55], [0.3, 0.28]];

function place(P0, P1, shape, scale, sign) {
  const dx = P1[0] - P0[0];
  const dy = P1[1] - P0[1];
  const L = Math.hypot(dx, dy);
  return shape.map(([a, o]) => [P0[0] + dx * a + (sign * dy / L) * o * scale * L, P0[1] + dy * a - (sign * dx / L) * o * scale * L]);
}

/**
 * {rows, side, scale, sign, geom}: free rows of a form with a mushroom on side `side`, found by trying
 * decreasing sizes and both directions until validateFree accepts. null when none fits.
 * t must be a tiling with s = FREE_S (makeFreeTiling from freetile.js).
 */
export function freeExample(t, form, side = 0, opts = {}) {
  const cs = corners(t, form);
  const n = sideCount(t, form);
  for (const scale of opts.scales || [1.2, 1, 0.8, 0.65, 0.5, 0.4, 0.3, 0.2]) {
    for (const sign of [1, -1]) {
      const rows = straightFree(n);
      if (form === 'one') {
        rows[0] = oneSide(t, place(cs[0][0], cs[0][1], HALF, scale, sign));
        for (let k = 1; k < t.p; k++) rows[k] = { free: rotatePts(t, k, rows[0].free) };
      } else {
        rows[side] = { free: place(cs[side][0], cs[side][1], CAP, scale, sign) };
      }
      const geom = freeGeom(t, form, rows);
      if (validateFree(geom, { s: t.s }).ok) return { rows, side, scale, sign, geom };
    }
  }
  return null;
}

export { FREE_S, makeFreeTiling };

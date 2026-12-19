# 0007. Let tile sides run anywhere, validated by ownership

- Status: accepted
- Date: 2026-12-19

## Context

ADR 0003 to 0006 clamp every side to the kite around it (`limitOut`/`limitIn` in `twotile.js`, `triLimit` in `tripair.js`). That rules out limbs, horns, wings, necks and figures that interlock with their neighbours.

## Options considered

- Widen the clamp: still a fixed area, still no interlocking.
- Check each stroke only against its own side: misses crossings with the images of other sides under the group.
- Free sides validated against all images of all sides, drawn in a larger frame, shader reading a distance texture: no area limit, one exact rule.

## Decision

Sides are `{free: [[x,y], ...]}` rows: points in absolute disk coordinates of tile 1's frame between the implied corners, joined by hyperbolic geodesics (`{free: []}` is straight). One tile in rotate mode stores row 0 as half + midpoint + half-turn mirror of the half (odd length); the other rows are rotations of it. A set of sides is valid when no curve crosses itself or any image of any side (corner touching allowed), every point has one owner, the tiles cover the plane, and all points stay within 0.97 of the texture domain. `validateFree` in `src/geometry/freetile.js` does this; a refused stroke keeps the old side (`sketchCross`, `sketchOut`). While free sides are in use the app switches to a free frame `makeFreeTiling` with s = 0.95 (`FREE_S`), and art (strokes, images) is rescaled by the ratio of the two frames when the frame toggles. The shader (`shadeFree` in `render.js`) reads a half-float SDF texture plus a texture of candidate side pieces (cap 192). Numeric rows and `[u,v]` polylines still render through the legacy path, which is exact for them; on the first free edit they are converted once with `toFreeRows`. This lifts the kite limit of 0003 to 0006; their ownership and antisymmetry rules stay.

## Consequences

- Positive: any outline that tiles; presets can interlock; old data untouched and pixel-identical.
- Negative: a second frame and a second render path; validation costs up to about 800 ms on complicated sides; the candidate cap of 192 refuses extremely tangled sets; free rows are kept per {p,q} and form, so changing q does not carry them over; coarse handles stay hidden.

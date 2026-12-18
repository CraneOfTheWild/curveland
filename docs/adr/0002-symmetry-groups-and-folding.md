# 0002. Repeat the tile by folding into a fundamental domain

- Status: accepted
- Date: 2026-12-18

## Context

The visitor draws one tile of a {p,q} tiling (hyperbolic: (p-2)(q-2) > 4) and wants to see it repeated everywhere, with a choice of how the copies relate. The disk must be rendered per pixel and the view must move through the space without limit.

## Options considered

- Pre-render many tiles and place them as geometry: breaks down near the rim and needs unbounded tile counts.
- Store the tiling as an explicit list of group elements and test them per pixel: too slow for deep levels.
- Fold each pixel into a fundamental domain with a bounded loop of reflections, then sample the tile texture.

## Decision

Three symmetry modes: Rotate (rotation group pq2, domain two mirrored triangles), Mirror (reflection group *pq2, triangle with angles pi/p, pi/q, pi/2) and Whole tile mirrored (reflections in the p-gon sides, valid only for even q because otherwise copies do not close up around a vertex). Each pixel is mapped by the inverse view isometry and folded by at most 64 reflections in the shader. JS implements the same fold (`src/geometry/tiling.js`) and a rendered test compares both. The view is an SU(1,1) isometry in double precision, renormalised, and regularly reduced by a group element so it stays small. The triangle meter keeps its points in their original coordinates and records the reductions as a chain of group elements (`src/geometry/frame.js`): a reduction that undoes the previous one cancels it, so walking back restores the chain. Angles and areas are always computed from the original points. Strokes stay vectors and are painted under the group elements that can reach the kept disc around the tile (a bounding-disc test per stroke skips the rest) into the tile texture; the editor keeps strokes inside that disc.

## Consequences

- Positive: cost per pixel is bounded; the same maths serves display, export and tests; walking is seamless and unlimited; undo works because strokes are vectors.
- Negative / what we accept: a triangle far away from the viewpoint may be off-screen or sit on the rim in double precision (its readout stays exact, and it returns when you walk back or press Back to start); the picture itself slowly loses accuracy after a very long walk (errors grow like e^distance, noticeable beyond roughly 20 to 30 units); float32 in the shader causes rare single-pixel differences on fold boundaries (0.1% in the agreement test); whole-tile mode is unavailable for odd q.

# 0003. Two alternating tiles with shapeable shared edges

- Status: accepted
- Date: 2026-12-19

## Context

Drawing one tile that fills the space is not intuitive for pictures such as a fish and a bird that interlock. Visitors expect to draw two tiles, one fish and one bird, that take turns like the squares of a chessboard. Whatever is drawn must appear once, in its own tile, and the shared edges may be curved Escher-style: what tile 1 gains at an edge, tile 2 loses.

## Options considered

- Keep one drawing surface and let the visitor draw both animals in it: the two animals then spill over each other and the result depends on the symmetry mode.
- Draw two tiles as two independent textures with straight edges only: simple, but no interlocking shapes.
- Two textures plus one editable curve per side of the p-gon, a mask that says which tile owns a point, and a new fold in the shader and in JS.

## Decision

A fourth mode, `two`, valid only for even q. Its group is the orientation preserving half of the reflection group of the p-gon sides (the whole-tile mode of 0002). Folding a point into the p-gon also gives the parity of the reflections used: even is tile 1, odd is tile 2. The edge between the tiles in side k is one curve, stored for tile 1 as an offset d(u) along the side (Fermi coordinates) through a few handles and clamped to the kite made of the triangle (centre, V_k, V_k+1) and its mirror image, so it never crosses itself. Tile 2 sees the same curve in its own frame, which carries one extra fixed reflection (y to -y) so that neither tile looks mirrored. Each tile has its own art texture; a mask texture marks where the even frame is tile 1, and the shader mixes the two samples (`shadeTwo`). JS (`src/geometry/twotile.js`), the shader, the PNG export and the edge lines use the same ownership rule. The view is reduced only by orientation preserving elements, so tiles never swap while walking. One-tile art and two-tile art are kept as separate sets, so switching loses nothing; shaped edges are kept per number of sides p, so changing p and back keeps them. Undo covers strokes, clearing, picture upload and removal, Fill, layout switches, p and q, the symmetry mode, edge shaping and presets; it does not cover background colours or moving, resizing and rotating a picture. The modes rotate, mirror and whole tile are unchanged.

## Consequences

- Positive: drawing matches what the visitor expects; the fish and bird preset is made only of things a visitor can do (shaped edges, backgrounds, strokes); each point is drawn exactly once, so no spill between tiles.
- Negative / what we accept: two mode needs an even q (odd q is moved to the nearest even value, the lower one on a tie, with a message and restored when going back); the pattern symmetry choices do not apply; edges have only a few handles, and a curve is a single-valued bulge over its side, so very winding edges are not possible; tile 2 shows the neighbour's frame, which is an extra rule to explain; near a shared edge the mask is sampled at texture resolution (about one pixel of blur) and the shader reads two textures per pixel.

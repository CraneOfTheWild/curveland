# Curveland

A bilingual (English "Curveland", Dutch "Kromland") static website about hyperbolic space. Draw or upload one tile, or two tiles that take turns like a chessboard, and see them repeated live over the whole Poincaré disk, in the spirit of the circle-limit pictures. Walk around, measure triangles and discover that all tiles are the same size.

Everything runs in the browser; uploaded pictures are never sent anywhere.

## Run

Modules do not load over `file://`, so serve the folder:

    python3 -m http.server 8000

and open http://localhost:8000/. Use `?lang=nl` or `?lang=en` to force a language; `?preset=sunflower` (also `kaleidoscope`, `ripples`, `stardust`, `fishbird`, `angeldevil`, `goddessbeast`, `triangle`) or `?p=7&q=3&mode=mirror` or `?mode=two` (two tiles) to deep link (a named preset wins over `mode`; p and q still apply, and an odd q in two-tile mode is moved to an even one with a message). A browser with WebGL2 is required. All URLs are relative, so it works from a subpath.

To copy the app into the portfolio site (Hugo), run `tools/install-to-site.sh <site-root>`; it replaces only `static/project/curveland/app/` there.

## Test

    npm test            # node --test test/*.test.js, needs Node 22, no dependencies

119 tests. They cover isometries, p-gon angles, folding invariance and the fundamental domain for the three one-tile modes, view reduction, triangle angle sums, long random walks, the triangle frame (walk out and back, going home), painter coverage (culled equals unculled) and the two-tile mode (even q only, who owns a point checked against an independent enumeration of the group, edge curves seen from both tiles, the curve staying in its kite and not crossing itself, view reduction never swapping tiles, the texture-domain cap on the handle range for every valid p and even q, the {5,4} fish and bird fixture and its strokes staying inside their tiles) and shaping of one tile (half turns about the side midpoints are in the group, the shared curve is antisymmetric, straight sides give the old fold, every point has one owner and the pattern is invariant under the group), the two-triangle form (pairing maps, ownership, clamping, the `fishbird` preset) and the Go to moves (every target lands at the origin, is the right kind of point, 200 presses in a row without drift).

Rendered check that the shader and the JS fold agree (including which tile owns each pixel in two-tile mode) (needs Playwright and Chromium, serve the folder first):

    PLAYWRIGHT_FROM=/path/to/a/package.json-with-playwright \
    CHROMIUM_PATH=/path/to/chromium \
    node tests-browser/run-agree.mjs http://127.0.0.1:8000
    node tests-browser/run-layout.mjs http://127.0.0.1:8000   # disk, panel and pressed button stay put when switching modes
    node tests-browser/run-preset.mjs http://127.0.0.1:8000 [angeldevil|goddessbeast|pairs]   # the picture examples: deep link, upright, undo, switching, texture, PNG (default all; split to keep runs short)
    node tests-browser/run-editor.mjs http://127.0.0.1:8000   # free-mode editor window: fit, refit, tap/remove/straighten, touch, PNG

## Layout

- `index.html`, `css/style.css`, `favicon.svg`: page and styling
- `src/app.js`: state, UI, walking, triangle, export, one/two tile switch, edge handles
- `src/render.js`: WebGL2 renderer (disk shader, one texture per tile, mask texture, mipmaps)
- `src/geometry/hyperbolic.js`: isometries, distances, triangles (pure maths)
- `src/geometry/tiling.js`: {p,q} tilings, symmetry modes, folding, view reduction (pure maths)
- `src/geometry/twotile.js`: two alternating tiles: ownership of a point, shared edge curves, handle maths, mask painting (pure maths)
- `src/geometry/hyperbolic.glsl.js`: GLSL mirror of the folding code
- `src/painter.js`: paints vector strokes under group elements into the tile
- `src/spaces.js`, `src/geometry/regular.js`: the "three kinds of space" section (`#spaces`): a table of {p,q} for p, q = 3..7 and a viewer card (turnable sphere, flat tiling, or the hyperbolic tiling in the Poincaré disk with the tiles round one point numbered, plus a button that shows it in the app); the maths (kinds, facts, sphere, flat and hyperbolic tilings) is pure and tested in `test/regular.test.js`
- `src/editor.js`, `src/samples.js`, `src/i18n.js`: editor overlay, presets, NL/EN texts
- `test/`, `tests-browser/`: unit tests and the rendered agreement test
- `docs/adr/`: architecture decisions

## Two tiles

The Draw tab starts with "One tile" or "Two tiles". In two-tile mode tile 1 and tile 2 take turns like the squares of a chessboard, each with its own drawing surface; what you draw appears once, in its own tile. Pen, eraser, colour and width are shared; background colour and an uploaded picture belong to one tile. The step "1 Shape" (next to "2 Draw", above the drawing surface) gives every shared edge a few handles (drag them, or use the arrow keys when a handle has focus): pulling an edge out on tile 1 gives tile 2 the same bite. Two-tile mode needs an even q; choosing it with an odd q moves q to the nearest even value (the lower one on a tie) with a message, and the pattern symmetry choices do not apply. One-tile and two-tile drawings are kept separately, so switching loses nothing, and undo covers the switch, p and q, the pattern symmetry, clearing, strokes, uploading or removing a picture, Fill, edge shaping and presets. It does not cover background colours or moving, resizing and rotating a picture. Shaped edges are remembered per number of sides p, so changing p and back keeps them. The {5,4} fish in tile 1 and bird in tile 2 (made only of shaped edges, background colours and strokes) is kept as the test fixture `test/fixtures/fishbird54.js`, and no longer a preset. See `docs/adr/0003-two-alternating-tiles.md`.

## Shaping one tile

The two steps "1 Shape" and "2 Draw" sit above the drawing surface. With one tile in rotate mode every side can be bent: all p sides carry the same curve, antisymmetric about the side midpoint (the group contains the half turn about every side midpoint), with four movable handles per side that move together. (Sides are free, see ADR 0007; the following describes the older clamped model.) A point of the kite around a corner that lies beyond the curve is read through the half turn about that side's midpoint; JS, shader, export, edge lines and guides share this rule. While a side is curved, strokes are painted under the p rotations only (with straight sides the whole group, as before, so nothing changes for existing patterns). In mirror and tile mode the sides lie on mirrors and stay straight; the Shape step says so and offers rotating or two tiles. In the Shape step the disk draws the bent outline of the tile (solid, light with a dark casing) so a changed side is always visible. See `docs/adr/0004-shaping-one-tile-and-shape-step.md`.

## Drawing and fine-tuning edges

In the Shape step you draw an edge freehand: start on or near an edge of the tile, draw, and end on or near the same edge (mouse, pen or touch). The piece between the ends is replaced, corner to corner replaces the whole side; the matching side of the other tile and the disk follow live. Strokes are lightly smoothed and simplified but sharp points (claws, feather tips) stay. A stroke that crosses itself is refused and the old edge stays. Tick "Fine-tune" to see points: drag a point, tap the line to add one, remove the selected point (button or Delete); zoom with the buttons, wheel or two-finger pinch, pan with two fingers or shift-drag. "Straighten side" and "Straighten everything" reset; undo works per action. In one-tile mode a stroke must stay on one half of the side. A side is stored either as the old row of numbers or as a polyline of `[u, v]` points (u along the side 0 to 1, v offset divided by the room, -1 to 1, max 200 points, positive outward from tile 1); numeric rows are converted on first edit. Code: `src/shapeui.js`, `src/geometry/sketch.js`, `src/geometry/sidecurve.js`; see `docs/adr/0006-freehand-edges-as-polylines.md`.

## Two triangles

With two tiles the form choice "Triangle" / "Polygon" appears. Triangle splits the rotate-mode kite along O-V into tile 1 = O,V,M and tile 2 = O,V,M' (the mirror image); both are triangles with angles pi/p, pi/q and a right angle at M. Every one of their three sides can be bent, each in its own editor pane with five handles per side, and dragging a side of one tile moves the matching side of the other live. The three pairing maps (identity, a rotation about V and a rotation about O) are proven in the tests for every hyperbolic {p,q}, odd q included. The shader reads a 129-sample offset table per side. The `fishbird` preset is the old {6,4} fish and bird again, now as two triangle tiles (a preset carries finer curves than the five handles; the first drag of a side resamples it to five). The form is kept apart from the polygon form, so switching loses nothing. See `docs/adr/0005-two-triangular-tiles.md`.

## Show the figure and Go to

The checkbox under the disk is "Show triangles / squares / pentagons / hexagons ..." (named after p; for the two-triangle form triangles): it draws the underlying regular figure with straight geodesic sides across the whole disk (light line, dark casing, thinner towards the rim), also when sides are shaped, and the saved picture follows it. It is off by default and not tied to a step. The "Go to" buttons (Tile centre, Crossing, Middle of a side) slide the view to the nearest such point along the geodesic; pressing again goes to a neighbouring point (in two-tile mode this reaches both tiles). The target is always computed afresh from the tiling (`src/geometry/goto.js`), so nothing drifts, and a corner or side symmetric about the vertical axis is chosen as orientation. "Back to start" stays the full reset.

## Layout

The panel has one width (`clamp(340px, 44vw, 640px)`) in every mode, so the disk and the controls do not jump when switching between one and two tiles, shape and draw, or triangle and polygon. `tests-browser/run-layout.mjs` measures this.

## Maths notes

Points are complex numbers in the unit disk; an isometry is z -> (a w + b) / (conj(b) w + conj(a)) with |a|^2 - |b|^2 = 1, optionally preceded by conjugation. The tile is a regular p-gon with q meeting at each vertex; the centre-to-vertex distance d satisfies cosh d = cot(pi/p) cot(pi/q). Tiles look smaller towards the rim only because the map is conformal and distorts size; the metric is 2|dz| / (1 - |z|^2), so the rim is infinitely far away. The area of a triangle equals pi minus its angle sum (curvature -1), which is why the angle sum is always below 180 degrees.

## Known limits

- The triangle's points are kept in their original coordinates; the readout (angles, shortfall, tiles) is exact however far you walk. A triangle far from the viewpoint may be off-screen or sit on the rim, and comes back when you walk back (the reductions are a chain of group elements and an undone step cancels) or press Back to start. After a very long walk (more than about 20 to 30 units) the picture itself loses accuracy in double precision, because errors grow like e^distance.
- The editor keeps strokes inside a disc around the tile (the p-gon plus a margin); the copies in the disk are painted only for that area. Outside that disc the editor does not accept ink.
- In rotate mode at large p and q the brush width of copies deviates slightly from the exact hyperbolic width (up to about 14 of 1024 texels at the maximum brush width).
- The arrow keys and Home only walk while the disk has keyboard focus (click the disk first).
- Whole-tile mirroring and two-tile mode need an even q.
- With one tile and a curved side, ink no longer bleeds over the tile border into the neighbour; strokes are cut at the curve. The handle range is smaller than with two tiles.
- Sides are no longer limited to a kite (`docs/adr/0007-free-sides-beyond-the-kite.md`): a side may go anywhere as long as it crosses neither itself nor any copy of any side, and stays inside the drawing area (about 0.95 of the texture domain). Very tangled sides can be refused (validation cap) and take up to a second to check; free sides are kept per p, q and form. Where the two tiles meet the shader blends at texture resolution, so edges are about one pixel soft. Existing strokes of the other drawing mode are kept but not shown while you are in two-tile mode.
- The `angeldevil` and `goddessbeast` examples (pictures in `src/art/`: SVG for the angel and devil, 2048 px WebP for the coloured goddess and beast, whose vector form was 4 MB; free sides; the opening view is turned 54 degrees so the figure in the middle stands upright; the pictures are fetched only when the example is chosen) loads its two pictures first and shows nothing until both are there. While free sides are in use the tile textures are 2048 px instead of 1024 (`docs/adr/0008-picture-presets-and-larger-free-texture.md`, `docs/adr/0009-raster-pictures-for-heavy-examples.md`).
- PNG export sizes above the GPU's texture limit are not offered; 8192 px is heavy on weak GPUs.

A stroke with `fill: true` is a closed outline that is filled instead of stroked (the `triangle` preset uses it).

## Licence

MIT, see [LICENSE](LICENSE).

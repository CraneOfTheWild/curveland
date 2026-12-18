# Curveland

A bilingual (English "Curveland", Dutch "Kromland") static website about hyperbolic space. Draw or upload one tile and see it repeated live over the whole Poincaré disk, in the spirit of the circle-limit pictures. Walk around, measure triangles and discover that all tiles are the same size.

Everything runs in the browser; uploaded pictures are never sent anywhere.

## Run

Modules do not load over `file://`, so serve the folder:

    python3 -m http.server 8000

and open http://localhost:8000/. Use `?lang=nl` or `?lang=en` to force a language; `?preset=sunflower` (also `kaleidoscope`, `ripples`, `stardust`, `fishbird`, `triangle`) or `?p=7&q=3&mode=mirror` to deep link. A browser with WebGL2 is required. All URLs are relative, so it works from a subpath.

To copy the app into the portfolio site (Hugo), run `tools/install-to-site.sh <site-root>`; it replaces only `static/project/curveland/app/` there.

## Test

    npm test            # node --test test/*.test.js, needs Node 22, no dependencies

Covers isometries, p-gon angles, folding invariance and the fundamental domain for all three modes, view reduction, triangle angle sums, long random walks, the triangle frame (walk out and back, going home) and painter coverage (culled equals unculled).

Rendered check that the shader and the JS fold agree (needs Playwright and Chromium, serve the folder first):

    PLAYWRIGHT_FROM=/path/to/a/package.json-with-playwright \
    CHROMIUM_PATH=/path/to/chromium \
    node tests-browser/run-agree.mjs http://127.0.0.1:8000

## Layout

- `index.html`, `css/style.css`, `favicon.svg`: page and styling
- `src/app.js`: state, UI, walking, triangle, export
- `src/render.js`: WebGL2 renderer (disk shader, tile texture, mipmaps)
- `src/geometry/hyperbolic.js`: isometries, distances, triangles (pure maths)
- `src/geometry/tiling.js`: {p,q} tilings, symmetry modes, folding, view reduction (pure maths)
- `src/geometry/hyperbolic.glsl.js`: GLSL mirror of the folding code
- `src/painter.js`: paints vector strokes under group elements into the tile
- `src/spaces.js`, `src/geometry/regular.js`: the "three kinds of space" section (`#spaces`): a table of {p,q} for p, q = 3..7 and a viewer card (turnable sphere, flat tiling, or a button that shows a hyperbolic {p,q} in the disk); the maths (kinds, facts, sphere and flat tilings) is pure and tested in `test/regular.test.js`
- `src/editor.js`, `src/samples.js`, `src/i18n.js`: editor overlay, presets, NL/EN texts
- `test/`, `tests-browser/`: unit tests and the rendered agreement test
- `docs/adr/`: architecture decisions

## Maths notes

Points are complex numbers in the unit disk; an isometry is z -> (a w + b) / (conj(b) w + conj(a)) with |a|^2 - |b|^2 = 1, optionally preceded by conjugation. The tile is a regular p-gon with q meeting at each vertex; the centre-to-vertex distance d satisfies cosh d = cot(pi/p) cot(pi/q). Tiles look smaller towards the rim only because the map is conformal and distorts size; the metric is 2|dz| / (1 - |z|^2), so the rim is infinitely far away. The area of a triangle equals pi minus its angle sum (curvature -1), which is why the angle sum is always below 180 degrees.

## Known limits

- The triangle's points are kept in their original coordinates; the readout (angles, shortfall, tiles) is exact however far you walk. A triangle far from the viewpoint may be off-screen or sit on the rim, and comes back when you walk back (the reductions are a chain of group elements and an undone step cancels) or press Back to start. After a very long walk (more than about 20 to 30 units) the picture itself loses accuracy in double precision, because errors grow like e^distance.
- The editor keeps strokes inside a disc around the tile (the p-gon plus a margin); the copies in the disk are painted only for that area. Outside that disc the editor does not accept ink.
- In rotate mode at large p and q the brush width of copies deviates slightly from the exact hyperbolic width (up to about 14 of 1024 texels at the maximum brush width).
- The arrow keys and Home only walk while the disk has keyboard focus (click the disk first).
- Whole-tile mirroring needs an even q.
- PNG export sizes above the GPU's texture limit are not offered; 8192 px is heavy on weak GPUs.

A stroke with `fill: true` is a closed outline that is filled instead of stroked; the `fishbird` preset uses it for two interlocking animals that tile the plane (its strokes are in tile coordinates for the preset's {6,4} rotate group, so changing p, q or mode breaks the tiling).

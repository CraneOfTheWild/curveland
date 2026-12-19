# 0009. Raster pictures (WebP) for examples whose vector form is heavy

- Status: accepted
- Date: 2026-12-19

## Context

ADR 0008 lets an example carry pictures in `src/art/`, kept as vector SVG and rasterised at load. The coloured moon goddess and shadow beast are engraved-style drawings with thousands of fine strokes and blur filters: 1.4 MB and 2.6 MB of SVG. Rounding the coordinates saves little (they are already integers), and every visit would also pay for parsing and filtering them.

## Options considered

- Keep the SVGs: 4 MB per visit, slow to rasterise.
- Simplify the paths: a custom tool, and visible risk for hatching and fur.
- Lossless WebP at 2048 px: about 890 KB for the pair, exact.
- WebP at quality 95, 2048 px (the tile texture size of ADR 0008): about 410 KB for the pair; mean error below one level of 255, hair and fur hatching indistinguishable at 2x zoom.

## Decision

Examples may use raster pictures as well. The goddess and beast ship as `goddess.webp` and `beast.webp`, 2048 px, quality 95, made once from the SVG rasterised at 2048. They are fetched only when the example is chosen. The angel and devil stay SVG (230 KB). No new dependency or build step: the browser decodes WebP, and loading goes through the same path as SVG.

## Consequences

- Positive: about a tenth of the download, fast to load.
- Negative: the picture is fixed at 2048 px; the PNG export above that size would show it enlarged (the SVG scales without loss). The vector sources are not in the repo.

# 0008. Examples made of pictures, and a larger tile texture while free sides are in use

- Status: accepted
- Date: 2026-12-19

## Context

The angel and devil example is a pair of finished pictures (vector drawings) with their own free sides, not a set of strokes. Free sides use the wider texture domain (ADR 0007), in which the tile fills only about half the width of a 1024 px texture, so such a picture came out soft in the disk. The old examples are code (`samples.js` makers) and load synchronously.

## Options considered

- Keep the 1024 texture: no change, soft lines.
- A texture window fitted to the tile outline: sharper, but art is stored relative to the domain, so the shader, the painter, the stroke store and the editor frame would all change.
- A larger texture (2048) while free sides are in use: one number, the paths already take `N`.
- Rasterise at 1024 per picture from PNG: cannot be sharper than the texture.

## Decision

- An example may carry `rows` (free sides), `files` (pictures in `src/art/`, SVG) and `home` (degrees the opening view is turned). `loadPreset` loads the pictures first, rasterises them at the texture size and shows nothing until both are there; the state change is one undo step. Other examples are untouched and still synchronous.
- The tile texture, stroke canvases, mask canvas and editor canvases are 2048 px while free sides are in use (`freeActive()`, capped by `MAX_TEXTURE_SIZE`) and 1024 px otherwise. `HyperRenderer.setTileSize` swaps the textures; the app repaints the strokes. Changes happen on `applyTiling`, on leaving the shape step and after an accepted edit, never during a stroke or drag.
- `state.home` (radians) is the turn of the view the Home button and a new tiling start from. A preset sets it, a change of p, q, layout or form clears it, and undo restores it with the snapshot.

## Consequences

- Positive: sharper lines for every free-sided tile, not only this example; no change to geometry or shader; export already used 2048 or more.
- Negative: four times the texture memory (about 45 MB for two mipmapped tiles) and a 16 MB read-back per changed tile frame while drawing in the editor; weak GPUs may feel it. A window fitted to the outline would be about as sharp for a quarter of the memory but touches every stored coordinate; revisit if memory turns out to matter.

# 0006. Draw tile edges freehand and store them as polylines

- Status: accepted
- Date: 2026-12-19

## Context

ADR 0003 and 0004 let a visitor shape sides by dragging a few handles on a single-valued offset curve d(u). That cannot make claws, feather tips or overhangs, and dragging 5 dots is imprecise on a phone. The fine 21-value fishbird side did not fit the handles at all.

## Options considered

- More handles: still single-valued, still fiddly on touch.
- Bezier editing: more maths in UI, JS and shader, hard to match the other tile and the disk.
- Freehand stroke stored as a polyline in side coordinates, with a fine-tune state: matches how people draw, one format for JS and shader.

## Decision

A side is either the old numeric row or a polyline of `[u, v]` points (max 200) from corner to corner; v is the offset divided by the limit (-1 to 1, up to 1.35 in the triangle form), overhangs are allowed, self-crossing is not. The shader reads polyline sides from a signed-distance texture (triangle form) or the existing mask texture (polygon and one-tile forms). The UI (`src/shapeui.js`, `src/geometry/sketch.js`) replaces the handle editing: the visitor draws over an edge with mouse, pen or touch; the piece between the stroke ends is replaced, light smoothing keeps sharp points. A fine-tune checkbox shows points that can be dragged, added (tap the line) or removed, with zoom. A crossing line is refused and the old edge stays. Numeric rows are converted lazily on first edit (`triToPoly`, simplified), so existing presets and the 21-value fishbird side survive. Undo works per action. This replaces the handle-based editing UI and the single-valued curve of 0003, 0004 and 0005; their tiling rules (ownership, antisymmetry in one-tile mode) stay.

## Consequences

- Positive: any tile outline within the kite, touch friendly, one stored format; old rows still render and test pixel-identical.
- Negative: the coarse handles (and their arrow-key editing) are hidden in the shape step, the code stays but is dead, so there is no keyboard way to shape a side yet. Mask resolution (1024) limits detail when zoomed in. Fine-tune points are not keyboard reachable.

# 0001. Build a static site with WebGL2 and no build step

- Status: accepted
- Date: 2026-12-18

## Context

Curveland shows one hand-drawn tile repeated over the whole Poincaré disk and must update live while the visitor draws or walks. The audience is laypeople and pupils, so it has to open from any static host (also from a subpath) with nothing to install, and it must keep uploaded pictures in the browser.

## Options considered

- CPU rasterising on a 2D canvas: simple, but far too slow for a full-screen, per-pixel inverse mapping at 60 fps and for 8192 px exports.
- Framework plus bundler (React, Vite, three.js): familiar tooling, but adds dependencies, a build and a heavier maintenance burden for a single-purpose page.
- Plain ES modules plus a hand-written WebGL2 fragment shader: no build, no runtime dependencies, per-pixel work runs on the GPU.

## Decision

A static site of plain ES modules (no framework, bundler, CDN or external fonts) with one WebGL2 fragment shader that folds each pixel into the fundamental domain and samples the tile texture. All URLs are relative. Pure maths lives in DOM-free modules so it can be tested with `node --test`. If WebGL2 is missing the page says so clearly.

## Consequences

- Positive: runs from any static host or `python3 -m http.server`; instant live updates; real-resolution PNG export; nothing leaves the browser.
- Negative / what we accept: no WebGL2 means no picture; the shader and the JS maths must be kept in agreement by hand (a rendered comparison test covers this); modules do not load over `file://`.

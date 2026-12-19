// The tile editor: converts pointer input into vector strokes (tile coordinates) and
// draws the guides (tile outline, fundamental region, image frame) as an SVG overlay.

import { tilePolygon, domainOutline } from './geometry/tiling.js';
import { tileOutline } from './geometry/twotile.js';

const NS = 'http://www.w3.org/2000/svg';

export function toTileCoords(canvas, e) {
  const r = canvas.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2];
}

function pathOf(pts, s, close = true) {
  return pts.map((p, i) => `${i ? 'L' : 'M'}${(p[0] / s).toFixed(4)} ${(p[1] / s).toFixed(4)}`).join('') + (close ? 'Z' : '');
}

export function drawGuides(svg, t, mode, image, showFrame) {
  const s = t.s;
  const poly = tilePolygon(t, 20);
  const dom = domainOutline(t, mode, 20);
  let h = `<g transform="scale(1,-1)">`;
  h += `<path d="M-1 -1H1V1H-1Z ${pathOf(poly, s)}" fill="rgba(14,17,36,.5)" fill-rule="evenodd"/>`;
  h += `<path d="${pathOf(dom, s)}" fill="rgba(255,255,255,.14)" stroke="#1d2036" stroke-width="1.6" stroke-dasharray="5 4" vector-effect="non-scaling-stroke"/>`;
  h += `<path d="${pathOf(poly, s)}" fill="none" stroke="#fff" stroke-width="2.2" vector-effect="non-scaling-stroke"/>`;
  h += `<path d="${pathOf(poly, s)}" fill="none" stroke="#1d2036" stroke-width="1" vector-effect="non-scaling-stroke" opacity=".7"/>`;
  if (image && showFrame) {
    const hw = image.width / 2;
    const hh = (image.width * image.aspect) / 2;
    const deg = (image.angle * 180) / Math.PI;
    h += `<g transform="translate(${image.cx} ${image.cy}) rotate(${deg})"><rect x="${-hw}" y="${-hh}" width="${2 * hw}" height="${2 * hh}" fill="none" stroke="#ff7a59" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/></g>`;
  }
  h += `</g>`;
  svg.innerHTML = h;
}

/**
 * Guides for a two-tile editor: only the tile's own (curved) shape is bright, the rest is dimmed.
 * No dashed "new part" line: every point of the shape is new.
 */
export function drawGuidesTwo(svg, t, edges, tile, image, showFrame) {
  const s = t.s;
  const out = tileOutline(t, edges, tile, 24);
  let h = `<g transform="scale(1,-1)">`;
  h += `<path d="M-1 -1H1V1H-1Z ${pathOf(out, s)}" fill="rgba(14,17,36,.62)" fill-rule="evenodd"/>`;
  h += `<path d="${pathOf(out, s)}" fill="none" stroke="#fff" stroke-width="2.4" vector-effect="non-scaling-stroke"/>`;
  h += `<path d="${pathOf(out, s)}" fill="none" stroke="#1d2036" stroke-width="1" vector-effect="non-scaling-stroke" opacity=".7"/>`;
  if (image && showFrame) {
    const hw = image.width / 2;
    const hh = (image.width * image.aspect) / 2;
    const deg = (image.angle * 180) / Math.PI;
    h += `<g transform="translate(${image.cx} ${image.cy}) rotate(${deg})"><rect x="${-hw}" y="${-hh}" width="${2 * hw}" height="${2 * hh}" fill="none" stroke="#ff7a59" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/></g>`;
  }
  h += `</g>`;
  svg.innerHTML = h;
}

/**
 * Guides for a triangle-form editor: the tile's own shape is bright, the rest is dimmed, and the
 * three sides get their own colour (the same colour on the matching side of the other tile).
 * sides: three point lists, one per side.
 */
export function drawGuidesTri(svg, t, sides, colors, image, showFrame) {
  const s = t.s;
  const out = sides.flatMap((q) => q.slice(0, -1));
  let h = `<g transform="scale(1,-1)">`;
  h += `<path d="M-1 -1H1V1H-1Z ${pathOf(out, s)}" fill="rgba(14,17,36,.62)" fill-rule="evenodd"/>`;
  h += `<path d="${pathOf(out, s)}" fill="none" stroke="#fff" stroke-width="2.4" vector-effect="non-scaling-stroke"/>`;
  sides.forEach((q, k) => {
    h += `<path d="${pathOf(q, s, false)}" fill="none" stroke="${colors[k]}" stroke-width="3" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  });
  if (image && showFrame) {
    const hw = image.width / 2;
    const hh = (image.width * image.aspect) / 2;
    const deg = (image.angle * 180) / Math.PI;
    h += `<g transform="translate(${image.cx} ${image.cy}) rotate(${deg})"><rect x="${-hw}" y="${-hh}" width="${2 * hw}" height="${2 * hh}" fill="none" stroke="#ff7a59" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/></g>`;
  }
  h += `</g>`;
  svg.innerHTML = h;
}

/**
 * Guides for free sides: the tile's own outline (editor frame) is bright, the rest is dimmed. sides
 * (optional): one point list per side, drawn in its colour (triangle form).
 */
export function drawGuidesFree(svg, t, outline, sides, colors, image, showFrame) {
  const s = t.s;
  let h = `<g transform="scale(1,-1)">`;
  h += `<path d="M-1 -1H1V1H-1Z ${pathOf(outline, s)}" fill="rgba(14,17,36,.62)" fill-rule="evenodd"/>`;
  h += `<path d="${pathOf(outline, s)}" fill="none" stroke="#fff" stroke-width="2.4" vector-effect="non-scaling-stroke"/>`;
  h += `<path d="${pathOf(outline, s)}" fill="none" stroke="#1d2036" stroke-width="1" vector-effect="non-scaling-stroke" opacity=".7"/>`;
  if (sides) {
    sides.forEach((q, k) => {
      h += `<path d="${pathOf(q, s, false)}" fill="none" stroke="${colors[k]}" stroke-width="3" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
    });
  }
  if (image && showFrame) {
    const hw = image.width / 2;
    const hh = (image.width * image.aspect) / 2;
    const deg = (image.angle * 180) / Math.PI;
    h += `<g transform="translate(${image.cx} ${image.cy}) rotate(${deg})"><rect x="${-hw}" y="${-hh}" width="${2 * hw}" height="${2 * hh}" fill="none" stroke="#ff7a59" stroke-width="2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/></g>`;
  }
  h += `</g>`;
  svg.innerHTML = h;
}

export { NS };

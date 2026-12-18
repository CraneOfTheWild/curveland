// The tile editor: converts pointer input into vector strokes (tile coordinates) and
// draws the guides (tile outline, fundamental region, image frame) as an SVG overlay.

import { tilePolygon, domainOutline } from './geometry/tiling.js';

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

export { NS };

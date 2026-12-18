// WebGL2 renderer: composes the tile texture on the GPU (background + folded image
// + vector strokes painted by the 2D painter) and draws the Poincare disk by folding
// every pixel back into the fundamental domain.

import { FOLD_GLSL, foldUniforms } from './geometry/hyperbolic.glsl.js';

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const DISK_FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uTex;
uniform float uHalf;       // disk radius in pixels
uniform vec2 uCenter;      // disk centre in pixels
uniform vec2 uVa;          // inverse view (screen -> world): a, b, flip
uniform vec2 uVb;
uniform int uVflip;
uniform float uS;          // half size of the texture domain (disk units)
uniform float uTexelZ;     // disk units per texel at lod 0
uniform float uMaxLod;
uniform float uFadeA;
uniform float uFadeB;
uniform int uSS;
uniform float uEdges;
${FOLD_GLSL}
out vec4 outColor;

vec2 cmul(vec2 a, vec2 b) { return vec2(a.x*b.x - a.y*b.y, a.x*b.y + a.y*b.x); }
vec2 cdiv(vec2 a, vec2 b) { return vec2(a.x*b.x + a.y*b.y, a.y*b.x - a.x*b.y) / dot(b, b); }
vec2 viewInv(vec2 zs) {
  if (uVflip == 1) zs.y = -zs.y;
  vec2 num = cmul(uVa, zs) + uVb;
  vec2 den = cmul(vec2(uVb.x, -uVb.y), zs) + vec2(uVa.x, -uVa.y);
  return cdiv(num, den);
}

// colour (rgb) and coverage (a) of one sample
vec4 shade(vec2 zs, float px) {
  float r2 = dot(zs, zs);
  float edgeA = clamp((1.0 - sqrt(r2)) / px + 0.5, 0.0, 1.0);
  if (edgeA <= 0.0) return vec4(0.0);
  vec2 w = viewInv(zs);
  bool ok;
  vec2 zt;
  vec2 q = domainPoint(w, ok, zt);
  // fold is an isometry: |d zf| / (1-|zf|^2) = |d zs| / (1-|zs|^2)
  float factor = (1.0 - dot(zt, zt)) / max(1.0 - r2, 1e-6);
  float lod = log2(max(px * factor / uTexelZ, 1e-6)) + 0.35;
  vec2 uv = vec2(q.x, -q.y) / (2.0 * uS) + 0.5;
  vec3 col = textureLod(uTex, uv, clamp(lod, 0.0, uMaxLod)).rgb;
  vec3 avg = textureLod(uTex, vec2(0.5), uMaxLod).rgb;
  float fade = ok ? smoothstep(uFadeA, uFadeB, lod) : 1.0;
  if (uEdges > 0.5) {
    float e = edgeDistance(zt) / max(px * factor, 1e-9);
    float line = (1.0 - smoothstep(0.4, 1.4, abs(e))) * (1.0 - fade) * 0.55;
    col = mix(col, vec3(1.0), line);
  }
  col = mix(col, avg, fade);
  return vec4(col * edgeA, edgeA);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  float px = 1.0 / uHalf;
  vec4 acc = vec4(0.0);
  float n = float(uSS);
  for (int i = 0; i < 4; i++) {
    if (i >= uSS) break;
    for (int j = 0; j < 4; j++) {
      if (j >= uSS) break;
      vec2 o = vec2((float(i) + 0.5) / n - 0.5, (float(j) + 0.5) / n - 0.5);
      vec2 zs = (frag + o - uCenter) / uHalf;
      acc += shade(zs, px);
    }
  }
  outColor = acc / (n * n);
}`;

const IMAGE_FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uImg;
uniform float uN;
uniform float uS;
uniform vec2 uImgC;       // image centre in tile coordinates
uniform vec2 uImgRot;     // (cos, sin) of the image angle
uniform float uImgW;      // image width in tile units
uniform float uImgAspect; // height / width
uniform float uTexPerW;   // image texels per tile unit
${FOLD_GLSL}
out vec4 outColor;
void main() {
  vec2 f = gl_FragCoord.xy;
  vec2 w = vec2(f.x / uN * 2.0 - 1.0, 1.0 - f.y / uN * 2.0);
  vec2 z = w * uS;
  float z2 = dot(z, z);
  if (z2 >= 0.995) { outColor = vec4(0.0); return; }
  bool ok;
  vec2 zt;
  vec2 q = domainPoint(z, ok, zt);
  if (!ok) { outColor = vec4(0.0); return; }
  float factor = (1.0 - dot(zt, zt)) / (1.0 - z2);
  vec2 d = q / uS - uImgC;
  vec2 l = vec2(uImgRot.x * d.x + uImgRot.y * d.y, -uImgRot.y * d.x + uImgRot.x * d.y);
  vec2 uv = vec2(l.x / uImgW + 0.5, 0.5 - l.y / (uImgW * uImgAspect));
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { outColor = vec4(0.0); return; }
  float lod = log2(max(2.0 / uN * factor * uTexPerW, 1.0));
  outColor = textureLod(uImg, uv, lod);
}`;

const STROKE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uStrokes;
uniform float uN;
out vec4 outColor;
void main() { outColor = textureLod(uStrokes, gl_FragCoord.xy / uN, 0.0); }`;

const INT_UNIFORMS = new Set(['uMode', 'uP', 'uVflip', 'uSS']);

export function webgl2Available() {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch {
    return false;
  }
}

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

export class HyperRenderer {
  /**
   * @param canvas target canvas
   * @param opts {N: tile texture size, preserve: keep drawing buffer (for export), onRestore}
   */
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.N = opts.N || 1024;
    this.preserve = !!opts.preserve;
    this.onRestore = opts.onRestore || (() => {});
    this.state = {
      tiling: null, mode: 'rotate', bg: '#ffffff', strokesCanvas: null,
      image: null, imageSize: [1, 1], placement: { cx: 0, cy: 0, angle: 0, width: 1.2 },
      edges: false,
    };
    this.lost = false;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      this._init();
      this.onRestore();
    });
    this._init();
  }

  _init() {
    const gl = this.canvas.getContext('webgl2', {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
      preserveDrawingBuffer: this.preserve,
    });
    if (!gl) throw new Error('WebGL2 not available');
    this.gl = gl;
    this.programs = {
      disk: this._program(DISK_FRAG),
      image: this._program(IMAGE_FRAG),
      stroke: this._program(STROKE_FRAG),
    };
    this.vao = gl.createVertexArray();
    const N = this.N;
    const levels = Math.floor(Math.log2(N)) + 1;
    this.tileTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, N, N);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tileTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.strokeTex = this._simpleTex(false);
    this.imgTex = this._simpleTex(true);
    this.dirtyTile = true;
    this.dirtyStrokes = true;
    this.dirtyImage = true;
  }

  _simpleTex(mip) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  _program(frag) {
    const gl = this.gl;
    const mk = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, frag));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    p.uniforms = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      p.uniforms[info.name] = gl.getUniformLocation(p, info.name);
    }
    return p;
  }

  _set(prog, values) {
    const gl = this.gl;
    for (const [name, v] of Object.entries(values)) {
      const loc = prog.uniforms[name];
      if (loc === undefined) continue;
      if (INT_UNIFORMS.has(name)) gl.uniform1i(loc, v);
      else if (Array.isArray(v)) (v.length === 2 ? gl.uniform2f(loc, v[0], v[1]) : gl.uniform3f(loc, v[0], v[1], v[2]));
      else gl.uniform1f(loc, v);
    }
  }

  setTiling(t, mode) {
    this.state.tiling = t;
    this.state.mode = mode;
    this.dirtyTile = true;
  }

  setBackground(hex) {
    this.state.bg = hex;
    this.dirtyTile = true;
  }

  /** Canvas with the vector strokes (transparent background, premultiplied by the browser). */
  setStrokes(canvas) {
    this.state.strokesCanvas = canvas;
    this.dirtyStrokes = true;
    this.dirtyTile = true;
  }

  touchStrokes() {
    this.dirtyStrokes = true;
    this.dirtyTile = true;
  }

  setImage(source) {
    this.state.image = source;
    this.state.imageSize = source ? [source.width, source.height] : [1, 1];
    this.dirtyImage = true;
    this.dirtyTile = true;
  }

  setPlacement(pl) {
    this.state.placement = { ...pl };
    this.dirtyTile = true;
  }

  setEdges(on) {
    this.state.edges = !!on;
  }

  /** Build the tile texture (cheap enough to do on every change). */
  compose() {
    const gl = this.gl;
    const st = this.state;
    if (this.lost || !st.tiling || !this.dirtyTile) return;
    const N = this.N;
    if (this.dirtyStrokes && st.strokesCanvas) {
      gl.bindTexture(gl.TEXTURE_2D, this.strokeTex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, st.strokesCanvas);
      this.dirtyStrokes = false;
    }
    if (this.dirtyImage) {
      if (st.image) {
        gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, st.image);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      this.dirtyImage = false;
    }
    const fu = foldUniforms(st.tiling, st.mode);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, N, N);
    const bg = hexToRgb(st.bg);
    gl.disable(gl.BLEND);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    if (st.image) {
      const pr = this.programs.image;
      gl.useProgram(pr);
      const pl = st.placement;
      const [iw, ih] = st.imageSize;
      this._set(pr, {
        ...fu, uN: N, uS: st.tiling.s, uImgC: [pl.cx, pl.cy], uImgRot: [Math.cos(pl.angle), Math.sin(pl.angle)],
        uImgW: pl.width, uImgAspect: ih / iw, uTexPerW: iw / pl.width,
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.imgTex);
      gl.uniform1i(pr.uniforms.uImg, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (st.strokesCanvas) {
      const pr = this.programs.stroke;
      gl.useProgram(pr);
      this._set(pr, { uN: N });
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.strokeTex);
      gl.uniform1i(pr.uniforms.uStrokes, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.dirtyTile = false;
  }

  /** Read back the composed tile texture (top row first) for the editor view. */
  readTile(target) {
    const gl = this.gl;
    this.compose();
    const N = this.N;
    const buf = target || new Uint8ClampedArray(N * N * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.readPixels(0, 0, N, N, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return buf;
  }

  /**
   * Draw the disk. view: Iso world -> screen. diskFrac: disk radius as a fraction of half the canvas.
   */
  draw(view, { ss = 2, diskFrac = 1, edges = this.state.edges } = {}) {
    const gl = this.gl;
    const st = this.state;
    if (this.lost || !st.tiling) return;
    this.compose();
    const cv = this.canvas;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cv.width, cv.height);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const inv = view.inverse();
    const half = (Math.min(cv.width, cv.height) / 2) * diskFrac;
    const lg = Math.log2(this.N);
    const pr = this.programs.disk;
    gl.useProgram(pr);
    this._set(pr, {
      ...foldUniforms(st.tiling, st.mode),
      uHalf: half, uCenter: [cv.width / 2, cv.height / 2],
      uVa: inv.a, uVb: inv.b, uVflip: inv.flip ? 1 : 0,
      uS: st.tiling.s, uTexelZ: (2 * st.tiling.s) / this.N, uMaxLod: lg,
      uFadeA: lg - 3.8, uFadeB: lg - 0.8, uSS: ss, uEdges: edges ? 1 : 0,
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.uniform1i(pr.uniforms.uTex, 0);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  limits() {
    const gl = this.gl;
    const vp = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
    return {
      maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      maxRenderbuffer: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
      maxViewport: Math.min(vp[0], vp[1]),
    };
  }

  destroy() {
    const gl = this.gl;
    const ext = gl && gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
  }
}

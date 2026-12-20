// Canvases that are uploaded to WebGL must come from ctx2d() in src/app.js (willReadFrequently). Firefox with an
// accelerated canvas otherwise swaps red and blue on upload, which headless browsers do not show.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('only the editor canvases, which are never uploaded, use a plain 2D context', () => {
  const src = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(src, /const ctx2d = \(c\) => c\.getContext\('2d', \{ willReadFrequently: true \}\);/);
  const plain = src.split('\n').filter((l) => l.includes("getContext('2d')"));
  assert.ok(plain.every((l) => l.includes('edCanvas(')), plain.join('\n'));
});

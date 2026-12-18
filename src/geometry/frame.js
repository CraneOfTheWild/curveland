// Bookkeeping for the view reductions. No DOM access.
//
// The view is regularly reduced by a symmetry-group element g so that its matrix stays small
// (see reduceView). World points that must stay put (the triangle) are kept in their ORIGINAL
// coordinates and never modified. What the screen shows is  view(R(w))  where
// R = g_n o ... o g_1 is the product of all reductions so far.
//
// Multiplying all reductions into one matrix would lose the precision again after a long
// walk (entries grow like e^distance). So R is kept as a chain of small elements:
//   - a reduction that undoes the previous one (walking back) removes it from the chain;
//   - two neighbours are merged only when the product is still small.
// A point that is far away may drift to the rim in double precision (it is off-screen anyway),
// but a point and the chain that led away from it come back exactly when you walk back.

import { Iso } from './hyperbolic.js';

const MERGE_A2 = 20; // |a|^2 = cosh^2(d/2): merge only when the product moves 0 less than ~4.2

function isIdentity(g, tol = 1e-9) {
  return !g.flip && Math.hypot(g.b[0], g.b[1]) < tol && Math.abs(g.a[1]) < tol;
}

export class Frame {
  constructor() {
    this.chain = [];
    this.inv = [];
  }

  reset() {
    this.chain.length = 0;
    this.inv.length = 0;
  }

  get length() {
    return this.chain.length;
  }

  /** Record a further reduction g (world points are mapped by g to stay put on screen). */
  push(g) {
    if (isIdentity(g)) return;
    this.chain.push(g);
    this.inv.push(g.inverse());
    while (this.chain.length >= 2) {
      const n = this.chain.length;
      const prod = this.chain[n - 1].compose(this.chain[n - 2]);
      const big = prod.a[0] ** 2 + prod.a[1] ** 2 > MERGE_A2;
      if (!isIdentity(prod, 1e-7) && big) break;
      this.chain.length = n - 2;
      this.inv.length = n - 2;
      if (!isIdentity(prod, 1e-7)) {
        this.chain.push(prod);
        this.inv.push(prod.inverse());
      }
    }
  }

  /** Original world point -> point in the current (reduced) frame. */
  forward(w) {
    let z = w;
    for (let i = 0; i < this.chain.length; i++) z = this.chain[i].apply(z);
    return z;
  }

  /** Point of the current frame -> original world point. */
  backward(z) {
    let w = z;
    for (let i = this.inv.length - 1; i >= 0; i--) w = this.inv[i].apply(w);
    return w;
  }
}

export { Iso };

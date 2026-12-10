// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/net.rs `Linear` and `LayerNorm` (crates-v2.23.3, Apache-2.0): the layers of the axial grid head.

import { f32 } from "../rust.js";

/** A row-major weight matrix [out, in] with its bias. */
export type Linear = { w: Float32Array; b: Float32Array; n_out: number; n_in: number };

/** `LayerNorm`: scale and shift over the last dimension (epsilon 1e-5). */
export type LayerNorm = { g: Float32Array; b: Float32Array };

const LN_EPS = f32(1e-5);

/**
 * The dot product of `n` values of `a` from `ao` and of `b` from `bo`, as an f32.
 *
 * ponytail: the Rust sums in a blocked, fused-multiply-add order (Accelerate on macOS,
 * `matrixmultiply` elsewhere), which no JavaScript loop reproduces. This sums in f64 and rounds
 * once, the nearest an f32 result can get to the exact sum; upstream's result is within a few
 * f32 ulps of the same value. Measured against an f64 reference in tests/ocria/table-model-axial.test.ts.
 */
export function dot(a: Float32Array, ao: number, b: Float32Array, bo: number, n: number): number {
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let k = 0;
  for (; k + 4 <= n; k += 4) {
    s0 += a[ao + k] * b[bo + k];
    s1 += a[ao + k + 1] * b[bo + k + 1];
    s2 += a[ao + k + 2] * b[bo + k + 2];
    s3 += a[ao + k + 3] * b[bo + k + 3];
  }
  for (; k < n; k++) s0 += a[ao + k] * b[bo + k];
  return f32(s0 + s1 + s2 + s3);
}

/** `Linear::forward`: y[n, out] = x[n, in] W^T + b. */
export function linearForward(l: Linear, x: Float32Array, n: number): Float32Array {
  const { w, b, n_out, n_in } = l;
  const y = new Float32Array(n * n_out);
  for (let r = 0; r < n; r++) {
    const xo = r * n_in;
    const yo = r * n_out;
    for (let o = 0; o < n_out; o++) y[yo + o] = f32(b[o] + dot(x, xo, w, o * n_in, n_in));
  }
  return y;
}

/** `LayerNorm::forward` over `n` rows of width `g.length`. */
export function layerNormForward(ln: LayerNorm, x: Float32Array, n: number): Float32Array {
  const d = ln.g.length;
  const y = new Float32Array(x.length);
  for (let r = 0; r < n; r++) {
    const o = r * d;
    let sum = 0;
    for (let k = 0; k < d; k++) sum = f32(sum + x[o + k]);
    const mean = f32(sum / d);
    let vs = 0;
    for (let k = 0; k < d; k++) {
      const c = f32(x[o + k] - mean);
      vs = f32(vs + f32(c * c));
    }
    const variance = f32(vs / d);
    const inv = f32(1 / f32(Math.sqrt(f32(variance + LN_EPS))));
    for (let k = 0; k < d; k++) {
      y[o + k] = f32(f32(f32(f32(x[o + k] - mean) * inv) * ln.g[k]) + ln.b[k]);
    }
  }
  return y;
}

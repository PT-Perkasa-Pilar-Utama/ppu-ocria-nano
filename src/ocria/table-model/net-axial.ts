// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/net.rs `AxialBlock` and `AxialGridHead` (crates-v2.23.3, Apache-2.0): the 2D axial grid head.

import { f32 } from "../rust.js";
import type { LayerNorm, Linear } from "./net-linear.js";
import { dot, layerNormForward, linearForward } from "./net-linear.js";

/** One axial block: row attention, column attention, then a ReLU feed-forward, each residual. */
export type AxialBlock = {
  rn: LayerNorm;
  ra_in: Linear;
  ra_out: Linear;
  cn: LayerNorm;
  ca_in: Linear;
  ca_out: Linear;
  fn_norm: LayerNorm;
  ff0: Linear;
  ff2: Linear;
  heads: number;
};

/** Cell embeddings in, merge logits (right and down) and a header logit per cell out. */
export type AxialGridHead = {
  cell_proj: Linear;
  blocks: AxialBlock[];
  merge_r: Linear;
  merge_d: Linear;
  hdr: Linear;
  d: number;
};

/** `(merge_r [R*(C-1)], merge_d [(R-1)*C], hdr [R*C])`. */
export type AxialOutputs = [Float32Array, Float32Array, Float32Array];

/** `AxialBlock::mha_1d`: multi-head self-attention over `len` positions of width `d`. */
function mha1d(
  inProj: Linear,
  outProj: Linear,
  heads: number,
  x: Float32Array,
  len: number,
  d: number
): Float32Array {
  const hd = d / heads;
  const qkv = linearForward(inProj, x, len); // [len, 3d]
  const scale = f32(1 / f32(Math.sqrt(hd)));
  const ctx = new Float32Array(len * d);
  const scores = new Float32Array(len * len);
  const stride = 3 * d;
  for (let hh = 0; hh < heads; hh++) {
    const qo = hh * hd;
    const ko = d + hh * hd;
    const vo = 2 * d + hh * hd;
    for (let i = 0; i < len; i++) {
      for (let j = 0; j < len; j++) {
        scores[i * len + j] = f32(scale * dot(qkv, i * stride + qo, qkv, j * stride + ko, hd));
      }
    }
    for (let i = 0; i < len; i++) {
      const o = i * len;
      let mx = -Infinity;
      for (let j = 0; j < len; j++) mx = Math.max(mx, scores[o + j]);
      let z = 0;
      for (let j = 0; j < len; j++) {
        const e = f32(Math.exp(f32(scores[o + j] - mx)));
        scores[o + j] = e;
        z = f32(z + e);
      }
      const inv = f32(1 / z);
      for (let j = 0; j < len; j++) scores[o + j] = f32(scores[o + j] * inv);
    }
    // ctx[:, head] = scores @ V, V read with row stride 3d
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < hd; c++) {
        let s = 0;
        for (let j = 0; j < len; j++) s += scores[i * len + j] * qkv[j * stride + vo + c];
        ctx[i * d + hh * hd + c] = f32(s);
      }
    }
  }
  return linearForward(outProj, ctx, len);
}

/** x += y, elementwise in f32. */
function addInto(x: Float32Array, xo: number, y: Float32Array, yo: number, n: number): void {
  for (let k = 0; k < n; k++) x[xo + k] = f32(x[xo + k] + y[yo + k]);
}

/** `AxialBlock::forward`: `x` is [n_rows * n_cols, d], updated in place. */
export function axialBlockForward(
  blk: AxialBlock,
  x: Float32Array,
  nRows: number,
  nCols: number,
  d: number
): void {
  const total = nRows * nCols;
  // row-wise self-attention across the columns of each row
  let h = layerNormForward(blk.rn, x, total);
  for (let r = 0; r < nRows; r++) {
    const off = r * nCols * d;
    const out = mha1d(blk.ra_in, blk.ra_out, blk.heads, h.subarray(off, off + nCols * d), nCols, d);
    addInto(x, off, out, 0, nCols * d);
  }
  // column-wise self-attention across the rows of each column
  h = layerNormForward(blk.cn, x, total);
  const colBuf = new Float32Array(nRows * d);
  for (let c = 0; c < nCols; c++) {
    for (let r = 0; r < nRows; r++) {
      const src = (r * nCols + c) * d;
      colBuf.set(h.subarray(src, src + d), r * d);
    }
    const out = mha1d(blk.ca_in, blk.ca_out, blk.heads, colBuf, nRows, d);
    for (let r = 0; r < nRows; r++) addInto(x, (r * nCols + c) * d, out, r * d, d);
  }
  // feed-forward (ReLU)
  h = layerNormForward(blk.fn_norm, x, total);
  const f = linearForward(blk.ff0, h, total);
  for (let k = 0; k < f.length; k++) f[k] = Math.max(f[k], 0);
  addInto(x, 0, linearForward(blk.ff2, f, total), 0, x.length);
}

/** Copies of `a`'s row `ia` and `b`'s row `ib` side by side, as one [.., 2d] row. */
function concatRows(
  out: Float32Array,
  at: number,
  h: Float32Array,
  ia: number,
  ib: number,
  d: number
): void {
  out.set(h.subarray(ia, ia + d), at);
  out.set(h.subarray(ib, ib + d), at + d);
}

/**
 * `AxialGridHead::forward`: `gridFeats` is [R * C, x_dim + 7]; needs R >= 2 and C >= 2.
 */
export function axialGridHeadForward(
  head: AxialGridHead,
  gridFeats: Float32Array,
  nRows: number,
  nCols: number
): AxialOutputs {
  const total = nRows * nCols;
  const d = head.d;
  const h = linearForward(head.cell_proj, gridFeats, total);
  for (const blk of head.blocks) axialBlockForward(blk, h, nRows, nCols, d);
  // merge_r: cat(h[r, c], h[r, c+1]) -> [R * (C-1), 2*d]
  const nr = nRows * (nCols - 1);
  const catR = new Float32Array(nr * 2 * d);
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols - 1; c++) {
      concatRows(
        catR,
        (r * (nCols - 1) + c) * 2 * d,
        h,
        (r * nCols + c) * d,
        (r * nCols + c + 1) * d,
        d
      );
    }
  }
  // merge_d: cat(h[r, c], h[r+1, c]) -> [(R-1) * C, 2*d]
  const nd = (nRows - 1) * nCols;
  const catD = new Float32Array(nd * 2 * d);
  for (let r = 0; r < nRows - 1; r++) {
    for (let c = 0; c < nCols; c++) {
      concatRows(
        catD,
        (r * nCols + c) * 2 * d,
        h,
        (r * nCols + c) * d,
        ((r + 1) * nCols + c) * d,
        d
      );
    }
  }
  return [
    linearForward(head.merge_r, catR, nr),
    linearForward(head.merge_d, catD, nd),
    linearForward(head.hdr, h, total),
  ];
}

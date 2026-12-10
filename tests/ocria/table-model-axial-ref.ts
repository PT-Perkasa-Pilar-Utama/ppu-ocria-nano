// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The axial grid head in plain f64 (weights widened from f32): the exact result the f32 port
// is measured against. Not a port of the Rust, which rounds every step to f32.

import type { AxialGridHead } from "../../src/ocria/table-model/net-axial.js";
import type { LayerNorm, Linear } from "../../src/ocria/table-model/net-linear.js";

function dotF64(
  a: ArrayLike<number>,
  ao: number,
  b: ArrayLike<number>,
  bo: number,
  n: number
): number {
  let s = 0;
  for (let k = 0; k < n; k++) s += a[ao + k] * b[bo + k];
  return s;
}

function lin(l: Linear, x: Float64Array, n: number): Float64Array {
  const y = new Float64Array(n * l.n_out);
  for (let i = 0; i < n; i++) {
    for (let o = 0; o < l.n_out; o++) {
      y[i * l.n_out + o] = l.b[o] + dotF64(x, i * l.n_in, l.w, o * l.n_in, l.n_in);
    }
  }
  return y;
}

function norm(p: LayerNorm, x: Float64Array, n: number): Float64Array {
  const d = p.g.length;
  const y = new Float64Array(x.length);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let k = 0; k < d; k++) m += x[i * d + k];
    m /= d;
    let v = 0;
    for (let k = 0; k < d; k++) v += (x[i * d + k] - m) ** 2;
    const inv = 1 / Math.sqrt(v / d + 1e-5);
    for (let k = 0; k < d; k++) y[i * d + k] = (x[i * d + k] - m) * inv * p.g[k] + p.b[k];
  }
  return y;
}

function mha(
  ip: Linear,
  op: Linear,
  heads: number,
  x: Float64Array,
  len: number,
  d: number
): Float64Array {
  const hd = d / heads;
  const qkv = lin(ip, x, len);
  const ctx = new Float64Array(len * d);
  for (let h = 0; h < heads; h++) {
    for (let i = 0; i < len; i++) {
      const sc = new Float64Array(len);
      for (let j = 0; j < len; j++) {
        sc[j] = dotF64(qkv, i * 3 * d + h * hd, qkv, j * 3 * d + d + h * hd, hd) / Math.sqrt(hd);
      }
      const mx = Math.max(...sc);
      const e = sc.map((v) => Math.exp(v - mx));
      const z = e.reduce((a, b) => a + b, 0);
      for (let c = 0; c < hd; c++) {
        let s = 0;
        for (let j = 0; j < len; j++) s += (e[j] / z) * qkv[j * 3 * d + 2 * d + h * hd + c];
        ctx[i * d + h * hd + c] = s;
      }
    }
  }
  return lin(op, ctx, len);
}

/** `(merge_r, merge_d, hdr)` of `head` on `feats` ([R * C, x_dim + 7]), all in f64. */
export function axialHeadF64(
  head: AxialGridHead,
  feats: Float32Array,
  nRows: number,
  nCols: number
): [Float64Array, Float64Array, Float64Array] {
  const d = head.d;
  const total = nRows * nCols;
  const x = lin(head.cell_proj, Float64Array.from(feats), total);
  for (const b of head.blocks) {
    let h = norm(b.rn, x, total);
    for (let r = 0; r < nRows; r++) {
      const o = mha(
        b.ra_in,
        b.ra_out,
        b.heads,
        h.slice(r * nCols * d, (r + 1) * nCols * d),
        nCols,
        d
      );
      for (let k = 0; k < nCols * d; k++) x[r * nCols * d + k] += o[k];
    }
    h = norm(b.cn, x, total);
    for (let c = 0; c < nCols; c++) {
      const col = new Float64Array(nRows * d);
      for (let r = 0; r < nRows; r++)
        col.set(h.subarray((r * nCols + c) * d, (r * nCols + c + 1) * d), r * d);
      const o = mha(b.ca_in, b.ca_out, b.heads, col, nRows, d);
      for (let r = 0; r < nRows; r++)
        for (let k = 0; k < d; k++) x[(r * nCols + c) * d + k] += o[r * d + k];
    }
    const f = lin(b.ff0, norm(b.fn_norm, x, total), total).map((v) => Math.max(v, 0));
    const g = lin(b.ff2, f, total);
    for (let k = 0; k < x.length; k++) x[k] += g[k];
  }
  const catR = new Float64Array(nRows * (nCols - 1) * 2 * d);
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols - 1; c++) {
      const at = (r * (nCols - 1) + c) * 2 * d;
      catR.set(x.subarray((r * nCols + c) * d, (r * nCols + c + 1) * d), at);
      catR.set(x.subarray((r * nCols + c + 1) * d, (r * nCols + c + 2) * d), at + d);
    }
  }
  const catD = new Float64Array((nRows - 1) * nCols * 2 * d);
  for (let r = 0; r < nRows - 1; r++) {
    for (let c = 0; c < nCols; c++) {
      const at = (r * nCols + c) * 2 * d;
      catD.set(x.subarray((r * nCols + c) * d, (r * nCols + c + 1) * d), at);
      catD.set(x.subarray(((r + 1) * nCols + c) * d, ((r + 1) * nCols + c + 1) * d), at + d);
    }
  }
  return [
    lin(head.merge_r, catR, nRows * (nCols - 1)),
    lin(head.merge_d, catD, (nRows - 1) * nCols),
    lin(head.hdr, x, total),
  ];
}

/** A `tablenet_axial.bin` with the given tensors: `TNET`, u32 LE header length, JSON, f32 LE. */
export function axialFile(
  tensors: Array<[string, number[], Float32Array]>,
  magic = "TNET"
): Uint8Array {
  let offset = 0;
  const meta = tensors.map(([name, shape, data]) => {
    const m = { name, shape, offset };
    offset += data.length * 4;
    return m;
  });
  const header = new TextEncoder().encode(JSON.stringify({ cfg: {}, feat_dim: 68, tensors: meta }));
  const out = new Uint8Array(8 + header.length + offset);
  out.set(new TextEncoder().encode(magic), 0);
  new DataView(out.buffer).setUint32(4, header.length, true);
  out.set(header, 8);
  let at = 8 + header.length;
  for (const [, , data] of tensors) {
    for (const v of data) {
      new DataView(out.buffer).setFloat32(at, v, true);
      at += 4;
    }
  }
  return out;
}

export function headTensors(h: AxialGridHead): Array<[string, number[], Float32Array]> {
  const lin = (p: string, l: Linear): Array<[string, number[], Float32Array]> => [
    [`${p}.weight`, [l.n_out, l.n_in], l.w],
    [`${p}.bias`, [l.n_out], l.b],
  ];
  const ln = (p: string, n: LayerNorm): Array<[string, number[], Float32Array]> => [
    [`${p}.weight`, [n.g.length], n.g],
    [`${p}.bias`, [n.b.length], n.b],
  ];
  const attn = (p: string, i: Linear, o: Linear): Array<[string, number[], Float32Array]> => [
    [`${p}.in_proj_weight`, [i.n_out, i.n_in], i.w],
    [`${p}.in_proj_bias`, [i.n_out], i.b],
    ...lin(`${p}.out_proj`, o),
  ];
  return [
    ...lin("axial.cell_proj", h.cell_proj),
    ...h.blocks.flatMap((b, k) => [
      ...ln(`axial.blocks.${k}.rn`, b.rn),
      ...attn(`axial.blocks.${k}.ra`, b.ra_in, b.ra_out),
      ...ln(`axial.blocks.${k}.cn`, b.cn),
      ...attn(`axial.blocks.${k}.ca`, b.ca_in, b.ca_out),
      ...ln(`axial.blocks.${k}.fn`, b.fn_norm),
      ...lin(`axial.blocks.${k}.ff.0`, b.ff0),
      ...lin(`axial.blocks.${k}.ff.2`, b.ff2),
    ]),
    ...lin("axial.merge_r", h.merge_r),
    ...lin("axial.merge_d", h.merge_d),
    ...lin("axial.hdr", h.hdr),
  ];
}

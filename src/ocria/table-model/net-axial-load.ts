// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/net.rs `load_axial_only` (crates-v2.23.3, Apache-2.0): the axial head's weight file.

import type { AxialBlock, AxialGridHead } from "./net-axial.js";
import type { LayerNorm, Linear } from "./net-linear.js";

/** Attention heads of every axial block: fixed in the Rust, not read from the file's header. */
const AXIAL_HEADS = 4;

type TensorMeta = { name: string; shape: number[]; offset: number };
type Tensor = { shape: number[]; data: Float32Array };

/**
 * The tensors of a `tablenet_axial.bin`: `b"TNET"`, a u32 LE header length, a JSON header
 * (`tensors`: name, shape, offset), raw LE f32. Unlike the `.bin` of the whole model, the
 * offsets here are in bytes.
 */
function readTensors(bytes: Uint8Array): Map<string, Tensor> {
  if (bytes.length < 8 || new TextDecoder().decode(bytes.subarray(0, 4)) !== "TNET") {
    throw new Error("not a TNET axial file");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const hlen = view.getUint32(4, true);
  // SAFETY: the file's header is JSON with a `tensors` list of TensorMeta (the exporter writes it).
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hlen))) as {
    tensors?: TensorMeta[];
  };
  const base = 8 + hlen;
  const out = new Map<string, Tensor>();
  for (const m of header.tensors ?? []) {
    const n = m.shape.reduce((a, b) => a * b, 1);
    if (base + m.offset + n * 4 > bytes.length) throw new Error(`tensor ${m.name} out of range`);
    const data = new Float32Array(n);
    for (let k = 0; k < n; k++) data[k] = view.getFloat32(base + m.offset + k * 4, true);
    out.set(m.name, { shape: m.shape, data });
  }
  return out;
}

function take(t: Map<string, Tensor>, name: string): Tensor {
  const v = t.get(name);
  if (v === undefined) throw new Error(`missing tensor ${name}`);
  t.delete(name);
  return v;
}

function linear(t: Map<string, Tensor>, p: string): Linear {
  const w = take(t, `${p}.weight`);
  const b = take(t, `${p}.bias`);
  return { w: w.data, b: b.data, n_out: w.shape[0], n_in: w.shape[1] };
}

/** An attention input projection: `in_proj_weight` [3d, d] and `in_proj_bias`. */
function inProj(t: Map<string, Tensor>, p: string): Linear {
  const w = take(t, `${p}.in_proj_weight`);
  const b = take(t, `${p}.in_proj_bias`);
  return { w: w.data, b: b.data, n_out: w.shape[0], n_in: w.shape[1] };
}

function norm(t: Map<string, Tensor>, p: string): LayerNorm {
  return { g: take(t, `${p}.weight`).data, b: take(t, `${p}.bias`).data };
}

/**
 * The axial grid head of a `tablenet_axial.bin`; null when the file holds no axial weights.
 * Throws on a file that is not a TNET file or lacks a tensor.
 */
export function loadAxialOnly(bytes: Uint8Array): AxialGridHead | null {
  const t = readTensors(bytes);
  if (!t.has("axial.cell_proj.weight")) return null;
  const cell_proj = linear(t, "axial.cell_proj");
  const blocks: AxialBlock[] = [];
  for (let b = 0; t.has(`axial.blocks.${b}.rn.weight`); b++) {
    const p = `axial.blocks.${b}`;
    blocks.push({
      rn: norm(t, `${p}.rn`),
      ra_in: inProj(t, `${p}.ra`),
      ra_out: linear(t, `${p}.ra.out_proj`),
      cn: norm(t, `${p}.cn`),
      ca_in: inProj(t, `${p}.ca`),
      ca_out: linear(t, `${p}.ca.out_proj`),
      fn_norm: norm(t, `${p}.fn`),
      ff0: linear(t, `${p}.ff.0`),
      ff2: linear(t, `${p}.ff.2`),
      heads: AXIAL_HEADS,
    });
  }
  return {
    cell_proj,
    blocks,
    merge_r: linear(t, "axial.merge_r"),
    merge_d: linear(t, "axial.merge_d"),
    hdr: linear(t, "axial.hdr"),
    d: cell_proj.n_out,
  };
}

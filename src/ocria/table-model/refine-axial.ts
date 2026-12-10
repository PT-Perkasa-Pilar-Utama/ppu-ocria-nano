// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/mod.rs `refine_grid_axial` (crates-v2.23.3, Apache-2.0): refining an unruled table's cell spans with the axial grid head.

// Upstream reads LITEPARSE_AXIAL_MR_TH, _MD_TH, _BODY, _HDR and _PRESERVE to tune the merge. They
// are debugging switches, unset in every shipped run, so this port fixes their defaults:
// merge_r_th 3.0, merge_d_th 99.0, body merge on, header rows kept from the decoder
// (`LITEPARSE_AXIAL_HDR=keep`, so the head's `hdr` output is not read) and spans preserved. The
// branches those defaults never reach are not ported.

import { f32, trim } from "../rust.js";
import type { DUnit } from "./decode.js";
import type { Logits } from "./net.js";
import type { TableNet } from "./net-onnx.js";
import { axialGrid } from "./net-onnx.js";
import { fillBands } from "./refine-axial-bands.js";
import { mergeSlots } from "./refine-axial-merge.js";
import type { Grid } from "./types.js";

/** Grids past these sizes are left to the decoder (the head's cost grows with R * C). */
const MAX_ROWS = 110;
const MAX_COLS = 48;

/** The axial head's per-cell feature count after the unit embedding: filled flag, band box, band size. */
const CELL_EXTRA = 7;

/** The index in `from..=to` whose `mid` is nearest `v`; the first of equal distances (`min_by`). */
function nearest(mid: Float32Array, v: number, from: number, to: number): number {
  let best = from;
  let bestD = Math.abs(f32(mid[from] - v));
  for (let k = from + 1; k <= to; k++) {
    const d = Math.abs(f32(mid[k] - v));
    if (d < bestD) {
      best = k;
      bestD = d;
    }
  }
  return best;
}

/** The head's input for one grid and what placing cells in its slots needs. */
export type AxialFeatures = {
  /** [R * C, d + 7] */
  gridFeats: Float32Array;
  rowMid: Float32Array;
  colMid: Float32Array;
  /** x / y of a point in the table box, as a fraction of it (f32) */
  nx: (v: number) => number;
  ny: (v: number) => number;
};

/**
 * Each unit's embedding (`logits.x`) averaged into its centre `(r, c)` slot of the grid, with
 * the slot's band box. Null when the grid is too small or too big for the head, or the logits
 * carry no embeddings.
 */
export function axialGridFeatures(
  d: number,
  logits: Logits,
  units: readonly DUnit[],
  group: readonly number[],
  grid: Grid
): AxialFeatures | null {
  const { n_rows: nRows, n_cols: nCols } = grid;
  if (
    nRows < 2 ||
    nCols < 2 ||
    nRows > MAX_ROWS ||
    nCols > MAX_COLS ||
    logits.x.length < logits.n * d
  ) {
    return null;
  }
  let tx0 = Infinity;
  let ty0 = Infinity;
  let tx1 = -Infinity;
  let ty1 = -Infinity;
  for (const i of group) {
    const b = units[i].bx;
    tx0 = Math.min(tx0, b[0]);
    ty0 = Math.min(ty0, b[1]);
    tx1 = Math.max(tx1, b[2]);
    ty1 = Math.max(ty1, b[3]);
  }
  const tw = Math.max(tx1 - tx0, 1);
  const th = Math.max(ty1 - ty0, 1);
  const nx = (v: number): number => f32(Math.min(Math.max((v - tx0) / tw, 0), 1));
  const ny = (v: number): number => f32(Math.min(Math.max((v - ty0) / th, 0), 1));

  const rowLo = new Float32Array(nRows).fill(Infinity);
  const rowHi = new Float32Array(nRows).fill(-Infinity);
  const colLo = new Float32Array(nCols).fill(Infinity);
  const colHi = new Float32Array(nCols).fill(-Infinity);
  for (const c of grid.cells) {
    if (c.r0 === c.r1 && c.r0 < nRows) {
      rowLo[c.r0] = Math.min(rowLo[c.r0], ny(c.bx[1]));
      rowHi[c.r0] = Math.max(rowHi[c.r0], ny(c.bx[3]));
    }
    if (c.c0 === c.c1 && c.c0 < nCols) {
      colLo[c.c0] = Math.min(colLo[c.c0], nx(c.bx[0]));
      colHi[c.c0] = Math.max(colHi[c.c0], nx(c.bx[2]));
    }
  }
  fillBands(rowLo, rowHi);
  fillBands(colLo, colHi);
  const rowMid = rowLo.map((lo, r) => f32(0.5 * f32(lo + rowHi[r])));
  const colMid = colLo.map((lo, c) => f32(0.5 * f32(lo + colHi[c])));

  const cellDim = d + CELL_EXTRA;
  const total = nRows * nCols;
  const gridFeats = new Float32Array(total * cellDim);
  const cnt = new Uint32Array(total);
  for (const ui of group) {
    const b = units[ui].bx;
    const r = nearest(rowMid, ny(0.5 * (b[1] + b[3])), 0, nRows - 1);
    const c = nearest(colMid, nx(0.5 * (b[0] + b[2])), 0, nCols - 1);
    const slot = r * nCols + c;
    const dst = slot * cellDim;
    for (let k = 0; k < d; k++) {
      gridFeats[dst + k] = f32(gridFeats[dst + k] + logits.x[ui * d + k]);
    }
    cnt[slot] += 1;
  }
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      const slot = r * nCols + c;
      const dst = slot * cellDim;
      if (cnt[slot] > 0) {
        const inv = f32(1 / cnt[slot]);
        for (let k = 0; k < d; k++) gridFeats[dst + k] = f32(gridFeats[dst + k] * inv);
        gridFeats[dst + d] = 1;
      }
      gridFeats[dst + d + 1] = colLo[c];
      gridFeats[dst + d + 2] = rowLo[r];
      gridFeats[dst + d + 3] = colHi[c];
      gridFeats[dst + d + 4] = rowHi[r];
      gridFeats[dst + d + 5] = f32(colHi[c] - colLo[c]);
      gridFeats[dst + d + 6] = f32(rowHi[r] - rowLo[r]);
    }
  }
  return { gridFeats, rowMid, colMid, nx, ny };
}

/**
 * Refine an unruled table's cell spans (`rowspan`/`colspan`) using `TableNet`'s embedded 2D
 * axial grid head. Keeps `decodeGrid`'s row/col bands, places each unit into its center
 * `(r, c)` slot (matching training), predicts `(merge_r, merge_d, hdr)`, and applies greedy
 * strictly-rectangular merging. Null when the grid or the model is unsuited (the caller keeps
 * the decoder's grid).
 */
export function refineGridAxial(
  net: TableNet,
  logits: Logits,
  units: readonly DUnit[],
  group: readonly number[],
  grid: Grid
): Grid | null {
  const { n_rows: nRows, n_cols: nCols } = grid;
  const feats = axialGridFeatures(net.cfg.d, logits, units, group, grid);
  if (feats === null) return null;
  const { gridFeats, rowMid, colMid, nx, ny } = feats;
  const out = axialGrid(net, gridFeats, nRows, nCols);
  if (out === null) return null;
  const [mergeR, mergeD] = out;

  // Each non-empty decode_grid cell's single (r, c) slot: exact when r0==r1 / c0==c1, else the
  // nearest band centre within [r0..=r1] x [c0..=c1] when decode_grid already spanned it.
  const cellSlots = grid.cells.map((cell): [number, number] | null => {
    if (trim(cell.text) === "") return null;
    const rLo = Math.min(cell.r0, nRows - 1);
    const rHi = Math.max(Math.min(cell.r1, nRows - 1), rLo);
    const cLo = Math.min(cell.c0, nCols - 1);
    const cHi = Math.max(Math.min(cell.c1, nCols - 1), cLo);
    const sr = rLo === rHi ? rLo : nearest(rowMid, ny(0.5 * (cell.bx[1] + cell.bx[3])), rLo, rHi);
    const sc = cLo === cHi ? cLo : nearest(colMid, nx(0.5 * (cell.bx[0] + cell.bx[2])), cLo, cHi);
    return [sr, sc];
  });
  return mergeSlots(grid, cellSlots, mergeR, mergeD);
}

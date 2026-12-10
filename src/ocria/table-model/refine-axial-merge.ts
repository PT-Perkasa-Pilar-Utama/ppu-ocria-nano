// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/mod.rs `refine_grid_axial`, merge step (crates-v2.23.3, Apache-2.0): greedy rectangular merging of grid slots.

// The merge thresholds are upstream's defaults for LITEPARSE_AXIAL_MR_TH and _MD_TH; see
// refine-axial.ts.

import { f32, totalCmp } from "../rust.js";
import type { Box4 } from "./units.js";
import { readingOrder } from "./decode-link.js";
import type { Grid, GridCell } from "./types.js";

/** A merge edge is taken when the head's logit passes this (right: merge_r, down: merge_d). */
const MERGE_R_TH = f32(3);
const MERGE_D_TH = f32(99);

/** A rectangle of slots: first row, last row, first column, last column, slot count (0: absorbed). */
type Comp = [number, number, number, number, number];

/** `[weight, slot a, slot b]`. */
type Edge = [number, number, number];

/** Grow rectangles over the slots along the head's merge edges, strongest first. */
function mergeComps(
  nRows: number,
  nCols: number,
  owner: number[],
  comps: Comp[],
  compOcc: boolean[],
  mergeR: Float32Array,
  mergeD: Float32Array
): void {
  const edges: Edge[] = [];
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols - 1; c++) {
      const w = mergeR[r * (nCols - 1) + c];
      if (w > MERGE_R_TH) edges.push([w, r * nCols + c, r * nCols + c + 1]);
    }
  }
  for (let r = 0; r < nRows - 1; r++) {
    for (let c = 0; c < nCols; c++) {
      const w = mergeD[r * nCols + c];
      if (w > MERGE_D_TH) edges.push([w, r * nCols + c, (r + 1) * nCols + c]);
    }
  }
  edges.sort((a, b) => totalCmp(b[0], a[0]));
  for (const [, a, b] of edges) {
    const ca = owner[a];
    const cb = owner[b];
    if (ca === cb || (compOcc[ca] && compOcc[cb])) continue;
    const [ar0, ar1, ac0, ac1, an] = comps[ca];
    const [br0, br1, bc0, bc1, bn] = comps[cb];
    const sameRows = ar0 === br0 && ar1 === br1 && (ac1 + 1 === bc0 || bc1 + 1 === ac0);
    const sameCols = ac0 === bc0 && ac1 === bc1 && (ar1 + 1 === br0 || br1 + 1 === ar0);
    if (!sameRows && !sameCols) continue;
    comps[ca] = [
      Math.min(ar0, br0),
      Math.max(ar1, br1),
      Math.min(ac0, bc0),
      Math.max(ac1, bc1),
      an + bn,
    ];
    compOcc[ca] = compOcc[ca] || compOcc[cb];
    comps[cb][4] = 0;
    for (let r = br0; r <= br1; r++) {
      for (let c = bc0; c <= bc1; c++) owner[r * nCols + c] = ca;
    }
  }
}

/** The decoder cells of one merged rectangle as one cell: texts in reading order, boxes united. */
function mergedCell(
  grid: Grid,
  cis: readonly number[],
  rect: readonly [number, number, number, number]
): GridCell {
  const [r0, r1, c0, c1] = rect;
  if (cis.length === 1) {
    const src = grid.cells[cis[0]];
    return { r0, c0, r1, c1, text: src.text, bx: [...src.bx] };
  }
  const boxes: Box4[] = cis.map((i) => grid.cells[i].bx);
  const text = readingOrder(boxes)
    .map((k) => grid.cells[cis[k]].text)
    .join(" ");
  const bx: Box4 = [Infinity, Infinity, -Infinity, -Infinity];
  for (const i of cis) {
    const p = grid.cells[i].bx;
    bx[0] = Math.min(bx[0], p[0]);
    bx[1] = Math.min(bx[1], p[1]);
    bx[2] = Math.max(bx[2], p[2]);
    bx[3] = Math.max(bx[3], p[3]);
  }
  return { r0, c0, r1, c1, text, bx };
}

/**
 * The grid after merging: each decoder cell sits in its slot, spans the decoder already found
 * are kept, and slots the head links (right or down) join into rectangles. `cellSlots[i]` is
 * cell `i`'s slot, null for an empty cell (dropped). Header rows stay the decoder's.
 */
export function mergeSlots(
  grid: Grid,
  cellSlots: ReadonlyArray<[number, number] | null>,
  mergeR: Float32Array,
  mergeD: Float32Array
): Grid {
  const { n_rows: nRows, n_cols: nCols } = grid;
  const total = nRows * nCols;
  const owner = Array.from({ length: total }, (_, i) => i);
  const comps: Comp[] = Array.from({ length: total }, (_, idx): Comp => {
    const r = Math.floor(idx / nCols);
    const c = idx % nCols;
    return [r, r, c, c, 1];
  });
  const compOcc: boolean[] = Array.from({ length: total }, () => false);
  // seed rectangles from the decoder's existing spans
  cellSlots.forEach((slot, ci) => {
    if (slot === null) return;
    const [sr, sc] = slot;
    const cell = grid.cells[ci];
    const r0 = Math.min(cell.r0, nRows - 1);
    const r1 = Math.max(Math.min(cell.r1, nRows - 1), r0);
    const c0 = Math.min(cell.c0, nCols - 1);
    const c1 = Math.max(Math.min(cell.c1, nCols - 1), c0);
    if (r0 === r1 && c0 === c1) {
      compOcc[sr * nCols + sc] = true;
      return;
    }
    // only when every slot in the rectangle is still a free singleton
    let ok = true;
    for (let r = r0; r <= r1 && ok; r++) {
      for (let c = c0; c <= c1; c++) {
        const idx = r * nCols + c;
        if (owner[idx] !== idx || compOcc[idx]) {
          ok = false;
          break;
        }
      }
    }
    if (!ok) {
      compOcc[sr * nCols + sc] = true;
      return;
    }
    const root = r0 * nCols + c0;
    comps[root] = [r0, r1, c0, c1, (r1 - r0 + 1) * (c1 - c0 + 1)];
    compOcc[root] = true;
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const idx = r * nCols + c;
        if (idx !== root) {
          owner[idx] = root;
          comps[idx][4] = 0;
        }
      }
    }
  });
  mergeComps(nRows, nCols, owner, comps, compOcc, mergeR, mergeD);

  // the decoder's exact cell -> slot assignment, collected into the merged rectangles
  const compToIdx: number[] = Array.from({ length: total }, () => -1);
  const rects: Array<[number, number, number, number]> = [];
  comps.forEach(([r0, r1, c0, c1, sz], cid) => {
    if (sz > 0) {
      compToIdx[cid] = rects.length;
      rects.push([r0, r1, c0, c1]);
    }
  });
  const buckets: number[][] = rects.map(() => []);
  cellSlots.forEach((slot, ci) => {
    if (slot === null) return;
    const bi = compToIdx[owner[slot[0] * nCols + slot[1]]];
    if (bi >= 0 && bi < buckets.length) buckets[bi].push(ci);
  });
  const cells: GridCell[] = [];
  rects.forEach((rect, k) => {
    if (buckets[k].length > 0) cells.push(mergedCell(grid, buckets[k], rect));
  });
  cells.sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0);
  return { cells, head_rows: [...grid.head_rows], n_rows: nRows, n_cols: nCols };
}

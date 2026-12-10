// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/decode.rs `split_row_stacks` (crates-v2.23.3, Apache-2.0): row labels read as one cell.

import { trimEnd } from "../rust.js";
import { continues } from "./decode-fold.js";
import type { DUnit } from "./decode.js";
import type { Logits } from "./net.js";
import { logitNode } from "./net.js";
import type { Box4 } from "./units.js";

/** The grid's cells as groups of unit positions, with each cell's box, rows and columns (all mutated in place). */
export type CellLayout = {
  cells: number[][];
  cb: Box4[];
  /** the cells in each row */
  rows: number[][];
  /** the rows each cell spans */
  rIn: number[][];
  /** the columns each cell spans */
  cIn: number[][];
};

/**
 * Each spanned row's centre, from its one-row cells in other columns; null when a row has none.
 */
function rowCentres(L: CellLayout, c: number): number[] | null {
  const out: number[] = [];
  for (const r of L.rIn[c]) {
    const ys = L.rows[r]
      .filter((o) => o !== c && L.rIn[o].length === 1)
      .filter((o) => L.cIn[o].every((q) => !L.cIn[c].includes(q)))
      .map((o) => (L.cb[o][1] + L.cb[o][3]) / 2);
    if (ys.length === 0) return null;
    out.push(ys.reduce((s, y) => s + y, 0) / ys.length);
  }
  return out;
}

/**
 * Split a cell the model read as one wrapped cell when each of its lines sits on its own row: a
 * row-label column with no rules between rows ("Emilia-Romagna" / "Friuli-Venezia Giulia",
 * issue #692) can score as one cell, which then spans the two value rows. A wrapped cell's next
 * line has no row of its own; here every line lines up with cells in other columns, so each line
 * is the label of that row. Each row must also fill the next column (a group label's sub-rows
 * don't), and a phrase broken across lines or header lines stay whole.
 */
export function splitRowStacks(
  units: readonly DUnit[],
  idx: readonly number[],
  l: Logits,
  L: CellLayout
): void {
  const { cells, cb, rows, rIn, cIn } = L;
  const ub = (i: number): Box4 => units[idx[i]].bx;
  // the cells appended below are not visited (`0..cells.len()` is fixed at the start)
  const n0 = cells.length;
  for (let c = 0; c < n0; c++) {
    const n = rIn[c].length;
    if (n < 2 || cells[c].length !== n || cells[c].some((i) => logitNode(l, idx[i], 1) > 0)) {
      continue;
    }
    // every spanned row has its own cell in the next column: a group label over its sub-rows
    // ("Demographic" / "Information" beside "Age (mean (SD))" / "") leaves a gap there
    const next = cIn[c].reduce((m, q) => Math.max(m, q), -1) + 1;
    if (
      !rIn[c].every((r) =>
        rows[r].some((o) => o !== c && rIn[o].length === 1 && cIn[o].includes(next))
      )
    ) {
      continue;
    }
    const centres = rowCentres(L, c);
    if (centres === null) continue;
    // every line on a different row, close to that row's centre
    const lineRow: number[] = [];
    for (const i of cells[c]) {
      const b = ub(i);
      const y = (b[1] + b[3]) / 2;
      const h = b[3] - b[1];
      // `min_by` keeps the first of equal minima
      let k = 0;
      for (let a = 1; a < n; a++) {
        if (Math.abs(centres[a] - y) < Math.abs(centres[k] - y)) k = a;
      }
      if (Math.abs(centres[k] - y) > 0.35 * h || lineRow.includes(k)) break;
      lineRow.push(k);
    }
    if (lineRow.length !== n) continue;
    // a phrase or list broken across the lines ("rs2228099," / "rs4379678", "Annual" /
    // "household", "...implementation;" / "Electoral rules") is one cell spanning the rows,
    // however its lines fall
    const byY = [...cells[c]].sort((a, b) => ub(a)[1] - ub(b)[1]);
    let broken = false;
    for (let w = 0; w + 1 < byY.length; w++) {
      const above = units[idx[byY[w]]].text;
      if (trimEnd(above).endsWith(";") || continues(above, units[idx[byY[w + 1]]].text)) {
        broken = true;
        break;
      }
    }
    if (broken) continue;
    const group = cells[c];
    const rowOfLine = lineRow.map((k) => rIn[c][k]);
    group.forEach((i, j) => {
      const r = rowOfLine[j];
      let t = c;
      if (j === 0) {
        cells[c] = [i];
      } else {
        cells.push([i]);
        cb.push([0, 0, 0, 0]);
        rIn.push([]);
        cIn.push([...cIn[c]]);
        t = cells.length - 1;
      }
      cb[t] = [...ub(i)];
      if (t !== c) {
        rows[r].push(t);
        rIn[t] = [r];
      } else {
        for (const rr of rIn[c]) {
          if (rr !== r) rows[rr] = rows[rr].filter((o) => o !== c);
        }
      }
    });
    rIn[c] = [rowOfLine[0]];
  }
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/decode.rs `Grid::merge_unruled_rows` (crates-v2.23.3, Apache-2.0): rows a ruled table draws as one.

import type { Rule } from "./grid-lattice-rules.js";
import type { Grid, GridCell } from "./types.js";

/** The columns of row `r` that hold text, ascending. */
function filledCols(cells: readonly GridCell[], r: number): number[] {
  const cols = new Set<number>();
  for (const c of cells) {
    if (c.r0 > r || r > c.r1 || c.text === "") continue;
    for (let q = c.c0; q <= c.c1; q++) cols.add(q);
  }
  return [...cols].sort((a, b) => a - b);
}

/**
 * Merge rows a ruled table draws as one: when most row boundaries carry a horizontal rule
 * across the table, a boundary without one is a wrapped cell's next line (a tall SWOT cell
 * read as 35 rows, "подметание территории ... 1 раз в" / "сутки" split in two). `hRules`
 * are `[y, x0, x1]` in the frame of the cell boxes.
 */
export function mergeUnruledRows(grid: Grid, hRules: ReadonlyArray<Rule>): void {
  if (grid.n_rows < 3 || hRules.length === 0) return;
  const x0 = grid.cells.reduce((m, c) => Math.min(m, c.bx[0]), Infinity);
  const x1 = grid.cells.reduce((m, c) => Math.max(m, c.bx[2]), -Infinity);
  const width = Math.max(x1 - x0, 1);
  // each row's ink band, from its one-row cells
  const band: Array<[number, number]> = Array.from({ length: grid.n_rows }, () => [
    Infinity,
    -Infinity,
  ]);
  for (const c of grid.cells) {
    if (c.r0 !== c.r1 || c.text === "") continue;
    band[c.r0] = [Math.min(band[c.r0][0], c.bx[1]), Math.max(band[c.r0][1], c.bx[3])];
  }
  if (band.some((b) => !Number.isFinite(b[0]))) return;
  const ruled = Array.from({ length: grid.n_rows - 1 }, (_, r) => {
    const [lo, hi] = [band[r][1] - 2, band[r + 1][0] + 2];
    return hRules.some(([y, a, b]) => {
      const cover = Math.max(Math.min(x1, b) - Math.max(x0, a), 0);
      return y >= lo && y <= hi && cover >= 0.5 * width;
    });
  });
  const nRuled = ruled.filter(Boolean).length;
  if (nRuled < 2 || nRuled * 5 < ruled.length * 3 || nRuled === ruled.length) return;
  // a rule-less boundary folds only a continuation line: the row below starts with an empty
  // first column, fills at most half the columns, or fills columns the row above left
  // empty; two complete records (a table ruled every other row) stay apart, as do header rows
  const fold = ruled.map((isRuled, r) => {
    if (isRuled || grid.head_rows.includes(r) || grid.head_rows.includes(r + 1)) return false;
    const [a, b] = [filledCols(grid.cells, r), filledCols(grid.cells, r + 1)];
    const overlap = b.filter((q) => a.includes(q)).length;
    return !b.includes(0) || b.length * 2 <= grid.n_cols || overlap <= 1;
  });
  if (!fold.some(Boolean)) return;
  const map: number[] = Array.from({ length: grid.n_rows }, () => 0);
  for (let r = 1; r < grid.n_rows; r++) map[r] = map[r - 1] + (fold[r - 1] ? 0 : 1);
  const merged: GridCell[] = [];
  const cells = grid.cells;
  cells.sort((a, b) => a.c0 - b.c0 || a.bx[1] - b.bx[1]);
  for (const c of cells) {
    c.r0 = map[c.r0];
    c.r1 = map[c.r1];
    const m = merged.find((q) => q.c0 === c.c0 && q.r0 <= c.r1 && c.r0 <= q.r1);
    if (m === undefined) {
      merged.push(c);
      continue;
    }
    if (c.text !== "") {
      if (m.text !== "") m.text += " ";
      m.text += c.text;
    }
    m.r0 = Math.min(m.r0, c.r0);
    m.r1 = Math.max(m.r1, c.r1);
    m.c1 = Math.max(m.c1, c.c1);
    m.bx = [
      Math.min(m.bx[0], c.bx[0]),
      Math.min(m.bx[1], c.bx[1]),
      Math.max(m.bx[2], c.bx[2]),
      Math.max(m.bx[3], c.bx[3]),
    ];
  }
  merged.sort((a, b) => a.r0 - b.r0 || a.c0 - b.c0);
  grid.cells = merged;
  // `dedup` drops consecutive duplicates only
  const head: number[] = [];
  for (const r of grid.head_rows.map((q) => map[q])) {
    if (head[head.length - 1] !== r) head.push(r);
  }
  grid.head_rows = head;
  grid.n_rows = map[grid.n_rows - 1] + 1;
}

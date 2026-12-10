// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/decode.rs `Grid::lattice` (crates-v2.23.3, Apache-2.0): the lattice's cells.

import { chars, trim } from "../rust.js";
import { cellOrder } from "./decode-link.js";
import type { LatticeFrame } from "./grid-lattice-rules.js";
import type { Piece } from "./grid-lattice-pieces.js";
import type { Grid, GridCell } from "./types.js";
import type { Box4 } from "./units.js";

/** A component of joined slots: its first row, first column, last row, last column. */
export type SlotSpan = [number, number, number, number];

const CJK = /^[぀-ヿ㐀-䶿一-鿿가-힯＀-￯]$/u;

/** A cell's text and box from its pieces: lines top to bottom, pieces left to right within a line. */
function cellOf(pieces: readonly Piece[], ms: readonly number[]): [string, Box4] {
  const boxes = ms.map((i) => pieces[i].bx);
  // a raised "(*)" is part of its line; a CJK line wrapped inside the cell joins without a space
  let text = "";
  for (const j of cellOrder(boxes)) {
    const t = trim(pieces[ms[j]].text);
    const last = chars(text).at(-1);
    const first = chars(t)[0];
    const bothCjk = last !== undefined && first !== undefined && CJK.test(last) && CJK.test(first);
    if (text !== "" && !bothCjk) text += " ";
    text += t;
  }
  const bx: Box4 = [Infinity, Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    bx[0] = Math.min(bx[0], b[0]);
    bx[1] = Math.min(bx[1], b[1]);
    bx[2] = Math.max(bx[2], b[2]);
    bx[3] = Math.max(bx[3], b[3]);
  }
  return [text, bx];
}

/** The new index range of the used slots among `a..=b`, or null when none is used. */
function firstUsed(
  a: number,
  b: number,
  used: readonly boolean[],
  map: readonly number[]
): [number, number] | null {
  let lo = -1;
  let hi = -1;
  for (let k = a; k <= b; k++) {
    if (!used[k]) continue;
    if (lo < 0) lo = k;
    hi = k;
  }
  return lo < 0 ? null : [map[lo], map[hi]];
}

/**
 * The lattice's cells: each component of slots over the used rows and columns, with the text of
 * its pieces (an empty one spans its slots' box). Header rows are the lattice rows inside the
 * model's header band. `span` is read in the order its components were first met; the cells are
 * ordered by their slots, so that order does not reach the output.
 */
export function latticeCells(
  grid: Grid,
  frame: LatticeFrame,
  pieces: readonly Piece[],
  span: ReadonlyMap<number, SlotSpan>,
  members: ReadonlyMap<number, number[]>,
  used: {
    rows: readonly boolean[];
    cols: readonly boolean[];
    rmap: readonly number[];
    cmap: readonly number[];
  },
  size: { nRows: number; nCols: number }
): Grid {
  const { xs, ys } = frame;
  // header band: the model's header rows
  let headBand: [number, number] | null = null;
  for (const c of grid.cells) {
    if (!grid.head_rows.includes(c.r0) || trim(c.text) === "") continue;
    headBand =
      headBand === null
        ? [c.bx[1], c.bx[3]]
        : [Math.min(headBand[0], c.bx[1]), Math.max(headBand[1], c.bx[3])];
  }
  const cells: GridCell[] = [];
  const head: number[] = [];
  const keys = [...span.keys()];
  const lex = (k: number): SlotSpan => span.get(k) ?? [0, 0, 0, 0];
  keys.sort((a, b) => {
    const [x, y] = [lex(a), lex(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || x[3] - y[3];
  });
  for (const k of keys) {
    const [r0, c0, r1, c1] = lex(k);
    const rr = firstUsed(r0, r1, used.rows, used.rmap);
    if (rr === null) continue;
    const cc = firstUsed(c0, c1, used.cols, used.cmap);
    if (cc === null) continue;
    const ms = members.get(k);
    const slotBox: Box4 = [xs[c0][0], ys[r0][0], xs[c1 + 1][0], ys[r1 + 1][0]];
    const [text, bx] = ms === undefined ? ["", slotBox] : cellOf(pieces, ms);
    if (headBand !== null) {
      const cy = (ys[r0][0] + ys[r1 + 1][0]) / 2;
      if (headBand[0] <= cy && cy <= headBand[1] && !head.includes(rr[0])) head.push(rr[0]);
    }
    cells.push({ r0: rr[0], c0: cc[0], r1: rr[1], c1: cc[1], text, bx });
  }
  // header rows run from the top
  head.sort((a, b) => a - b);
  const headRows: number[] = [];
  for (const [k, r] of head.entries()) {
    if (k !== r) break;
    headRows.push(r);
  }
  return { cells, head_rows: headRows, n_rows: size.nRows, n_cols: size.nCols };
}

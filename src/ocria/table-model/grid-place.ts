// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/decode.rs `Grid::place_rotated`, `place_ocr` and `place_items` (crates-v2.23.3, Apache-2.0): text the model's units left out.

import { chars, isAlphabetic, totalCmp, trim } from "../rust.js";
import type { Box4, Unit } from "./units.js";
import type { Grid, GridCell } from "./types.js";

/** An item to place: its id, its page box, its text, and the order that joins several in one cell. */
type PlaceItem = [number, Box4, string, number];

const isFilled = (c: GridCell): boolean => trim(c.text) !== "";
const covering = (x: GridCell, r: number, c: number): boolean =>
  x.r0 <= r && r <= x.r1 && x.c0 <= c && c <= x.c1;

/**
 * Place `(id, page box, text, order)` items into the cells under them: the column whose span
 * (from its one-column filled cells) holds the item's centre, the row whose band it overlaps
 * most; only cells the model left empty (text over a filled cell belongs to a column the grid
 * lost), several items in one cell joined by `order`. Returns the ids placed.
 */
function placeItems(grid: Grid, items: readonly PlaceItem[]): number[] {
  const span = (
    pick: (c: GridCell) => number | null,
    n: number,
    lo: number,
    hi: number
  ): Array<[number, number]> => {
    const v: Array<[number, number]> = Array.from({ length: n }, () => [Infinity, -Infinity]);
    for (const c of grid.cells) {
      const k = pick(c);
      if (k !== null && k < n && isFilled(c))
        v[k] = [Math.min(v[k][0], c.bx[lo]), Math.max(v[k][1], c.bx[hi])];
    }
    return v;
  };
  const cols = span((c) => (c.c0 === c.c1 ? c.c0 : null), grid.n_cols, 0, 2);
  const rows = span((c) => (c.r0 === c.r1 ? c.r0 : null), grid.n_rows, 1, 3);
  const slots: Array<[[number, number], number, number]> = [];
  items.forEach(([, p, , order], k) => {
    const cx = (p[0] + p[2]) / 2;
    const c = cols.findIndex(([a, b]) => a <= cx && cx <= b);
    if (c < 0) return;
    const overlap = ([a, b]: readonly [number, number]): number =>
      Math.max(Math.min(b, p[3]) - Math.max(a, p[1]), 0);
    // `max_by` keeps the last of equal maxima
    let r = -1;
    rows.forEach((band, q) => {
      if (overlap(band) > 0 && (r < 0 || totalCmp(overlap(rows[r]), overlap(band)) <= 0)) r = q;
    });
    if (r < 0) return;
    slots.push([[r, c], order, k]);
  });
  slots.sort((a, b) => a[0][0] - b[0][0] || a[0][1] - b[0][1] || totalCmp(a[1], b[1]));
  // only into cells the model left empty: rotated text over a cell that holds text belongs
  // to a column the grid lost, and stays out of the table
  const filled = grid.cells.map(isFilled);
  const placed: number[] = [];
  for (const [[r, c], , k] of slots) {
    const [id, p, text] = items[k];
    const t = trim(text);
    if (grid.cells.some((x, q) => filled[q] === true && covering(x, r, c))) continue;
    let at = grid.cells.findIndex((x) => covering(x, r, c));
    if (at < 0) {
      grid.cells.push({ r0: r, c0: c, r1: r, c1: c, text: "", bx: [...p] });
      at = grid.cells.length - 1;
    }
    const cell = grid.cells[at];
    if (!isFilled(cell)) {
      cell.text = t;
      cell.bx = [...p];
    } else {
      cell.text = `${trim(cell.text)} ${t}`;
      cell.bx = [
        Math.min(cell.bx[0], p[0]),
        Math.min(cell.bx[1], p[1]),
        Math.max(cell.bx[2], p[2]),
        Math.max(cell.bx[3], p[3]),
      ];
    }
    placed.push(id);
  }
  return placed;
}

/**
 * Rotated text inside an upright table (column headers set sideways, "Ezzitounna" /
 * "La Manouba" over narrow columns) is left out of the model's units; each such unit
 * fills the cell under it if the model left that cell empty (`placeItems`), its
 * lines in reading order (text running up stacks left to right). Returns the units placed.
 */
export function placeRotated(
  grid: Grid,
  units: readonly Unit[],
  minor: readonly boolean[]
): number[] {
  const items: PlaceItem[] = [];
  units.forEach((u, i) => {
    // header words, not stray sideways digits and punctuation
    if (!minor[i] || u.q === 0 || chars(u.text).filter(isAlphabetic).length < 3) return;
    const cx = (u.pbox[0] + u.pbox[2]) / 2;
    items.push([i, u.pbox, u.text, u.q === 3 ? -cx : cx]);
  });
  return placeItems(grid, items);
}

/**
 * OCR text inside a table on a page with a text layer (a column drawn as outlines or
 * pictures: "10 kW" beside native "5 | YES | 3977") is not among the model's units; each
 * item fills the empty cell under it (`placeItems`). Returns the items placed.
 */
export function placeOcr(grid: Grid, ocrItems: ReadonlyArray<readonly [Box4, string]>): number[] {
  // only a column the text layer leaves (almost) empty below its header: OCR text over a
  // table whose box takes in a chart (axis ticks, a legend) must not scatter into the gaps
  // of columns that hold native text
  const body: number[] = [];
  for (let r = 0; r < grid.n_rows; r++) {
    if (!grid.head_rows.includes(r)) body.push(r);
  }
  const emptyCol = Array.from({ length: grid.n_cols }, (_, c) => {
    const filled = body.filter((r) =>
      grid.cells.some((x) => covering(x, r, c) && isFilled(x))
    ).length;
    return body.length > 0 && filled * 5 <= body.length;
  });
  if (!emptyCol.some(Boolean)) return [];
  const before = grid.cells.map(isFilled);
  const items = ocrItems.map(([b, t], i): PlaceItem => [i, [...b], t, b[0]]);
  const placed = placeItems(grid, items);
  const inEmptyCol = (c: GridCell): boolean => {
    for (let q = c.c0; q <= c.c1; q++) {
      if (emptyCol[q] === true) return true;
    }
    return false;
  };
  // undo what landed outside the empty columns
  grid.cells.forEach((c, k) => {
    if (before[k] !== true && isFilled(c) && !inEmptyCol(c)) c.text = "";
  });
  return placed.filter((i) => {
    const b = items[i][1];
    const cx = (b[0] + b[2]) / 2;
    return grid.cells.some((c) => isFilled(c) && c.bx[0] <= cx && cx <= c.bx[2] && inEmptyCol(c));
  });
}

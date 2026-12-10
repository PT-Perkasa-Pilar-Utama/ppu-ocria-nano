// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/decode.rs `Grid::lattice` (crates-v2.23.3, Apache-2.0): the grid of a fully ruled table.

import type { DUnit } from "./decode.js";
import { isNumber } from "./decode-fold.js";
import { covers, latticeFrame } from "./grid-lattice-rules.js";
import type { LatticeFrame, Rule } from "./grid-lattice-rules.js";
import { latticeCells } from "./grid-lattice-cells.js";
import type { SlotSpan } from "./grid-lattice-cells.js";
import { latticePieces, linesOf } from "./grid-lattice-pieces.js";
import type { Piece } from "./grid-lattice-pieces.js";
import type { Grid } from "./types.js";
import type { Box4, UnitWord } from "./units.js";

function root(p: number[], start: number): number {
  let k = start;
  while (p[k] !== k) {
    p[k] = p[p[k]];
    k = p[k];
  }
  return k;
}

function join(p: number[], a: number, b: number): void {
  const [ra, rb] = [root(p, a), root(p, b)];
  if (ra !== rb) p[Math.max(ra, rb)] = Math.min(ra, rb);
}

/** The slot (row, column) holding a box's centre. */
function slotOf(f: LatticeFrame, b: Box4): [number, number] | null {
  const [cx, cy] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const r = f.ys.findIndex((y, k) => k + 1 < f.ys.length && y[0] <= cy && cy <= f.ys[k + 1][0]);
  const c = f.xs.findIndex((x, k) => k + 1 < f.xs.length && x[0] <= cx && cx <= f.xs[k + 1][0]);
  return r < 0 || c < 0 ? null : [r, c];
}

/**
 * Slots joined where the rule between them is (mostly) missing. A missing vertical rule between
 * two slots that both hold their own text, with no text running across it, is a rule the render
 * didn't catch (coloured, faint), not a spanned cell. The same goes for a missing horizontal
 * segment in a column with no row line at all (a column drawn as one box, the row lines stopping
 * at its edge); elsewhere a missing segment is a spanned cell.
 */
function joinedSlots(f: LatticeFrame, pieces: readonly Piece[]): number[] {
  const { xs, ys } = f;
  const [nr, nc] = [ys.length - 1, xs.length - 1];
  const occupied: boolean[] = Array.from({ length: nr * nc }, () => false);
  const crossed: boolean[] = [...occupied]; // boundary right of slot (r, c) has text across it
  const crossedH: boolean[] = [...occupied]; // boundary below slot (r, c) has text across it
  for (const { bx: b } of pieces) {
    const s = slotOf(f, b);
    if (s === null) continue;
    const [r, c] = s;
    occupied[r * nc + c] = true;
    for (let k = 1; k < nc; k++) {
      if (b[0] < xs[k][0] && xs[k][0] < b[2]) crossed[r * nc + k - 1] = true;
    }
    for (let k = 1; k < nr; k++) {
      if (b[1] < ys[k][0] && ys[k][0] < b[3]) crossedH[(k - 1) * nc + c] = true;
    }
  }
  const boxCol = Array.from({ length: nc }, (_, c) => {
    for (let k = 1; k < nr; k++) {
      if (covers(ys[k][1], xs[c][0], xs[c + 1][0]) >= 0.5) return false;
    }
    return true;
  });
  const parent = Array.from({ length: nr * nc }, (_, k) => k);
  for (let r = 0; r < nr; r++) {
    for (let c = 0; c < nc; c++) {
      if (
        c + 1 < nc &&
        !(occupied[r * nc + c] && occupied[r * nc + c + 1] && !crossed[r * nc + c]) &&
        covers(xs[c + 1][1], ys[r][0], ys[r + 1][0]) < 0.5
      ) {
        join(parent, r * nc + c, r * nc + c + 1);
      }
      if (
        r + 1 < nr &&
        !(
          boxCol[c] &&
          occupied[r * nc + c] &&
          occupied[(r + 1) * nc + c] &&
          !crossedH[r * nc + c]
        ) &&
        covers(ys[r + 1][1], xs[c][0], xs[c + 1][0]) < 0.5
      ) {
        join(parent, r * nc + c, (r + 1) * nc + c);
      }
    }
  }
  return parent;
}

/** Each component's slots as a span, in the order the components are first met; null unless each is a rectangle. */
function componentSpans(parent: number[], nr: number, nc: number): Map<number, SlotSpan> | null {
  const span = new Map<number, SlotSpan>();
  for (let r = 0; r < nr; r++) {
    for (let c = 0; c < nc; c++) {
      const k = root(parent, r * nc + c);
      const e = span.get(k) ?? [r, c, r, c];
      span.set(k, [Math.min(e[0], r), Math.min(e[1], c), Math.max(e[2], r), Math.max(e[3], c)]);
    }
  }
  for (const [k, [r0, c0, r1, c1]] of span) {
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (root(parent, r * nc + c) !== k) return null;
      }
    }
  }
  return span;
}

/**
 * Each piece goes to the component holding its centre. Null when a centre is outside every slot
 * or more than a tenth of the pieces straddle a rule of their component's boundary.
 */
function assignPieces(
  f: LatticeFrame,
  pieces: readonly Piece[],
  parent: number[],
  span: ReadonlyMap<number, SlotSpan>,
  nc: number
): Map<number, number[]> | null {
  const { xs, lh } = f;
  const members = new Map<number, number[]>();
  let straddle = 0;
  for (const [i, { bx: b }] of pieces.entries()) {
    const s = slotOf(f, b);
    if (s === null) return null;
    const k = root(parent, s[0] * nc + s[1]);
    const [, c0, , c1] = span.get(k) ?? [0, 0, 0, 0];
    const cut = [...xs.slice(c0 + 1, c1 + 1), xs[c0], xs[c1 + 1]];
    if (
      cut.some(
        ([x, iv]) => b[0] + 0.3 * lh < x && x < b[2] - 0.3 * lh && covers(iv, b[1], b[3]) > 0.5
      )
    ) {
      straddle += 1;
    }
    members.set(k, [...(members.get(k) ?? []), i]);
  }
  return straddle * 10 > pieces.length ? null : members;
}

/**
 * Rows the rules don't draw: a cell stacking two or more lines that are each a number (numbers
 * don't wrap: those are rows), or a band whose filled cells all hold the same number of lines,
 * line for line (a header over the first data row with no rule between). True when either holds.
 *
 * Upstream iterates HashMaps here; the cells of a band are taken in the order their components
 * were first met (a deterministic stand-in). The band's leading cell is the last of the cells with
 * the most lines, as `max_by_key` picks, so a band whose equal-length cells disagree on their line
 * positions can read differently from upstream's hash order.
 */
function hasUndrawnRows(
  pieces: readonly Piece[],
  members: ReadonlyMap<number, number[]>,
  span: ReadonlyMap<number, SlotSpan>,
  lh: number
): boolean {
  const bands = new Map<number, number[][]>();
  for (const [k, ms] of members) {
    const ls = linesOf(pieces, ms, lh);
    if (ls.length >= 2 && ls.filter(([, t]) => isNumber(t)).length >= 2) return true;
    const [r0, , r1] = span.get(k) ?? [0, 0, 0, 0];
    const key = r0 * 1_000_000 + r1;
    bands.set(key, [...(bands.get(key) ?? []), ls.map(([y]) => y)]);
  }
  for (const cells of bands.values()) {
    // most of the band's cells (a marker column of one glyph per row aside): the multi-line
    // cell holding the most lines sets the pattern
    let lead: number[] | null = null;
    for (const ys of cells) {
      if (ys.length >= 2 && (lead === null || ys.length >= lead.length)) lead = ys;
    }
    if (lead === null) continue;
    const pattern = lead;
    const lockstep = cells.filter(
      (ys) =>
        ys.length === pattern.length && ys.every((y, q) => Math.abs(y - pattern[q]) < 0.5 * lh)
    ).length;
    if (cells.length >= 3 && lockstep >= 3 && lockstep * 4 >= cells.length * 3) return true;
  }
  return false;
}

/**
 * The grid of a fully ruled table, taken from its ruling lines ("lattice"): rows and columns
 * are the bands between consecutive horizontal / vertical rules over the table, a cell
 * boundary whose rule is missing joins the two cells (a spanned cell), and each unit goes to
 * the cell holding its centre. The model reads rules only as soft features, so it can still
 * split a wrapped cell into rows or fuse two cells a vertical rule separates; when the rules
 * enclose the table, they decide. Null when they don't: under 2x2 bands, units straddling a
 * rule, a mostly empty lattice (graph paper, form boxes), or a band holding several rows of
 * its own. Header rows are the lattice rows inside the model's header band.
 * `hRules` / `vRules` are `[pos, start, end]`; `words[i]` belongs to `units[i]`; `g` are the
 * table's units.
 */
export function lattice(
  grid: Grid,
  hRules: ReadonlyArray<Rule>,
  vRules: ReadonlyArray<Rule>,
  units: readonly DUnit[],
  words: ReadonlyArray<ReadonlyArray<UnitWord>>,
  g: readonly number[]
): Grid | null {
  if (g.length < 4) return null;
  const frame = latticeFrame(hRules, vRules, units, g);
  if (frame === null) return null;
  const [nr, nc] = [frame.ys.length - 1, frame.xs.length - 1];
  const pieces = latticePieces(frame.xs, frame.lh, units, words, g);
  const parent = joinedSlots(frame, pieces);
  const span = componentSpans(parent, nr, nc);
  if (span === null) return null;
  const members = assignPieces(frame, pieces, parent, span, nc);
  if (members === null || hasUndrawnRows(pieces, members, span, frame.lh)) return null;
  // keep rows / columns holding text
  const covered = (
    lo: (s: SlotSpan) => number,
    hi: (s: SlotSpan) => number,
    n: number
  ): boolean[] =>
    Array.from({ length: n }, (_, q) =>
      [...span].some(([k, s]) => lo(s) <= q && q <= hi(s) && members.has(k))
    );
  const rows = covered(
    (s) => s[0],
    (s) => s[2],
    nr
  );
  const cols = covered(
    (s) => s[1],
    (s) => s[3],
    nc
  );
  const prefix = (used: readonly boolean[]): number[] => {
    let n = 0;
    return used.map((u) => {
      const v = n;
      n += u ? 1 : 0;
      return v;
    });
  };
  const nRows = rows.filter(Boolean).length;
  const nCols = cols.filter(Boolean).length;
  // rules that explain fewer columns than the text shows aren't the table's grid
  if (nRows < 2 || nCols < 2 || nCols + 1 < grid.n_cols) return null;
  if (members.size * 10 < 3 * Math.min(span.size, nRows * nCols)) return null;
  return latticeCells(
    grid,
    frame,
    pieces,
    span,
    members,
    { rows, cols, rmap: prefix(rows), cmap: prefix(cols) },
    { nRows, nCols }
  );
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/markdown_layout/tables.rs (crates-v2.23.3, Apache-2.0): add_soft_row_lines, drop_soft_lines_in_prose.

import { chars, f32, isAlphabetic, isWhitespace, totalCmp, trim } from "../../../rust.js";
import type { ProjectedLine } from "../../../types/page.js";
import { TABLE_GRID_CLUSTER_PT } from "../grid-segments.js";
import type { HSeg } from "../grid-segments.js";
import { dedupClose, findBucket } from "./boundaries.js";

/**
 * Add the soft row lines (white-box edges, `RuleSegments::soft_hs`) that fall strictly inside
 * the grid and span most of one of its columns, then drop those that cut wrapped prose.
 * Mutates `ys`.
 */
export function addSoftRowLines(
  ys: number[],
  softHs: readonly HSeg[],
  xs: readonly number[],
  lines: readonly ProjectedLine[]
): void {
  // Soft lines only refine a grid the visible rules already make a table (two rows, two
  // columns), so they can't lift a ruled box over the row gates on their own.
  if (ys.length < 3 || xs.length < 3 || softHs.length === 0) return;
  const yLo = ys[0];
  const yHi = ys[ys.length - 1];
  const soft = softHs
    .filter((h) => h.y > f32(yLo + TABLE_GRID_CLUSTER_PT) && h.y < f32(yHi - TABLE_GRID_CLUSTER_PT))
    .filter((h) =>
      xs.some((x, k) => {
        if (k + 1 >= xs.length) return false;
        const w1 = xs[k + 1];
        const overlap = f32(Math.min(h.x_max, w1) - Math.max(h.x_min, x));
        return overlap >= f32(f32(0.8) * f32(w1 - x));
      })
    )
    .map((h) => h.y)
    .filter((y) => !ys.some((r) => Math.abs(f32(r - y)) <= TABLE_GRID_CLUSTER_PT));
  if (soft.length === 0) return;
  soft.sort(totalCmp);
  dedupClose(soft, TABLE_GRID_CLUSTER_PT);
  // [y, soft]: the grid's own lines are hard
  const all: Array<[number, boolean]> = ys.map((y): [number, boolean] => [y, false]);
  for (const y of soft) all.push([y, true]);
  all.sort((a, b) => totalCmp(a[0], b[0]));
  ys.splice(0, ys.length, ...dropSoftLinesInProse(all, xs, lines));
}

/**
 * Text of the line nearest to `y` inside (lo, hi), by column: the last line above or the
 * first below.
 */
function cellsNear(
  lines: readonly ProjectedLine[],
  xs: readonly number[],
  lo: number,
  hi: number,
  last: boolean
): string[] | null {
  let line: ProjectedLine | null = null;
  for (const l of lines) {
    const c = f32(l.bbox.y + f32(l.bbox.height * 0.5));
    if (!(c > lo && c < hi)) continue;
    if (line == null) line = l;
    // `max_by` keeps the last of equal maxima, `min_by` the first.
    else if (last ? totalCmp(l.bbox.y, line.bbox.y) >= 0 : totalCmp(l.bbox.y, line.bbox.y) < 0) {
      line = l;
    }
  }
  if (line == null) return null;
  const cols = Array.from({ length: xs.length - 1 }, () => "");
  for (const span of line.spans.filter((s) => trim(s.text) !== "")) {
    const c = findBucket(xs, f32(span.x + f32(span.width * 0.5)));
    if (c != null) {
      if (cols[c] !== "") cols[c] += " ";
      cols[c] += trim(span.text);
    }
  }
  return cols;
}

function isProse(t: string): boolean {
  const cs = chars(t);
  const visible = cs.filter((c) => !isWhitespace(c)).length;
  const letters = cs.filter((c) => isAlphabetic(c)).length;
  return letters >= 2 && letters * 10 >= visible * 7;
}

/**
 * Row lines in order, without the soft ones that cut prose. A white box per text line (Word's
 * per-line cell backgrounds) puts a soft line between every two lines of a paragraph; records
 * in a timetable get one too. A soft line goes when every cell the line below it fills is
 * mostly letters and has text above it, and when either side of it has no text. Times, codes
 * and figures fail the letters test, so record rows keep their lines; prose cells read as they
 * do without the white boxes.
 */
export function dropSoftLinesInProse(
  all: ReadonlyArray<[number, boolean]>,
  xs: readonly number[],
  lines: readonly ProjectedLine[]
): number[] {
  const out: number[] = [];
  for (let i = 0; i < all.length; i++) {
    const [y, soft] = all[i];
    const prev = out[out.length - 1];
    const next = all[i + 1];
    if (soft && prev !== undefined && next !== undefined) {
      // a soft line with no text on one side would only add an empty row
      const above = cellsNear(lines, xs, prev, y, true);
      const below = cellsNear(lines, xs, y, next[0], false);
      let wraps: boolean;
      if (above == null || below == null) {
        wraps = true;
      } else {
        const filled = below.map((_, c) => c).filter((c) => below[c] !== "");
        wraps = filled.length > 0 && filled.every((c) => isProse(below[c]) && above[c] !== "");
      }
      if (wraps) continue;
    }
    out.push(y);
  }
  return out;
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/markdown_layout/tables.rs (crates-v2.23.3, Apache-2.0): try_detect_gutter_table.

import { chars, f32, isUppercase, totalCmp, trim } from "../../../rust.js";
import { isAsciiDigit } from "../../../rust-extra.js";
import type { ProjectedLine } from "../../../types/page.js";
import { isBoldItem } from "../../../projection/style.js";
import type { Cell } from "../../block-types.js";
import { collapseWhitespace } from "../../paragraphs/index.js";
import type { SpanPiece, TableCell, TableRun } from "../types.js";
import { linesBbox, locatedCell } from "./cells.js";
import { TABLE_MIN_COLUMNS, TABLE_MIN_ROWS } from "./constants.js";
import { isAlphaDominant, tableRowsAdjacent } from "./tracks.js";

/** Fewest columns, and narrowest gutter between them, of a gutter table. */
export const GUTTER_TABLE_MIN_COLUMNS = 4;
export const GUTTER_TABLE_MIN_GAP_PT = 6.0;

type Column = [number, number];

/** Column intervals of `rows`, merged where they overlap or nearly touch. */
function gutterColumns(pieces: SpanPiece[][], rows: readonly number[]): Column[] {
  const spans: Column[] = rows.flatMap((k) =>
    pieces[k].map((p): Column => [p.x, Math.max(p.end_x, p.x)])
  );
  spans.sort((a, b) => totalCmp(a[0], b[0]));
  const out: Column[] = [];
  for (const [x0, x1] of spans) {
    const last = out[out.length - 1];
    if (last !== undefined && x0 < f32(last[1] + GUTTER_TABLE_MIN_GAP_PT)) {
      last[1] = Math.max(last[1], x1);
    } else {
      out.push([x0, x1]);
    }
  }
  return out;
}

function columnOf(cols: readonly Column[], p: SpanPiece): number {
  return cols.findIndex((c) => p.x >= c[0] && p.x <= c[1]);
}

/** Every row holds at most one piece per column. */
function gutterFits(pieces: SpanPiece[][], rows: readonly number[], cols: readonly Column[]) {
  return rows.every((k) => {
    const used = cols.map(() => false);
    return pieces[k].every((p) => {
      const c = columnOf(cols, p);
      if (c < 0) return false;
      const was = used[c];
      used[c] = true;
      return !was;
    });
  });
}

/**
 * A header row over short data rows whose columns are found by overlap: a
 * column is the x-range its cells cover, so a right-aligned column, whose
 * cells start at different x's but share a right edge, is one column. The
 * start-x tracks of the other detectors split it in two, which is the line
 * items of an invoice with one or two items (header, item row, totals).
 *
 * Rows join while every piece falls in its own column; a row whose piece
 * bridges two columns or sits in a gutter (a note under the item, the totals
 * below) ends the table. The header must read as labels and each body row
 * must carry numbers in at least half its cells. Runs in `twoRowSecondPass`
 * only, so it never competes with a table the other detectors found, and ends
 * by `end`.
 */
export function tryDetectGutterTable(
  lines: ProjectedLine[],
  pieces: SpanPiece[][],
  startIdx: number,
  end: number
): TableRun | null {
  const multi = (k: number): boolean => pieces[k].length >= TABLE_MIN_COLUMNS;
  if (!multi(startIdx)) return null;
  // A multi-cell line right above is more header: the first row here would
  // be only the last of a stacked header, so leave the table to the passes
  // that absorb header layers.
  if (
    startIdx > 0 &&
    pieces[startIdx - 1].length >= 2 &&
    tableRowsAdjacent(lines[startIdx - 1], lines[startIdx])
  ) {
    return null;
  }
  const rows = [startIdx];
  let k = startIdx + 1;
  while (k < end && multi(k) && tableRowsAdjacent(lines[k - 1], lines[k])) {
    rows.push(k);
    if (!gutterFits(pieces, rows, gutterColumns(pieces, rows))) {
      rows.pop();
      break;
    }
    k += 1;
  }
  if (rows.length < TABLE_MIN_ROWS) return null;
  const cols = gutterColumns(pieces, rows);
  if (cols.length < GUTTER_TABLE_MIN_COLUMNS || !gutterFits(pieces, rows, cols)) return null;
  const headerOk = pieces[startIdx].every((p) => {
    const t = trim(p.text);
    const first = chars(t)[0];
    return (
      first !== undefined &&
      isUppercase(first) &&
      !t.endsWith(",") &&
      !t.endsWith(";") &&
      isAlphaDominant(t)
    );
  });
  // Item rows are mostly codes, quantities and amounts; a stacked header's
  // lower lines carry the odd "12 pt" among words.
  const numericRow = (r: number): boolean => {
    const digits = pieces[r].filter((p) => chars(p.text).some(isAsciiDigit)).length;
    return digits * 2 >= pieces[r].length;
  };
  if (!headerOk || !rows.slice(1).every(numericRow)) return null;
  const cellsOf = (r: number): Cell[] => {
    const cells: TableCell[] = cols.map(([x0, x1]) => ({
      start_x: x0,
      end_x: x1,
      text: "",
      bold: false,
      text_item_indices: [],
      item_x_ranges: [],
    }));
    for (const p of pieces[r]) {
      const c = cells[columnOf(cols, p)];
      c.start_x = p.x;
      c.end_x = p.end_x;
      c.text = collapseWhitespace(trim(p.text));
      c.bold = isBoldItem(p.span);
      if (p.item_index !== null) c.text_item_indices.push(p.item_index);
    }
    return cells.map((c) => locatedCell(c, lines[r]));
  };
  const runEnd = rows[rows.length - 1] + 1;
  return {
    start: startIdx,
    end: runEnd,
    body_start: startIdx + 1,
    bbox: linesBbox(lines, startIdx, runEnd),
    block: { Table: { header: cellsOf(startIdx), rows: rows.slice(1).map(cellsOf) } },
    interstitials: [],
    item_indices: [],
  };
}

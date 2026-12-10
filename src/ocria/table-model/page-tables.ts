// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/mod.rs `run_page_framed` (crates-v2.23.3, Apache-2.0): the tables of a page.

import type { ProjSignals } from "../projection/signals.js";
import { f32, trim } from "../rust.js";
import type { DecodeOptions, DUnit } from "./decode.js";
import { decodeTables } from "./decode.js";
import { decodeGrid } from "./decode-grid.js";
import type { Rules } from "./features.js";
import { isChart, isProse, isToc } from "./grid.js";
import { mergeUnruledRows } from "./grid-merge.js";
import { placeOcr, placeRotated } from "./grid-place.js";
import { lattice } from "./grid-lattice.js";
import type { Logits } from "./net.js";
import type { TableNet } from "./net-onnx.js";
import { hasAxial } from "./net-onnx.js";
import { refineGridAxial } from "./refine-axial.js";
import type { Grid, ModelTable } from "./types.js";
import type { Box4, Unit } from "./units.js";

/** What the tables of a page are read against besides the logits. */
export type TableContext = {
  net: TableNet;
  /** ruling lines in page points (the page's own, or from its deferred render) */
  rules: Rules | null;
  /** the rendered page size in points */
  wh: readonly [number, number];
  /** the units come from OCR items (no usable text layer) */
  ocr: boolean;
  sig: ProjSignals | null;
};

/** The union of the units' page boxes as a `Rect` (x, y, width, height as f32). */
export function unionRect(units: readonly Unit[], g: readonly number[]): ModelTable["bbox"] {
  const b: Box4 = [Infinity, Infinity, -Infinity, -Infinity];
  for (const i of g) {
    const p = units[i].pbox;
    b[0] = Math.min(b[0], p[0]);
    b[1] = Math.min(b[1], p[1]);
    b[2] = Math.max(b[2], p[2]);
    b[3] = Math.max(b[3], p[3]);
  }
  return { x: f32(b[0]), y: f32(b[1]), width: f32(b[2] - b[0]), height: f32(b[3] - b[1]) };
}

/**
 * OCR text inside the table on a page with a text layer (outline / picture columns): the
 * signals' OCR items whose centres fall in the grid's box fill its empty cells.
 */
function placeOcrItems(grid: Grid, sig: ProjSignals, wh: readonly [number, number]): void {
  const sx = wh[0] / f32(Math.max(sig.width, 1));
  const sy = wh[1] / f32(Math.max(sig.height, 1));
  const t: Box4 = [Infinity, Infinity, -Infinity, -Infinity];
  for (const c of grid.cells) {
    if (trim(c.text) === "") continue;
    t[0] = Math.min(t[0], c.bx[0]);
    t[1] = Math.min(t[1], c.bx[1]);
    t[2] = Math.max(t[2], c.bx[2]);
    t[3] = Math.max(t[3], c.bx[3]);
  }
  const items: Array<[Box4, string]> = [];
  for (const it of sig.items) {
    if (!it.ocr || trim(it.text) === "") continue;
    const [x, y, w, h] = it.bx;
    const b: Box4 = [x * sx, y * sy, f32(x + w) * sx, f32(y + h) * sy];
    const [cx, cy] = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    if (t[0] <= cx && cx <= t[2] && t[1] <= cy && cy <= t[3]) items.push([b, it.text]);
  }
  if (items.length > 0) placeOcr(grid, items);
}

/**
 * One table's grid from its unit group: decoded, then (on upright text) read against the page's
 * ruling lines and refined by the axial head, and rotated or OCR text placed into it. Null when
 * what was read is no table. `g` is extended with the units placed into the grid.
 */
function readTable(
  units: readonly Unit[],
  du: readonly DUnit[],
  logits: Logits,
  opt: DecodeOptions,
  ctx: TableContext,
  g: number[]
): Grid | null {
  let grid = decodeGrid(du, g, logits, opt);
  const upright = g.every((i) => units[i].q === 0);
  // rules are in page points, cell boxes in the reading frame: the same on upright text
  let ruled = false;
  if (ctx.rules !== null && upright) {
    const l = lattice(
      grid,
      ctx.rules.h,
      ctx.rules.v,
      du,
      units.map((u) => u.words),
      g
    );
    if (l !== null) {
      grid = l;
      ruled = true;
    } else {
      mergeUnruledRows(grid, ctx.rules.h);
    }
  }
  // When the model carries the embedded 2D axial grid head (`tn14_axial`), refine cell
  // spans (`rowspan`/`colspan`) and header rows on unruled tables using the full 2D grid.
  if (!ruled && hasAxial(ctx.net) && grid.n_rows >= 2 && grid.n_cols >= 2) {
    const refined = refineGridAxial(ctx.net, logits, du, g, grid);
    if (refined !== null) grid = refined;
  }
  // one column is a list or a stack of lines, not a table (seen on OCR pages: a
  // signature block's lines grouped into a 1-wide grid); tables of contents, charts and
  // multi-column prose read as grids are no tables either
  // (a grid drawn in ruling lines is no table of contents)
  if (grid.n_cols < 2 || (!ruled && isToc(grid)) || isChart(grid) || isProse(grid)) return null;
  if (upright) {
    g.push(
      ...placeRotated(
        grid,
        units,
        units.map((u) => u.minor)
      )
    );
    // OCR text inside the table on a page with a text layer (outline / picture columns)
    if (ctx.sig !== null && !ctx.ocr) placeOcrItems(grid, ctx.sig, ctx.wh);
  }
  return grid;
}

/** The tables the logits decode to (after `mask_minor`). */
export function decodedTables(
  units: readonly Unit[],
  logits: Logits,
  opt: DecodeOptions,
  ctx: TableContext
): ModelTable[] {
  const du: DUnit[] = units.map((u) => ({ bx: u.bx, text: u.text, h: u.h }));
  const out: ModelTable[] = [];
  for (const g0 of decodeTables(du, logits, opt)) {
    const g = g0.filter((i) => !units[i].minor);
    if (g.length < 2) continue;
    const grid = readTable(units, du, logits, opt, ctx, g);
    if (grid !== null) out.push({ bbox: unionRect(units, g), grid });
  }
  return out;
}

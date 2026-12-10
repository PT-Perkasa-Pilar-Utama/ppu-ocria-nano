// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/markdown_layout/tables.rs (crates-v2.23.3, Apache-2.0): cell_shade, shaded_first_row_eligible.

import { f32 } from "../../../rust.js";
import type { ShadedRect } from "../grid-segments.js";

/**
 * Return the topmost visible background fill covering `(x0..x1, y0..y1)`.
 *
 * Iterates `shaded` in reverse painting order so a header row fill painted on
 * top of a full-table background wins over the underlying fill. Thin border
 * bars or small inline badges that cover less than half the cell are ignored.
 */
export function cellShade(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  shaded: readonly ShadedRect[]
): string | null {
  const cw = Math.max(f32(x1 - x0), 0.0);
  const ch = Math.max(f32(y1 - y0), 0.0);
  if (cw <= 0.0 || ch <= 0.0) return null;
  const cx = f32(f32(x0 + x1) * 0.5);
  const cy = f32(f32(y0 + y1) * 0.5);
  for (let k = shaded.length - 1; k >= 0; k--) {
    const s = shaded[k];
    const sx1 = f32(s.bbox.x + s.bbox.width);
    const sy1 = f32(s.bbox.y + s.bbox.height);
    if (
      cx < f32(s.bbox.x - 1.0) ||
      cx > f32(sx1 + 1.0) ||
      cy < f32(s.bbox.y - 1.0) ||
      cy > f32(sy1 + 1.0)
    ) {
      continue;
    }
    const ovW = Math.max(f32(Math.min(x1, sx1) - Math.max(x0, s.bbox.x)), 0.0);
    const ovH = Math.max(f32(Math.min(y1, sy1) - Math.max(y0, s.bbox.y)), 0.0);
    if (ovW >= f32(cw * 0.5) && ovH >= f32(ch * 0.5)) return s.fill;
  }
  return null;
}

/**
 * True when row 0 carries a uniform non-white background fill that no body row
 * shares (distinct header shading, e.g. ReportLab's `#e6e6e6` header band,
 * without misclassifying zebra striping or key-column shading as a header).
 */
export function shadedFirstRowEligible(
  cellHasText: readonly (readonly boolean[])[],
  rowBounds: ReadonlyArray<readonly [number, number]>,
  colBounds: ReadonlyArray<readonly [number, number]>,
  shaded: readonly ShadedRect[]
): boolean {
  const nRows = cellHasText.length;
  const nCols = colBounds.length;
  if (nRows < 2 || nCols === 0 || rowBounds.length !== nRows || shaded.length === 0) return false;
  const rowUniformShade = (r: number): string | null => {
    const [y0, y1] = rowBounds[r];
    let fill: string | null = null;
    let shadedCols = 0;
    let textCols = 0;
    for (let c = 0; c < colBounds.length; c++) {
      const [x0, x1] = colBounds[c];
      const cs = cellShade(x0, x1, y0, y1, shaded);
      if (cs != null) shadedCols += 1;
      if (!cellHasText[r][c]) continue;
      textCols += 1;
      if (cs == null) return null;
      if (fill == null) fill = cs;
      else if (fill !== cs) return null;
    }
    // Reject single-cell corner accents unless the whole row shares the fill.
    return textCols > 0 && (textCols > 1 || shadedCols === nCols) ? fill : null;
  };
  const headerFill = rowUniformShade(0);
  if (headerFill == null) return false;
  for (let r = 1; r < nRows; r++) if (rowUniformShade(r) === headerFill) return false;
  return true;
}

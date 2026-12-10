// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/projection.rs (crates-v2.23.3, Apache-2.0): is_inline_math_piece and touches_taller_glyph.

import { chars, f32, trim } from "../rust.js";
import type { ProjectedTextItem } from "./types.js";
import { isFormulaFragment } from "./xy-consts.js";

/**
 * Whether a glyph at least 1.25x taller than `idx` overlaps it vertically and abuts or covers it
 * horizontally (within 2pt): the base a sub/superscript hangs off.
 */
function touchesTallerGlyph(
  items: readonly ProjectedTextItem[],
  byY: readonly number[],
  idx: number
): boolean {
  const it = items[idx].item;
  const top = it.y;
  const bottom = f32(it.y + it.height);
  const left = f32(it.x - 2);
  const right = f32(f32(it.x + Math.max(it.width, 0)) + 2);
  const minH = f32(it.height * f32(1.25));
  // A taller base starts at most its own height above the script's bottom;
  // bound the scan by the tallest plausible base.
  const reach = f32(Math.max(minH, it.height) * 4);
  const limit = f32(top - reach);
  // partition_point: the first index whose y is not below `limit`
  let lo = 0;
  let hi = byY.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[byY[mid]].item.y < limit) lo = mid + 1;
    else hi = mid;
  }
  for (let q = lo; q < byY.length && items[byY[q]].item.y <= bottom; q++) {
    const j = byY[q];
    const o = items[j].item;
    if (
      j !== idx &&
      o.height >= minH &&
      o.y < bottom &&
      f32(o.y + o.height) > top &&
      o.x <= right &&
      f32(o.x + Math.max(o.width, 0)) >= left
    ) {
      return true;
    }
  }
  return false;
}

/**
 * A piece of inline math that never starts a column line: a math span, a sub/superscript glyph,
 * or an operator-led fragment ("- φ", "= k", ")"). Math splits a prose line into such pieces with
 * wide gaps between them, and sub/superscripts sit off the baseline in a y-band of their own, so
 * as column-start votes they stack into a phantom column inside the prose (issue #728). A script
 * is smaller than body text *and* hangs off a taller glyph it touches: short cells of a
 * small-font table or a column of line numbers are small but have same-size neighbours, and a
 * body-size glyph beside tall display math is not small. Signed numbers ("-3.1%", "+1,204") and a
 * lone dash (an empty cell) still vote: they start value columns.
 *
 * `byY` is the region's items sorted by `y`.
 */
export function isInlineMathPiece(
  items: readonly ProjectedTextItem[],
  byY: readonly number[],
  idx: number,
  medianH: number
): boolean {
  const it = items[idx].item;
  if (it.math) return true;
  const t = trim(it.text);
  const cs = chars(t);
  if (
    cs.length <= 3 &&
    it.height > 0 &&
    it.height < f32(medianH * f32(0.8)) &&
    touchesTallerGlyph(items, byY, idx)
  ) {
    return true;
  }
  if (cs.length === 0) return false;
  const first = cs[0];
  const closing = first === ")" || first === "]" || first === "}";
  const operator = "=+-−×·÷±<>≤≥".includes(first);
  if (!(closing || (operator && cs.length > 1))) return false;
  const next = cs[1] ?? "";
  const signedNumber = "+-−±".includes(first) && (next === "." || (next >= "0" && next <= "9"));
  return !signedNumber && isFormulaFragment(t);
}

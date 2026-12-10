// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): clamped_vertical_bounds, em_clamped_bounds, counts_as_unmapped.

import { f32 } from "../../ocria/rust.js";
import type { RectF } from "../pdfium/types.js";

/**
 * Maximum loose-box height as a multiple of the INK height before the vertical extent is treated
 * as pathological: a single glyph in a font with very tall vertical metrics (Cambria Math makes a
 * 9pt hyphen 50pt tall) would stretch its whole line over adjacent lines. Scale-free: both boxes
 * live in the same space. Healthy ratios top out near 20x; the pathological case reads about 84x.
 */
export function clampedVerticalBounds(vpLoose: RectF, vpStrict: RectF): [number, number] {
  const looseH = Math.abs(f32(vpLoose.bottom - vpLoose.top));
  const strictH = Math.abs(f32(vpStrict.bottom - vpStrict.top));
  if (strictH > 0 && strictH < looseH && looseH > f32(40 * strictH))
    return [vpStrict.top, vpStrict.bottom];
  return [vpLoose.top, vpLoose.bottom];
}

/**
 * `em_clamped_bounds`: a line box far taller than the font's em (font size x matrix scale) comes
 * from broken font metrics, not the glyph: a Word-embedded font whose 12pt body text gets 62pt
 * loose boxes made each run cover four lines, and the overpaint dedupe then dropped most words of
 * the paragraph. No real font reaches 3 em (Cambria Math's tall metrics are ~2.7 em), so above that
 * the box is cut to a normal band around the baseline.
 */
export function emClampedBounds(
  top: number,
  bottom: number,
  em: number | null,
  baseline: number | null
): [number, number] {
  if (em === null || !(em > 0.5) || baseline === null) return [top, bottom];
  if (Math.abs(f32(bottom - top)) > f32(3 * em) && top < baseline && baseline < bottom) {
    return [
      Math.max(top, f32(baseline - f32(f32(1.1) * em))),
      Math.min(bottom, f32(baseline + f32(f32(0.35) * em))),
    ];
  }
  return [top, bottom];
}

/** `counts_as_unmapped`: whether a decoded glyph counts toward its item's unmapped-char tally. */
export function countsAsUnmapped(recovered: boolean, rawMapError: boolean): boolean {
  return !recovered && rawMapError;
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/markdown_layout/cross_region.rs (crates-v2.23.3, Apache-2.0): band_trim.

import { splitWhitespace } from "../../rust-extra.js";
import { f32, isAlphabetic } from "../../rust.js";
import type { ProjectedLine } from "../../types/page.js";
import { CR_BAND_MAX_LINE_WORDS } from "./constants.js";

/**
 * A pair's lines split by the y-band of its shorter side: the tall side's
 * lines above the band, the lines in it (both sides), and the tall side's
 * lines below it.
 */
export type BandTrim = {
  before: ProjectedLine[];
  band: Array<[ProjectedLine, boolean]>;
  after: ProjectedLine[];
};

function extent(side: readonly ProjectedLine[]): [number, number] {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const l of side) {
    y0 = Math.min(y0, l.bbox.y);
    y1 = Math.max(y1, f32(l.bbox.y + l.bbox.height));
  }
  return [y0, y1];
}

/** Tokens with more letters than ASCII digits. */
function wordCount(text: string): number {
  return splitWhitespace(text).filter((w) => {
    let letters = 0;
    let digits = 0;
    for (const c of w) {
      if (isAlphabetic(c)) letters += 1;
      if (c >= "0" && c <= "9") digits += 1;
    }
    return letters > digits;
  }).length;
}

/**
 * When one side runs well above or below the other (a page-body leaf beside
 * a short column of amounts), only the band the shorter side spans can be a
 * table. Null when the tall side has no lines outside that band.
 */
export function bandTrim(
  set: ReadonlyArray<[ProjectedLine, boolean]>,
  left: readonly ProjectedLine[],
  right: readonly ProjectedLine[],
  tol: number
): BandTrim | null {
  const [ly0, ly1] = extent(left);
  const [ry0, ry1] = extent(right);
  const tallIsLeft = f32(ly1 - ly0) > f32(ry1 - ry0);
  const short = tallIsLeft ? [ry0, ry1] : [ly0, ly1];
  const lo = f32(short[0] - tol);
  const hi = f32(short[1] + tol);
  const trim: BandTrim = { before: [], band: [], after: [] };
  for (const [l, isLeft] of set) {
    const mid = f32(l.bbox.y + f32(l.bbox.height * 0.5));
    if (isLeft === tallIsLeft && mid < lo) trim.before.push(l);
    else if (isLeft === tallIsLeft && mid > hi) trim.after.push(l);
    else {
      // A table band holds row labels and cells: a sentence on either side is
      // a footnote or body text set beside a table, which the band must not
      // fuse into the table's rows.
      if (wordCount(l.text) >= CR_BAND_MAX_LINE_WORDS) return null;
      trim.band.push([l, isLeft]);
    }
  }
  return trim.before.length > 0 || trim.after.length > 0 ? trim : null;
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The liteparse 2.23 `#[cfg(test)]` tests of projection.rs for the XY-cut's inline-math
// column-start filter, plus tests for the wrapped-prose fill gate and the right-to-left
// column order, which upstream reaches only through whole pages.

import { describe, expect, test } from "bun:test";

import { newProjectedItem } from "../../src/ocria/projection/projected-item.js";
import { xyWalkLeaves } from "../../src/ocria/projection/projected-lines.js";
import type { ProjectedTextItem } from "../../src/ocria/projection/types.js";
import { xyCut } from "../../src/ocria/projection/xy-cut.js";
import type { Region } from "../../src/ocria/types/geometry.js";
import { textItem } from "../../src/ocria/types/text-item.js";

function itemAt(text: string, x: number, y: number, w: number, h: number): ProjectedTextItem {
  return newProjectedItem(textItem({ text, x, y, width: w, height: h }));
}

function hasVerticalSplit(region: Region): boolean {
  if ("Split" in region.kind) {
    const { axis, children } = region.kind.Split;
    return axis === "Vertical" || children.some(hasVerticalSplit);
  }
  return false;
}

describe("xyCut inline math and wrapped prose", () => {
  test("xy_cut_keeps_prose_broken_by_inline_math_in_one_column", () => {
    // Issue #728: one prose column whose lines are interrupted by inline math. Operator
    // fragments ("- φ") and off-baseline subscripts ("F") follow wide gaps at scattered x's;
    // counted as column starts they merged into a phantom peak and a V-cut tore words out of
    // sentences.
    const items: ProjectedTextItem[] = [];
    for (let row = 0; row < 18; row++) {
      const y = 100 + row * 11.5;
      const x = 190 + ((row * 23) % 100);
      items.push(itemAt("prose before the formula", 48, y, x - 60, 9));
      if (row % 2 === 0) {
        items.push(itemAt("- φ", x, y, 12, 9));
      } else {
        // A subscript hangs off its base glyph, below the baseline.
        items.push(itemAt("(φml0", x - 10, y - 1, 20, 10.5));
        items.push(itemAt("F", x - 4, y + 5.5, 4.5, 6));
      }
      if (x + 20 < 290) items.push(itemAt("prose", x + 16, y, 294 - x - 16, 9));
    }
    expect("Leaf" in xyCut(items, 612, 792, []).kind).toBe(true);
  });

  test("xy_cut_still_splits_a_column_of_signed_numbers", () => {
    // Signed numbers start their lines with '-' / '+' like an operator fragment, but they are a
    // real (value) column and still vote.
    const items: ProjectedTextItem[] = [];
    for (let row = 0; row < 10; row++) {
      const y = 100 + row * 14;
      items.push(itemAt("a label for this row", 50, y, 200, 10));
      items.push(itemAt(row % 2 === 0 ? "-3.1%" : "+12.5%", 350, y, 30, 10));
    }
    const region = xyCut(items, 612, 792, []);
    expect("Split" in region.kind && region.kind.Split.axis === "Vertical").toBe(true);
  });

  test("xy_cut_still_splits_a_small_font_column_of_short_cells", () => {
    // Short cells in a font smaller than the page's body text are not sub/superscripts: nothing
    // taller sits beside them, so they still vote.
    const items: ProjectedTextItem[] = [];
    for (let row = 0; row < 30; row++) {
      items.push(itemAt("body text of the page", 50, 60 + row * 12, 500, 10));
    }
    for (let row = 0; row < 10; row++) {
      const y = 450 + row * 9;
      items.push(itemAt("Sydney area", 50, y, 60, 6.5));
      items.push(itemAt("160", 330, y, 12, 6.5));
    }
    expect(hasVerticalSplit(xyCut(items, 612, 792, []))).toBe(true);
  });

  test("two wrapped prose columns with short lines still split", () => {
    // `wrapped`: both columns fill their slot in at least two bands and one band in ten, so a
    // fill average under the table threshold does not mark the region tabular.
    const items: ProjectedTextItem[] = [];
    for (let row = 0; row < 12; row++) {
      const y = 100 + row * 14;
      const short = row % 3 !== 0;
      items.push(itemAt("left", 50, y, short ? 40 : 230, 10));
      items.push(itemAt("right", 320, y, short ? 40 : 215, 10));
    }
    expect(hasVerticalSplit(xyCut(items, 612, 792, []))).toBe(true);
  });

  test("an Arabic page reads its right column first", () => {
    const items: ProjectedTextItem[] = [];
    for (let row = 0; row < 8; row++) {
      const y = 100 + row * 14;
      items.push(itemAt("שלום עולם שלום עולם שלום", 50, y, 230, 12));
      items.push(itemAt("עולם שלום עולם שלום עולם", 320, y, 230, 12));
    }
    const leaves: Array<[number[], number[]]> = [];
    xyWalkLeaves(xyCut(items, 612, 792, []), [], leaves);
    // the first leaf holds the right-hand column (items 1, 3, 5, ...)
    expect(leaves[0][1][0] % 2).toBe(1);
  });

  test("a Latin page reads its left column first", () => {
    const items: ProjectedTextItem[] = [];
    for (let row = 0; row < 8; row++) {
      const y = 100 + row * 14;
      items.push(itemAt("left column body text here", 50, y, 230, 12));
      items.push(itemAt("right column body text here", 320, y, 230, 12));
    }
    const leaves: Array<[number[], number[]]> = [];
    xyWalkLeaves(xyCut(items, 612, 792, []), [], leaves);
    expect(leaves[0][1][0] % 2).toBe(0);
  });
});

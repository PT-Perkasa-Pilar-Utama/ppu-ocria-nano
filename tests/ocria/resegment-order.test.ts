// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The #[cfg(test)] tests of reorder_by_model_order in liteparse crates/liteparse/src/resegment.rs
// (crates-v2.23.3).

import { describe, expect, test } from "bun:test";

import { NUMERIC_FOOTER_PATH } from "../../src/ocria/projection/xy-cut.js";
import { reorderByModelOrder } from "../../src/ocria/resegment/index.js";
import { line as thLine, page as thPage } from "../../src/ocria/markdown-layout/test-helpers.js";
import type { ModelBlock } from "../../src/ocria/table-model/types.js";
import type { ParsedPage, ProjectedLine } from "../../src/ocria/types/page.js";

function mkLine(text: string, x: number, y: number, path: number[]): ProjectedLine {
  const l = thLine(text, x, y, 12, 10);
  l.bbox.width = 80;
  l.region_path = path;
  return l;
}

function mkPage(lines: ProjectedLine[], blocks: ModelBlock[]): ParsedPage {
  const p = thPage(lines);
  p.model_blocks = blocks;
  return p;
}

const mkBlock = (x: number, height: number, text: string, prec: number[]): ModelBlock => ({
  bbox: { x, y: 0, width: 100, height },
  class: 0,
  text,
  prec,
});

describe("reorder_by_model_order", () => {
  test("is a no-op without prec and below tau", () => {
    const p = mkPage(
      [mkLine("A1", 10, 10, [0]), mkLine("B1", 210, 10, [1])],
      [mkBlock(0, 40, "A", []), mkBlock(200, 40, "B", [])]
    );
    expect(reorderByModelOrder(p)).toBe(0);

    // Low-confidence reversal (|prec| = 1.5 <= 2.0) keeps XY-cut order.
    p.model_blocks[0].prec = [0, -1.5];
    p.model_blocks[1].prec = [1.5, 0];
    expect(reorderByModelOrder(p)).toBe(0);
    expect(p.projected_lines[0].text).toBe("A1");
  });

  test("reorders confident blocks and keeps the footer last", () => {
    const p = mkPage(
      [
        mkLine("A1", 10, 10, [0]),
        mkLine("A2", 10, 30, [0]),
        mkLine("B1", 210, 10, [1]),
        mkLine("1", 250, 750, [...NUMERIC_FOOTER_PATH]),
      ],
      [mkBlock(0, 60, "A", [0, -3.5]), mkBlock(200, 60, "B", [3.5, 0])]
    );
    expect(reorderByModelOrder(p)).toBeGreaterThan(0);
    expect(p.projected_lines.map((l) => l.text)).toEqual(["B1", "A1", "A2", "1"]);
    // non-table lines take their block's path under a prefix no XY-cut path uses
    expect(p.projected_lines.map((l) => l.region_path)).toEqual([
      [65534, 1],
      [65534, 0],
      [65534, 0],
      [...NUMERIC_FOOTER_PATH],
    ]);
  });
});

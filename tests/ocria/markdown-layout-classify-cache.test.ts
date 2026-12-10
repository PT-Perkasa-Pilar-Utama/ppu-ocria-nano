// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The #[cfg(test)] cross-region cache tests of liteparse markdown_layout/classify.rs (crates-v2.23.3).

import { describe, expect, test } from "bun:test";

import { classifyPage } from "./markdown-layout-classify-helpers.test.js";

import { renderBlocks } from "../../src/ocria/markdown-layout/render/index.js";
import { line, lineWithSpans, page } from "../../src/ocria/markdown-layout/test-helpers.js";
import type { ProjectedLine } from "../../src/ocria/types/page.js";

function countOf(md: string, needle: string): number {
  return md.split(needle).length - 1;
}

function tableCount(blocks: ReturnType<typeof classifyPage>): number {
  return blocks.filter((b) => typeof b.block !== "string" && "Table" in b.block).length;
}

// Hand-built multi-sibling paths exercise cache collisions. The binary control uses the child
// indices emitted by the current XY-cut projector; this fixture does not reproduce projection
// from a PDF.
function separateTablesWithCommonRegionPath(counts: [number, number], binaryPaths: boolean): void {
  const lines: ProjectedLine[] = [];
  const tables: Array<[number, number, number]> = [
    [0, counts[0], 100],
    [1, counts[1], 400],
  ];
  for (const [table, count, top] of tables) {
    for (let side = 0; side < 2; side++) {
      for (let row = 0; row < count; row++) {
        const label = `Item${table}row${row}`;
        const number = `${100 + table * 10 + row}`;
        const cells: Array<[string, number]> =
          side === 0
            ? [[label, 50]]
            : [
                [number, 250],
                ["42", 350],
              ];
        const l = lineWithSpans(cells, top + row * 20, 10);
        if (binaryPaths) l.region_path = table === 0 ? [0, side] : [1, 1, side];
        else l.region_path = [table * 3 + side, 0];
        lines.push(l);
      }
    }
    if (table === 0) {
      const divider = line("Separate section", 50, 320, 10, 10);
      divider.region_path = binaryPaths ? [1, 0] : [2];
      lines.push(divider);
    }
  }
  const blocks = classifyPage(page(lines), []);
  const md = renderBlocks(blocks);
  expect(tableCount(blocks), md).toBe(2);
  [counts[0], counts[1]].forEach((count, table) => {
    for (let row = 0; row < count; row++) {
      expect(countOf(md, `Item${table}row${row}`), md).toBe(1);
      expect(countOf(md, `${100 + table * 10 + row}`), md).toBe(1);
    }
  });
  expect(md).toContain("Separate section");
}

describe("classify cross-region cache", () => {
  test("synthetic_separate_tables_with_common_region_path", () => {
    for (const counts of [
      [8, 7],
      [7, 8],
      [8, 8],
    ] as Array<[number, number]>) {
      for (const binaryPaths of [false, true]) {
        separateTablesWithCommonRegionPath(counts, binaryPaths);
      }
    }
  });

  test("synthetic_adjacent_direct_tables_keep_cached_runs", () => {
    for (const binaryPaths of [false, true]) {
      const lines: ProjectedLine[] = [];
      for (let table = 0; table < 2; table++) {
        for (let side = 0; side < 2; side++) {
          for (let row = 0; row < 4; row++) {
            let text: string;
            if (side === 0 && row === 0) text = "Area";
            else if (side === 1 && row === 0) text = "Competence";
            else if (side === 0) text = `${row}. Sample label T${table}`;
            else text = `${row}.1 Valuing sustainability ${row}.2 Supporting fairness`;
            const l = lineWithSpans(
              [[text, side === 0 ? 50 : 250]],
              100 + table * 300 + row * 50,
              10
            );
            l.region_path = binaryPaths ? [table, side] : [table * 2 + side, 0];
            lines.push(l);
          }
        }
      }
      const blocks = classifyPage(page(lines), []);
      const md = renderBlocks(blocks);
      expect(tableCount(blocks), md).toBe(2);
      for (let table = 0; table < 2; table++) {
        for (let row = 1; row < 4; row++) {
          expect(countOf(md, `${row}. Sample label T${table}`), md).toBe(1);
        }
      }
    }
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// Tests for the small classify.rs helpers added in crates-v2.23.3 (`strip_leader_runs`, the soft
// hyphen exclusion of `text_char`, the CJK rule of `mono_run_reads_as_prose` and
// `vetoed_columns_reordered`). Upstream tests none of them directly.

import { describe, expect, test } from "bun:test";

import {
  monoRunReadsAsProse,
  stripLeaderRuns,
  textChar,
  vetoedColumnsReordered,
} from "../../src/ocria/markdown-layout/classify/index.js";
import { lineWithSpans } from "../../src/ocria/markdown-layout/test-helpers.js";
import type { TableRun } from "../../src/ocria/markdown-layout/tables/types.js";

describe("classify helpers of 2.23.3", () => {
  test("strip_leader_runs drops three or more leader glyphs and the spaces between them", () => {
    expect(stripLeaderRuns("RIDING WEAR······10.1")).toBe("RIDING WEAR10.1");
    expect(stripLeaderRuns("Total . . . . 5")).toBe("Total 5");
    expect(stripLeaderRuns("a.b..c")).toBe("a.b..c");
    expect(stripLeaderRuns("Wait… ok")).toBe("Wait… ok");
  });

  test("text_char ignores a soft hyphen", () => {
    expect(textChar("­")).toBe(false);
    expect(textChar("é")).toBe(true);
    expect(textChar("a")).toBe(true);
    expect(textChar(".")).toBe(false);
  });

  test("a mostly CJK monospace run is prose", () => {
    expect(monoRunReadsAsProse(["这是一个很长的中文句子用来测试", "第二行也是中文"])).toBe(true);
    expect(monoRunReadsAsProse(["x = [1, 2];", "y = {a: 1};"])).toBe(false);
  });

  const run = (start: number, end: number): TableRun =>
    ({ start, end, interstitials: [] }) as unknown as TableRun;

  test("vetoed_columns_reordered reads side-by-side lists column by column", () => {
    const rows: Array<[string, string]> = [
      ["Arthritis relief", "Custom splinting"],
      ["Back pain", "Foot orthotics"],
      ["Sports injury", "Gait analysis"],
    ];
    const lines = rows.map(([a, b], i) =>
      lineWithSpans(
        [
          [a, 50],
          [b, 250],
        ],
        100 + i * 14,
        10
      )
    );
    const out = vetoedColumnsReordered(lines, run(0, 3));
    expect(out?.map((l) => l.text)).toEqual([
      "Arthritis relief",
      "Back pain",
      "Sports injury",
      "Custom splinting",
      "Foot orthotics",
      "Gait analysis",
    ]);
  });

  test("vetoed_columns_reordered keeps a label and value panel as rows", () => {
    const rows: Array<[string, string]> = [
      ["Revenue", "1,200"],
      ["Costs", "800"],
      ["Profit", "400"],
    ];
    const lines = rows.map(([a, b], i) =>
      lineWithSpans(
        [
          [a, 50],
          [b, 250],
        ],
        100 + i * 14,
        10
      )
    );
    expect(vetoedColumnsReordered(lines, run(0, 3))).toBeNull();
  });
});

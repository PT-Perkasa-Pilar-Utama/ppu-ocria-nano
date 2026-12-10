// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The #[cfg(test)] tests of liteparse markdown_layout/tables.rs for
// try_detect_gutter_table (crates-v2.23.3).

import { describe, expect, test } from "bun:test";

import type { Cell } from "../../src/ocria/markdown-layout/block-types.js";
import {
  computeLinePieces,
  tryDetectGutterTable,
} from "../../src/ocria/markdown-layout/tables/borderless/index.js";
import { lineWithSpans } from "../../src/ocria/markdown-layout/test-helpers.js";
import type { ProjectedLine } from "../../src/ocria/types/page.js";

/**
 * Invoice line items: a header and one item row whose last two columns
 * are right-aligned, then a note and the totals tight below.
 */
function invoiceLines(noteX: number): ProjectedLine[] {
  // Right-aligned at `right`: x of a `text` cell at size 10.
  const ra = (text: string, right: number): number => right - [...text].length * 5.0;
  return [
    lineWithSpans(
      [
        ["Pos", 40.0],
        ["Item code", 70.0],
        ["Description", 160.0],
        ["Qty", 400.0],
        ["Unit price", ra("Unit price", 520.0)],
        ["Amount", ra("Amount", 580.0)],
      ],
      100.0,
      10.0
    ),
    lineWithSpans(
      [
        ["10", 40.0],
        ["NW-1", 70.0],
        ["Office desk", 160.0],
        ["3 pcs", 400.0],
        ["100,00", ra("100,00", 520.0)],
        ["300,00", ra("300,00", 580.0)],
      ],
      114.0,
      10.0
    ),
    lineWithSpans([["Order line 10, delivery note DN-5512", noteX]], 128.0, 10.0),
    lineWithSpans(
      [
        ["Net amount", 330.0],
        ["300,00 EUR", ra("300,00 EUR", 550.0)],
      ],
      142.0,
      10.0
    ),
    lineWithSpans(
      [
        ["VAT 21%", 330.0],
        ["63,00 EUR", ra("63,00 EUR", 550.0)],
      ],
      156.0,
      10.0
    ),
  ];
}

const texts = (cells: readonly Cell[]): string[] => cells.map((c) => c.text);

describe("try_detect_gutter_table", () => {
  test("gutter_table_reads_right_aligned_columns_and_stops_at_the_note", () => {
    const lines = invoiceLines(70.0);
    const pieces = computeLinePieces(lines);
    const run = tryDetectGutterTable(lines, pieces, 0, lines.length);
    if (run === null) throw new Error("expected a gutter table");
    expect([run.start, run.end]).toEqual([0, 2]);
    const b = run.block;
    if (typeof b === "string" || !("Table" in b) || b.Table.header === null) {
      throw new Error(JSON.stringify(b));
    }
    expect(texts(b.Table.header)).toEqual([
      "Pos",
      "Item code",
      "Description",
      "Qty",
      "Unit price",
      "Amount",
    ]);
    expect(texts(b.Table.rows[0])).toEqual([
      "10",
      "NW-1",
      "Office desk",
      "3 pcs",
      "100,00",
      "300,00",
    ]);
  });

  test("gutter_table_stops_at_rows_that_bridge_its_columns", () => {
    // Without the note, the totals come next: their amounts bridge the
    // gutter between the two price columns, so they stay out of the table.
    const lines = invoiceLines(70.0);
    lines.splice(2, 1);
    const pieces = computeLinePieces(lines);
    const run = tryDetectGutterTable(lines, pieces, 0, lines.length);
    expect(run?.end).toBe(2);
  });

  test("gutter_table_needs_label_header_and_numeric_body", () => {
    const words = (y: number): ProjectedLine =>
      lineWithSpans(
        [
          ["Alpha", 40.0],
          ["Beta", 120.0],
          ["Gamma", 200.0],
          ["Delta", 280.0],
        ],
        y,
        10.0
      );
    const wordLines = [words(100.0), words(114.0)];
    expect(
      tryDetectGutterTable(wordLines, computeLinePieces(wordLines), 0, wordLines.length)
    ).toBeNull();
    const lines = invoiceLines(70.0);
    [lines[0], lines[1]] = [lines[1], lines[0]];
    expect(tryDetectGutterTable(lines, computeLinePieces(lines), 0, lines.length)).toBeNull();
  });

  test("gutter_table_leaves_stacked_headers_alone", () => {
    // "Unit" over "price" in the header: starting at the lower header line
    // would strand the upper one.
    const lines = invoiceLines(70.0);
    for (const l of lines) l.bbox.y += 14.0;
    lines.unshift(
      lineWithSpans(
        [
          ["Item", 70.0],
          ["Unit", 490.0],
        ],
        100.0,
        10.0
      )
    );
    expect(tryDetectGutterTable(lines, computeLinePieces(lines), 1, lines.length)).toBeNull();
  });
});

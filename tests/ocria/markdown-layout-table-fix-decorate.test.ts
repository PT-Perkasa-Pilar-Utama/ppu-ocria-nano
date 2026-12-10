// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// Tests for `decorate_table_cells` (liteparse markdown_layout/table_fix.rs, crates-v2.23.3). Upstream
// has no unit test for it; these cover the whole-cell, mixed-cell and no-decoration paths.

import { describe, expect, test } from "bun:test";

import type { Block } from "../../src/ocria/markdown-layout/block-types.js";
import { decorateTableCells } from "../../src/ocria/markdown-layout/table-fix/index.js";
import type { TextItem } from "../../src/ocria/types/text-item.js";
import { textItem } from "../../src/ocria/types/text-item.js";

function item(text: string, x: number, y: number, flags: Partial<TextItem> = {}): TextItem {
  return textItem({ text, x, y, width: 40, height: 10, font_size: 10, ...flags });
}

function table(...cells: Array<[string, number]>): Block {
  return {
    Table: {
      header: null,
      rows: [
        cells.map(([text, x]) => ({
          text,
          bbox: { x, y: 100, width: 60, height: 12 },
          text_item_indices: [],
        })),
      ],
    },
  };
}

function texts(b: Block): string[] {
  if (typeof b === "string" || !("Table" in b)) throw new Error("not a table");
  return b.Table.rows[0].map((c) => c.text);
}

describe("decorate_table_cells", () => {
  test("a cell of underlined and struck items is wrapped whole", () => {
    const b = table(["Total", 50], ["Old price", 150], ["Plain", 250]);
    decorateTableCells(b, [
      item("Total", 55, 101, { underline: true }),
      item("Old price", 155, 101, { strike: true, underline: true }),
      item("Plain", 255, 101),
    ]);
    expect(texts(b)).toEqual(["<u>Total</u>", "~~<u>Old price</u>~~", "Plain"]);
  });

  test("a mixed cell wraps only its decorated pieces", () => {
    const b = table(["Pay now today", 50]);
    decorateTableCells(b, [
      item("Pay", 52, 101),
      item("now", 70, 101, { strike: true }),
      item("today", 90, 101),
    ]);
    expect(texts(b)).toEqual(["Pay ~~now~~ today"]);
  });

  test("a page without decorations leaves the table alone", () => {
    const b = table(["Total", 50]);
    decorateTableCells(b, [item("Total", 55, 101)]);
    expect(texts(b)).toEqual(["Total"]);
  });

  test("blocks that are not tables are untouched", () => {
    const b: Block = { Paragraph: { text: "x", bold: false, italic: false } };
    decorateTableCells(b, [item("x", 0, 0, { underline: true })]);
    expect(b).toEqual({ Paragraph: { text: "x", bold: false, italic: false } });
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The #[cfg(test)] tests of liteparse markdown_layout/tables.rs for headers
// promoted from a distinctly shaded first row (crates-v2.23.3).

import { describe, expect, test } from "bun:test";

import {
  detectRuledTables,
  extractRuleSegments,
} from "../../src/ocria/markdown-layout/tables/ruled/index.js";
import { lineWithSpans, stroke } from "../../src/ocria/markdown-layout/test-helpers.js";
import type { GraphicPrimitive } from "../../src/ocria/types/geometry.js";
import type { ProjectedLine } from "../../src/ocria/types/page.js";

function ruledGridLines(xs: readonly number[], ys: readonly number[]): GraphicPrimitive[] {
  const g: GraphicPrimitive[] = [];
  const [x0, x1] = [xs[0], xs[xs.length - 1]];
  const [y0, y1] = [ys[0], ys[ys.length - 1]];
  for (const y of ys) g.push(stroke(x0, y, x1, y, 0.5));
  for (const x of xs) g.push(stroke(x, y0, x, y1, 0.5));
  return g;
}

function shadedRect(
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string
): GraphicPrimitive {
  return { Rect: { bbox: { x, y, width, height }, stroke: null, fill } };
}

function ruledTexts(
  rowsData: readonly (readonly string[])[],
  xs: readonly number[],
  ys: readonly number[]
): ProjectedLine[] {
  return rowsData.map((cells, r) =>
    lineWithSpans(
      cells.map((txt, c): [string, number] => [txt, xs[c] + 5.0]),
      ys[r] + 5.0,
      10.0
    )
  );
}

function firstRuledTable(lines: ProjectedLine[], graphics: GraphicPrimitive[]) {
  const runs = detectRuledTables(lines, extractRuleSegments(graphics), 612.0, 792.0);
  expect(runs.length).toBe(1);
  const b = runs[0].block;
  if (typeof b === "string" || !("Table" in b)) throw new Error("expected Block::Table");
  return {
    header: b.Table.header?.map((c) => c.text) ?? null,
    rows: b.Table.rows.map((r) => r.map((c) => c.text)),
  };
}

describe("shaded first row as header", () => {
  test("shaded_non_bold_first_row_promoted_to_header", () => {
    const xs = [50.0, 150.0, 250.0, 350.0];
    const ys = [100.0, 120.0, 140.0, 160.0];
    const graphics = ruledGridLines(xs, ys);
    graphics.push(shadedRect(50.0, 100.0, 300.0, 20.0, "#ffe6e6e6"));
    const lines = ruledTexts(
      [
        ["Line", "Item", "Qty"],
        ["10", "Bolt", "4"],
        ["20", "Nut", "8"],
      ],
      xs,
      ys
    );
    const { header, rows } = firstRuledTable(lines, graphics);
    expect(header).toEqual(["Line", "Item", "Qty"]);
    expect(rows.length).toBe(2);
  });

  test("shaded_header_with_different_zebra_body_promoted", () => {
    const xs = [50.0, 200.0, 350.0];
    const ys = [100.0, 120.0, 140.0, 160.0, 180.0];
    const graphics = ruledGridLines(xs, ys);
    graphics.push(shadedRect(50.0, 100.0, 300.0, 20.0, "#ff1f4e79"));
    graphics.push(shadedRect(50.0, 140.0, 300.0, 20.0, "#ffd9e1f2"));
    const lines = ruledTexts(
      [
        ["Column A", "Column B"],
        ["Row 1", "10"],
        ["Row 2", "20"],
        ["Row 3", "30"],
      ],
      xs,
      ys
    );
    const { header, rows } = firstRuledTable(lines, graphics);
    expect(header).toEqual(["Column A", "Column B"]);
    expect(rows.length).toBe(3);
  });

  test("same_color_zebra_rows_not_promoted_to_header", () => {
    const xs = [50.0, 200.0, 350.0];
    const ys = [100.0, 120.0, 140.0, 160.0, 180.0];
    const graphics = ruledGridLines(xs, ys);
    graphics.push(shadedRect(50.0, 100.0, 300.0, 20.0, "#ffe6e6e6"));
    graphics.push(shadedRect(50.0, 140.0, 300.0, 20.0, "#ffe6e6e6"));
    const lines = ruledTexts(
      [
        ["Alice", "10"],
        ["Bob", "20"],
        ["Carol", "30"],
        ["Dave", "40"],
      ],
      xs,
      ys
    );
    const { header, rows } = firstRuledTable(lines, graphics);
    expect(header).toBeNull();
    expect(rows.length).toBe(4);
  });

  test("uniform_full_table_fill_not_promoted_to_header", () => {
    const xs = [50.0, 200.0, 350.0];
    const ys = [100.0, 120.0, 140.0, 160.0];
    const graphics = ruledGridLines(xs, ys);
    graphics.push(shadedRect(50.0, 100.0, 300.0, 60.0, "#ffe6e6e6"));
    const lines = ruledTexts(
      [
        ["Key A", "10"],
        ["Key B", "20"],
        ["Key C", "30"],
      ],
      xs,
      ys
    );
    const { header, rows } = firstRuledTable(lines, graphics);
    expect(header).toBeNull();
    expect(rows.length).toBe(3);
  });

  test("overlapping_table_fill_and_darker_header_fill_promoted", () => {
    const xs = [50.0, 200.0, 350.0];
    const ys = [100.0, 120.0, 140.0, 160.0];
    const graphics = ruledGridLines(xs, ys);
    graphics.push(shadedRect(50.0, 100.0, 300.0, 60.0, "#fff0f0f0"));
    graphics.push(shadedRect(50.0, 100.0, 300.0, 20.0, "#ffd0d0d0"));
    const lines = ruledTexts(
      [
        ["Item", "Qty"],
        ["Bolt", "4"],
        ["Nut", "8"],
      ],
      xs,
      ys
    );
    const { header, rows } = firstRuledTable(lines, graphics);
    expect(header).toEqual(["Item", "Qty"]);
    expect(rows.length).toBe(2);
  });
});

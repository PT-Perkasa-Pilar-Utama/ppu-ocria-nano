// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The #[cfg(test)] tests of liteparse markdown_layout/tables.rs for ruled grids
// whose row lines come from white boxes, and for rules outside the grid
// (crates-v2.23.3).

import { describe, expect, test } from "bun:test";

import {
  detectRuledTables,
  extractRuleSegments,
} from "../../src/ocria/markdown-layout/tables/ruled/index.js";
import type { TableRun } from "../../src/ocria/markdown-layout/tables/types.js";
import { lineWithSpans, stroke } from "../../src/ocria/markdown-layout/test-helpers.js";
import type { GraphicPrimitive } from "../../src/ocria/types/geometry.js";
import type { ProjectedLine } from "../../src/ocria/types/page.js";

/** A white fill-only cell background: no border, no visible fill. */
function whiteBox(x: number, y: number, w: number, h: number): GraphicPrimitive {
  return { Rect: { bbox: { x, y, width: w, height: h }, fill: "ffffffff", stroke: null } };
}

/**
 * Ruled columns at `xs` from `top` to `bottom`, rules only at `rules`, and a white box
 * per cell per text row (rows `pitch` apart from `top`).
 */
function whiteBoxGrid(
  xs: readonly number[],
  top: number,
  bottom: number,
  rules: readonly number[],
  pitch: number
): GraphicPrimitive[] {
  const g: GraphicPrimitive[] = rules.map((y) => stroke(xs[0], y, xs[xs.length - 1], y, 0.5));
  g.push(...xs.map((x) => stroke(x, top, x, bottom, 0.5)));
  for (let y = top; y + pitch <= bottom + 0.1; y += pitch) {
    for (let k = 0; k + 1 < xs.length; k++) g.push(whiteBox(xs[k], y, xs[k + 1] - xs[k], pitch));
  }
  return g;
}

function tableRows(runs: TableRun[]): string[][] {
  expect(runs.length).toBe(1);
  const b = runs[0].block;
  if (typeof b === "string" || !("Table" in b)) throw new Error("expected Block::Table");
  const all = b.Table.header === null ? b.Table.rows : [b.Table.header, ...b.Table.rows];
  return all.map((r) => r.map((c) => c.text));
}

function detect(lines: ProjectedLine[], graphics: GraphicPrimitive[], w: number, h: number) {
  return tableRows(detectRuledTables(lines, extractRuleSegments(graphics), w, h));
}

describe("ruled tables with soft row lines", () => {
  // A timetable rules every few rows and draws each row as white cell boxes: the boxes'
  // edges are its row lines, so each run of times stays its own row.
  test("white_cell_boxes_split_record_rows_between_rules", () => {
    const xs = [50.0, 150.0, 250.0, 350.0];
    const graphics = whiteBoxGrid(xs, 100.0, 220.0, [70.0, 100.0, 220.0], 30.0);
    graphics.push(...xs.map((x) => stroke(x, 70.0, x, 100.0, 0.5)));
    const header = ["South Ferry", "Chambers St", "Times Sq"];
    const times = [
      ["8:37", "8:42", "8:55"],
      ["8:41", "8:46", "8:59"],
      ["8:45", "8:50", "9:03"],
      ["8:48", "8:53", "9:06"],
    ];
    const lines = [
      lineWithSpans(
        [
          [header[0], 60.0],
          [header[1], 160.0],
          [header[2], 260.0],
        ],
        80.0,
        10.0
      ),
      ...times.map((row, i) =>
        lineWithSpans(
          [
            [row[0], 90.0],
            [row[1], 190.0],
            [row[2], 290.0],
          ],
          110.0 + 30.0 * i,
          10.0
        )
      ),
    ];
    expect(detect(lines, graphics, 612.0, 792.0)).toEqual([header, ...times]);
  });

  // Word draws a white box behind every text line of a tall cell. Their edges fall between
  // the lines of one paragraph, so the cell stays one row.
  test("white_line_boxes_inside_a_wrapped_cell_stay_one_row", () => {
    const xs = [50.0, 250.0, 450.0];
    const graphics = whiteBoxGrid(xs, 130.0, 250.0, [100.0, 130.0, 250.0], 30.0);
    graphics.push(...xs.map((x) => stroke(x, 100.0, x, 130.0, 0.5)));
    const left = [
      "Strong brand recognition and",
      "a loyal customer base across",
      "every region where we sell",
      "our flagship product line",
    ];
    const right = [
      "Long supplier lead times and",
      "a narrow product range that",
      "leaves us exposed when one",
      "category slows down",
    ];
    const lines = [
      lineWithSpans(
        [
          ["Strengths", 60.0],
          ["Weaknesses", 260.0],
        ],
        110.0,
        10.0
      ),
      ...left.map((l, i) =>
        lineWithSpans(
          [
            [l, 60.0],
            [right[i], 260.0],
          ],
          140.0 + 30.0 * i,
          10.0
        )
      ),
    ];
    const rows = detect(lines, graphics, 612.0, 792.0);
    expect(rows.length).toBe(2);
    expect(rows[1]).toEqual([left.join(" "), right.join(" ")]);
  });
});

describe("ruled tables with rules outside the grid", () => {
  // #674: a 2pt-wide filled accent beside a heading shares the table's left
  // rule x. Clustering joins the two verticals, so the accent's top and
  // bottom edges became two extra rows above the grid and pulled the heading
  // and the prose under it into the table.
  test("heading_accent_on_the_left_rule_does_not_join_the_table", () => {
    const xs = [35.0, 131.0, 227.0, 323.0, 419.0, 515.0];
    const graphics: GraphicPrimitive[] = [
      {
        Rect: {
          bbox: { x: 35.0, y: 44.0, width: 2.0, height: 11.0 },
          stroke: null,
          fill: "ff666666",
        },
      },
    ];
    for (const y of [98.0, 125.0, 152.0, 179.0]) graphics.push(stroke(xs[0], y, xs[5], y, 0.5));
    graphics.push(...xs.map((x) => stroke(x, 98.0, x, 179.0, 0.5)));

    const lines = [
      lineWithSpans([["Overview", 43.0]], 45.0, 12.0),
      lineWithSpans(
        [["The gardeners planted red tulips beside the path while the morning was cool.", 35.0]],
        63.0,
        10.0
      ),
      lineWithSpans([["Blue flowers opened after noon.", 35.0]], 75.0, 10.0),
    ];
    const cells = [0, 1, 2].map((r) => [1, 2, 3, 4, 5].map((c) => String(r * 5 + c)));
    cells.forEach((row, r) => {
      lines.push(
        lineWithSpans(
          row.map((t, k): [string, number] => [t, xs[k] + 2.0]),
          102.0 + 27.0 * r,
          9.0
        )
      );
    });
    expect(detect(lines, graphics, 550.0, 300.0)).toEqual(cells);
  });

  // Title rows stacked right on a grid, bounded only by short stubs on the
  // left rule (dense_table_070 in ParseBench-2), stay in the table: each stub
  // is within a row height of the next boundary, unlike #674's accent.
  test("title_rows_stacked_on_the_grid_stay_in_the_table", () => {
    const xs = [35.0, 131.0, 227.0, 323.0];
    const graphics: GraphicPrimitive[] = [
      {
        Rect: {
          bbox: { x: 35.0, y: 70.0, width: 1.5, height: 15.0 },
          stroke: null,
          fill: "ff666666",
        },
      },
    ];
    for (const y of [100.0, 115.0, 130.0, 145.0]) graphics.push(stroke(xs[0], y, xs[3], y, 0.5));
    graphics.push(stroke(xs[0], 70.0, xs[0], 145.0, 0.5));
    graphics.push(...xs.slice(1).map((x) => stroke(x, 100.0, x, 145.0, 0.5)));

    const lines = [
      lineWithSpans([["Schedule", 38.0]], 73.0, 9.0),
      lineWithSpans([["Section", 38.0]], 88.0, 9.0),
    ];
    for (let r = 0; r < 3; r++) {
      const spans = [0, 1, 2].map((c): [string, number] => [String(r * 3 + c + 1), xs[c] + 2.0]);
      lines.push(lineWithSpans(spans, 103.0 + 15.0 * r, 9.0));
    }
    const rows = detect(lines, graphics, 550.0, 300.0);
    expect(rows[0][0]).toBe("Schedule");
    expect(rows[1][0]).toBe("Section");
    expect(rows.length).toBe(5);
  });

  // A partial top border that covers whole columns (a column-group cap)
  // stays a row boundary even though it spans under half the table.
  test("partial_outer_border_over_whole_columns_bounds_a_row", () => {
    const xs = [35.0, 131.0, 227.0, 323.0, 419.0];
    const graphics: GraphicPrimitive[] = [stroke(xs[0], 60.0, xs[1], 60.0, 0.5)];
    for (const y of [90.0, 115.0, 140.0, 165.0]) graphics.push(stroke(xs[0], y, xs[4], y, 0.5));
    graphics.push(stroke(xs[0], 60.0, xs[0], 165.0, 0.5));
    graphics.push(stroke(xs[1], 60.0, xs[1], 165.0, 0.5));
    graphics.push(...xs.slice(2).map((x) => stroke(x, 90.0, x, 165.0, 0.5)));

    const lines = [lineWithSpans([["Group", 38.0]], 70.0, 9.0)];
    for (let r = 0; r < 3; r++) {
      const spans = [0, 1, 2, 3].map((c): [string, number] => [String(r * 4 + c + 1), xs[c] + 2.0]);
      lines.push(lineWithSpans(spans, 95.0 + 25.0 * r, 9.0));
    }
    const rows = detect(lines, graphics, 550.0, 300.0);
    expect(rows[0][0]).toBe("Group");
    expect(rows.length).toBe(4);
  });
});

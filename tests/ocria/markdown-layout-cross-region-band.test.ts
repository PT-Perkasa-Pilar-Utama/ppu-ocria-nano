// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The #[cfg(test)] band-retry and code-column tests of liteparse markdown_layout/cross_region.rs (crates-v2.23.3).

import { describe, expect, test } from "bun:test";

import { findCrossRegionTableMerge } from "../../src/ocria/markdown-layout/cross-region/index.js";
import { lineWithSpans } from "../../src/ocria/markdown-layout/test-helpers.js";
import type { ProjectedLine } from "../../src/ocria/types/page.js";

function atRegion(l: ProjectedLine, path: number[]): ProjectedLine {
  l.region_path = path;
  return l;
}

const texts = (ls: ProjectedLine[]): string[] => ls.map((l) => l.text);

describe("cross_region band retry", () => {
  // A body leaf runs the height of the page beside a short leaf of prices and amounts set
  // against its item and total rows: the table is the band the amounts span, and the body lines
  // above and below it stay out of the fused rows.
  test("amounts_beside_a_tall_body_leaf_fuse_within_their_band", () => {
    const body = (text: string, y: number) => atRegion(lineWithSpans([[text, 50]], y, 10), [0]);
    const amounts = (cells: Array<[string, number]>, y: number) =>
      atRegion(lineWithSpans(cells, y, 10), [1]);
    const lines = [
      body("Invoice to Contoso Trading", 100),
      body("Industrieweg 40", 114),
      body("2700 AB Zoetermeer", 128),
      body("Qty Unit", 200),
      body("3 pcs", 216),
      body("Net amount", 232),
      body("VAT 21%", 248),
      body("Total to pay", 264),
      body("Please pay to NL00 BANK", 300),
      body("Payment terms: Net 30 days", 314),
      amounts(
        [
          ["Unit price", 380],
          ["Amount", 450],
        ],
        200
      ),
      amounts(
        [
          ["100,00", 390],
          ["300,00", 450],
        ],
        216
      ),
      amounts([["300,00 EUR", 420]], 232),
      amounts([["63,00 EUR", 425]], 248),
      amounts([["363,00 EUR", 420]], 264),
    ];
    const m = findCrossRegionTableMerge(lines);
    expect(m).not.toBeNull();
    if (m == null) return;
    expect([m.start, m.end]).toEqual([0, 15]);
    expect(texts(m.before)).toEqual(texts(lines.slice(0, 3)));
    expect(texts(m.after)).toEqual(texts(lines.slice(8, 10)));
    expect(m.merged.length).toBe(5);
    expect(m.merged[4].text).toContain("Total to pay");
    expect(m.merged[4].text).toContain("363,00 EUR");
  });

  test("band_retry_leaves_sentences_beside_a_table_alone", () => {
    const body = (text: string, y: number) => atRegion(lineWithSpans([[text, 50]], y, 10), [0]);
    const values = (cells: Array<[string, number]>, y: number) =>
      atRegion(lineWithSpans(cells, y, 10), [1]);
    // Enough body above and below that only the band retry could fuse it.
    const lines: ProjectedLine[] = ["Energy", "Scope 1 and 2", "Water", "Waste"].map((t, i) =>
      body(t, 100 + i * 16)
    );
    [
      "1 Information is collected and reported to CDP annually for every site we run",
      "2 Data assumptions and calculations are consistent with the Greenhouse Gas Protocol",
      "3 Energy consumption is in megawatt hours and is revised from prior disclosures",
    ].forEach((note, i) => lines.push(body(note, 200 + i * 16)));
    ["Energy breakdown by source", "Electricity", "Natural gas", "Diesel"].forEach((t, i) =>
      lines.push(body(t, 300 + i * 16))
    );
    (
      [
        ["FY24", "0.2", "11.8"],
        ["CY23", "0.2", "11.4"],
        ["CY22", "0.2", "10.9"],
      ] as const
    ).forEach(([year, a, b], i) => {
      lines.push(
        values(
          [
            [year, 480],
            [a, 520],
            [b, 560],
          ],
          200 + i * 16
        )
      );
    });
    expect(findCrossRegionTableMerge(lines)).toBeNull();
  });

  // A purchase-order description column ("CHUJP 347u8,4 O845AP") runs to sentence length and
  // fills its leaf, but its cells are codes: it must not veto the row merge (#701).
  test("long_code_column_does_not_read_as_prose", () => {
    const columns: Array<[number, string[]]> = [
      [40, ["17", "63", "20", "53"]],
      [
        120,
        [
          "CHUJP 347u8,4 O845AP",
          "YGJHH 372d5,5 Q061AC",
          "CJECU 785e9,0 E801DQ",
          "DHAUF 836z8,0 B194AV",
        ],
      ],
      [270, ["23241,3528", "08081,3017", "52230,9958", "28377,5207"]],
      [350, ["13120,09", "19679,58", "54327,16", "48533,82"]],
    ];
    const lines: ProjectedLine[] = [];
    columns.forEach(([x, body], column) => {
      body.forEach((text, row) => {
        lines.push(atRegion(lineWithSpans([[text, x]], 100 + row * 15, 8), [column, 0]));
      });
    });
    const m = findCrossRegionTableMerge(lines);
    expect(m).not.toBeNull();
    if (m == null) return;
    expect(m.merged[0].text).toContain("17");
    expect(m.merged[0].text).toContain("CHUJP 347u8,4 O845AP");
    expect(m.merged[0].text).toContain("13120,09");
  });
});

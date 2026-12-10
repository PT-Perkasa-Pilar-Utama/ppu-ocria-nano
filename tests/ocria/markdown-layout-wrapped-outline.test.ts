// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// Regression tests for wrapped outline (PDF bookmark) headings: the tests of liteparse
// markdown_layout/wrapped_outline_tests.rs (crates-v2.23.3).

import { describe, expect, test } from "bun:test";

import type { PositionedBlock } from "../../src/ocria/markdown-layout/block-types.js";
import { classifyPageWithFilters } from "../../src/ocria/markdown-layout/classify/index.js";
import { line, page } from "../../src/ocria/markdown-layout/test-helpers.js";
import type { OutlineTarget } from "../../src/ocria/types/document.js";
import type { ParsedPage } from "../../src/ocria/types/page.js";

function outline(title: string, level: number, y: number | null): OutlineTarget {
  return { level, title, page_index: 0, y_pdf: y };
}

function classify(
  p: ParsedPage,
  headingMap: Array<[number, number]>,
  bookmarks: OutlineTarget[]
): PositionedBlock[] {
  return classifyPageWithFilters(p, headingMap, new Set(), bookmarks, "placeholder", new Set());
}

function headings(blocks: PositionedBlock[]): Array<[number, string]> {
  const out: Array<[number, string]> = [];
  for (const { block } of blocks) {
    if (typeof block !== "string" && "Heading" in block) {
      out.push([block.Heading.level, block.Heading.text]);
    }
  }
  return out;
}

describe("wrapped outline headings", () => {
  test("complete_two_and_three_line_bookmarks_emit_one_heading_with_union_bbox", () => {
    const cases: Array<[string, string[], number]> = [
      ["Complete wrapped bookmark title", ["Complete wrapped", "bookmark title"], 22],
      [
        "Another complete wrapped bookmark title",
        ["Another complete", "wrapped bookmark", "title"],
        34,
      ],
    ];
    for (const [title, fragments, expectedHeight] of cases) {
      const lines = fragments.map((text, i) => {
        const l = line(text, 50, 100 + i * 12, 10, 20);
        l.span_item_indices = [i];
        return l;
      });
      // The font-size map deliberately disagrees: these lines would be H4 from size alone, while
      // the verified bookmark is H1.
      const blocks = classify(page(lines), [[20, 4]], [outline(title, 1, 692)]);
      expect(headings(blocks)).toEqual([[1, title]]);
      const bbox = blocks[0].bbox;
      expect(bbox).not.toBeNull();
      expect([bbox?.y, bbox?.height]).toEqual([100, expectedHeight]);
      expect(blocks[0].text_item_indices).toEqual(fragments.map((_, i) => i));
    }
  });

  test("complete_bookmark_with_short_middle_fragment_joins_all_lines", () => {
    const p = page([
      line("A guide to", 50, 100, 10, 20),
      line("a", 50, 112, 10, 20),
      line("new approach", 50, 124, 10, 20),
    ]);
    const blocks = classify(p, [[20, 2]], [outline("A guide to a new approach", 1, 692)]);
    expect(headings(blocks)).toEqual([[1, "A guide to a new approach"]]);
  });

  test("dropped_decorative_divider_does_not_carry_bookmark_level_forward", () => {
    const p = page([
      line("Safety", 50, 100, 10, 20),
      line("—", 50, 112, 10, 20),
      line("Operating procedures", 50, 124, 10, 20),
    ]);
    const blocks = classify(p, [[20, 2]], [outline("Safety — Operating procedures", 1, 692)]);
    expect(headings(blocks)).toEqual([
      [1, "Safety"],
      [2, "Operating procedures"],
    ]);
  });

  test("incomplete_bookmark_prefix_does_not_merge_with_unrelated_following_text", () => {
    const p = page([
      line("A complete", 50, 100, 10, 10),
      line("Unrelated paragraph sentence. More prose follows.", 50, 112, 10, 10),
    ]);
    const blocks = classify(p, [], [outline("A complete wrapped title", 1, 692)]);
    expect(headings(blocks)).toEqual([[1, "A complete"]]);
    expect(
      blocks.some(
        (b) =>
          typeof b.block !== "string" &&
          "Paragraph" in b.block &&
          b.block.Paragraph.text.includes("Unrelated paragraph sentence")
      )
    ).toBe(true);
  });

  test("separate_bookmarks_of_the_same_style_remain_separate_headings", () => {
    const p = page([
      line("First independent heading", 50, 100, 10, 14),
      line("Body paragraph between sections.", 50, 130, 10, 10),
      line("Second independent heading", 50, 180, 10, 14),
    ]);
    const blocks = classify(
      p,
      [[14, 2]],
      [outline("First independent heading", 1, 692), outline("Second independent heading", 1, 612)]
    );
    expect(headings(blocks)).toEqual([
      [1, "First independent heading"],
      [1, "Second independent heading"],
    ]);
  });

  test("adjacent_headings_with_distinct_bookmarks_remain_separate", () => {
    const first = "First independent heading";
    const second = "Second independent heading";
    const firstLine = line(first, 50, 100, 10, 14);
    firstLine.span_item_indices = [0];
    const secondLine = line(second, 50, 112, 10, 14);
    secondLine.span_item_indices = [1];
    const blocks = classify(
      page([firstLine, secondLine]),
      [[14, 1]],
      [outline(first, 1, 692), outline(second, 1, 680)]
    );
    expect(headings(blocks)).toEqual([
      [1, first],
      [1, second],
    ]);
    expect(blocks[0].text_item_indices).toEqual([0]);
    expect(blocks[1].text_item_indices).toEqual([1]);
  });

  test("repeated_bookmark_prefix_keeps_existing_heading_merge", () => {
    for (const title of ["Safety Safety", "Safety Safety Procedures"]) {
      const p = page([line("Safety", 50, 100, 10, 14), line("Safety", 50, 112, 10, 14)]);
      const blocks = classify(p, [[14, 1]], [outline(title, 1, 692)]);
      expect(headings(blocks)).toEqual([[1, "Safety Safety"]]);
    }
  });

  test("bookmark_shorter_than_visible_line_keeps_the_full_visible_heading", () => {
    const visible = "Bookmark title followed by extra words";
    const p = page([line(visible, 50, 100, 10, 14)]);
    const blocks = classify(p, [], [outline("Bookmark title", 1, 692)]);
    expect(headings(blocks)).toEqual([[1, visible]]);
  });

  test("tagged_heading_level_wins_over_bookmark_level", () => {
    const tagged = line("Tagged heading", 50, 100, 10, 14);
    tagged.mcid = 7;
    const p = page([tagged]);
    p.struct_nodes = [{ role: "H3", mcids: [7], bbox: null, alt_text: null }];
    const blocks = classify(p, [], [outline("Tagged heading", 1, 692)]);
    expect(headings(blocks)).toEqual([[3, "Tagged heading"]]);
  });

  test("separate_bookmark_on_continuation_line_stops_wrapped_title_merge", () => {
    const p = page([
      line("The verified heading", 50, 100, 10, 14),
      line("continuation", 50, 112, 10, 14),
    ]);
    const blocks = classify(
      p,
      [],
      [outline("The verified heading continuation", 1, 692), outline("continuation", 2, 680)]
    );
    expect(headings(blocks)).toEqual([
      [1, "The verified heading"],
      [2, "continuation"],
    ]);
  });

  test("overlapping_bookmark_on_middle_fragment_stops_wrapped_title_merge", () => {
    const p = page([
      line("A guide to", 50, 100, 10, 20),
      line("a", 50, 112, 10, 20),
      line("new approach", 50, 124, 10, 20),
    ]);
    const blocks = classify(
      p,
      [[20, 2]],
      [outline("A guide to a new approach", 1, 692), outline("a new", 2, 680)]
    );
    expect(headings(blocks)).toEqual([
      [1, "A guide to a"],
      [2, "new approach"],
    ]);
  });

  test("tagged_continuation_line_stops_wrapped_title_merge", () => {
    const continuation = line("continuation", 50, 112, 10, 14);
    continuation.mcid = 8;
    const p = page([line("The verified heading", 50, 100, 10, 14), continuation]);
    p.struct_nodes = [{ role: "H3", mcids: [8], bbox: null, alt_text: null }];
    const blocks = classify(p, [], [outline("The verified heading continuation", 1, 692)]);
    expect(headings(blocks)).toEqual([
      [1, "The verified heading"],
      [3, "continuation"],
    ]);
  });

  test("printed_toc_entries_are_not_promoted_by_matching_bookmarks", () => {
    const entries = [
      "Introduction 1",
      "Background and Scope 4",
      "Methods and Materials 8",
      "Results and Discussion 12",
    ];
    const p = page(entries.map((text, i) => line(text, 50, 100 + i * 20, 10, 10)));
    const blocks = classify(p, [], [outline("Introduction", 1, null)]);
    expect(headings(blocks)).toEqual([]);
    const paragraphText = blocks
      .flatMap((b) =>
        typeof b.block !== "string" && "Paragraph" in b.block ? [b.block.Paragraph.text] : []
      )
      .join("\n");
    for (const entry of entries) expect(paragraphText).toContain(entry);
  });
});

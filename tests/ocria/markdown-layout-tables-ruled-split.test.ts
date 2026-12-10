// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The #[cfg(test)] tests of liteparse markdown_layout/tables.rs for
// split_span_at_rules (crates-v2.23.3).

import { describe, expect, test } from "bun:test";

import { f32 } from "../../src/ocria/rust.js";
import { splitSpanAtRules } from "../../src/ocria/markdown-layout/tables/ruled/index.js";
import { textItem } from "../../src/ocria/types/text-item.js";

describe("split_span_at_rules", () => {
  // A ruled row PDFium hands over as one item: cut at the spaces the rules pass through, and
  // leave a span with no space near a rule (a real straddle) whole.
  test("ruled_row_item_splits_at_rules", () => {
    const span = textItem({
      text: "214015-E 234459-E 394897-E",
      x: f32(82.6),
      width: f32(26.0 * f32(6.67)),
      height: 8.0,
    });
    const parts = splitSpanAtRules(span, [f32(139.3), 200.0]);
    expect(parts.map((p) => p.text)).toEqual(["214015-E", "234459-E", "394897-E"]);
    expect(parts[1].x > f32(139.3) && parts[0].x + parts[0].width < 142.0).toBe(true);
    const prose = textItem({
      text: "Continuous prose crossing",
      x: f32(82.6),
      width: 25.0 * 6.0,
      height: 8.0,
    });
    expect(splitSpanAtRules(prose, [120.0]).length).toBe(1);
  });

  // A column header turned 90 degrees can straddle a column rule in the projected frame:
  // its characters run down its box, not across it, so it is not cut there.
  test("rotated_span_is_not_split_at_rules", () => {
    const span = textItem({
      text: "66 St Lincoln",
      x: 119.0,
      width: 25.0,
      height: 40.0,
      rotation: 270.0,
    });
    const parts = splitSpanAtRules(span, [f32(132.6)]);
    expect(parts.length).toBe(1);
    expect(parts[0].text).toBe("66 St Lincoln");
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The outline of format_json_result: the #[cfg(test)] test
// complete_result_json_includes_outline_and_page_only_json_does_not of liteparse
// crates/liteparse/src/output/json.rs (crates-v2.23.3).

import { expect, test } from "bun:test";

import { formatJson, formatJsonResult } from "../../src/ocria/output/json.js";
import type { ParseResult } from "../../src/ocria/output/types.js";

const result = (outline: ParseResult["outline"]): ParseResult => ({
  total_pages: 0,
  pages: [],
  outline,
  page_errors: [],
  images: [],
  image_error_count: 0,
});

test("complete result json includes the outline and page-only json does not", () => {
  const s = formatJsonResult(
    result([
      { level: 1, title: "Chapter", page_index: 0, y_pdf: 720 },
      { level: 2, title: "Section", page_index: 3, y_pdf: null },
    ]),
    false
  );
  expect(JSON.parse(s).outline).toEqual([
    { level: 1, title: "Chapter", page_index: 0, y_pdf: 720 },
    { level: 2, title: "Section", page_index: 3, y_pdf: null },
  ]);
  // y_pdf is an f32 field: it prints with a decimal point
  expect(s).toContain('"y_pdf": 720.0');
  expect(JSON.parse(formatJsonResult(result([]), false)).outline).toEqual([]);
  expect("outline" in JSON.parse(formatJson([]))).toBe(false);
});

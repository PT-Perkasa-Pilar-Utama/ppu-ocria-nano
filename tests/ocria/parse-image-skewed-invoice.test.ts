// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// skewed_invoice_keeps_amounts_in_their_tables of liteparse crates/liteparse/src/parser.rs
// (crates-v2.23.3): the skewed invoice scan of issue #719, replayed from its OCR detections.
// Deskewed, the amounts line up with their labels and nothing crosses the gap left of them,
// which must not split them off as a column.

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { mergeOcrResults } from "../../src/ocria/ocr-merge/index.js";
import type { OcrResult } from "../../src/ocria/ocr/types.js";
import { projectPagesForMarkdown } from "../../src/ocria/projection/index.js";
import { applyLayoutBlocks } from "../../src/ocria/stages/apply-layout-join.js";
import { documentSignals } from "../../src/ocria/stages/document-signals.js";
import { extractBlocks } from "../../src/ocria/stages/extract-blocks.js";
import type { Page } from "../../src/ocria/types/page.js";

const FIXTURE = new URL("../fixtures/upstream/skewed_invoice_ocr.json", import.meta.url);

test("skewed invoice keeps amounts in their tables", () => {
  // the fixture omits `words` and `faint`, which serde defaults
  const results = (JSON.parse(readFileSync(FIXTURE, "utf8")) as Array<Partial<OcrResult>>).map(
    (r) => ({ words: [], faint: false, ...r }) as OcrResult
  );
  const page: Page = {
    page_number: 1,
    page_width: 595.68,
    page_height: 841.92,
    text_items: [],
    graphics: [],
    struct_nodes: [],
    image_refs: [],
  };
  const pages = [page];
  mergeOcrResults(
    pages,
    [
      {
        page_number: 1,
        dpi: 150,
        has_native_text: false,
        image_rects: [],
        replace_native: false,
        results,
      },
    ],
    false,
    true
  );
  expect(pages[0].ocr_deskew).not.toBeNull();
  const parsed = projectPagesForMarkdown(pages);
  const signals = documentSignals(parsed, false);
  const options = { outline: [], image_mode: "placeholder" as const, keep_headers_footers: false };
  const blocks = parsed.map((p) => extractBlocks(p, signals, options));
  const md = applyLayoutBlocks(parsed, blocks, { wantsMarkdown: true, extractBlocks: false }) ?? "";
  for (const row of [
    "| Pos | Our item code | Description | Qty Unit | Unit price | Amount |",
    "| 10 | NW-DESK-120 | Office desk 120x80, flat packed | 3 pcs | 100,00 | 300,00 |",
    "| Net amount | 300,00 EUR |",
    "| VAT 21% | 63,00 EUR |",
    "| Total to pay | 363,00 EUR |",
  ]) {
    expect(md, row).toContain(row);
  }
});

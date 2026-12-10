// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): extract_page_text_items, extract_page_text_items_pass.

import { f32 } from "../../ocria/rust.js";
import type { TextItem } from "../../ocria/types/text-item.js";
import type { GlyphResolver } from "../glyph-resolver/index.js";
import type { Page } from "../pdfium/page.js";
import type { TextPage } from "../pdfium/text-page.js";
import type { RectF } from "../pdfium/types.js";
import { dedupOverlappingItems } from "./dedup.js";
import type { ExtractionOutputOptions } from "./options.js";
import { PageTextPass } from "./page-text.js";
import type { SpaceCal } from "./space-recovery.js";

/** What one pass over a page's characters produces. */
type PassResult = {
  items: TextItem[];
  /** The space calibration the pass ended with, to seed a second pass. */
  cal: SpaceCal;
  /** A font set tighter than its space metric was found: a seeded second pass reads it from the start. */
  tight: boolean;
};

/** One pass over the page's characters, then the off-page filter and the overpaint dedupe. */
function extractPageTextItemsPass(
  page: Page,
  textPage: TextPage,
  viewBox: RectF,
  resolver: GlyphResolver | null,
  options: ExtractionOutputOptions,
  mathChars: ReadonlySet<number>,
  seedCal: SpaceCal | null
): PassResult {
  const charCount = textPage.charCount();
  if (charCount <= 0) return { items: [], cal: new Map(), tight: false };
  const pass = new PageTextPass(
    page,
    textPage,
    viewBox,
    resolver,
    options,
    charCount,
    mathChars,
    seedCal
  );
  pass.run();
  // Drop items entirely outside the page view box: print-spread and imposed PDFs carry the
  // neighbouring page's text beyond the page edge. Partially visible items are kept.
  const [vbW, vbH] = page.viewportSize(viewBox);
  const onPage = pass.items.filter(
    (it) =>
      it.x < vbW &&
      f32(it.x + Math.max(it.width, f32(0.1))) > 0 &&
      it.y < vbH &&
      f32(it.y + Math.max(it.height, f32(0.1))) > 0
  );
  // Dedup: some PDFs (chart and figure annotations) produce duplicate text objects at the same position.
  return {
    items: dedupOverlappingItems(onPage),
    cal: pass.spaces.cal,
    tight: pass.spaces.tightSpacing && seedCal === null,
  };
}

/**
 * The text items of a page: segments of characters grouped by spatial proximity, clipped to the
 * page view, with duplicate and overpainted items removed.
 */
export function extractPageTextItems(
  page: Page,
  textPage: TextPage,
  viewBox: RectF,
  resolver: GlyphResolver | null,
  options: ExtractionOutputOptions,
  /** Chars a TeX math span consumed: the math item carries their text. */
  mathChars: ReadonlySet<number>
): TextItem[] {
  const first = extractPageTextItemsPass(
    page,
    textPage,
    viewBox,
    resolver,
    options,
    mathChars,
    null
  );
  if (!first.tight) return first.items;
  // A font set tighter than its space metric is only known once the page has shown a few of its
  // spaces, so the words before that fused ("believeIamjust"); read the page once more with the
  // calibration known from the start.
  return extractPageTextItemsPass(page, textPage, viewBox, resolver, options, mathChars, first.cal)
    .items;
}

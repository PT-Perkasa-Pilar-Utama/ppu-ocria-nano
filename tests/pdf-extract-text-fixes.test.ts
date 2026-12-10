// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// Tests of the text recoveries of crates-v2.23.3 (#645, #683, #688, #746) that have no upstream
// test of their own, against src/pdf/extract/: page rotation, letter-spacing, Wingdings, the
// ligatures Word's subsets misdecode, Greek mu, decorations and reversed runs.

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import type { GraphicPrimitive } from "../src/ocria/types/geometry.js";
import type { Page } from "../src/ocria/types/page.js";
import type { TextItem, WordBox } from "../src/ocria/types/text-item.js";
import { textItem } from "../src/ocria/types/text-item.js";
import {
  greekMu,
  isWingdingsFont,
  misdecodedFtLigature,
  misdecodedTiLigature,
  wingdingsChar,
} from "../src/pdf/extract/char-fixes.js";
import { assignTextDecorations, hasThinHGraphics } from "../src/pdf/extract/decorations.js";
import { isCombiningMark } from "../src/pdf/extract/misc.js";
import type { ExtractionOutputOptions } from "../src/pdf/extract/options.js";
import { defaultExtractionOutputOptions } from "../src/pdf/extract/options.js";
import { extractPagesAndImages } from "../src/pdf/extract/pages.js";
import { fixReversedRuns } from "../src/pdf/extract/reversed-runs.js";
import { Library } from "../src/pdf/pdfium/library.js";
import type { CharInfo, TextPage } from "../src/pdf/pdfium/text-page.js";
import { reverseVisualRtl } from "../src/pdf/extract/segment-rtl.js";
import { buildPdf, streamObject, type1PagePdf } from "./pdf-build.js";

let lib: Library;

beforeAll(async () => {
  lib = await Library.init();
});

afterAll(() => {
  // The wasm instance is dropped with the process; there is no library close.
});

/** Open `pdf`, extract it, and close it. */
function extractBytes(pdf: Uint8Array, output: Partial<ExtractionOutputOptions> = {}): Page[] {
  const document = lib.loadDocumentFromBytes(pdf, null);
  try {
    return extractPagesAndImages(document, {
      targetPages: null,
      maxPages: Number.MAX_SAFE_INTEGER,
      extractLinks: false,
      glyphResolver: null,
      output: { ...defaultExtractionOutputOptions(), ...output },
    }).pages;
  } finally {
    document.close();
  }
}

const SENTENCE = "The quick brown fox jumps over the lazy dog again and again";

describe("recoveries of #645, #683 and #746", () => {
  // A page whose glyphs all read at one quarter turn is turned upright before extraction; the
  // page records the turns so the boxes can be turned back.
  test("a_wholly_rotated_born_digital_page_is_turned_upright", () => {
    const content = `BT /F1 12 Tf 72 700 Td (${SENTENCE}) Tj ET`;
    for (const [rotate, turns] of [
      [90, 3],
      [180, 2],
      [270, 1],
    ]) {
      const page = extractBytes(type1PagePdf("Helvetica", content, `/Rotate ${rotate}`))[0];
      expect(page.auto_upright_turns, `rotate ${rotate}`).toBe(turns);
      expect(page.text_items.map((i) => [i.text, i.rotation])).toEqual([[SENTENCE, 0]]);
    }
    const upright = extractBytes(type1PagePdf("Helvetica", content))[0];
    expect(upright.auto_upright_turns).toBeUndefined();
  });

  // Tracked text: PDFium inserts a space wherever the gap passes its threshold ("P h o n e").
  test("generated_spaces_of_letter_spacing_are_dropped", () => {
    const content =
      "BT /F1 12 Tf 72 700 Td [(P) -600 (h) -600 (o) -600 (n) -600 (e) -600 ( n) -600 (u) -600 (m)] TJ ET";
    const items = extractBytes(type1PagePdf("Helvetica", content))[0].text_items;
    expect(items.map((i) => i.text)).toEqual(["Phone num"]);
  });

  test("wingdings_codes_read_as_the_bullets_they_draw", () => {
    const items = extractBytes(
      type1PagePdf("Wingdings", "BT /F1 12 Tf 72 700 Td (nl\\247) Tj ET")
    )[0].text_items;
    expect(items.map((i) => i.text)).toEqual(["■●▪"]);
    expect(wingdingsChar("")).toBe("▪");
    expect(wingdingsChar("A")).toBeNull();
    expect(isWingdingsFont("ABCDEE+Wingdings-Regular")).toBe(true);
    expect(isWingdingsFont("Wingdings,Bold")).toBe(true);
    expect(isWingdingsFont("Wingdings2")).toBe(false);
    expect(isWingdingsFont("Wingdings 3")).toBe(false);
    expect(isWingdingsFont("Arial")).toBe(false);
  });

  test("combining_marks_of_thai_arabic_hebrew_and_indic_scripts", () => {
    for (const c of ["́", "่", "َ", "ְ", "़"]) expect(isCombiningMark(c), c).toBe(true);
    for (const c of ["a", "ก", "ا"]) expect(isCombiningMark(c), c).toBe(false);
  });
});

describe("char fixes of Word's subsets", () => {
  /** A text page whose char `k` has the code point of `text[k]`. */
  function textOf(text: string): TextPage {
    const cps = Array.from(text).map((c) => c.codePointAt(0) ?? 0);
    // SAFETY: only `unicode(k)` is read by the functions under test.
    return { unicode: (k: number): number => cps[k] ?? 0 } as unknown as TextPage;
  }
  const rec = (w: number, h: number): CharInfo =>
    // SAFETY: only `looseBox` is read by the functions under test.
    ({ looseBox: { left: 0, right: w, bottom: 0, top: h } }) as unknown as CharInfo;

  test("a_ligature_wide_colon_between_lowercase_letters_is_ti", () => {
    const tp = textOf("fes:val");
    expect(misdecodedTiLigature(tp, 3, 7, ":", rec(5.5, 12))).toBe(true);
    // a real colon is narrow
    expect(misdecodedTiLigature(tp, 3, 7, ":", rec(2.6, 12))).toBe(false);
    // no lowercase letter after it
    expect(misdecodedTiLigature(textOf("fes: Val"), 3, 8, ":", rec(5.5, 12))).toBe(false);
  });

  test("a_nine_inside_a_lowercase_word_is_ti_but_not_inside_a_code", () => {
    expect(misdecodedTiLigature(textOf("Fes9val"), 3, 7, "9", rec(5.5, 12))).toBe(true);
    expect(misdecodedTiLigature(textOf("003d3c9f"), 6, 8, "9", rec(5.5, 12))).toBe(false);
  });

  test("a_ligature_wide_greater_than_sign_between_lowercase_letters_is_ft", () => {
    const tp = textOf("scha>skri");
    expect(misdecodedFtLigature(tp, 4, 9, ">", rec(5.5, 12))).toBe(true);
    expect(misdecodedFtLigature(tp, 4, 9, ">", rec(2.6, 12))).toBe(false);
  });

  test("the_micro_sign_is_mu_next_to_a_greek_letter", () => {
    expect(greekMu(textOf("μµέτ"), 1, 4, "µ")).toBe("μ");
    expect(greekMu(textOf("5 µm"), 2, 4, "µ")).toBe("µ");
  });
});

describe("assignTextDecorations", () => {
  const words = (xs: Array<[string, number]>): WordBox[] =>
    xs.map(([text, x]) => ({ text, x, y: 100, width: 40, height: 10 }));
  const item = (): TextItem =>
    textItem({
      text: "alpha beta gamma",
      x: 100,
      y: 100,
      width: 140,
      height: 10,
      words: words([
        ["alpha", 100],
        ["beta", 150],
        ["gamma", 200],
      ]),
    });
  const stroke = (x1: number, x2: number, y: number): GraphicPrimitive => ({
    Stroke: { x1, y1: y, x2, y2: y, color: null, width: 0.5 },
  });

  test("a_line_under_one_word_splits_the_item_into_pieces", () => {
    const items = [item()];
    assignTextDecorations(items, [stroke(100, 140, 111)]);
    expect(items[0].underline).toBe(false);
    expect(items[0].style_pieces.map((p) => [p.text, p.underline, p.x, p.width])).toEqual([
      ["alpha", true, 100, 40],
      ["beta gamma", false, 150, 90],
    ]);
  });

  test("a_redline_split_into_pieces_counts_as_one_line", () => {
    const items = [item()];
    // Two strokes 1pt apart merge into one line over the first two words (57% of the item).
    assignTextDecorations(items, [stroke(100, 150, 105), stroke(151, 180, 105)]);
    expect(items[0].style_pieces.map((p) => [p.text, p.strike])).toEqual([
      ["alpha beta", true],
      ["gamma", false],
    ]);
  });

  test("a_line_under_the_whole_item_marks_it_and_keeps_it_whole", () => {
    const items = [item()];
    assignTextDecorations(items, [stroke(98, 242, 111)]);
    expect(items[0].underline).toBe(true);
    expect(items[0].style_pieces).toEqual([]);
  });

  test("thin_horizontal_graphics_are_found_by_has_thin_h_graphics", () => {
    expect(hasThinHGraphics([stroke(0, 50, 10)])).toBe(true);
    expect(hasThinHGraphics([])).toBe(false);
    expect(
      hasThinHGraphics([
        { Rect: { bbox: { x: 0, y: 0, width: 50, height: 30 }, fill: null, stroke: null } },
      ])
    ).toBe(false);
  });
});

describe("fixReversedRuns", () => {
  test("a_reversed_bracketed_number_is_turned_back_into_one", () => {
    const run = (text: string, x: number, width: number): TextItem =>
      textItem({ text, x, y: 100, width, height: 10 });
    const items = [run(")", 100, 5), run("40", 105, 10), run("(", 115, 5)];
    fixReversedRuns(items, [0, 1, 2]);
    expect(items.map((i) => i.text)).toEqual(["(", "40", ")"]);
    expect(items.map((i) => i.followed_by_space)).toEqual([false, false, false]);
  });

  test("a_run_followed_by_a_gap_is_followed_by_a_space", () => {
    const run = (text: string, x: number): TextItem =>
      textItem({ text, x, y: 100, width: 20, height: 10 });
    const items = [run("ab", 100), run("cd", 130)];
    fixReversedRuns(items, [0]);
    expect(items[0].followed_by_space).toBe(true);
  });
});

describe("text of the character loop", () => {
  // PDFium reports a character outside the BMP as two UTF-16 halves.
  test("a_character_outside_the_bmp_is_read_from_its_two_halves", () => {
    const cmap =
      "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /X def /CMapType 2 def " +
      "1 begincodespacerange <00> <FF> endcodespacerange " +
      "2 beginbfchar <41> <D835DC3F> <42> <0042> endbfchar endcmap end end";
    const pdf = buildPdf("%PDF-1.4", [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 6 0 R >>",
      streamObject("BT /F1 12 Tf 20 100 Td (ABAB) Tj ET"),
      streamObject(cmap),
    ]);
    // U+1D43F (math italic L) folds to the plain letter.
    expect(extractBytes(pdf)[0].text_items.map((i) => i.text)).toEqual(["LBLB"]);
  });

  test("word_boxes_of_a_quarter_turned_line_are_turned_back_with_it", () => {
    const content = "BT /F1 12 Tf 0 -1 1 0 300 700 Tm (Revenue rose by twelve) Tj ET";
    const [item] = extractBytes(type1PagePdf("Helvetica", content), { emit_word_boxes: true })[0]
      .text_items;
    expect(item.words.map((w) => w.text)).toEqual(["Revenue", "rose", "by", "twelve"]);
    for (const w of item.words) {
      expect(w.x).toBeGreaterThanOrEqual(item.x - 0.01);
      expect(w.x + w.width).toBeLessThanOrEqual(item.x + item.width + 0.01);
      expect(w.y).toBeGreaterThanOrEqual(item.y - 0.01);
      expect(w.y + w.height).toBeLessThanOrEqual(item.y + item.height + 0.01);
      // the line reads along y: every word box is one line wide
      expect(w.width).toBeCloseTo(item.width, 1);
    }
  });
});

describe("reverseVisualRtl", () => {
  const ALEF_BET_GIMEL = "\u05d0\u05d1\u05d2";
  const state = (
    spans: Array<[number, number, number]>
  ): Parameters<typeof reverseVisualRtl>[0] => ({
    text: ALEF_BET_GIMEL,
    words: [{ text: ALEF_BET_GIMEL, x: 0, y: 0, width: 34, height: 10 }],
    dirRtl: true,
    rtlSpans: spans,
  });

  // Visual-order PDFs emit Hebrew glyphs left to right: every pair advances to the right.
  test("letters_that_advance_left_to_right_are_reversed", () => {
    const s = state([
      [1, 0, 10],
      [2, 12, 22],
      [3, 24, 34],
    ]);
    reverseVisualRtl(s);
    expect(s.text).toBe("\u05d2\u05d1\u05d0");
    expect(s.words[0].text).toBe("\u05d2\u05d1\u05d0");
  });

  test("letters_that_advance_right_to_left_are_left_alone", () => {
    const s = state([
      [1, 24, 34],
      [2, 12, 22],
      [3, 0, 10],
    ]);
    reverseVisualRtl(s);
    expect(s.text).toBe(ALEF_BET_GIMEL);
  });

  test("a_segment_with_latin_letters_is_left_alone", () => {
    const s = state([
      [1, 0, 10],
      [2, 12, 22],
    ]);
    s.text = `${ALEF_BET_GIMEL}abc`;
    reverseVisualRtl(s);
    expect(s.text).toBe(`${ALEF_BET_GIMEL}abc`);
  });

  test("a_combining_mark_stays_with_its_base_letter", () => {
    const s = state([
      [1, 0, 10],
      [3, 12, 22],
    ]);
    s.text = "\u05d0\u05b0\u05d1";
    s.words = [];
    reverseVisualRtl(s);
    expect(s.text).toBe("\u05d1\u05d0\u05b0");
  });
});

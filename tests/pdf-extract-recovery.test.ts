// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// Ports the tests that LiteParse crates-v2.23.3 added for the extract stage: the `#[cfg(test)]`
// tests of extract.rs (em clamp, math alphanumerics, quarter-turned lines) and the integration
// tests `r2l_viewer_direction.rs`, `unmapped_cid_glyphs.rs`, `punctuation.rs` and the ownership
// tests of `clipped_text.rs` (against `TextClip`; the raw item mode they read has no port).

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { projectPagesToGrid } from "../src/ocria/projection/index.js";
import type { Page } from "../src/ocria/types/page.js";
import { CharInfoChunks, textObject } from "../src/pdf/extract/chars.js";
import { defaultExtractionOutputOptions } from "../src/pdf/extract/options.js";
import type { ExtractionOutputOptions } from "../src/pdf/extract/options.js";
import { emClampedBounds } from "../src/pdf/extract/segment-bounds.js";
import { foldMathAlphanumeric, normalizePunct } from "../src/pdf/extract/misc.js";
import { extractPagesAndImages } from "../src/pdf/extract/pages.js";
import { Library } from "../src/pdf/pdfium/library.js";
import { TextClip } from "../src/pdf/text-clip/index.js";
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

/** The projected text of the first page, as the parse output carries it. */
function pageText(pdf: Uint8Array, output: Partial<ExtractionOutputOptions> = {}): string {
  return projectPagesToGrid(extractBytes(pdf, output))[0].text;
}

describe("extract.rs unit tests of 2.23.3", () => {
  test("em_clamp_cuts_broken_metric_boxes_only", () => {
    // 62pt loose box around a 12pt em line with baseline at 360: cut to a normal band
    const [t, b] = emClampedBounds(300, 362, 12, 360);
    expect(Math.abs(t - 346.8)).toBeLessThan(0.01);
    expect(Math.abs(b - 362)).toBeLessThan(0.01);
    // a healthy 15pt box, or one with no em / baseline, is left alone
    expect(emClampedBounds(348, 363, 12, 360)).toEqual([348, 363]);
    expect(emClampedBounds(300, 362, null, 360)).toEqual([300, 362]);
    expect(emClampedBounds(300, 362, 12, null)).toEqual([300, 362]);
  });

  test("math_alphanumerics_fold_to_plain", () => {
    const fold = (s: string): string =>
      Array.from(s)
        .map((c) => normalizePunct(c, false))
        .join("");
    expect(fold("𝐿𝑜𝑤 𝐵𝐴𝑉 = 𝑅𝑍𝑀𝑆")).toBe("Low BAV = RZMS");
    expect(fold("𝐱 𝔸 𝟙𝟚 𝛼𝛽 𝚺 ∂")).toBe("x A 12 αβ Σ ∂");
    // the fold also runs when typographic punctuation is kept
    expect(normalizePunct("𝐿", true)).toBe("L");
    expect(foldMathAlphanumeric("a")).toBe("a");
  });

  // A run turned a quarter turn advances along y. Read in viewport coordinates, every glyph of a
  // run reading top to bottom sat "below" the one before it, so the run was cut at each glyph
  // gap; a run reading bottom to top stayed whole.
  test("quarter_turned_lines_stay_whole_in_both_directions", () => {
    // `0 -1 1 0` turns the text 90 degrees clockwise (reads top to bottom, lines stack right to
    // left); `0 1 -1 0` turns it the other way.
    const content =
      "BT /F1 12 Tf 0 -1 1 0 300 700 Tm (Revenue rose by twelve percent.) Tj ET\n" +
      "BT /F1 12 Tf 0 -1 1 0 282 700 Tm (Costs fell by three percent.) Tj ET\n" +
      "BT /F1 12 Tf 0 1 -1 0 100 300 Tm (Revenue rose by twelve percent.) Tj ET\n" +
      "BT /F1 12 Tf 0 1 -1 0 118 300 Tm (Costs fell by three percent.) Tj ET";
    const items = extractBytes(type1PagePdf("Helvetica", content))[0].text_items;
    const lines = (rotation: number): string[] =>
      items
        .filter((it) => Math.abs(it.rotation - rotation) < 1)
        .map((it) => it.text)
        .sort();
    const expected = ["Costs fell by three percent.", "Revenue rose by twelve percent."];
    expect(lines(90)).toEqual(expected);
    expect(lines(270)).toEqual(expected);
    // The item's box is in viewport coordinates either way: one line height wide.
    for (const item of items) {
      expect(item.width, `${item.text} is ${item.width}x${item.height}`).toBeLessThan(20);
      expect(item.height, `${item.text} is ${item.width}x${item.height}`).toBeGreaterThan(100);
    }
  });
});

/** `r2l_viewer_direction.rs`: the page of one line set in a document with `/Direction`. */
function r2lPdf(direction: string): Uint8Array {
  const content =
    "BT /F1 1 Tf 12 0 0 12 72 700 Tm " +
    "[(W) -0.6 (.I.S) -0.6 (.E.-CS) -0.6 (I 300 Ch) -0.6 (ina Tracker\\231,)] TJ " +
    "12 0 0 12 72 670 Tm [(Charges \\(Note 2\\) Tr) -0.6 (ust\\231 \\(40\\))] TJ ET";
  return buildPdf("%PDF-1.7", [
    `<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /Direction /${direction} >> >>`,
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    streamObject(content),
  ]);
}

describe("r2l_viewer_direction", () => {
  // A document whose viewer preferences say `/Direction /R2L` makes PDFium hand back the pieces of
  // any left-to-right line that needs bidi reordering (a trademark sign is enough) in
  // right-to-left order, with the brackets it moved mirrored. The text still reads left to right.
  test("r2l_viewer_direction_keeps_ltr_lines_in_order", () => {
    const lines = (direction: string): string[] =>
      pageText(r2lPdf(direction))
        .split("\n")
        .map((l) => l.trim().replace("TM", "\u2122"))
        .filter((l) => l !== "");
    const expected = ["W.I.S.E.-CSI 300 China Tracker™,", "Charges (Note 2) Trust™ (40)"];
    expect(lines("L2R")).toEqual(expected);
    expect(lines("R2L")).toEqual(expected);
  });
});

/** `unmapped_cid_glyphs.rs`: Type0 Identity-H fonts with and without a ToUnicode range. */
function cidPdf(content: string, type0Extra: string): Uint8Array {
  const toUnicode =
    "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n" +
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n" +
    "/CMapName /Adobe-Identify-UCS def\n/CMapType 2 def\n" +
    "1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n" +
    "1 beginbfrange\n<0000> <FFFF> <0000>\nendbfrange\n" +
    "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend";
  return buildPdf("%PDF-1.7", [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 4 0 R /F2 6 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    streamObject(content),
    `<< /Type /Font /Subtype /Type0 /BaseFont /CIDFont+F8 /Encoding /Identity-H /DescendantFonts [7 0 R] ${type0Extra} >>`,
    "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /CIDFont+F8 /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 500 /CIDToGIDMap /Identity >>",
    streamObject(toUnicode),
  ]);
}

describe("unmapped_cid_glyphs", () => {
  // "x" and "y" from Helvetica, with two subscript glyphs of an Identity-H font that has no
  // /ToUnicode between them.
  test("unmapped_cid_glyphs_become_replacement_chars", () => {
    const content =
      "BT /F1 12 Tf 20 60 Td (x) Tj ET\nBT /F2 7 Tf 27 57 Td <0B360B35> Tj ET\nBT /F1 12 Tf 45 60 Td (y) Tj ET";
    const text = pageText(cidPdf(content, ""));
    expect(/[଀-ൿ]/u.test(text), `raw CIDs leaked as Indic letters: ${text}`).toBe(false);
    expect(text.split("�").length - 1, text).toBe(2);
    expect(text.includes("x") && text.includes("y"), text).toBe(true);
  });

  // Tesseract's text layer: GlyphLessFont, Identity-H, CID = UTF-16 code unit, and an identity
  // /ToUnicode range that PDFium still reports as unmapped for codes like U+201C/U+2014.
  test("unicode_coded_font_keeps_unmapped_codes", () => {
    const content =
      "BT /F2 10 Tf 20 60 Td <004C0061006E006E0065002C0020201C004C006F007500690073201D0020201400200058> Tj ET";
    const text = pageText(cidPdf(content, "/ToUnicode 8 0 R"));
    expect(text.includes("�"), text).toBe(false);
    expect(text.includes("Lanne,"), text).toBe(true);
    expect(text.includes("X"), text).toBe(true);
  });
});

describe("punctuation", () => {
  // `punctuation.rs`: the fixture's text, with and without the opt-out.
  const content =
    "BT /F1 12 Tf 36 700 Td (quote \\221word\\222 and \\223word\\224; range 1\\2262 \\227 done) Tj ET";
  const pdf = (): Uint8Array =>
    buildPdf("%PDF-1.7", [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
      streamObject(content),
    ]);

  test("punctuation_normalization_can_be_disabled", () => {
    for (const [preserve, expected] of [
      [false, "quote 'word' and \"word\"; range 1-2 - done"],
      [true, "quote ‘word’ and “word”; range 1–2 — done"],
    ] as const) {
      const options = { emit_word_boxes: true, preserve_punctuation: preserve };
      const page = extractBytes(pdf(), options)[0];
      expect(pageText(pdf(), options).trim(), `preserve=${preserve}`).toBe(expected);
      expect(
        page.text_items
          .map((i) => i.text)
          .join(" ")
          .trim()
      ).toBe(expected);
      expect(page.text_items.flatMap((i) => i.words.map((w) => w.text)).join(" ")).toBe(expected);
    }
  });
});

/** `clipped_text.rs`' `pdf`: one 600 x 800 Courier page, with extra form objects from object 6. */
function clipPdf(content: string, forms: readonly string[] = []): Uint8Array {
  return buildPdf("%PDF-1.7", [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 4 0 R >> /XObject << /Outer 6 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
    streamObject(content),
    ...forms,
  ]);
}

/** The clip a `TextClip` holds for the text object of the first char that `word` starts. */
function clipOf(pdf: Uint8Array, word: string) {
  const document = lib.loadDocumentFromBytes(pdf, null);
  const page = document.page(0);
  const textPage = page.text();
  try {
    const clip = new TextClip(page, textPage, false);
    const chunks = new CharInfoChunks(textPage);
    const text = textPage.getText(0, textPage.charCount());
    const index = text.indexOf(word);
    const rec = chunks.record(index);
    const object = rec === undefined ? null : textObject(rec);
    if (object === null) throw new Error(`no text object for ${word}`);
    return { known: clip.objectClipKnown(object), bounds: clip.objectBounds(object) };
  } finally {
    textPage.close();
    page.close();
    document.close();
  }
}

describe("clipped_text ownership", () => {
  test("partial_words_retain_distinct_cell_ownership_without_changing_geometry", () => {
    const text = "BT /F1 10 Tf 95 210 Td (OVERFLOW) Tj ET";
    for (const [left, right] of [
      [100, 120],
      [125, 145],
    ]) {
      const clip = clipOf(clipPdf(`q ${left} 200 ${right - left} 25 re W n ${text} Q`), "OVERFLOW");
      expect(clip.known).toBe(true);
      expect(clip.bounds).toEqual({ left, right, bottom: 200, top: 225 });
    }
  });

  test("unclipped_and_restored_graphics_state_carry_no_bounds", () => {
    const content =
      "q 100 200 40 25 re W n BT /F1 10 Tf 95 210 Td (OVERFLOW) Tj ET Q BT /F1 10 Tf 200 210 Td (PLAIN) Tj ET";
    const pdf = clipPdf(content);
    expect(clipOf(pdf, "OVERFLOW").bounds).toEqual({
      left: 100,
      right: 140,
      bottom: 200,
      top: 225,
    });
    expect(clipOf(pdf, "PLAIN")).toEqual({ known: true, bounds: null });
  });

  test("ownership_intersects_ancestor_clips_and_abstains_on_unknown_paths", () => {
    const inner = streamObject(
      "0 0 25 80 re W n BT /F1 10 Tf 5 20 Td (A B C D E) Tj ET",
      "/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << /Font << /F1 4 0 R >> >>"
    );
    const outer = streamObject(
      "2 0 0 2 10 15 cm /Inner Do",
      "/Type /XObject /Subtype /Form /BBox [0 0 200 200] /Resources << /XObject << /Inner 7 0 R >> >>"
    );
    const clip = clipOf(
      clipPdf("q 100 100 35 300 re W n 1 0 0 1 100 100 cm /Outer Do Q", [outer, inner]),
      "A"
    );
    expect(clip.known).toBe(true);
    // The viewport rect of the Rust test (left 110, right 135, top 525, bottom 685) in page space.
    expect(clip.bounds).toEqual({ left: 110, right: 135, bottom: 115, top: 275 });
    for (const path of ["0 0 m 1 0 l 1 1 l h", "0 0 1 1 re 2 2 1 1 re", "0 0 m 1 0 1 1 0 1 c h"]) {
      const unknown = clipOf(
        clipPdf(`q ${path} W* n BT /F1 10 Tf 10 20 Td (KEEP) Tj ET Q`),
        "KEEP"
      );
      expect(unknown).toEqual({ known: false, bounds: null });
    }
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): is_composite_font, unicode_coded_composite_fonts.

import { Font } from "../pdfium/font.js";
import type { FontType } from "../pdfium/font.js";
import type { Library } from "../pdfium/library.js";
import type { TextPage } from "../pdfium/text-page.js";
import { CharInfoChunks, hasUnicodeMapError, isGenerated, textObject } from "./chars.js";

/** `is_composite_font`: Type0 fonts and their CID descendants: their character codes are CIDs (glyph ids under Identity-H), which carry no Unicode meaning on their own. */
export function isCompositeFont(fontType: FontType): boolean {
  return fontType === "Type0" || fontType === "CidType0" || fontType === "CidType2";
}

/**
 * `unicode_coded_composite_fonts`: composite fonts on the page (by `FPDF_FONT` handle) whose
 * character codes are Unicode: nearly every glyph PDFium did map has `unicode == char_code`.
 * Tesseract's GlyphLessFont (the invisible text layer of OCR'd scans) is the common case: its
 * identity ToUnicode range still leaves some glyphs (curly quotes, dashes, minus) flagged as
 * unmapped, yet their raw codes are correct.
 */
export function unicodeCodedCompositeFonts(
  lib: Library,
  textPage: TextPage,
  charCount: number
): Set<number> {
  // font handle to [mapped glyphs, mapped glyphs with unicode == char_code]
  const tally = new Map<number, [number, number]>();
  const chunks = new CharInfoChunks(textPage);
  let lastObj: number | null = null;
  let lastFont: number | null = null;
  for (let i = 0; i < charCount; i++) {
    const rec = chunks.record(i);
    if (rec === undefined || isGenerated(rec) || hasUnicodeMapError(rec)) continue;
    if (rec.unicode <= 0x20) continue;
    const obj = textObject(rec);
    if (obj !== lastObj) {
      lastObj = obj;
      const font = obj === null ? null : Font.fromTextObject(lib, obj);
      lastFont = font !== null && isCompositeFont(font.fontType()) ? font.handle : null;
    }
    if (lastFont !== null) {
      const entry = tally.get(lastFont) ?? [0, 0];
      entry[0] += 1;
      if (rec.unicode === rec.charCode) entry[1] += 1;
      tally.set(lastFont, entry);
    }
  }
  const fonts = new Set<number>();
  for (const [font, [mapped, same]] of tally) {
    if (mapped >= 3 && same * 10 >= mapped * 9) fonts.add(font);
  }
  return fonts;
}

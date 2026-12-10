// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): the character-to-text step of extract_page_text_items.

import type { Library } from "../pdfium/library.js";
import type { CharInfo, TextPage } from "../pdfium/text-page.js";
import { hasUnicodeMapError, textObject } from "./chars.js";
import {
  greekMu,
  isWingdingsFont,
  misdecodedFtLigature,
  misdecodedTiLigature,
  wingdingsChar,
} from "./char-fixes.js";
import { isCompositeFont, unicodeCodedCompositeFonts } from "./composite-fonts.js";
import { normalizePunct } from "./misc.js";
import type { ObjMetaCache } from "./obj-meta.js";
import { mapUnicode } from "./unicode-map.js";

/** The first character of a glyph's text and the characters that follow it (a ligature's tail). */
export type CharText = { c: string; tail: string };

/** U+FFFD, the replacement character. */
const REPLACEMENT = "�";

/** Resolves PDFium's reading of a character to the text it stands for. */
export class CharTextResolver {
  /** Built on the first unmapped composite-font glyph; most pages never need it. */
  private unicodeCodedFonts: Set<number> | null = null;

  constructor(
    private readonly lib: Library,
    private readonly textPage: TextPage,
    private readonly charCount: number,
    private readonly objMeta: ObjMetaCache,
    private readonly preservePunctuation: boolean
  ) {}

  /** A composite (CID) font glyph with no Unicode mapping, in a font whose codes are not Unicode. */
  private isUnmappedCid(i: number, rec: CharInfo, unicode: number, generated: boolean): boolean {
    if (unicode < 0x20 || generated || !hasUnicodeMapError(rec)) return false;
    const font = this.objMeta.metaFor(i, textObject(rec)).font;
    if (font === null || !isCompositeFont(font.fontType())) return false;
    this.unicodeCodedFonts ??= unicodeCodedCompositeFonts(this.lib, this.textPage, this.charCount);
    return !this.unicodeCodedFonts.has(font.handle);
  }

  /**
   * PDFium reports a character outside the BMP (math alphanumerics, emoji) as two UTF-16 halves;
   * the low half that follows is invalid on its own and skipped by the caller.
   */
  private surrogatePair(i: number, unicode: number): string | null {
    if (unicode < 0xd800 || unicode >= 0xdc00 || i + 1 >= this.charCount) return null;
    const lo = this.textPage.unicode(i + 1);
    if (lo < 0xdc00 || lo >= 0xe000) return null;
    return String.fromCodePoint(0x10000 + ((unicode - 0xd800) << 10) + (lo - 0xdc00));
  }

  /** The text of char `i`, or null when the char is to be skipped. `decoded` is the glyph-name recovery. */
  resolve(
    i: number,
    rec: CharInfo,
    unicode: number,
    generated: boolean,
    decoded: string | null
  ): CharText | null {
    let c: string;
    let tail: string;
    if (decoded !== null) {
      const chars = Array.from(decoded);
      c = chars[0];
      tail = chars.slice(1).join("");
    } else if (this.isUnmappedCid(i, rec, unicode, generated)) {
      // A composite (CID) font glyph with no Unicode mapping: PDFium passes the raw CID through as
      // the code point, which reads as a real letter of whatever script that number lands in
      // (Identity-H subscripts come out as Oriya/Tamil, #727). Emit U+FFFD instead so the loss
      // stays visible, as other extractors do. Fonts whose codes are Unicode (Tesseract's
      // GlyphLessFont) keep the raw code: it is the right text.
      [c, tail] = [REPLACEMENT, ""];
    } else {
      const mapped = mapUnicode(unicode);
      const pair = mapped === null ? this.surrogatePair(i, unicode) : null;
      if (mapped !== null) [c, tail] = mapped;
      else if (pair !== null) [c, tail] = [pair, ""];
      else return null;
    }
    c = normalizePunct(c, this.preservePunctuation);
    if (tail === "" && decoded === null) {
      if (misdecodedTiLigature(this.textPage, i, this.charCount, c, rec)) [c, tail] = ["t", "i"];
      else if (misdecodedFtLigature(this.textPage, i, this.charCount, c, rec))
        [c, tail] = ["f", "t"];
    }
    c = greekMu(this.textPage, i, this.charCount, c);
    const wing = wingdingsChar(c);
    if (wing !== null) {
      const name = this.objMeta.metaFor(i, textObject(rec)).fontName;
      if (name !== null && isWingdingsFont(name)) c = wing;
    }
    return { c, tail };
  }
}

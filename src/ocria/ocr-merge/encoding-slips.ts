// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/ocr_merge.rs (crates-v2.23.3, Apache-2.0): EncodingSlips, the signs of text in the wrong code page or in visual order.

import { chars, cp, f32, isAlphabetic, isWhitespace } from "../rust.js";
import { splitWhitespace } from "../rust-extra.js";

/**
 * Fewest Latin-1 letters, and their least share of all letters, for text to count as garbled.
 * Mojibake pages sit above 0.8; no clean page measured came above 0.5.
 */
const LATIN1_MIN = 30;
const LATIN1_MIN_SHARE = f32(0.5);
/**
 * Fewest Arabic letters to judge, fewest odd code points, and their least rate per Arabic
 * letter. Vocalised and Persian / Urdu pages stay at zero; the garbled ones start near 3%.
 */
const ARABIC_MIN_LETTERS = 100;
const ARABIC_ODD_MIN = 10;
const ARABIC_ODD_MIN_RATE = f32(0.02);
/**
 * Fewest shifted-ASCII marks, and their least share of the visible characters. The
 * garbled pages measured sit at 6-10%; gene lists and parts tables, the densest clean text, under 5%.
 */
const ASCII_SHIFT_MIN = 30;
const ASCII_SHIFT_MIN_SHARE = f32(0.06);
/** Fewest back-to-front Arabic words, and their least share of the Arabic words. */
const ARABIC_REVERSED_MIN = 5;
const ARABIC_REVERSED_MIN_SHARE = f32(0.05);

function isArabicLetter(c: string): boolean {
  const o = cp(c);
  return (
    (o >= 0x0621 && o <= 0x064a) ||
    (o >= 0x0671 && o <= 0x06d3) ||
    (o >= 0xfb50 && o <= 0xfdff) ||
    (o >= 0xfe70 && o <= 0xfefc)
  );
}

/** An ASCII capital or digit. */
function isCap(c: string): boolean {
  return (c >= "A" && c <= "Z") || (c >= "0" && c <= "9");
}

/**
 * Signs of text decoded in the wrong code page, or stored in visual order: every character is a
 * valid letter, so none of the other checks see it, but the page reads as nonsense.
 * - `latin1`: letters in U+00C0..U+00FF. Cyrillic (or Armenian, Greek, Hebrew) in an 8-bit code
 *   page read as Latin-1 is made of them ("Ìîíòàæ êîíâåêòîðà" for "Монтаж конвектора"); no
 *   language written in Latin letters uses them for half its letters.
 * - `arabic_odd`: code points Arabic text does not use (the rare letters U+063B..U+063F, the
 *   annotation marks U+0656..U+065F, `٭ ٮ ٯ ٴ`; not U+0653..U+0655, the combining madda and
 *   hamza of decomposed text) and Arabic-Indic digits inside a word
 *   ("ٞ٭وٴى، س٫ٟى", "حُـِحثٖ٤٣َ"), and a dammatan or kasratan with a letter after it
 *   ("انجلٌزٌة" for "انجليزية"; they only end words): a font whose glyph codes were read as
 *   Arabic code points.
 * - `arabic_reversed`: Arabic words starting with teh marbuta, a letter that only ends words
 *   ("ةديج ةيعون" for "نوعية جيدة"): text stored in visual order, each word back to front.
 * - `ascii_shift`: one of `; < = > ? @` between two capitals or digits ("?@>2545=8S B5:CM53>",
 *   "CB6OL9AAO= CDB86<AGFO="): Cyrillic whose codes lost their high byte, landing on U+0030..U+004F.
 */
export class EncodingSlips {
  visible = 0;
  ascii_shift = 0;
  letters = 0;
  latin1 = 0;
  arabic = 0;
  arabic_odd = 0;
  arabic_words = 0;
  arabic_reversed = 0;

  static of(text: string): EncodingSlips {
    const s = new EncodingSlips();
    const cs = chars(text);
    cs.forEach((c, i) => {
      const o = cp(c);
      if (isAlphabetic(c)) s.letters += 1;
      if (!isWhitespace(c)) s.visible += 1;
      if (
        ";<=>?@".includes(c) &&
        i > 0 &&
        isCap(cs[i - 1]) &&
        i + 1 < cs.length &&
        isCap(cs[i + 1])
      ) {
        s.ascii_shift += 1;
      }
      if (o >= 0xc0 && o <= 0xff && o !== 0xd7 && o !== 0xf7) s.latin1 += 1;
      if (isArabicLetter(c)) s.arabic += 1;
      let odd: boolean;
      if (
        (o >= 0x063b && o <= 0x063f) ||
        (o >= 0x0656 && o <= 0x065f) ||
        (o >= 0x066d && o <= 0x066f) ||
        o === 0x0674
      ) {
        odd = true;
      } else if ((o >= 0x0660 && o <= 0x0669) || (o >= 0x06f0 && o <= 0x06f9)) {
        odd = i > 0 && isArabicLetter(cs[i - 1]) && i + 1 < cs.length && isArabicLetter(cs[i + 1]);
      } else if (o === 0x064c || o === 0x064d) {
        odd = i + 1 < cs.length && isArabicLetter(cs[i + 1]);
      } else {
        odd = false;
      }
      if (odd) s.arabic_odd += 1;
    });
    for (const w of splitWhitespace(text)) {
      const wc = chars(w);
      if (wc.filter(isArabicLetter).length >= 3) {
        s.arabic_words += 1;
        const first = wc[0];
        if (first === "\u{0629}" || first === "\u{FE93}" || first === "\u{FE94}") {
          s.arabic_reversed += 1;
        }
      }
    }
    return s;
  }

  add(o: EncodingSlips): void {
    this.visible += o.visible;
    this.ascii_shift += o.ascii_shift;
    this.letters += o.letters;
    this.latin1 += o.latin1;
    this.arabic += o.arabic;
    this.arabic_odd += o.arabic_odd;
    this.arabic_words += o.arabic_words;
    this.arabic_reversed += o.arabic_reversed;
  }

  garbled(): boolean {
    return (
      (this.latin1 >= LATIN1_MIN && this.latin1 >= f32(f32(this.letters) * LATIN1_MIN_SHARE)) ||
      (this.arabic >= ARABIC_MIN_LETTERS &&
        this.arabic_odd >= ARABIC_ODD_MIN &&
        this.arabic_odd >= f32(f32(this.arabic) * ARABIC_ODD_MIN_RATE)) ||
      (this.arabic_reversed >= ARABIC_REVERSED_MIN &&
        this.arabic_reversed >= f32(f32(this.arabic_words) * ARABIC_REVERSED_MIN_SHARE)) ||
      (this.ascii_shift >= ASCII_SHIFT_MIN &&
        this.ascii_shift >= f32(f32(this.visible) * ASCII_SHIFT_MIN_SHARE))
    );
  }
}

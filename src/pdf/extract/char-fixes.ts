// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): per-character text repairs
// (misdecoded_ti_ligature, misdecoded_ft_ligature, wingdings_char, is_wingdings_font, greek_mu).

import { f32, isAlphanumeric, isLowercase, isWhitespace } from "../../ocria/rust.js";
import { isAsciiDigit } from "../../ocria/rust-extra.js";
import type { CharInfo, TextPage } from "../pdfium/text-page.js";
import { charFromU32 } from "./chars.js";

/** The text character at `k` of the page, null past either end or for a surrogate. */
function charAt(textPage: TextPage, k: number): string | null {
  return charFromU32(textPage.unicode(k));
}

/** Whether a glyph's loose box is ligature-wide (about 0.46 of its height against ~0.22 for a colon). */
function ligatureWide(rec: CharInfo): boolean {
  const b = rec.looseBox;
  const w = Math.abs(f32(b.right - b.left));
  const h = Math.abs(f32(b.bottom - b.top));
  return h > 0 && f32(w / h) > f32(0.38);
}

/**
 * `misdecoded_ti_ligature`: Word's Calibri/Cambria subsets map the "ti" ligature glyph through a
 * /ToUnicode entry for an unrelated character (":" "^" "9": "fes:val", "Fes9val", "skep^cal"), and
 * no glyph name is left to recover it from. Read as "ti" when the character sits inside a lowercase
 * word (lowercase letters on both sides, no space) and, for the punctuation, its advance is
 * ligature-wide (~0.46 of the line box against ~0.22 for a real colon); a "9" is digit-wide either
 * way, so the lowercase context decides it.
 */
export function misdecodedTiLigature(
  textPage: TextPage,
  i: number,
  charCount: number,
  c: string,
  rec: CharInfo
): boolean {
  if (!(c === ":" || c === "^" || c === "9") || i === 0 || i + 1 >= charCount) return false;
  const lower = (x: string | null): boolean => x !== null && isLowercase(x);
  if (!lower(charAt(textPage, i + 1))) return false;
  const prev = charAt(textPage, i - 1);
  if (c === "9") {
    if (!lower(prev)) return false;
    // Hex literals and alphanumeric codes ("003d3c9f", "0076e9f4") carry lowercase hex letters
    // around a real '9'; reject if the enclosing alphanumeric token has any other digit.
    const hasOtherDigit = (step: number): boolean => {
      let k = i + step;
      let n = 0;
      while (k >= 0 && k < charCount && n < 32) {
        const x = charAt(textPage, k);
        if (x !== null && isAsciiDigit(x)) return true;
        if (x === null || !isAlphanumeric(x)) break;
        k += step;
        n += 1;
      }
      return false;
    };
    return !hasOtherDigit(-1) && !hasOtherDigit(1);
  }
  // word-initial "ti" (":me", ":cket") follows a space; the width test below decides it
  if (prev === null || !(isLowercase(prev) || isWhitespace(prev))) return false;
  return ligatureWide(rec);
}

/** `misdecoded_ft_ligature`: the same subsets' "ft" ligature reads as ">" ("Wirtscha>skriminalitaet"): a ligature-wide ">" with lowercase letters on both sides. */
export function misdecodedFtLigature(
  textPage: TextPage,
  i: number,
  charCount: number,
  c: string,
  rec: CharInfo
): boolean {
  if (c !== ">" || i === 0 || i + 1 >= charCount) return false;
  const lower = (k: number): boolean => {
    const x = charAt(textPage, k);
    return x !== null && isLowercase(x);
  };
  return lower(i - 1) && lower(i + 1) && ligatureWide(rec);
}

/** The glyph Wingdings draws at a code, for the codes documents use as bullets, arrows and checkboxes. */
const WINGDINGS: ReadonlyMap<number, string> = new Map([
  [0x20, " "],
  [0x6c, "●"],
  [0x6e, "■"],
  [0x6f, "□"],
  [0x71, "❑"],
  [0x75, "◆"],
  [0x76, "❖"],
  [0x77, "⬥"],
  [0x9f, "•"],
  [0xa1, "○"],
  [0xa7, "▪"],
  [0xa8, "◻"],
  [0xd8, "➢"],
  [0xe8, "➔"],
  [0xf0, "⇨"],
  [0xfb, "✗"],
  [0xfc, "✓"],
  [0xfd, "☒"],
  [0xfe, "☑"],
]);

/**
 * `wingdings_char`: the glyph Wingdings (the original, not 2 or 3) draws at `c`'s code. Its fonts
 * carry no ToUnicode map, so PDFium reports the code itself (`§` for the square bullet) or its
 * symbol-font private-use alias (U+F0A7).
 */
export function wingdingsChar(c: string): string | null {
  const u = c.codePointAt(0) ?? 0;
  let code: number;
  if (u >= 0xf020 && u <= 0xf0ff) code = u - 0xf000;
  else if (u >= 0x20 && u <= 0xff) code = u;
  else return null;
  return WINGDINGS.get(code) ?? null;
}

const WINGDINGS_2_OR_3 = /^(?:[23]| [23])/u;

/** `is_wingdings_font`: `Wingdings`, `ABCDEE+Wingdings-Regular`, `Wingdings,Bold`; not `Wingdings2` / `Wingdings3`. */
export function isWingdingsFont(name: string): boolean {
  const base = name.slice(name.lastIndexOf("+") + 1);
  if (!base.startsWith("Wingdings")) return false;
  return !WINGDINGS_2_OR_3.test(base.slice("Wingdings".length));
}

/**
 * `greek_mu`: Greek fonts often map the mu to the MICRO SIGN (U+00B5) that sits in Latin-1; inside
 * Greek words it is the letter. A micro sign with a Greek letter next to it is read as the Greek
 * mu; elsewhere ("5 um") it stays.
 */
export function greekMu(textPage: TextPage, i: number, charCount: number, c: string): string {
  if (c !== "µ") return c;
  const greek = (k: number): boolean => {
    if (k < 0 || k >= charCount) return false;
    const u = textPage.unicode(k);
    return (u >= 0x0370 && u <= 0x03ff) || (u >= 0x1f00 && u <= 0x1fff);
  };
  return greek(i - 1) || greek(i + 1) ? "μ" : c;
}

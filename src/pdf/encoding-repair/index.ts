// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/encoding_repair.rs (crates-v2.23.3, Apache-2.0).

// Exact repairs for text layers stored in the wrong code page or order.
//
// Some PDF fonts map their glyphs to the wrong Unicode characters in a way that is mechanical and
// reversible, so the text can be restored exactly instead of being read again by OCR:
// - Cyrillic in the Windows-1251 code page read as Latin-1 / Windows-1252
//   ("Ìîíòàæ êîíâåêòîðà" for "Монтаж конвектора");
// - Greek capitals shifted by one from the unassigned U+03A2 on ("ΝΟΜΟ΢" for "ΝΟΜΟΣ",
//   "Σ" for "Τ", "Τ" for "Υ").
//
// Each repair is judged per font (the mapping is a property of the font) and kept only when the
// repaired text passes a check the broken text fails, so clean text is never rewritten. Anything
// these don't restore is left for the garbled-text checks in `ocr_merge`, which send it to OCR.
// (Arabic stored in visual order is one of those: reversing each run restored the words but not
// their order across runs, and scored under OCR on the pages tried.)

import { f32, isAlphabetic, isLowercase, isUppercase } from "../../ocria/rust.js";
import type { TextItem } from "../../ocria/types/text-item.js";
import { CP1251_HIGH, CP1252_C1 } from "./tables.js";

/** The byte a character stands for when Windows-1252 / Latin-1 text is really single-byte text in another code page. */
function latin1Byte(c: string): number | null {
  const o = c.codePointAt(0) ?? 0;
  if (o >= 0x80 && o <= 0xff) return o;
  const i = CP1252_C1.indexOf(o);
  return i < 0 ? null : 0x80 + i;
}

function cp1251Char(b: number): string {
  if (b >= 0x80 && b <= 0xbf) return String.fromCodePoint(CP1251_HIGH[b - 0x80]);
  return String.fromCodePoint(0x0410 + (b - 0xc0));
}

/** `text` with every high Latin-1 character re-read as Windows-1251. */
export function asCp1251(text: string): string {
  let out = "";
  for (const c of text) {
    const b = latin1Byte(c);
    out += b === null ? c : cp1251Char(b);
  }
  return out;
}

function isCyrillic(c: string): boolean {
  const o = c.codePointAt(0) ?? 0;
  return o >= 0x0400 && o <= 0x04ff;
}

/** Fewest high Latin-1 letters in a font's text, and their least share of its letters, for the Windows-1251 reading to be tried. */
const MOJIBAKE_MIN = 30;
const MOJIBAKE_MIN_SHARE = f32(0.5);
/**
 * Share of Cyrillic letters that are vowels in Russian, Ukrainian, Bulgarian, Serbian text (about
 * 0.42). Another code page read as Windows-1251 lands far outside.
 */
const CYRILLIC_VOWELS = new Set(Array.from("аеёиоуыэюяіїєАЕЁИОУЫЭЮЯІЇЄ"));
const CYRILLIC_VOWEL_RANGE: readonly [number, number] = [f32(0.33), f32(0.52)];

/**
 * True when `text` is Windows-1251 Cyrillic read as Latin-1: mostly high Latin-1 letters, and
 * natural Cyrillic once re-read.
 */
export function isCp1251Mojibake(text: string): boolean {
  let letters = 0;
  let high = 0;
  for (const c of text) {
    if (isAlphabetic(c)) letters += 1;
    const o = c.codePointAt(0) ?? 0;
    if (o >= 0xc0 && o <= 0xff && o !== 0xd7 && o !== 0xf7) high += 1;
  }
  if (high < MOJIBAKE_MIN || high < f32(letters * MOJIBAKE_MIN_SHARE)) return false;
  const fixed = Array.from(asCp1251(text));
  const cyrillic = fixed.filter(isCyrillic);
  const cyr = cyrillic.length;
  const vowels = fixed.filter((c) => CYRILLIC_VOWELS.has(c)).length;
  const share = f32(vowels / Math.max(cyr, 1));
  if (share < CYRILLIC_VOWEL_RANGE[0] || share > CYRILLIC_VOWEL_RANGE[1]) return false;
  // Another 8-bit code page (Armenian ArmSCII, say) re-read as Windows-1251 can land in the vowel
  // range by leaning on one letter ("пісіНщіЫЗЭ ПійінісЩіЭ"): no Cyrillic language gives one letter
  // a fifth of its text, or capitals after lowercase inside its words.
  const counts = new Map<string, number>();
  for (const c of cyrillic) {
    const lower = Array.from(c.toLowerCase())[0] ?? c;
    counts.set(lower, (counts.get(lower) ?? 0) + 1);
  }
  const top = Math.max(0, ...counts.values());
  let humps = 0;
  for (let i = 0; i + 1 < fixed.length; i++) {
    const [a, b] = [fixed[i], fixed[i + 1]];
    if (isCyrillic(a) && isLowercase(a) && isCyrillic(b) && isUppercase(b)) humps += 1;
  }
  return top * 5 <= cyr && humps * 50 <= cyr;
}

/** Fewest U+03A2 in a font's text for the Greek shift to be undone. */
const GREEK_SHIFT_MIN = 3;

/**
 * True when `text` has Greek capitals shifted by one from sigma on: the unassigned U+03A2 stands
 * for sigma, sigma for tau and tau for upsilon, so the text has U+03A2 and no upsilon at all.
 */
export function isGreekShifted(text: string): boolean {
  let unassigned = 0;
  for (const c of text) {
    if (c === "΢") unassigned += 1;
    else if (c === "Υ") return false;
  }
  return unassigned >= GREEK_SHIFT_MIN;
}

export function unshiftGreek(text: string): string {
  let out = "";
  for (const c of text) {
    if (c === "΢") out += "Σ";
    else if (c === "Σ") out += "Τ";
    else if (c === "Τ") out += "Υ";
    else out += c;
  }
  return out;
}

/**
 * `repair_text_items`: restore the text of fonts whose mapping is one of the reversible mistakes
 * above. Returns how many items were rewritten.
 */
export function repairTextItems(items: TextItem[]): number {
  const byFont = new Map<string | null, string>();
  for (const it of items) {
    const font = it.font_name ?? null;
    byFont.set(font, `${byFont.get(font) ?? ""}${it.text}\n`);
  }
  const fixes = new Map<string | null, (text: string) => string>();
  for (const [font, text] of byFont) {
    if (isCp1251Mojibake(text)) fixes.set(font, asCp1251);
    else if (isGreekShifted(text)) fixes.set(font, unshiftGreek);
  }
  if (fixes.size === 0) return 0;
  let n = 0;
  for (const it of items) {
    const fix = fixes.get(it.font_name ?? null);
    if (fix === undefined) continue;
    const fixed = fix(it.text);
    if (fixed !== it.text) {
      it.text = fixed;
      n += 1;
    }
  }
  return n;
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/ocr_merge.rs (crates-v2.23.3, Apache-2.0): the picture-junk filter (is_cjk, is_lone_cjk, is_foreign_fragment) and the page's scripts.

import type { OcrResult } from "../ocr/types.js";
import { chars, cp, isAlphabetic, isWhitespace } from "../rust.js";
import { splitWhitespace } from "../rust-extra.js";
import type { TextItem } from "../types/text-item.js";
import { scriptOf } from "./script-of.js";

/** Han, kana or Hangul. */
export function isCjk(c: string): boolean {
  const o = cp(c);
  return (
    (o >= 0x3040 && o <= 0x30ff) ||
    (o >= 0x3400 && o <= 0x4dbf) ||
    (o >= 0x4e00 && o <= 0x9fff) ||
    (o >= 0xac00 && o <= 0xd7af) ||
    (o >= 0xf900 && o <= 0xfaff)
  );
}

/** A reading of one or two CJK characters and nothing else. */
export function isLoneCjk(text: string): boolean {
  const t = chars(text).filter((c) => !isWhitespace(c));
  return t.length > 0 && t.length <= 2 && t.every(isCjk);
}

/** Tally `key` in `m`. */
function bump(m: Map<number, number>, key: number): void {
  m.set(key, (m.get(key) ?? 0) + 1);
}

/**
 * OCR junk by script, for a short reading (up to 12 letters) mostly in a script the page doesn't
 * use (`page`): one with a token mixing letters of two or more non-Latin scripts ("ব๔েু": no
 * writing does that), or one of up to 8 letters. Icons, logos and textures read as Devanagari,
 * Thai or Telugu fragments. Latin is never foreign (labels, codes and units appear on pages of
 * every script).
 */
export function isForeignFragment(text: string, page: ReadonlySet<number>): boolean {
  const letters = chars(text).filter(isAlphabetic).map(scriptOf);
  if (letters.length === 0 || letters.length > 12) return false;
  const n = new Map<number, number>();
  for (const s of letters) bump(n, s);
  // `max_by_key(|(s, k)| (k, s))`: the most letters, the larger script id on a tie.
  let script = 0;
  let k = -1;
  for (const [s, count] of n) {
    if (count > k || (count === k && s > script)) {
      script = s;
      k = count;
    }
  }
  // text in a script the page uses stays, misreads and all (Lao read with Thai letters,
  // Nepali with a stray Bengali one)
  if (script === 0 || script === 2 || page.has(script)) return false;
  const mixed = splitWhitespace(text).some((tok) => {
    const scripts = new Set(
      chars(tok)
        .filter(isAlphabetic)
        .map(scriptOf)
        .filter((s) => s !== 0 && s !== 2)
    );
    return scripts.size >= 2 && !(scripts.size === 2 && scripts.has(1));
  });
  return mixed || (letters.length <= 8 && k * 2 >= letters.length && page.size > 0);
}

/** Whether any native item holds CJK text. */
export function hasNativeCjk(natives: readonly TextItem[]): boolean {
  return natives.some((it) => chars(it.text).some(isCjk));
}

/**
 * The page's scripts: its own text's (a few letters each, so a stray symbol doesn't count), and
 * any script its OCR reads repeatedly (in 3+ results or 20+ letters, at any confidence). Icon and
 * texture junk reads as one-off fragments in random scripts; real text in a script, however
 * weakly read, recurs.
 */
export function pageScripts(
  natives: readonly TextItem[],
  ocrResults: readonly OcrResult[]
): Set<number> {
  const native = new Map<number, number>();
  for (const it of natives) {
    for (const c of chars(it.text)) if (isAlphabetic(c)) bump(native, scriptOf(c));
  }
  const set = new Set<number>();
  for (const [s, k] of native) if (k >= 3) set.add(s);
  const results = new Map<number, number>();
  const letters = new Map<number, number>();
  for (const r of ocrResults) {
    const seen = new Set<number>();
    for (const c of chars(r.text)) {
      if (!isAlphabetic(c)) continue;
      const sc = scriptOf(c);
      bump(letters, sc);
      seen.add(sc);
    }
    for (const sc of seen) bump(results, sc);
  }
  for (const [sc, k] of letters) if (k >= 20 || (results.get(sc) ?? 0) >= 3) set.add(sc);
  return set;
}

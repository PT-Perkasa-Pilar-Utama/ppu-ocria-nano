// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/stages.rs (crates-v2.23.3, Apache-2.0): resolve_soft_hyphens.

import { isAlphabetic, isLowercase } from "../rust.js";

const SOFT_HYPHEN = "­";

/**
 * SOFT HYPHENs (U+00AD) the PDF carries as text: one that ended a line, joined back to a
 * lowercase continuation, is a broken word (`психологи\u{AD} ческая` → `психологическая`); one
 * before any other break printed as a hyphen; and one inside a word is an invisible hint.
 */
export function resolveSoftHyphens(md: string): string {
  if (!md.includes(SOFT_HYPHEN)) return md;
  const chars = Array.from(md);
  let out = "";
  let i = 0;
  while (i < chars.length) {
    if (chars[i] !== SOFT_HYPHEN) {
      out += chars[i];
      i += 1;
      continue;
    }
    let j = i + 1;
    while (j < chars.length && (chars[j] === " " || chars[j] === "\t")) j += 1;
    const afterLetter = i > 0 && isAlphabetic(chars[i - 1]);
    const next = j < chars.length ? chars[j] : undefined;
    if (j > i + 1 && afterLetter && next !== undefined && isLowercase(next)) {
      i = j;
    } else if (j > i + 1 || next === "\n") {
      out += "-";
      i += 1;
    } else {
      i += 1;
    }
  }
  return out;
}

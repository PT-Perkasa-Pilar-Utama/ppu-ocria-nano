// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/features.rs (crates-v2.23.3, Apache-2.0): text_semantic_features.

// Only a model whose header sets `text_feats` reads these columns; the v1.5.0 LayoutNet does not,
// and no recorded golden covers them (the checks in tests/ocria/table-model-features.test.ts
// follow the Rust by hand).

import { f32, isAlphabetic, isLowercase, isUppercase, trim, trimStart } from "../rust.js";
import { splitWhitespace, trimMatches } from "../rust-extra.js";

/**
 * 12 explicit table/financial semantic cues + 64 signed FNV-1a char 3-gram hash dims
 * (mirrors `tn_core.text_semantic_features`).
 */
export const N_TEXT_FEATS = 76;

const utf8 = new TextEncoder();

const TOTAL_WORDS = new Set([
  "total",
  "subtotal",
  "sub-total",
  "net",
  "sum",
  "grand",
  "balance",
  "overall",
  "combined",
  "consolidated",
]);
const HDR_WORDS = new Set([
  "date",
  "name",
  "description",
  "amount",
  "rate",
  "type",
  "category",
  "item",
  "period",
  "year",
  "month",
  "quarter",
  "value",
  "price",
  "cost",
  "units",
  "share",
  "percent",
  "change",
  "ratio",
  "class",
  "state",
  "code",
  "id",
  "status",
  "count",
  "average",
  "mean",
  "median",
]);
const NOTE_WORDS = new Set([
  "note",
  "notes",
  "source",
  "sources",
  "see",
  "footnote",
  "footnotes",
  "excludes",
  "includes",
  "represents",
  "adjusted",
]);
const CAP_WORDS = new Set(["table", "exhibit", "schedule", "appendix", "figure", "chart", "panel"]);
const DASH_SET = new Set(["-", "—", "–", "−", "--", "---", "n/a", "na", "nil", "none", "n.a."]);
const TRIM_CHARS = new Set(Array.from(".,;:()[]{}\"'*$%#"));
const CURRENCY = new Set(["$", "€", "£", "¥"]);
const QUARTER = /^(?:q[1-4]|h[12]|ytd|mtd|fy\d\d(?:\d\d)?)$/;

const isAsciiAlnum = (b: number): boolean =>
  (b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a);
const isAsciiDigitByte = (b: number): boolean => b >= 0x30 && b <= 0x39;

/** A four-digit 19xx / 20xx year not glued to other ASCII letters or digits (bytes, as the Rust reads them). */
function isYearStr(s: string): boolean {
  const bytes = utf8.encode(s);
  for (let i = 0; i + 4 <= bytes.length; i++) {
    const prevOk = i === 0 || !isAsciiAlnum(bytes[i - 1]);
    const nextOk = i + 4 === bytes.length || !isAsciiAlnum(bytes[i + 4]);
    if (
      prevOk &&
      nextOk &&
      ((bytes[i] === 0x31 && bytes[i + 1] === 0x39) ||
        (bytes[i] === 0x32 && bytes[i + 1] === 0x30)) &&
      isAsciiDigitByte(bytes[i + 2]) &&
      isAsciiDigitByte(bytes[i + 3])
    ) {
      return true;
    }
  }
  return false;
}

/** A number in brackets, an optional currency sign before it and `%` inside: "(1,234.5)", "$(12%)". */
function isParenNum(raw: string): boolean {
  let s = trim(raw);
  const first = Array.from(s)[0];
  if (first !== undefined && CURRENCY.has(first)) s = trimStart(s.slice(first.length));
  if (!s.startsWith("(") || !s.endsWith(")") || s.length < 2) return false;
  let inner = s.slice(1, -1);
  if (inner.endsWith("%")) inner = inner.slice(0, -1);
  return inner !== "" && /\d/.test(inner) && /^[\d,.]+$/.test(inner);
}

/** Deterministic 76-dim semantic + signed-hash char 3-gram features (exact match to `tn_core.py`). */
export function textSemanticFeatures(raw: string, out: Float32Array, at: number): void {
  const s = trim(raw);
  const sl = s.toLowerCase();
  const toks = splitWhitespace(sl).map((t) => trimMatches(t, (c) => TRIM_CHARS.has(c)));
  const alphaChars = Array.from(s).filter(isAlphabetic);
  const flag = (b: boolean): number => (b ? 1 : 0);
  out[at] = flag(isYearStr(s));
  out[at + 1] = flag(toks.some((t) => QUARTER.test(t)));
  out[at + 2] = flag(Array.from(s).some((c) => CURRENCY.has(c)));
  out[at + 3] = flag(s.includes("%"));
  out[at + 4] = flag(toks.some((t) => TOTAL_WORDS.has(t)));
  out[at + 5] = flag(toks.some((t) => HDR_WORDS.has(t)));
  out[at + 6] = flag(toks.some((t) => NOTE_WORDS.has(t)) || s.startsWith("*"));
  out[at + 7] = flag(toks.length > 0 && CAP_WORDS.has(toks[0]));
  out[at + 8] = flag(DASH_SET.has(sl));
  out[at + 9] = flag(isParenNum(s));
  out[at + 10] = flag(alphaChars.length >= 2 && alphaChars.every(isUppercase));
  const [head, ...rest] = Array.from(s);
  out[at + 11] = flag(head !== undefined && isUppercase(head) && rest.some(isLowercase));
  // 64-dim signed FNV-1a char 3-gram hash over "^" + sl[:64 chars] + "$"
  const wrapped = utf8.encode(`^${Array.from(sl).slice(0, 64).join("")}$`);
  if (wrapped.length < 3) return;
  const v = out.subarray(at + 12, at + N_TEXT_FEATS);
  for (let k = 0; k + 2 < wrapped.length; k++) {
    let h = 2166136261;
    for (let m = 0; m < 3; m++) h = Math.imul((h ^ wrapped[k + m]) >>> 0, 16777619) >>> 0;
    v[h & 63] += (h >>> 6) & 1 ? -1 : 1;
  }
  let sum = 0;
  for (const x of v) sum = f32(sum + f32(x * x));
  const norm = f32(Math.sqrt(sum));
  if (norm > f32(1e-6)) {
    for (let k = 0; k < v.length; k++) v[k] = f32(v[k] / norm);
  }
}

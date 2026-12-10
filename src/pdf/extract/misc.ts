// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): small pure helpers.

import { f32, remEuclid } from "../../ocria/rust.js";
import type { Color, Matrix } from "../pdfium/types.js";

/** `std::f32::consts::PI`. */
export const PI32: number = f32(Math.PI);

/** `f32::to_degrees`: multiplies by the f32 constant 180/pi. */
export function toDegrees(rad: number): number {
  return f32(rad * f32(57.29577951308232));
}

const COMBINING_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0300, 0x036f],
  [0x0591, 0x05bd],
  [0x05bf, 0x05bf],
  [0x05c1, 0x05c2],
  [0x05c4, 0x05c5],
  [0x05c7, 0x05c7],
  [0x0610, 0x061a],
  [0x064b, 0x065f],
  [0x0670, 0x0670],
  [0x06d6, 0x06dc],
  [0x06df, 0x06e4],
  [0x06e7, 0x06e8],
  [0x06ea, 0x06ed],
  [0x0900, 0x0902],
  [0x093c, 0x093c],
  [0x0941, 0x0948],
  [0x094d, 0x094d],
  [0x0951, 0x0957],
  [0x0962, 0x0963],
  [0x0e31, 0x0e31],
  [0x0e34, 0x0e3a],
  [0x0e47, 0x0e4e],
  [0x0eb1, 0x0eb1],
  [0x0eb4, 0x0ebc],
  [0x0ec8, 0x0ecd],
  [0x1ab0, 0x1aff],
  [0x1dc0, 0x1dff],
  [0x20d0, 0x20ff],
  [0xfe20, 0xfe2f],
];

/**
 * `is_combining_mark`: combining marks, which PDFs often draw as their own glyph over the base
 * letter: Latin diacritics, and the marks of scripts that stack them above or below the base (Thai
 * and Lao vowels and tones, Arabic harakat, Hebrew points, Indic signs).
 */
export function isCombiningMark(c: string): boolean {
  const u = c.codePointAt(0) ?? 0;
  return COMBINING_RANGES.some(([lo, hi]) => u >= lo && u <= hi);
}

/**
 * `normalize_punct`: fold typographic punctuation to its ASCII equivalent so extracted text
 * matches plain-ASCII transcriptions: curly quotes to `'` and `"`, the dash family to `-`.
 * `keepTypographic` (the `normalize_punctuation: false` opt-out) skips the quote and dash
 * folding; math alphanumerics are always folded.
 */
export function normalizePunct(c: string, keepTypographic: boolean): string {
  const u = c.codePointAt(0) ?? 0;
  if (u >= 0x1d400 && u <= 0x1d7ff) return foldMathAlphanumeric(c);
  if (keepTypographic) return c;
  switch (c) {
    case "\u2018":
    case "\u2019":
    case "\u201a":
    case "\u2032":
      return "'";
    case "\u201c":
    case "\u201d":
    case "\u201e":
    case "\u2033":
      return '"';
    case "\u2010":
    case "\u2011":
    case "\u2012":
    case "\u2013":
    case "\u2014":
    case "\u2015":
    case "\u2212":
      return "-";
    default:
      return c;
  }
}

/** Greek variant letters at the end of each 58-letter alphabet of the math block. */
const MATH_GREEK_VARIANTS = ["\u03f5", "\u03d1", "\u03f0", "\u03d5", "\u03f1", "\u03d6"];

/**
 * `fold_math_alphanumeric`: Mathematical Alphanumeric Symbols (U+1D400 block: Word's Cambria Math
 * italic "Low BAV", bold, script, fraktur and double-struck letters and digits) to the plain letter
 * or digit, the way a reader (and NFKC) reads them. The block repeats fixed-size alphabets.
 */
export function foldMathAlphanumeric(c: string): string {
  const u = c.codePointAt(0) ?? 0;
  // 13 Latin alphabets of 52 (A-Z, a-z); a few slots are unassigned holes
  if (u >= 0x1d400 && u <= 0x1d6a3) {
    const k = (u - 0x1d400) % 52;
    return String.fromCharCode(k < 26 ? 0x41 + k : 0x61 + k - 26);
  }
  if (u === 0x1d6a4) return "i";
  if (u === 0x1d6a5) return "j";
  // 5 Greek alphabets of 58: 25 capitals (theta variant at 17), nabla, 25 small, partial, 6 variants
  if (u >= 0x1d6a8 && u <= 0x1d7c9) {
    const k = (u - 0x1d6a8) % 58;
    if (k === 17) return "\u0398";
    if (k <= 24) return String.fromCodePoint(0x391 + k);
    if (k === 25) return "\u2207";
    if (k <= 50) return String.fromCodePoint(0x3b1 + k - 26);
    if (k === 51) return "\u2202";
    return MATH_GREEK_VARIANTS[k - 52];
  }
  if (u === 0x1d7ca) return "\u03dc";
  if (u === 0x1d7cb) return "\u03dd";
  // 5 digit sets of 10
  if (u >= 0x1d7ce && u <= 0x1d7ff) return String.fromCharCode(0x30 + ((u - 0x1d7ce) % 10));
  return c;
}

/** `is_rtl_combining_mark`: combining marks of the Hebrew and Arabic blocks (points, cantillation, harakat). */
export function isRtlCombiningMark(c: string): boolean {
  const u = c.codePointAt(0) ?? 0;
  return (
    (u >= 0x0591 && u <= 0x05bd) ||
    u === 0x05bf ||
    (u >= 0x05c1 && u <= 0x05c2) ||
    (u >= 0x05c4 && u <= 0x05c5) ||
    u === 0x05c7 ||
    (u >= 0x0610 && u <= 0x061a) ||
    (u >= 0x064b && u <= 0x065f) ||
    u === 0x0670 ||
    (u >= 0x06d6 && u <= 0x06dc) ||
    (u >= 0x06df && u <= 0x06e4) ||
    (u >= 0x06e7 && u <= 0x06e8) ||
    (u >= 0x06ea && u <= 0x06ed)
  );
}

/**
 * `adjust_angle_for_rotation`: PDFium returns the counter-clockwise angle in PDF space; the page
 * /Rotate is clockwise.
 */
export function adjustAngleForRotation(angleRad: number, pageRotation: number): number {
  let a = angleRad;
  if (pageRotation === 1) a = f32(a - f32(f32(3 * PI32) / 2));
  else if (pageRotation === 2) a = f32(a - PI32);
  else if (pageRotation === 3) a = f32(a - f32(PI32 / 2));
  a = f32(remEuclid(a, f32(2 * PI32)));
  // Float error can leave a full turn a hair under 2pi (PI + PDFium's 3.1415925): 359.99998 instead of 0.
  if (f32(f32(2 * PI32) - a) < f32(1e-4)) a = 0;
  return a;
}

/** `decompose_scale`: the scale factors of a 2D affine matrix, the square roots of the eigenvalues of M^T M. */
export function decomposeScale(m: Matrix): [number, number] {
  const [a, b, c, d] = [m.a, m.b, m.c, m.d];
  const mtA = a * a + b * b;
  const mtB = a * c + b * d;
  const mtD = c * c + d * d;
  const first = (mtA + mtD) / 2;
  const disc = Math.sqrt((mtA + mtD) ** 2 - 4 * (mtA * mtD - mtB * mtB)) / 2;
  let sx = Math.sqrt(first + disc);
  let sy = Math.sqrt(first - disc);
  if (Number.isNaN(sx)) sx = 1;
  if (Number.isNaN(sy)) sy = 1;
  return [f32(sx), f32(sy)];
}

/** `median_f32`: median of a slice of finite non-negative values; null when empty. */
export function medianF32(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  if (v.length % 2 === 0) return f32(f32(v[mid - 1] + v[mid]) / 2);
  return v[mid];
}

function hex2(n: number): string {
  return n.toString(16).padStart(2, "0");
}

/** `color_to_argb_hex`. */
export function colorToArgbHex(c: Color): string {
  return `${hex2(c.a)}${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`;
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/tex_math/mod.rs (crates-v2.23.3, Apache-2.0).

// Unicode Mathematical Alphanumeric Symbols (U+1D400..U+1D7FF) and letterlike math symbols, as
// the OpenType math fonts of XeTeX and LuaTeX documents emit them, read back into LaTeX.

const GREEK_UP: readonly string[] = [
  "A",
  "B",
  "\\Gamma",
  "\\Delta",
  "E",
  "Z",
  "H",
  "\\Theta",
  "I",
  "K",
  "\\Lambda",
  "M",
  "N",
  "\\Xi",
  "O",
  "\\Pi",
  "P",
  "\\Theta",
  "\\Sigma",
  "T",
  "\\Upsilon",
  "\\Phi",
  "X",
  "\\Psi",
  "\\Omega",
];

const GREEK_LO: readonly string[] = [
  "\\alpha",
  "\\beta",
  "\\gamma",
  "\\delta",
  "\\varepsilon",
  "\\zeta",
  "\\eta",
  "\\theta",
  "\\iota",
  "\\kappa",
  "\\lambda",
  "\\mu",
  "\\nu",
  "\\xi",
  "o",
  "\\pi",
  "\\rho",
  "\\varsigma",
  "\\sigma",
  "\\tau",
  "\\upsilon",
  "\\varphi",
  "\\chi",
  "\\psi",
  "\\omega",
  "\\partial",
  "\\epsilon",
  "\\vartheta",
  "\\kappa",
  "\\phi",
  "\\varrho",
  "\\varpi",
];

/** Letterlike math symbols (U+2100 block) that stand for a calligraphic capital. */
const LETTERLIKE: ReadonlyMap<number, string> = new Map([
  [0x210e, "h"],
  [0x210b, "\\mathcal{H}"],
  [0x2110, "\\mathcal{I}"],
  [0x2112, "\\mathcal{L}"],
  [0x211b, "\\mathcal{R}"],
  [0x212c, "\\mathcal{B}"],
  [0x2130, "\\mathcal{E}"],
  [0x2131, "\\mathcal{F}"],
  [0x2133, "\\mathcal{M}"],
]);

/** A letter range: first code point, last code point, how the letter is wrapped, and its case. */
type LatinRange = readonly [first: number, last: number, wrap: string | null, upper: boolean];

const LATIN: readonly LatinRange[] = [
  // Bold
  [0x1d400, 0x1d419, "mathbf", true],
  [0x1d41a, 0x1d433, "mathbf", false],
  // Italic (standard math variables)
  [0x1d434, 0x1d44d, null, true],
  [0x1d44e, 0x1d467, null, false],
  // Bold italic
  [0x1d468, 0x1d481, "mathbf", true],
  [0x1d482, 0x1d49b, "mathbf", false],
  // Script and bold script
  [0x1d49c, 0x1d4b5, "mathcal", true],
  [0x1d4b6, 0x1d4cf, "mathcal", false],
  [0x1d4d0, 0x1d4e9, "mathcal", true],
  [0x1d4ea, 0x1d503, "mathcal", false],
  // Fraktur
  [0x1d504, 0x1d51d, "mathfrak", true],
  [0x1d51e, 0x1d537, "mathfrak", false],
  // Double-struck
  [0x1d538, 0x1d551, "mathbb", true],
  [0x1d552, 0x1d56b, "mathbb", false],
  // Sans-serif
  [0x1d5a0, 0x1d5b9, null, true],
  [0x1d5ba, 0x1d5d3, null, false],
];

/** Greek runs: first code point, last code point, and the table they index (bold, italic, bold italic). */
const GREEK_RANGES: readonly (readonly [first: number, last: number, table: readonly string[]])[] =
  [
    [0x1d6a8, 0x1d6c0, GREEK_UP],
    [0x1d6c2, 0x1d6e1, GREEK_LO],
    [0x1d6e2, 0x1d6fa, GREEK_UP],
    [0x1d6fc, 0x1d71b, GREEK_LO],
    [0x1d71c, 0x1d734, GREEK_UP],
    [0x1d736, 0x1d755, GREEK_LO],
  ];

/**
 * `unicode_math_to_tex`: LaTeX for a Mathematical Alphanumeric Symbol or a letterlike math
 * symbol; null for any other character.
 */
export function unicodeMathToTex(ch: string): string | null {
  const u = ch.codePointAt(0);
  if (u === undefined) return null;
  const letterlike = LETTERLIKE.get(u);
  if (letterlike !== undefined) return letterlike;
  for (const [first, last, wrap, upper] of LATIN) {
    if (u < first || u > last) continue;
    const letter = String.fromCharCode((upper ? 0x41 : 0x61) + (u - first));
    return wrap === null ? letter : `\\${wrap}{${letter}}`;
  }
  for (const [first, last, table] of GREEK_RANGES) {
    if (u >= first && u <= last) return table[u - first];
  }
  // Digits: bold, double-struck, sans, sans bold, monospace.
  if (u >= 0x1d7ce && u <= 0x1d7ff) return String.fromCharCode(0x30 + ((u - 0x1d7ce) % 10));
  return null;
}

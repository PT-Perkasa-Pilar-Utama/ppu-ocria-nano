// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/tex_math/mod.rs (crates-v2.23.3, Apache-2.0).

// Data shapes of the math pass: what PDFium reported per glyph, the glyph the pass works on, and
// the span it emits. Field names stay snake_case so the extract glue mirrors the Rust.

import { f32, isAlphanumeric, trim } from "../../ocria/rust.js";
import type { Enc } from "./encodings.js";

/** What PDFium reported for one glyph's text. */
export type RawText =
  /** A clean Unicode mapping (one code point). */
  | { Unicode: string }
  /** No Unicode for the glyph (PDFium's map error): the raw char code. */
  | { Code: number };

/** One page glyph, as collected by `extract`. Coordinates are viewport space (y down); `origin_y` is the baseline. */
export type RawChar = {
  index: number;
  text: RawText;
  /** Font base name as in the PDF (subset prefix included). */
  font_name: string;
  /** Effective size (font size x text-matrix scale). */
  size: number;
  /** Font descent at `size` (negative, points). */
  descent: number;
  origin_y: number;
  x0: number;
  x1: number;
  /** Tight glyph box (top, bottom), viewport y. */
  ink: [top: number, bottom: number] | null;
  /** Font box (top, bottom), viewport y: the box text items use. */
  loose: [top: number, bottom: number];
};

/** One math span found on a page. */
export type MathSpan = {
  tex: string;
  /** Viewport-space box over every glyph in the span. */
  x0: number;
  x1: number;
  top: number;
  bottom: number;
  /** Size of the span's base glyphs. */
  size: number;
  /** Char indices the span consumed. */
  chars: number[];
};

const MARKS: readonly string[] = [
  "\\frac",
  "\\sqrt",
  "\\overline",
  "\\mathbb",
  "\\mathcal",
  "\\mathfrak",
  "\\mathscr",
  "\\hat",
  "\\tilde",
  "\\bar",
  "\\dot",
  "\\ddot",
  "\\acute",
  "\\grave",
  "\\check",
  "\\breve",
  "\\vec",
  "\\widehat",
  "\\widetilde",
];

/**
 * Relations, arrows, big operators and delimiters that make a span an equation even without
 * scripts. Each ends in a space (the TeX the pass emits puts one after a command), except the
 * operators that take limits.
 */
const REL_OPS: readonly string[] = [
  "\\in ",
  "\\notin ",
  "\\leq ",
  "\\geq ",
  "\\neq ",
  "\\approx ",
  "\\simeq ",
  "\\equiv ",
  "\\subset ",
  "\\subseteq ",
  "\\supset ",
  "\\supseteq ",
  "\\to ",
  "\\leftarrow ",
  "\\leftrightarrow ",
  "\\Rightarrow ",
  "\\Leftarrow ",
  "\\Leftrightarrow ",
  "\\mapsto ",
  "\\forall ",
  "\\exists ",
  "\\sum",
  "\\prod",
  "\\int",
  "\\oint",
  "\\nabla ",
  "\\partial ",
  "\\langle ",
  "\\rangle ",
  "\\cdots ",
  "\\otimes ",
  "\\oplus ",
  "\\triangleq ",
];

/** An equality with a command, or a bracketed function or index, on either side. */
function isEquation(trimmed: string): boolean {
  const eq = trimmed.indexOf("=");
  if (eq < 0) return false;
  const lhs = trim(trimmed.slice(0, eq));
  const rhs = trim(trimmed.slice(eq + 1));
  const hasFnOrCmd =
    trimmed.includes("\\") ||
    (lhs.includes("(") && lhs.includes(")")) ||
    (rhs.includes("(") && rhs.includes(")")) ||
    (lhs.includes("[") && lhs.includes("]")) ||
    (rhs.includes("[") && rhs.includes("]"));
  return lhs !== "" && rhs !== "" && hasFnOrCmd;
}

/**
 * Whether the span carries structure plain text can't show: scripts, fractions, roots, accents,
 * a math alphabet, or a relation between terms (`\alpha \in \Phi`, `\log P(z) = ...`). Note: a lone
 * ± or μ (or plain Greek) stays text, so table cells like "0.11 ± 0.02" keep their form.
 */
export function hasStructure(span: MathSpan): boolean {
  if (span.tex.includes("_") || span.tex.includes("^") || MARKS.some((m) => span.tex.includes(m))) {
    return true;
  }
  const trimmed = trim(span.tex);
  if (REL_OPS.some((op) => span.tex.includes(op))) {
    // Require at least one other token besides the operator itself.
    const stripped = REL_OPS.reduce((acc, op) => acc.replaceAll(trim(op), ""), trimmed);
    if (Array.from(stripped).some(isAlphanumeric)) return true;
  }
  return isEquation(trimmed);
}

export type Role = "Mi" | "Sy" | "Bb" | "Ex" | "Frak" | "Scr" | "Cal";

/**
 * One glyph in the math pass. `top` / `bottom` are viewport y (down), `base` is the baseline in
 * y-up page space (`page height - y`), as in the prototype.
 */
export type G = {
  t: string;
  role: Role | null;
  fam: string;
  size: number;
  base: number;
  x0: number;
  x1: number;
  top: number;
  bottom: number;
  /** Font box (top, bottom), viewport y, for the span's item box. */
  loose: [top: number, bottom: number];
  /** Accent commands opened before this glyph, and closed after it. */
  pre: string;
  post: string;
  /** Source char indices (several for a folded structure). */
  src: number[];
};

/** `G::cx`: the horizontal centre. */
export function gCx(g: G): number {
  return f32(f32(g.x0 + g.x1) / 2);
}

export type FontInfo = [role: Role | null, enc: Enc | null];

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/tex_math/mod.rs (crates-v2.23.3, Apache-2.0).

// Grow math spans over the text-font glyphs next to them: digits, punctuation, relation signs and
// isolated single bold or italic variables.

import { f32 } from "../../ocria/rust.js";
import { isBoldFam, isItalicFam } from "./fonts.js";
import { isAlpha } from "./helpers.js";
import { TEXT_MATH_OK } from "./tables.js";
import type { G } from "./types.js";

const ASCII_DIGITS = /^[0-9]*$/;

/** A single code point, or null when `t` is empty or longer. */
function onlyChar(t: string): string | null {
  const cs = Array.from(t);
  return cs.length === 1 ? cs[0] : null;
}

export function inTextMathOk(t: string): boolean {
  const c = onlyChar(t);
  return c !== null && TEXT_MATH_OK.includes(c);
}

/** Whether `t` is one ASCII byte (`str::len() == 1`). */
function isOneByte(t: string): boolean {
  return t.length === 1 && t.charCodeAt(0) < 0x80;
}

/**
 * An isolated single bold or italic letter next to math (`\mathbf{x}`, or `k`, `t`, `W` in
 * `NimbusRomNo9L-ReguItal`) is a variable, not a prose word.
 */
function isIsolatedVariable(
  all: readonly G[],
  ln: readonly number[],
  math: readonly boolean[],
  k: number
): boolean {
  const n = ln.length;
  const g = (m: number): G => all[ln[m]];
  const sz = g(k).size;
  if (
    !(
      g(k).role === null &&
      isOneByte(g(k).t) &&
      isAlpha(g(k).t) &&
      (isBoldFam(g(k).fam) || isItalicFam(g(k).fam))
    )
  ) {
    return false;
  }
  // Must be an isolated single letter (not part of a prose word).
  const adjAlphaL =
    k > 0 &&
    g(k - 1).role === null &&
    isAlpha(g(k - 1).t) &&
    f32(g(k).x0 - g(k - 1).x1) < f32(f32(0.2) * sz);
  const adjAlphaR =
    k + 1 < n &&
    g(k + 1).role === null &&
    isAlpha(g(k + 1).t) &&
    f32(g(k + 1).x0 - g(k).x1) < f32(f32(0.2) * sz);
  if (adjAlphaL || adjAlphaR) return false;
  let maxGap: number;
  if (isBoldFam(g(k).fam)) maxGap = f32(f32(0.75) * sz);
  else if (g(k).t === "a" || g(k).t === "I") maxGap = f32(f32(0.25) * sz);
  else maxGap = f32(f32(0.45) * sz);
  const nearL = k > 0 && math[k - 1] && f32(g(k).x0 - g(k - 1).x1) < maxGap;
  const nearR = k + 1 < n && math[k + 1] && f32(g(k + 1).x0 - g(k).x1) < maxGap;
  return nearL || nearR;
}

/**
 * Grow over text-font digits / punctuation (and isolated single bold/italic math variables)
 * adjacent to math, both directions, until stable.
 */
export function growOverText(all: readonly G[], ln: readonly number[], math: boolean[]): void {
  const n = ln.length;
  const g = (k: number): G => all[ln[k]];
  let changed = true;
  while (changed) {
    changed = false;
    for (let k = 0; k < n; k++) {
      if (math[k]) continue;
      if (isIsolatedVariable(all, ln, math, k)) {
        math[k] = true;
        changed = true;
        continue;
      }
      if (!inTextMathOk(g(k).t)) continue;
      const sz = g(k).size;
      const isBinRel = ["=", "+", "-", "\u2212", "<", ">", ":"].includes(g(k).t);
      const maxGap = isBinRel ? f32(f32(1.15) * sz) : f32(f32(0.6) * sz);
      const left = k > 0 && math[k - 1] && f32(g(k).x0 - g(k - 1).x1) < maxGap;
      const right = k + 1 < n && math[k + 1] && f32(g(k + 1).x0 - g(k).x1) < maxGap;
      if (isBinRel) {
        // Only use the wider gap when bridging two math spans.
        const tightL = k > 0 && math[k - 1] && f32(g(k).x0 - g(k - 1).x1) < f32(f32(0.6) * sz);
        const tightR = k + 1 < n && math[k + 1] && f32(g(k + 1).x0 - g(k).x1) < f32(f32(0.6) * sz);
        if ((left && right) || tightL || tightR) {
          math[k] = true;
          changed = true;
        }
        continue;
      }
      if (left || right) {
        // Note: sentence punctuation at either edge of a math span stays text (trailing full
        // stop/comma AND leading period/comma from the previous sentence/clause, except decimal
        // `.5`).
        if (".,;:".includes(g(k).t)) {
          const isDecimal = g(k).t === "." && k + 1 < n && ASCII_DIGITS.test(g(k + 1).t);
          if (!right || (!left && !isDecimal)) continue;
        }
        math[k] = true;
        changed = true;
      }
    }
  }
}

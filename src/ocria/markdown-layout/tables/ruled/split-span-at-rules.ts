// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/markdown_layout/tables.rs (crates-v2.23.3, Apache-2.0): split_span_at_rules.

import { chars, f32, remEuclid, totalCmp, trim } from "../../../rust.js";
import type { TextItem } from "../../../types/text-item.js";

/**
 * Split a span at the spaces a ruled column boundary passes through. PDFium can hand a whole
 * ruled row ("214015-E 234459-E 394897-E ...", one cell per word) over as one item when the
 * cells sit a single space apart; the straddle census then read every row as text crossing the
 * rules and rejected the grid. Character positions are estimated evenly over the span's width,
 * so a cut is taken only when a space lies within a character of the boundary.
 */
export function splitSpanAtRules(span: TextItem, innerXs: readonly number[]): TextItem[] {
  const cs = chars(span.text);
  const n = cs.length;
  // Only horizontal text runs left to right across its width; a rotated span's characters
  // run down or up its box (a column header turned 90 degrees).
  const rot = f32(remEuclid(span.rotation, 180.0));
  const horizontal = rot < 1.0 || rot > 179.0;
  if (n < 3 || span.width <= 0.0 || !horizontal) return [{ ...span }];
  const cw = f32(span.width / n);
  const cuts: number[] = []; // char index of the space each piece ends at
  for (const bx of innerXs) {
    if (bx <= f32(span.x + cw) || bx >= f32(f32(span.x + span.width) - cw)) continue;
    let best: [number, number] | null = null;
    for (let i = 1; i < n - 1; i++) {
      if (cs[i] !== " ") continue;
      const d = Math.abs(f32(f32(span.x + f32(f32(i + 0.5) * cw)) - bx));
      // `min_by` keeps the first of equal minima.
      if (best == null || totalCmp(d, best[1]) < 0) best = [i, d];
    }
    if (best != null && best[1] <= cw && !cuts.includes(best[0])) cuts.push(best[0]);
  }
  if (cuts.length === 0) return [{ ...span }];
  cuts.sort((a, b) => a - b);
  const out: TextItem[] = [];
  let start = 0;
  for (const end of [...cuts, n]) {
    const text = cs.slice(start, end).join("");
    if (trim(text) !== "") {
      out.push({
        ...span,
        text: trim(text),
        x: f32(span.x + f32(start * cw)),
        width: f32(f32(end - start) * cw),
      });
    }
    start = end + 1;
  }
  return out;
}

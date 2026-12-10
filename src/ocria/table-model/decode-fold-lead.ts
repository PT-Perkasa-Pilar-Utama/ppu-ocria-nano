// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/decode.rs `fold_lead_wraps` (crates-v2.23.3, Apache-2.0): a wrapped row label whose values sit on its last line.

import { chars, trim, trimStart } from "../rust.js";
import { continues, isNumber, removeRow, startsItem } from "./decode-fold.js";
import { median } from "./decode-link.js";
import type { GridCell } from "./types.js";

const OPEN_BRACKETS = new Set(["(", "[", "{"]);

function count(s: string, ch: string): number {
  return chars(s).filter((c) => c === ch).length;
}

/** The filled cells (text not blank) whose first row is `r`, as indices. */
function rowStarts(cells: readonly GridCell[], r: number): number[] {
  const out: number[] = [];
  cells.forEach((c, k) => {
    if (c.r0 === r && trim(c.text) !== "") out.push(k);
  });
  return out;
}

/**
 * A wrapped row label whose values sit on its last line ("Unrealized appreciation on" / "Total
 * Return Swap" / "contracts  $ (67,658)") comes out as value-less rows above the value row. A body
 * row with no number folds down into the row below when that row has a number, every filled cell
 * has a filled, non-number cell directly below it that reads as its next line (`continues`),
 * and each pair sits line-tight (gap under 0.6x a line's height). Bottom-up, so a label
 * wrapped over three lines folds twice. Returns the new row count.
 */
export function foldLeadWraps(cells: GridCell[], head: number[], nRowsIn: number): number {
  let nRows = nRowsIn;
  // a line's height: the median filled cell (most cells hold one line); a short lowercase
  // line's own box ("contracts") lacks the ascender height
  const hs = cells.filter((c) => trim(c.text) !== "").map((c) => c.bx[3] - c.bx[1]);
  if (hs.length === 0) return nRows;
  const lh = median(hs);
  let r = Math.max(nRows - 1, 0);
  while (r > 0) {
    r -= 1;
    if (head.includes(r) || head.includes(r + 1)) continue;
    // spans touching either row
    if (cells.some((c) => c.r0 !== c.r1 && c.r0 <= r + 1 && r <= c.r1)) continue;
    const here = rowStarts(cells, r);
    const below = rowStarts(cells, r + 1);
    if (
      here.length === 0 ||
      here.some((k) => isNumber(cells[k].text)) ||
      !below.some((k) => isNumber(cells[k].text))
    ) {
      continue;
    }
    const pairs: Array<[number, number]> = [];
    const ok = here.every((k) => {
      const a = cells[k];
      const j = below.find((q) => cells[q].c0 === a.c0 && cells[q].c1 === a.c1);
      if (j === undefined) return false;
      const b = cells[j];
      const lineH = Math.max(b.bx[3] - b.bx[1], lh);
      pairs.push([k, j]);
      // a bracket opening the lower line marks a sub-item ("(ii) Income tax ...") here, not
      // a continuation, unless the upper line left one open
      const first = chars(trimStart(b.text))[0];
      const bracketed =
        first !== undefined && OPEN_BRACKETS.has(first) && count(a.text, "(") <= count(a.text, ")");
      return (
        !isNumber(b.text) &&
        !startsItem(b.text) &&
        !bracketed &&
        continues(a.text, b.text) &&
        lineH > 0 &&
        b.bx[1] - a.bx[3] < 0.6 * lineH
      );
    });
    if (!ok) continue;
    for (const [k, j] of pairs) {
      const t = trim(cells[k].text);
      const bx = cells[k].bx;
      const c = cells[j];
      // the upper line reads first
      c.text = `${t} ${trim(c.text)}`;
      c.bx = [
        Math.min(c.bx[0], bx[0]),
        Math.min(c.bx[1], bx[1]),
        Math.max(c.bx[2], bx[2]),
        Math.max(c.bx[3], bx[3]),
      ];
      cells[k].text = "";
    }
    removeRow(cells, head, r);
    nRows -= 1;
  }
  return nRows;
}

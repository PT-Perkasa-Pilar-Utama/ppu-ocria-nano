// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/decode.rs `Grid::lattice` (crates-v2.23.3, Apache-2.0): units cut at vertical rules, and their lines.

import { totalCmp, trim } from "../rust.js";
import type { DUnit } from "./decode.js";
import { covers } from "./grid-lattice-rules.js";
import type { Line } from "./grid-lattice-rules.js";
import type { Box4, UnitWord } from "./units.js";

/** A unit, or the part of one a vertical rule cuts off: its box and text. */
export type Piece = { bx: Box4; text: string };

/**
 * A unit crossing a vertical rule (text set flush against it fuses two cells) is cut there by
 * its words; units by centre after that. One still straddling a rule (no word boxes, a word
 * across the rule) means the rules don't explain the text: left to the model.
 */
export function latticePieces(
  xs: readonly Line[],
  lh: number,
  units: readonly DUnit[],
  words: ReadonlyArray<ReadonlyArray<UnitWord>>,
  g: readonly number[]
): Piece[] {
  const pieces: Piece[] = [];
  for (const i of g) {
    const b = units[i].bx;
    const cuts = xs
      .filter(
        ([x, iv]) => b[0] + 0.3 * lh < x && x < b[2] - 0.3 * lh && covers(iv, b[1], b[3]) > 0.5
      )
      .map(([x]) => x);
    if (cuts.length === 0 || words[i].length < 2) {
      pieces.push({ bx: b, text: units[i].text });
      continue;
    }
    const groups: UnitWord[][] = Array.from({ length: cuts.length + 1 }, () => []);
    for (const w of words[i]) {
      const mid = (w[0] + w[1]) / 2;
      groups[cuts.filter((x) => mid > x).length].push(w);
    }
    for (const ws of groups.filter((q) => q.length > 0)) {
      const x0 = Math.min(...ws.map((w) => w[0]));
      const x1 = Math.max(...ws.map((w) => w[1]));
      pieces.push({ bx: [x0, b[1], x1, b[3]], text: ws.map((w) => w[2]).join(" ") });
    }
  }
  return pieces;
}

/**
 * A component's lines as (centre y, text), top to bottom: pieces on one line (centres within
 * half a line of the line's first) join with a space.
 */
export function linesOf(
  pieces: readonly Piece[],
  members: readonly number[],
  lh: number
): Array<[number, string]> {
  const ls: Array<[number, string]> = [];
  const ps = [...members].sort((a, b) => totalCmp(pieces[a].bx[1], pieces[b].bx[1]));
  for (const i of ps) {
    const { bx, text } = pieces[i];
    const cy = (bx[1] + bx[3]) / 2;
    const last = ls[ls.length - 1];
    if (last !== undefined && Math.abs(cy - last[0]) < 0.5 * lh) {
      last[1] = `${last[1]} ${trim(text)}`;
    } else {
      ls.push([cy, trim(text)]);
    }
  }
  return ls;
}

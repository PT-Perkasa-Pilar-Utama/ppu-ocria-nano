// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/decode.rs `Grid::lattice` (crates-v2.23.3, Apache-2.0): the ruling lines that frame a table.

import { totalCmp } from "../rust.js";
import type { DUnit } from "./decode.js";
import { median } from "./decode-link.js";

/** A ruling line `[position, start, end]` in the frame of the cell boxes. */
export type Rule = readonly [number, number, number];

/** A rule position (clustered strokes merged) with the intervals along it that the strokes cover. */
export type Line = [number, Array<[number, number]>];

/** The lattice's frame: the rules that bound its rows (`ys`) and columns (`xs`), and a line's height. */
export type LatticeFrame = { xs: Line[]; ys: Line[]; lh: number };

/** An added closing line: it covers everything. */
const whole = (p: number): Line => [p, [[-Infinity, Infinity]]];

/** The share of `[a, b]` that the intervals `iv` cover. */
export function covers(iv: ReadonlyArray<readonly [number, number]>, a: number, b: number): number {
  const clipped = iv
    .map(([s, e]): [number, number] => [Math.max(s, a), Math.min(e, b)])
    .filter((x) => x[1] > x[0]);
  clipped.sort((x, y) => totalCmp(x[0], y[0]));
  let sum = 0;
  let end = a;
  for (const [s, e] of clipped) {
    if (e > end) {
      sum += e - Math.max(s, end);
      end = e;
    }
  }
  return sum / Math.max(b - a, 1e-6);
}

/**
 * Rule positions over the table, clustered (a rule drawn as two strokes, a thick border read as
 * two edges) with their covered intervals.
 */
function ruleLines(
  rules: ReadonlyArray<Rule>,
  pad: number,
  [lo, hi, a0, a1]: readonly [number, number, number, number],
  minLen: number
): Line[] {
  const rs = rules
    .map((r): [number, number, number] => [r[0], Math.min(r[1], r[2]), Math.max(r[1], r[2])])
    .filter(
      ([p, s, e]) =>
        p >= lo - pad && p <= hi + pad && e - s >= minLen && e > a0 - pad && s < a1 + pad
    );
  rs.sort((a, b) => totalCmp(a[0], b[0]));
  const out: Line[] = [];
  for (const [p, s, e] of rs) {
    const last = out[out.length - 1];
    if (last !== undefined && p - last[0] < 3) {
      last[0] = (last[0] + p) / 2;
      last[1].push([s, e]);
    } else {
      out.push([p, [[s, e]]]);
    }
  }
  return out;
}

/** The box of the units `g`. */
function unitsBox(units: readonly DUnit[], g: readonly number[]): [number, number, number, number] {
  const t: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const i of g) {
    const b = units[i].bx;
    t[0] = Math.min(t[0], b[0]);
    t[1] = Math.min(t[1], b[1]);
    t[2] = Math.max(t[2], b[2]);
    t[3] = Math.max(t[3], b[3]);
  }
  return t;
}

/** Close an axis at the text where it has no rule (open-sided tables, a header above the box). */
function closeAxis(v: Line[], lo: number, hi: number, lh: number): void {
  const near = (p: number): boolean => v.some(([q]) => Math.abs(q - p) < 0.5 * lh);
  const first = v[0];
  if ((first === undefined || first[0] > lo + 0.5 * lh) && !near(lo)) v.unshift(whole(lo - 1));
  const last = v[v.length - 1];
  if ((last === undefined || last[0] < hi - 0.5 * lh) && !near(hi)) v.push(whole(hi + 1));
}

/**
 * The rules that frame the units `g` as a lattice: rows and columns are the bands between
 * consecutive rules. Null when they don't: under 2x2 bands, no interior rule, a frame that
 * doesn't enclose the text or span most of the table, or far more bands than units.
 */
export function latticeFrame(
  hRules: ReadonlyArray<Rule>,
  vRules: ReadonlyArray<Rule>,
  units: readonly DUnit[],
  g: readonly number[]
): LatticeFrame | null {
  const t = unitsBox(units, g);
  const lh = Math.max(median(g.map((i) => units[i].bx[3] - units[i].bx[1])), 4);
  const pad = 1.5 * lh;
  const tw = t[2] - t[0];
  let ys = ruleLines(hRules, pad, [t[1], t[3], t[0], t[2]], Math.max(0.1 * tw, 2 * lh));
  let xs = ruleLines(vRules, pad, [t[0], t[2], t[1], t[3]], Math.max(0.5 * lh, 4));
  // a rule over under 30% of the table's height (width) is a stroke inside one cell, not a
  // grid line (decoration in a header, a box around a figure)
  xs = xs.filter(([, iv]) => covers(iv, t[1], t[3]) >= 0.3);
  ys = ys.filter(([, iv]) => covers(iv, t[0], t[2]) >= 0.3);
  const inner = (v: Line[], lo: number, hi: number): number =>
    v.filter(([q]) => q > lo + 0.5 * lh && q < hi - 0.5 * lh).length;
  const ysIn = inner(ys, t[1], t[3]);
  const xsIn = inner(xs, t[0], t[2]);
  ys = ys.filter(([q]) => q >= t[1] - pad && q <= t[3] + pad);
  xs = xs.filter(([q]) => q >= t[0] - pad && q <= t[2] + pad);
  closeAxis(ys, t[1], t[3], lh);
  closeAxis(xs, t[0], t[2], lh);
  if (ysIn < 1 || xsIn < 1 || ys.length < 3 || xs.length < 3) return null;
  // the frame: the outermost rules must enclose the text, spanning most of the table
  const [fx0, fx1] = [xs[0][0], xs[xs.length - 1][0]];
  const [fy0, fy1] = [ys[0][0], ys[ys.length - 1][0]];
  if (
    fx0 > t[0] + 0.5 * lh ||
    fx1 < t[2] - 0.5 * lh ||
    fy0 > t[1] + 0.5 * lh ||
    fy1 < t[3] - 0.5 * lh
  ) {
    return null;
  }
  if (covers(ys[0][1], fx0, fx1) < 0.8 || covers(ys[ys.length - 1][1], fx0, fx1) < 0.8) {
    return null;
  }
  if ((ys.length - 1) * (xs.length - 1) > 4 * g.length + 16) return null;
  return { xs, ys, lh };
}

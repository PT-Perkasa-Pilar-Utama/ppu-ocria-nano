// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/ocr/ocria/det.rs (crates-v2.23.3, Apache-2.0).

// The second detection pass for pages of small print: when to run it, at what
// size, and how its lines merge with the first pass's.

import { asUsize, f32, roundTiesEven, totalCmp } from "../rust.js";
import type { Adaptive } from "./det.js";
import type { Img, Pt, Quad } from "./img.js";
import { extent } from "./page.js";
import { mean4, minX, minY, norm } from "./quad.js";

/** The second pass is skipped unless it enlarges the detector input by at least this much. */
const ADAPTIVE_MIN_GAIN = f32(1.15);

/**
 * Boxes lower than this at the first pass's scale are not counted as text lines when
 * measuring the page: dot leaders and rule fragments come out 4-5 px high, the 3 pt print of
 * a broadsheet page 10 px.
 */
const ADAPTIVE_MIN_TEXT_H = 6;

/**
 * First-pass lines this many times the small print's height are display type, which the
 * second pass may break up (`mergeScales`). Lower ones are left to the second pass: on the
 * broadsheet page of the measurements, keeping first-pass lines of every height lost 850
 * characters (they run across column gutters or are cut short).
 */
export const DISPLAY_RATIO = 3;

/** A line quad's height: its left edge. */
export function quadH(q: Quad): number {
  return norm(f32(q[3][0] - q[0][0]), f32(q[3][1] - q[0][1]));
}

export function centre(q: Quad): Pt {
  return [mean4(q[0][0], q[1][0], q[2][0], q[3][0]), mean4(q[0][1], q[1][1], q[2][1], q[3][1])];
}

/** Whether `p` lies in the quad's extent. */
export function inside(q: Quad, p: Pt): boolean {
  const [x0, y0, x1, y1] = extent(q);
  return p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
}

/** Reading-ish order: row band of 8 px, then left edge (a stable sort, as Python's). */
export function sortReading(boxes: Quad[]): void {
  boxes.sort(
    (a, b) =>
      totalCmp(roundTiesEven(minY(a) / 8), roundTiesEven(minY(b) / 8)) || totalCmp(minX(a), minX(b))
  );
}

/**
 * The small print's line height at the first pass's scale, when the page has small print
 * covering enough of it (`Adaptive`'s `minH`, `quantile` and `minCover`); else undefined.
 */
function smallPrintH(
  a: Adaptive,
  boxes: readonly Quad[],
  scale: number,
  img: Img
): number | undefined {
  if (boxes.length < 8) return undefined;
  const s = f32(scale);
  // (height, length) per line at the pass's scale, without rules, dot leaders and specks
  const hs = boxes
    .map((q): [number, number] => [
      f32(quadH(q) * s),
      norm(f32(q[1][0] - q[0][0]), f32(q[1][1] - q[0][1])),
    ])
    .filter(([h]) => h >= ADAPTIVE_MIN_TEXT_H)
    .sort((x, y) => totalCmp(x[0], y[0]));
  // the height `quantile` of the page's line length lies under: a count of boxes
  // would let a poster's specks or a contents page's fragments outvote its text
  let total = 0;
  for (const [, len] of hs) total = f32(total + len);
  if (hs.length === 0) return undefined;
  let acc = 0;
  let h = hs[hs.length - 1][0];
  const bar = f32(f32(Math.min(Math.max(a.quantile, 0), 1)) * total);
  for (const [hk, len] of hs) {
    acc = f32(acc + len);
    if (acc >= bar) {
      h = hk;
      break;
    }
  }
  if (h >= a.minH) return undefined;
  let area = 0;
  for (const q of boxes) {
    const hq = f32(quadH(q) * s);
    if (!(hq >= ADAPTIVE_MIN_TEXT_H && hq < a.minH)) continue;
    const [x0, y0, x1, y1] = extent(q);
    area = f32(area + f32(f32(x1 - x0) * f32(y1 - y0)));
  }
  const cover = f32(area / f32(Math.max(img.w * img.h, 1)));
  return cover < a.minCover ? undefined : h;
}

/**
 * The long side for the second pass and the small print's line height in image pixels, or
 * undefined when the page needs no second pass.
 */
export function adaptiveSide(
  a: Adaptive,
  longSide: number,
  boxes: readonly Quad[],
  scale: number,
  img: Img
): { side: number; smallH: number } | undefined {
  const h = smallPrintH(a, boxes, scale, img);
  if (h === undefined) return undefined;
  const grown = asUsize(f32(f32(f32(longSide) * f32(a.targetH)) / h));
  // a pass never enlarges the page: at the image's own size it runs unscaled, which
  // reads small print better than a resize that is a few percent short of it
  const side = Math.min(Math.floor(Math.min(grown, a.maxSide) / 32) * 32, Math.max(img.w, img.h));
  if (!(side >= f32(f32(longSide) * ADAPTIVE_MIN_GAIN))) return undefined;
  return { side, smallH: f32(h / f32(scale)) };
}

/**
 * The lines of a page detected at two scales: every `fine` (enlarged pass) line, except that
 * a `coarse` (first pass) line at least `displayH` tall replaces the fine lines inside it
 * when those are pieces of the same line, and is kept when the fine pass has nothing under it.
 *
 * Enlarged, small print separates into its lines, but display type can outgrow the detector
 * and come back in pieces ("Grand" for a 79 px "Grand Opening!") or not at all. The first
 * pass has those lines whole. Its boxes over small print are the opposite case, one blob
 * over several stacked lines, and are dropped: the fine lines under a blob are much lower
 * than it, the pieces of a headline as tall as it.
 */
export function mergeScales(
  coarse: readonly Quad[],
  fine: readonly Quad[],
  displayH: number
): Quad[] {
  // a fine line this share of the coarse line's height is the same line, not one stacked in it
  const SAME_LINE_H = f32(0.6);
  // the fine pass covers less than this share of a coarse line: it missed the line
  const MISSED = f32(0.2);
  // lower fine lines fill this share of a coarse box: it is a blob over stacked lines
  const BLOB = f32(0.4);
  // one fine line spanning this share of the coarse line's width already is that line
  const WHOLE = f32(0.8);
  const dropFine = fine.map((): boolean => false);
  const kept: Quad[] = [];
  const areaOf = (e: readonly number[]): number => f32(f32(e[2] - e[0]) * f32(e[3] - e[1]));
  for (const b of coarse) {
    if (!(quadH(b) >= displayH)) continue;
    const [bx0, by0, bx1, by1] = extent(b);
    const area = Math.max(f32(f32(bx1 - bx0) * f32(by1 - by0)), 1);
    let covered = 0;
    for (const f of fine) {
      const [x0, y0, x1, y1] = extent(f);
      const w = Math.max(f32(Math.min(x1, bx1) - Math.max(x0, bx0)), 0);
      const h = Math.max(f32(Math.min(y1, by1) - Math.max(y0, by0)), 0);
      covered = f32(covered + f32(w * h));
    }
    if (covered < f32(MISSED * area)) {
      kept.push(b);
      continue;
    }
    const within: number[] = [];
    fine.forEach((f, i) => {
      if (!dropFine[i] && inside(b, centre(f))) within.push(i);
    });
    const bar = f32(SAME_LINE_H * quadH(b));
    const pieces = within.filter((i) => quadH(fine[i]) >= bar);
    const lower = within.filter((i) => !(quadH(fine[i]) >= bar));
    let lowerArea = 0;
    for (const i of lower) lowerArea = f32(lowerArea + areaOf(extent(fine[i])));
    if (pieces.length === 0 || lowerArea >= f32(BLOB * area)) continue;
    let span = 0;
    for (const i of pieces) {
      const e = extent(fine[i]);
      span = Math.max(span, f32(e[2] - e[0]));
    }
    if (pieces.length >= 2 || span < f32(WHOLE * f32(bx1 - bx0))) {
      kept.push(b);
      for (const i of pieces) dropFine[i] = true;
    }
  }
  fine.forEach((f, i) => {
    if (!dropFine[i]) kept.push(f);
  });
  return kept;
}

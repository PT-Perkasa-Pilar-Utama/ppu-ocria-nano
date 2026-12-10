// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/ocr/ocria/page.rs (crates-v2.23.3, Apache-2.0).

// Page-level steps around the models: line crops, column-gutter splitting,
// orientation, reading-order quads, and the reading filters. `extent` is
// page.rs's `bounds` and det.rs's `extent`.

import { asInt, f32 } from "../rust.js";
import { splitWhitespace } from "../rust-extra.js";
import type { Img, Pt, Quad } from "./img.js";
import { rot90 } from "./img.js";
import type { OcrWord } from "./types.js";
import { perspectiveTransform, warpPerspectiveCubic } from "./warp.js";

function dist(a: Pt, b: Pt): number {
  const dx = f32(a[0] - b[0]);
  const dy = f32(a[1] - b[1]);
  return f32(Math.sqrt(f32(f32(dx * dx) + f32(dy * dy))));
}

/** Perspective-crop a (possibly rotated) quad, as PaddleOCR does. */
export function crop(img: Img, q: Quad): Img {
  const w = Math.max(asInt(Math.max(dist(q[0], q[1]), dist(q[2], q[3]))), 2);
  const h = Math.max(asInt(Math.max(dist(q[0], q[3]), dist(q[1], q[2]))), 2);
  const m = perspectiveTransform(q, [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ]);
  const c = warpPerspectiveCubic(img, m, w, h);
  // vertical box: turn it horizontal
  return h / w >= 1.5 ? rot90(c, 1) : c;
}

export type Ext = [x0: number, y0: number, x1: number, y1: number];

export function extent(q: Quad): Ext {
  return [
    Math.min(q[0][0], q[1][0], q[2][0], q[3][0]),
    Math.min(q[0][1], q[1][1], q[2][1], q[3][1]),
    Math.max(q[0][0], q[1][0], q[2][0], q[3][0]),
    Math.max(q[0][1], q[1][1], q[2][1], q[3][1]),
  ];
}

/** Boxes that are clearly horizontal text lines (at least 3x wider than tall, >= 30 px). */
export function longLines(boxes: readonly Quad[]): number {
  let n = 0;
  for (const q of boxes) {
    const [x0, y0, x1, y1] = extent(q);
    const dx = x1 - x0;
    if (dx >= 30 && dx >= 3 * (y1 - y0)) n++;
  }
  return n;
}

/** Detector boxes of a page scanned on its side: many boxes, almost none horizontal lines. */
export function looksSideways(boxes: readonly Quad[]): boolean {
  return boxes.length >= 15 && longLines(boxes) < 0.25 * boxes.length;
}

/**
 * Most boxes standing upright (taller than 1.5x their width): the lines of a page turned a
 * quarter, as the detector finds them; a sparse page (a plot's axis labels, a short form) has
 * too few boxes for `looksSideways`.
 */
export function mostlyTall(boxes: readonly Quad[]): boolean {
  let tall = 0;
  for (const q of boxes) {
    const [x0, y0, x1, y1] = extent(q);
    if (f32(y1 - y0) > f32(f32(1.5) * f32(x1 - x0))) tall++;
  }
  return boxes.length >= 4 && tall * 10 >= boxes.length * 4;
}

/**
 * A box quad (screen order in the image it was read in) as a quad in the
 * original image whose corners run in reading order: upside-down pages swap
 * corners; pages read after a quarter turn map back with x = w0 - 1 - y', y = x'.
 */
export function readingFrame(q: Quad, flip: boolean, sideways: boolean, w0: number): Quad {
  const p: Quad = flip ? [q[2], q[3], q[0], q[1]] : [q[0], q[1], q[2], q[3]];
  const back = (pt: Pt): Pt => (sideways ? [f32(w0 - 1 - pt[1]), pt[0]] : [pt[0], pt[1]]);
  return [back(p[0]), back(p[1]), back(p[2]), back(p[3])];
}

/** The most common group (np.bincount(..).argmax(): the lowest index on ties). */
export function majority(groups: readonly number[]): number {
  const n = [0, 0, 0, 0];
  for (const g of groups) n[g] = n[g] + 1;
  let best = 0;
  for (let i = 1; i < 4; i++) if (n[i] > n[best]) best = i;
  return best;
}

/** Rust's `==` on two quads. */
function sameQuad(a: Quad, b: Quad): boolean {
  return a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]);
}

/**
 * The box a short token in `q` would have as a faint candidate (`faintBoxes`): its own
 * extent across, padded, and the band of the level line whose middle half holds its centre
 * (the nearest such line among `boxes`) down. Undefined when no line runs level beside it. A
 * lone glyph's own box comes out cut short or run into the rule under it, and reads unsure.
 */
export function rowBox(q: Quad, boxes: readonly Quad[], img: Img): Quad | undefined {
  // the side margin of a detected line, as `faintBoxes`
  const PAD = f32(0.35);
  const [x0, y0, x1, y1] = extent(q);
  const cy = f32(f32(y0 + y1) / 2);
  // Iterator::min_by keeps the first of equal minima
  let row: Ext | undefined;
  let rowKey = Infinity;
  for (const b of boxes) {
    if (sameQuad(b, q)) continue;
    if (!(Math.abs(f32(b[1][1] - b[0][1])) <= f32(f32(0.1) * f32(b[1][0] - b[0][0])))) continue;
    const r = extent(b);
    const h = f32(r[3] - r[1]);
    if (!(f32(r[2] - r[0]) >= f32(2 * h))) continue;
    if (!(cy >= f32(r[1] + f32(f32(0.25) * h)) && cy <= f32(r[3] - f32(f32(0.25) * h)))) continue;
    const key = Math.abs(f32(f32(r[1] + r[3]) - f32(2 * cy)));
    if (row === undefined || key < rowKey) {
      row = r;
      rowKey = key;
    }
  }
  if (!row) return undefined;
  const h = f32(row[3] - row[1]);
  // a token no wider than a few glyphs of the row
  if (f32(x1 - x0) > f32(2 * h)) return undefined;
  const cx = f32(f32(x0 + x1) / 2);
  const half = f32(Math.max(f32(f32(x1 - x0) / 2), f32(f32(0.3) * h)) + f32(PAD * h));
  const bx0 = Math.max(f32(cx - half), 0);
  const bx1 = Math.min(f32(cx + half), f32(img.w));
  const by0 = Math.max(row[1], 0);
  const by1 = Math.min(row[3], f32(img.h));
  return [
    [bx0, by0],
    [bx1, by0],
    [bx1, by1],
    [bx0, by1],
  ];
}

/**
 * Whether a short token in `q` sits in a column gutter: lines close on both sides, each
 * within one line height, in its row or the rows just above and below (a paragraph's last
 * line stops short, the next one's first line is indented). A patent's line numbers stand
 * between its two columns, and kept, join the lines either side; a table cell's token has a
 * column of space around it.
 */
export function inGutter(q: Quad, boxes: readonly Quad[]): boolean {
  const [x0, y0, x1, y1] = extent(q);
  const cy = f32(f32(y0 + y1) / 2);
  let left = false;
  let right = false;
  for (const b of boxes) {
    if (sameQuad(b, q)) continue;
    const r = extent(b);
    const h = f32(r[3] - r[1]);
    if (
      f32(r[2] - r[0]) < f32(2 * h) ||
      cy < f32(r[1] - f32(f32(2.5) * h)) ||
      cy > f32(r[3] + f32(f32(2.5) * h))
    ) {
      continue;
    }
    left ||= r[2] <= f32(x0 + f32(f32(0.5) * h)) && f32(x0 - r[2]) < h;
    right ||= r[0] >= f32(x1 - f32(f32(0.5) * h)) && f32(r[0] - x1) < h;
  }
  return left && right;
}

/**
 * Word boxes from the recognizer's word spans (shares of the line along its reading
 * direction), placed on the line's quad (top-left, top-right, bottom-right, bottom-left in
 * reading order). Empty unless there is one span per word of the final text: cleanup that
 * merged or split words leaves the line one box.
 */
export function wordBoxes(text: string, spans: readonly [number, number][], pts: Quad): OcrWord[] {
  const words = splitWhitespace(text);
  if (words.length < 2 || words.length !== spans.length) return [];
  const at = (a: Pt, b: Pt, f: number): Pt => [
    f32(a[0] + f32(f32(b[0] - a[0]) * f)),
    f32(a[1] + f32(f32(b[1] - a[1]) * f)),
  ];
  return words.map((word, k): OcrWord => {
    const [f0, f1] = spans[k];
    const [x0, y0, x1, y1] = extent([
      at(pts[0], pts[1], f0),
      at(pts[0], pts[1], f1),
      at(pts[3], pts[2], f1),
      at(pts[3], pts[2], f0),
    ]);
    return { text: word, bbox: [x0, y0, x1, y1] };
  });
}

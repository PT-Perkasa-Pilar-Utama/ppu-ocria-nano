// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): has_thin_h_graphics, merge_h_segs, collect_strike_segs, collect_underline_segs, assign_text_decorations, assign_strikethrough.

import { f32, remEuclid, totalCmp, trim } from "../../ocria/rust.js";
import type { GraphicPrimitive } from "../../ocria/types/geometry.js";
import type { TextItem } from "../../ocria/types/text-item.js";

/** Max thickness (pt) for a stroke or rect to count as a strikethrough line. */
const STRIKE_MAX_THICKNESS_PT = 2;
/** A strike line must horizontally cover at least this fraction of the item. */
const STRIKE_MIN_COVER_FRACTION = f32(0.6);

/** A horizontal segment: `[xmin, xmax, yCenter]`. */
type Seg = [xmin: number, xmax: number, yCenter: number];

/** Per word of an item: whether it is struck and whether it is underlined. */
type WordFlags = [strike: boolean, underline: boolean];

/**
 * `has_thin_h_graphics`: fast check for whether a page has any thin horizontal vector graphic that
 * could be an underline or strikethrough (so temporary word boxes are emitted only on pages that
 * need partial-item decoration splitting).
 */
export function hasThinHGraphics(graphics: readonly GraphicPrimitive[]): boolean {
  return graphics.some((g) => {
    if ("Stroke" in g) {
      const { x1, y1, x2, y2, width } = g.Stroke;
      const dy = Math.abs(f32(y1 - y2));
      const dx = Math.abs(f32(x1 - x2));
      return dy <= STRIKE_MAX_THICKNESS_PT && width <= STRIKE_MAX_THICKNESS_PT && dx > dy;
    }
    const b = g.Rect.bbox;
    return b.height <= STRIKE_MAX_THICKNESS_PT && b.width > b.height;
  });
}

/**
 * `merge_h_segs`: merge collinear touching or overlapping horizontal segments within 1 pt
 * vertically and 2 pt horizontally (handles Word redlines split into per-word or per-color pieces).
 */
function mergeHSegs(input: Seg[]): Seg[] {
  if (input.length <= 1) return input;
  const segs = [...input].sort((a, b) => totalCmp(a[2], b[2]) || totalCmp(a[0], b[0]));
  const merged: Seg[] = [];
  let i = 0;
  while (i < segs.length) {
    const y0 = segs[i][2];
    let j = i + 1;
    while (j < segs.length && Math.abs(f32(segs[j][2] - y0)) <= 1) j++;
    const row = segs.slice(i, j).sort((a, b) => totalCmp(a[0], b[0]));
    let cur: Seg = [...row[0]];
    for (const [x0, x1, y] of row.slice(1)) {
      if (x0 <= f32(cur[1] + 2)) {
        cur[1] = Math.max(cur[1], x1);
        cur[2] = f32(f32(cur[2] + y) * f32(0.5));
      } else {
        merged.push(cur);
        cur = [x0, x1, y];
      }
    }
    merged.push(cur);
    i = j;
  }
  return merged;
}

/** Reduce graphics to merged horizontal segments, as `strike` (any thin line) or `underline` (long thin line) wants them. */
function collectSegs(graphics: readonly GraphicPrimitive[], underline: boolean): Seg[] {
  const segs: Seg[] = [];
  for (const g of graphics) {
    if ("Stroke" in g) {
      const { x1, y1, x2, y2, width } = g.Stroke;
      const dy = Math.abs(f32(y1 - y2));
      const dx = Math.abs(f32(x1 - x2));
      const long = underline ? dx > f32(4 * Math.max(dy, f32(0.1))) : dx > dy;
      if (dy <= STRIKE_MAX_THICKNESS_PT && width <= STRIKE_MAX_THICKNESS_PT && long) {
        segs.push([Math.min(x1, x2), Math.max(x1, x2), f32(f32(y1 + y2) * f32(0.5))]);
      }
    } else {
      // A thin, wide filled rect acts as a line.
      const b = g.Rect.bbox;
      const long = underline ? b.width > f32(4 * Math.max(b.height, f32(0.1))) : b.width > b.height;
      if (b.height <= STRIKE_MAX_THICKNESS_PT && long) {
        segs.push([b.x, f32(b.x + b.width), f32(b.y + f32(b.height * f32(0.5)))]);
      }
    }
  }
  return mergeHSegs(segs);
}

/** `collect_strike_segs`. */
const collectStrikeSegs = (graphics: readonly GraphicPrimitive[]): Seg[] =>
  collectSegs(graphics, false);

/** `collect_underline_segs`. */
const collectUnderlineSegs = (graphics: readonly GraphicPrimitive[]): Seg[] =>
  collectSegs(graphics, true);

/** Whether a line at `[sx0, sx1]` covers at least `share` of a box `[x, x + width]`. */
function covers(x: number, width: number, sx0: number, sx1: number, share: number): boolean {
  const overlap = Math.max(f32(Math.min(f32(x + width), sx1) - Math.max(x, sx0)), 0);
  return overlap >= f32(width * share);
}

function isDecoratable(item: TextItem): boolean {
  return !item.math && item.width > 0 && item.height > 0 && trim(item.text) !== "";
}

/** Flag the words of an item that a line covers, when the line does not cover the whole item. */
function flagWords(
  item: TextItem,
  flags: WordFlags[],
  which: 0 | 1,
  sx0: number,
  sx1: number,
  share: number
): void {
  item.words.forEach((w, wi) => {
    if (w.width <= 0) return;
    if (covers(w.x, w.width, sx0, sx1, share)) flags[wi][which] = true;
  });
}

/** A piece of `item` made of its words `[from, to)`, with the decoration `[strike, underline]`. */
function stylePiece(item: TextItem, from: number, to: number, flags: WordFlags): TextItem {
  const words = item.words.slice(from, to);
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const w of words) {
    x0 = Math.min(x0, w.x);
    x1 = Math.max(x1, f32(w.x + w.width));
  }
  const piece: TextItem = structuredClone({ ...item, words: [], style_pieces: [] });
  piece.text = words.map((w) => w.text).join(" ");
  piece.x = x0;
  piece.width = Math.max(f32(x1 - x0), 0);
  [piece.strike, piece.underline] = flags;
  return piece;
}

/**
 * `assign_text_decorations`: mark strikethrough and underline decorations on `items`, splitting
 * partially covered items into `style_pieces` using their per-word boxes so partial-line
 * underlines and redlines render only the decorated words.
 */
export function assignTextDecorations(
  items: TextItem[],
  graphics: readonly GraphicPrimitive[]
): void {
  const strikeSegs = collectStrikeSegs(graphics);
  const ulSegs = collectUnderlineSegs(graphics);
  if (strikeSegs.length === 0 && ulSegs.length === 0) return;

  const wordFlags: WordFlags[][] = items.map((it) =>
    it.words.map((): WordFlags => [it.strike, it.underline])
  );

  // 1. Strikethrough
  items.forEach((item, idx) => {
    if (!isDecoratable(item)) return;
    const bandTop = f32(item.y + f32(item.height * f32(0.2)));
    const bandBot = f32(item.y + f32(item.height * f32(0.65)));
    const ix0 = item.x;
    const ix1 = f32(item.x + item.width);
    for (const [sx0, sx1, sy] of strikeSegs) {
      if (sy < bandTop || sy > bandBot || sx1 <= ix0 || sx0 >= ix1) continue;
      if (covers(item.x, item.width, sx0, sx1, STRIKE_MIN_COVER_FRACTION)) {
        item.strike = true;
        for (const wf of wordFlags[idx]) wf[0] = true;
      } else if (item.words.length > 0) {
        flagWords(item, wordFlags[idx], 0, sx0, sx1, STRIKE_MIN_COVER_FRACTION);
      }
    }
  });

  // 2. Underline (judged per line with the 70% coverage guard)
  for (const [sx0, sx1, sy] of ulSegs) {
    const len = f32(sx1 - sx0);
    if (len < 2) continue;
    // Items whose baseline region the line runs under: below the lower fifth of the box, at most a
    // quarter of the box height (2 pt floor) beneath it.
    const on: number[] = [];
    items.forEach((it, i) => {
      if (
        !it.math &&
        it.width > 0 &&
        it.height > 0 &&
        f32(remEuclid(it.rotation, 360)) < 1 &&
        trim(it.text) !== "" &&
        sy >= f32(it.y + f32(it.height * f32(0.8))) &&
        sy <= f32(f32(it.y + it.height) + Math.max(f32(it.height * f32(0.25)), 2)) &&
        it.x < sx1 &&
        f32(it.x + it.width) > sx0
      ) {
        on.push(i);
      }
    });
    if (on.length === 0) continue;
    // Covered length of the line (union of the items' clipped extents).
    const spans = on
      .map((i): [number, number] => [
        Math.max(items[i].x, sx0),
        Math.min(f32(items[i].x + items[i].width), sx1),
      ])
      .sort((a, b) => totalCmp(a[0], b[0]));
    let covered = 0;
    let reach = -Infinity;
    for (const [a0, b] of spans) {
      const a = Math.max(a0, reach);
      if (b > a) covered = f32(covered + f32(b - a));
      reach = Math.max(reach, b);
    }
    if (covered < f32(len * f32(0.7))) continue;
    for (const i of on) {
      const it = items[i];
      if (covers(it.x, it.width, sx0, sx1, f32(0.5))) {
        it.underline = true;
        for (const wf of wordFlags[i]) wf[1] = true;
      } else if (it.words.length > 0) {
        flagWords(it, wordFlags[i], 1, sx0, sx1, f32(0.5));
      }
    }
  }

  // 3. Materialize `style_pieces` for items with mixed per-word strike and underline
  items.forEach((item, idx) => {
    const wf = wordFlags[idx];
    if (wf.length === 0 || item.style_pieces.length > 0) return;
    const [first] = wf;
    if (wf.every((f) => f[0] === first[0] && f[1] === first[1])) {
      [item.strike, item.underline] = first;
      return;
    }
    const pieces: TextItem[] = [];
    let wi = 0;
    while (wi < wf.length) {
      let wj = wi + 1;
      while (wj < wf.length && wf[wj][0] === wf[wi][0] && wf[wj][1] === wf[wi][1]) wj++;
      pieces.push(stylePiece(item, wi, wj, wf[wi]));
      wi = wj;
    }
    item.strike = false;
    item.underline = false;
    item.style_pieces = pieces;
  });
}

/**
 * `assign_strikethrough` (test-only in the Rust): mark text items whose vertical middle band is
 * crossed by a thin horizontal line (a strikethrough, drawn as a stroke or a thin filled rect).
 * Underlines (near the baseline) and overlines (near the top) are excluded by the band check; the
 * per-item width-coverage gate keeps long dividers from tagging incidental text they cross.
 */
export function assignStrikethrough(
  items: TextItem[],
  graphics: readonly GraphicPrimitive[]
): void {
  const segs = collectStrikeSegs(graphics);
  if (segs.length === 0) return;
  for (const item of items) {
    if (!isDecoratable(item)) continue;
    const bandTop = f32(item.y + f32(item.height * f32(0.2)));
    const bandBot = f32(item.y + f32(item.height * f32(0.65)));
    for (const [sx0, sx1, sy] of segs) {
      if (sy < bandTop || sy > bandBot) continue;
      if (covers(item.x, item.width, sx0, sx1, STRIKE_MIN_COVER_FRACTION)) {
        item.strike = true;
        break;
      }
    }
  }
}

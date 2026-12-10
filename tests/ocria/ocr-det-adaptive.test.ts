// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The second detection pass for small print: the `merge_scales` unit tests of
// liteparse crates/liteparse/src/ocr/ocria/det.rs (crates-v2.23.3), ported, and
// the trigger (`adaptive_side`), which upstream tests only through the engine.

import { describe, expect, test } from "bun:test";

import { DEFAULT_DET_ADAPTIVE } from "../../src/ocria/ocr/engine.js";
import { adaptiveSide, mergeScales, sortReading } from "../../src/ocria/ocr/det-adaptive.js";
import type { Img, Quad } from "../../src/ocria/ocr/img.js";

function rect(x0: number, y0: number, x1: number, y1: number): Quad {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

describe("mergeScales", () => {
  test("drops a blob over stacked lines", () => {
    // first pass: one 30 px box over three 10 px lines
    const coarse = [rect(0, 0, 200, 30)];
    const fine = [rect(0, 0, 200, 10), rect(0, 10, 200, 20), rect(0, 20, 180, 30)];
    expect(mergeScales(coarse, fine, 30)).toEqual(fine);
  });

  test("keeps a headline whole", () => {
    // the enlarged pass found the headline in two pieces
    const coarse = [rect(0, 0, 400, 80)];
    const fine = [rect(0, 5, 150, 75), rect(170, 5, 400, 75), rect(0, 100, 300, 112)];
    expect(mergeScales(coarse, fine, 30)).toEqual([coarse[0], fine[2]]);
    // ... or only its first word
    expect(mergeScales(coarse, fine.slice(0, 1), 30)).toEqual([coarse[0]]);
  });

  test("leaves small lines to the fine pass", () => {
    // a first-pass line under the display height, though the fine pass has it in two pieces
    const coarse = [rect(0, 0, 400, 20)];
    const fine = [rect(0, 2, 150, 18), rect(170, 2, 400, 18)];
    expect(mergeScales(coarse, fine, 30)).toEqual(fine);
  });

  test("keeps missed lines and prefers whole fine lines", () => {
    const coarse = [rect(0, 0, 400, 80), rect(0, 200, 300, 240)];
    // the fine pass has the first line whole and nothing under the second
    const fine = [rect(2, 3, 398, 78)];
    expect(mergeScales(coarse, fine, 30)).toEqual([coarse[1], fine[0]]);
  });
});

describe("sortReading", () => {
  test("orders by 8 px row band (ties to even), then left edge", () => {
    // bands: 12/8 = 1.5 rounds to 2, 4/8 = 0.5 to 0 (ties to even), 30/8 = 3.75 to 4
    const a = rect(50, 12, 90, 20);
    const b = rect(10, 4, 40, 12);
    const c = rect(0, 30, 40, 40);
    const boxes = [c, a, b];
    sortReading(boxes);
    expect(boxes).toEqual([b, a, c]);
  });
});

/** A white page of the given size; the pass only reads its dimensions. */
function pageOf(w: number, h: number): Img {
  return { w, h, ch: 3, data: new Uint8Array(0) };
}

/** `n` stacked lines `h` px tall and `len` px long at the first pass's scale (scale 1). */
function lines(n: number, h: number, len: number): Quad[] {
  return Array.from({ length: n }, (_, i) => rect(0, i * (h + 4), len, i * (h + 4) + h));
}

describe("adaptiveSide", () => {
  const a = DEFAULT_DET_ADAPTIVE;

  test("a page of small lines gets a larger side that keeps the targeted line height", () => {
    // 20 lines of 10 px (< minH 14), covering a 1000 x 300 page
    const got = adaptiveSide(a, 1600, lines(20, 10, 1000), 1, pageOf(4000, 3000));
    // 1600 * 22 / 10 = 3520, capped at maxSide 3200, a multiple of 32
    expect(got).toEqual({ side: 3200, smallH: 10 });
  });

  test("a page already at readable height needs no second pass", () => {
    expect(adaptiveSide(a, 1600, lines(20, 20, 1000), 1, pageOf(4000, 3000))).toBeUndefined();
  });

  test("fewer than 8 lines need no second pass", () => {
    expect(adaptiveSide(a, 1600, lines(7, 10, 1000), 1, pageOf(4000, 3000))).toBeUndefined();
  });

  test("rules and specks under 6 px do not count as lines", () => {
    const specks = lines(30, 5, 1000);
    expect(adaptiveSide(a, 1600, specks, 1, pageOf(4000, 3000))).toBeUndefined();
  });

  test("a few scattered small labels cover too little of the page", () => {
    // 8 labels of 10 x 60 px on a 4000 x 3000 page: 4800 px2 / 12 Mpx is under 0.3%
    const labels = lines(8, 10, 60);
    expect(adaptiveSide(a, 1600, labels, 1, pageOf(4000, 3000))).toBeUndefined();
  });

  test("a pass never enlarges the page past its own size", () => {
    // wanted 3200 but the page is 2000 px: the side is 2000, 1.25x the first pass
    const got = adaptiveSide(a, 1600, lines(20, 10, 1000), 1, pageOf(2000, 1500));
    expect(got?.side).toBe(2000);
  });

  test("a gain under 15% is not worth a second pass", () => {
    // the page's own size, 1800, is 1.125x the first pass
    expect(adaptiveSide(a, 1600, lines(20, 10, 1000), 1, pageOf(1800, 1200))).toBeUndefined();
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The row and gutter helpers of liteparse crates/liteparse/src/ocr/ocria/page.rs
// (crates-v2.23.3): `row_box`, `in_gutter`, `is_table_symbol`, ported from its
// #[cfg(test)] module, plus `mostly_tall` and the word boxes of mod.rs, which
// upstream tests only through the engine.

import { describe, expect, test } from "bun:test";

import type { Img, Quad } from "../../src/ocria/ocr/img.js";
import { inGutter, mostlyTall, rowBox, wordBoxes } from "../../src/ocria/ocr/page.js";
import { isTableSymbol } from "../../src/ocria/ocr/scripts.js";

function q(x0: number, y0: number, x1: number, y1: number): Quad {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

describe("rowBox", () => {
  const img: Img = { w: 400, h: 100, ch: 3, data: new Uint8Array(400 * 100 * 3).fill(255) };
  const row = q(0, 20, 200, 48);

  test("takes the row's band", () => {
    // a "1" cut short, and an "si" run into the rule under it
    const a = rowBox(q(300, 28, 318, 42), [row], img);
    expect([a?.[0][1], a?.[2][1]]).toEqual([20, 48]);
    expect(a?.[0][0]).toBeLessThan(300);
    expect(a?.[1][0]).toBeGreaterThan(318);
    const b = rowBox(q(300, 22, 340, 58), [row], img);
    expect([b?.[0][1], b?.[2][1]]).toEqual([20, 48]);
  });

  test("is undefined off the row or for a long line", () => {
    expect(rowBox(q(300, 60, 318, 80), [row], img)).toBeUndefined();
    expect(rowBox(q(220, 20, 380, 48), [row], img)).toBeUndefined();
  });

  test("ignores a row that is the token's own box", () => {
    const own = q(300, 28, 318, 42);
    expect(rowBox(own, [own], img)).toBeUndefined();
  });
});

describe("inGutter", () => {
  const col = (x0: number, x1: number): Quad => q(x0, 20, x1, 48);
  const lines = [col(0, 200), col(240, 440)];

  test("a line number between two columns' lines", () => {
    expect(inGutter(col(210, 230), lines)).toBe(true);
  });

  test("a table cell's token, far from both neighbours", () => {
    expect(inGutter(col(290, 310), [col(0, 200), col(400, 600)])).toBe(false);
  });

  test("a token beside one line only", () => {
    expect(inGutter(col(210, 230), lines.slice(0, 1))).toBe(false);
  });
});

describe("isTableSymbol", () => {
  test("dashes, question marks, asterisks and percent signs", () => {
    for (const t of ["-", "--", "–", "?", "??", "*", "%"]) {
      expect(isTableSymbol(t, 0.8)).toBe(true);
    }
  });

  test("rule fragments, long runs, alphanumerics and currency signs", () => {
    for (const t of ["|", ".", "'", "----", "1", "a-", "€", ""]) {
      expect(isTableSymbol(t, 0.99)).toBe(false);
    }
  });

  test("an unsure reading is not a symbol", () => {
    expect(isTableSymbol("-", 0.6)).toBe(false);
  });
});

describe("mostlyTall", () => {
  const wide = q(0, 0, 100, 10);
  const tall = q(0, 0, 10, 100);

  test("needs 4 boxes and at least 40% of them taller than 1.5x their width", () => {
    expect(mostlyTall([tall, tall, tall])).toBe(false);
    expect(mostlyTall([tall, tall, wide, wide])).toBe(true);
    expect(mostlyTall([tall, wide, wide, wide])).toBe(false);
    expect(mostlyTall([q(0, 0, 10, 15), q(0, 0, 10, 15), q(0, 0, 10, 15), q(0, 0, 10, 15)])).toBe(
      false
    );
  });
});

describe("wordBoxes", () => {
  const line = q(100, 10, 300, 30);

  test("places each word's span of the line on its box", () => {
    const got = wordBoxes(
      "ab cd",
      [
        [0, 0.25],
        [0.5, 1],
      ],
      line
    );
    expect(got).toEqual([
      { text: "ab", bbox: [100, 10, 150, 30] },
      { text: "cd", bbox: [200, 10, 300, 30] },
    ]);
  });

  test("follows a tilted line", () => {
    const tilted: Quad = [
      [0, 0],
      [100, 10],
      [100, 30],
      [0, 20],
    ];
    const [first] = wordBoxes(
      "ab cd",
      [
        [0, 0.5],
        [0.5, 1],
      ],
      tilted
    );
    expect(first.bbox).toEqual([0, 0, 50, 25]);
  });

  test("is empty for one word, or when the spans do not match the words", () => {
    expect(wordBoxes("ab", [[0, 1]], line)).toEqual([]);
    expect(
      wordBoxes(
        "ab cd ef",
        [
          [0, 0.3],
          [0.4, 1],
        ],
        line
      )
    ).toEqual([]);
  });
});

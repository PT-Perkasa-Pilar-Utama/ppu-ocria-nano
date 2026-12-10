// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The ruled-table paths of `impl Grid` in liteparse crates/liteparse/src/table_model/decode.rs
// (crates-v2.23.3): lattice, merge_unruled_rows, place_rotated and place_ocr.

import { describe, expect, test } from "bun:test";

import { lattice } from "../../src/ocria/table-model/grid-lattice.js";
import { mergeUnruledRows } from "../../src/ocria/table-model/grid-merge.js";
import { placeOcr, placeRotated } from "../../src/ocria/table-model/grid-place.js";
import type { DUnit } from "../../src/ocria/table-model/decode.js";
import type { Grid, GridCell } from "../../src/ocria/table-model/types.js";
import type { Box4, Unit } from "../../src/ocria/table-model/units.js";

describe("merge_unruled_rows", () => {
  /** Four ruled rows, the second's label wrapping onto a fifth line with no rule above it. */
  const rowsOf = [
    ["a", "1", 0],
    ["b first", "2", 20],
    ["b second", "", 32],
    ["c", "3", 50],
    ["d", "4", 70],
  ] as const;
  const mk = (): Grid => ({
    cells: rowsOf.flatMap(([l, v, y], r): GridCell[] =>
      [l, v].map((t, c) => ({
        r0: r,
        c0: c,
        r1: r,
        c1: c,
        text: t,
        bx: [10 + 100 * c, y, 90 + 100 * c, y + 10],
      }))
    ),
    head_rows: [0],
    n_rows: 5,
    n_cols: 2,
  });

  test("the wrap folds into its row; a table with no interior rules is left alone", () => {
    const rules = [15, 45, 65].map((y): [number, number, number] => [y, 10, 190]);
    const g = mk();
    mergeUnruledRows(g, rules);
    expect(g.n_rows).toBe(4);
    expect(g.cells.filter((c) => c.r0 === 1).map((c) => c.text)).toEqual(["b first b second", "2"]);
    const none = mk();
    mergeUnruledRows(none, []);
    expect(none.n_rows).toBe(5);
  });
});

describe("lattice", () => {
  const H: Array<[number, number, number]> = [0, 30, 60, 90].map((y) => [y, 0, 270]);
  const V: Array<[number, number, number]> = [0, 100, 200, 270].map((x) => [x, 0, 90]);
  const unit = (text: string, r: number, c: number): DUnit => ({
    bx: [10 + 100 * c, 10 + 30 * r, 60 + 100 * c, 20 + 30 * r],
    text,
    h: 10,
  });
  const nine = (): DUnit[] =>
    Array.from({ length: 9 }, (_, k) =>
      unit(`r${Math.floor(k / 3)}c${k % 3}`, Math.floor(k / 3), k % 3)
    );
  const model = (): Grid => ({
    cells: [{ r0: 0, c0: 0, r1: 0, c1: 0, text: "r0c0", bx: [10, 10, 60, 20] }],
    head_rows: [0],
    n_rows: 3,
    n_cols: 3,
  });
  const noWords = (n: number): never[][] => Array.from({ length: n }, () => []);
  const all = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

  test("a ruled 3x3 table reads cell by cell, its header row from the model's", () => {
    const us = nine();
    const g = lattice(model(), H, V, us, noWords(9), all(9));
    expect(g).not.toBeNull();
    expect([g?.n_rows, g?.n_cols, g?.head_rows]).toEqual([3, 3, [0]]);
    expect(g?.cells.map((c) => [c.r0, c.c0, c.r1, c.c1, c.text])).toEqual(
      us.map((u, k) => [Math.floor(k / 3), k % 3, Math.floor(k / 3), k % 3, u.text])
    );
  });

  test("no rules, or fewer than four units, are no lattice", () => {
    expect(lattice(model(), [], [], nine(), noWords(9), all(9))).toBeNull();
    expect(lattice(model(), H, V, nine(), noWords(9), [0, 1, 2])).toBeNull();
  });

  test("a unit across a rule is cut there by its words", () => {
    // one unit stands for the first two cells of the top row
    const us = [{ bx: [60, 10, 140, 20] satisfies Box4, text: "A B", h: 10 }, ...nine().slice(2)];
    const words = noWords(us.length) as Array<Array<[number, number, string]>>;
    words[0] = [
      [60, 95, "A"],
      [105, 140, "B"],
    ];
    const g = lattice(model(), H, V, us, words, all(us.length));
    expect(g?.cells.slice(0, 2).map((c) => [c.c0, c.text])).toEqual([
      [0, "A"],
      [1, "B"],
    ]);
  });

  test("a unit across a rule with no words to cut it means the rules do not explain the text", () => {
    const us = nine();
    us[1] = { bx: [60, 10, 160, 20], text: "wide", h: 10 };
    expect(lattice(model(), H, V, us, noWords(9), all(9))).toBeNull();
  });

  test("a missing vertical rule between cells that both hold text is not a spanned cell, a missing one over an empty cell is", () => {
    // no rule at x = 200 below the top row: the last column's lower cells still hold their own text
    const half = V.map((v): [number, number, number] => (v[0] === 200 ? [200, 0, 40] : v));
    const g = lattice(model(), H, half, nine(), noWords(9), all(9));
    expect(g?.cells.every((c) => c.r0 === c.r1 && c.c0 === c.c1)).toBe(true);
    // the same with the third column's text removed from rows 1 and 2: the cells join
    const us = nine().filter((_, k) => !(k > 2 && k % 3 === 2));
    const joined = lattice(model(), H, half, us, noWords(us.length), all(us.length));
    expect(joined?.cells.some((c) => c.c0 === 1 && c.c1 === 2)).toBe(true);
  });
});

describe("place_rotated", () => {
  const body = (): Grid => ({
    cells: [
      { r0: 0, c0: 0, r1: 0, c1: 0, text: "h1", bx: [0, 0, 40, 10] },
      { r0: 1, c0: 1, r1: 1, c1: 1, text: "x", bx: [50, 20, 90, 30] },
    ],
    head_rows: [0],
    n_rows: 2,
    n_cols: 2,
  });
  const rot = (text: string, q: number, pbox: [number, number, number, number]): Unit => ({
    bx: pbox,
    pbox,
    text,
    h: 6,
    size: 6,
    bold: null,
    q,
    minor: true,
    words: [],
  });

  test("sideways text fills the empty cell under it, several joined by their order, never a filled cell", () => {
    const g = body();
    const units = [
      rot("Aaa", 3, [5, 22, 15, 28]),
      rot("Bbb", 3, [15, 22, 25, 28]),
      // over the filled header cell
      rot("Ccc", 3, [5, 2, 15, 8]),
      // too few letters, and upright
      rot("A1", 3, [5, 22, 15, 28]),
      { ...rot("Ddd", 0, [5, 22, 15, 28]) },
    ];
    expect(
      placeRotated(
        g,
        units,
        units.map(() => true)
      )
    ).toEqual([1, 0]);
    expect(g.cells.find((c) => c.r0 === 1 && c.c0 === 0)?.text).toBe("Bbb Aaa");
    expect(g.cells.find((c) => c.r0 === 0 && c.c0 === 0)?.text).toBe("h1");
  });
});

describe("place_ocr", () => {
  const cell = (r: number, c: number, text: string): GridCell => ({
    r0: r,
    c0: c,
    r1: r,
    c1: c,
    text,
    bx: [50 * c, 20 * r, 50 * c + 40, 20 * r + 10],
  });

  test("OCR text fills a column the text layer leaves empty, and goes nowhere else", () => {
    // body rows 1..5; column 1 holds text in one of them only, column 0 in four
    const g: Grid = {
      cells: [
        cell(0, 0, "H"),
        cell(0, 1, "H2"),
        cell(1, 0, "a"),
        cell(2, 0, "b"),
        cell(3, 0, "c"),
        cell(4, 1, "z"),
        cell(5, 0, "d"),
      ],
      head_rows: [0],
      n_rows: 6,
      n_cols: 2,
    };
    const placed = placeOcr(g, [
      // column 1, row 1: the empty column takes it
      [[55, 22, 85, 28], "10 kW"],
      // column 0, row 4: its cell is empty, but the column holds text, so it is cleared again
      [[5, 82, 35, 88], "stray"],
    ]);
    expect(placed).toEqual([0]);
    expect(g.cells.find((c) => c.r0 === 1 && c.c0 === 1)?.text).toBe("10 kW");
    expect(g.cells.find((c) => c.r0 === 4 && c.c0 === 0)?.text).toBe("");
  });

  test("a table whose columns all hold text takes none", () => {
    const g: Grid = {
      cells: [cell(0, 0, "H"), cell(1, 0, "a"), cell(1, 1, "b")],
      head_rows: [0],
      n_rows: 2,
      n_cols: 2,
    };
    expect(placeOcr(g, [[[5, 22, 35, 28], "x"]])).toEqual([]);
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// Cell order, row-label splitting and lead-wrap folding of liteparse
// crates/liteparse/src/table_model/decode.rs (crates-v2.23.3).

import { describe, expect, test } from "bun:test";

import type { DUnit } from "../../src/ocria/table-model/decode.js";
import { defaultDecodeOptions } from "../../src/ocria/table-model/decode.js";
import { foldLeadWraps } from "../../src/ocria/table-model/decode-fold-lead.js";
import { decodeGrid } from "../../src/ocria/table-model/decode-grid.js";
import { cellOrder } from "../../src/ocria/table-model/decode-link.js";
import type { Logits } from "../../src/ocria/table-model/net.js";
import type { Grid, GridCell } from "../../src/ocria/table-model/types.js";

const opt = defaultDecodeOptions();

describe("cell_order", () => {
  test("two lines, the first with a raised mark: by line, then left to right", () => {
    const boxes: Array<[number, number, number, number]> = [
      [0, 12, 30, 22],
      [40, 0, 70, 10],
      [72, -2, 80, 6],
      [0, 0, 30, 10],
    ];
    expect(cellOrder(boxes)).toEqual([3, 1, 2, 0]);
  });

  test("scattered pieces overlapping in chains still order, every piece once", () => {
    // upstream's xorshift-free LCG over u64, which `BigInt` reproduces
    let s = 1n;
    const next = (m: bigint): number => {
      s = (s * 6364136223846793005n + 1442695040888963407n) & 0xffffffffffffffffn;
      return Number((s >> 33n) % m);
    };
    const boxes = Array.from({ length: 64 }, (): [number, number, number, number] => {
      const x = next(100n);
      const y = next(60n);
      return [x, y, x + 5, y + 10];
    });
    const order = cellOrder(boxes);
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 64 }, (_, i) => i));
  });
});

/** Units `[text, row, col, y0]`; pair logits: same row / column by the slots, same cell for the pairs. */
function gridOf(
  us: ReadonlyArray<readonly [string, number, number, number]>,
  sameCell: ReadonlyArray<readonly [number, number]>
): Grid {
  const n = us.length;
  const units: DUnit[] = us.map(([t, , c, y]) => ({
    bx: [10 + 100 * c, y, 50 + 100 * c, y + 5.7],
    text: t,
    h: 5.7 / 1.4,
  }));
  // a unit read into one cell with another shares that unit's row too
  const rowsOf = (i: number): number[] => {
    const r = [us[i][1]];
    for (const [a, b] of sameCell) {
      if (a === i || b === i) r.push(us[a + b - i][1]);
    }
    return r;
  };
  const pair = new Float32Array(4 * n * n).fill(-4);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const row = rowsOf(i).some((r) => rowsOf(j).includes(r));
      const cell =
        i === j || sameCell.some(([a, b]) => a === Math.min(i, j) && b === Math.max(i, j));
      pair[(n + i) * n + j] = row ? 4 : -4;
      pair[(2 * n + i) * n + j] = us[i][2] === us[j][2] ? 4 : -4;
      pair[(3 * n + i) * n + j] = cell ? 0.5 : -4;
    }
  }
  const l: Logits = {
    n,
    node: new Float32Array(n * 2).fill(-1),
    pair,
    cls: new Float32Array(0),
    n_cls: 0,
    n_pair: 4,
    order: new Float32Array(0),
    x: new Float32Array(0),
  };
  return decodeGrid(
    units,
    units.map((_, i) => i),
    l,
    opt
  );
}

describe("split_row_stacks", () => {
  test("row labels read as one cell split onto their rows (issue #692)", () => {
    const g = gridOf(
      [
        ["Campania", 0, 0, 296],
        ["30.343", 0, 1, 296],
        ["Emilia-Romagna", 1, 0, 302.9],
        ["44.937", 1, 1, 302.9],
        ["Friuli-Venezia Giulia", 2, 0, 309.8],
        ["13.642", 2, 1, 309.8],
      ],
      [[2, 4]]
    );
    const at = (r: number, c: number): [string, number] | null => {
      const x = g.cells.find((q) => q.r0 === r && q.c0 === c);
      return x ? [x.text, x.r1] : null;
    };
    expect(g.n_rows).toBe(3);
    expect(at(1, 0)).toEqual(["Emilia-Romagna", 1]);
    expect(at(2, 0)).toEqual(["Friuli-Venezia Giulia", 2]);
    expect(at(2, 1)).toEqual(["13.642", 2]);
  });

  test("a wrapped label stays one cell: the second line has no value of its own", () => {
    const g = gridOf(
      [
        ["Campania", 0, 0, 296],
        ["30.343", 0, 1, 296],
        ["Trentino-Alto", 1, 0, 302.9],
        ["11.440", 1, 1, 302.9],
        ["Adige", 1, 0, 309.8],
        ["Umbria", 2, 0, 316.7],
        ["9.785", 2, 1, 316.7],
      ],
      [[2, 4]]
    );
    expect(g.cells.some((c) => c.c0 === 0 && c.text === "Trentino-Alto Adige")).toBe(true);
  });
});

describe("fold_lead_wraps", () => {
  const cell = (r: number, c: number, text: string, y: number): GridCell => ({
    r0: r,
    c0: c,
    r1: r,
    c1: c,
    text,
    bx: [c * 100, y, c * 100 + 80, y + 10],
  });

  test("value-less label lines fold down into the row that holds the number", () => {
    const cells = [
      cell(0, 0, "Unrealized appreciation on", 0),
      cell(1, 0, "Total Return Swap", 11),
      cell(2, 0, "contracts", 22),
      cell(2, 1, "$ (67,658)", 22),
    ];
    const head: number[] = [];
    const n = foldLeadWraps(cells, head, 3);
    expect(n).toBe(1);
    expect(cells.map((c) => [c.r0, c.c0, c.text])).toEqual([
      [0, 0, "Unrealized appreciation on Total Return Swap contracts"],
      [0, 1, "$ (67,658)"],
    ]);
  });

  test("a gap of a full line, or a header row, keeps the rows apart", () => {
    const apart = [
      cell(0, 0, "Total return on", 0),
      cell(1, 0, "contracts", 30),
      cell(1, 1, "12", 30),
    ];
    expect(foldLeadWraps(apart, [], 2)).toBe(2);
    const marked = [
      cell(0, 0, "Total return on", 0),
      cell(1, 0, "contracts", 11),
      cell(1, 1, "12", 11),
    ];
    expect(foldLeadWraps(marked, [0], 2)).toBe(2);
  });
});

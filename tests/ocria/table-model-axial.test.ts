// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The axial grid head (liteparse crates/liteparse/src/table_model/net.rs `AxialGridHead`, and
// mod.rs `refine_grid_axial`, crates-v2.23.3): its upstream unit test, its weight file, its
// numbers against an f64 reference, and the grid it refines.

import { describe, expect, test } from "bun:test";

import type { DUnit } from "../../src/ocria/table-model/decode.js";
import type { Logits } from "../../src/ocria/table-model/net.js";
import { neutralLogits } from "../../src/ocria/table-model/net.js";
import type { AxialBlock, AxialGridHead } from "../../src/ocria/table-model/net-axial.js";
import { axialGridHeadForward } from "../../src/ocria/table-model/net-axial.js";
import { loadAxialOnly } from "../../src/ocria/table-model/net-axial-load.js";
import type { LayerNorm, Linear } from "../../src/ocria/table-model/net-linear.js";
import type { TableNet } from "../../src/ocria/table-model/net-onnx.js";
import { axialGrid, hasAxial } from "../../src/ocria/table-model/net-onnx.js";
import { fillBands } from "../../src/ocria/table-model/refine-axial-bands.js";
import { refineGridAxial } from "../../src/ocria/table-model/refine-axial.js";
import type { Grid } from "../../src/ocria/table-model/types.js";
import { axialFile, axialHeadF64, headTensors } from "./table-model-axial-ref.js";
import { loadTableNet } from "./table-model-fixtures.js";

function zeroLin(nIn: number, nOut: number, bias: number): Linear {
  return {
    w: new Float32Array(nOut * nIn),
    b: new Float32Array(nOut).fill(bias),
    n_out: nOut,
    n_in: nIn,
  };
}

const unitLn = (d: number): LayerNorm => ({
  g: new Float32Array(d).fill(1),
  b: new Float32Array(d),
});

/** A small head with zero weights, as upstream's `axial_grid_head_shapes_and_finite` builds it. */
function zeroHead(d: number, xDim: number, heads: number): AxialGridHead {
  const blk: AxialBlock = {
    rn: unitLn(d),
    ra_in: zeroLin(d, 3 * d, 0.1),
    ra_out: zeroLin(d, d, 0),
    cn: unitLn(d),
    ca_in: zeroLin(d, 3 * d, -0.1),
    ca_out: zeroLin(d, d, 0),
    fn_norm: unitLn(d),
    ff0: zeroLin(d, 2 * d, 0.2),
    ff2: zeroLin(2 * d, d, 0),
    heads,
  };
  return {
    cell_proj: zeroLin(xDim + 7, d, 0.5),
    blocks: [blk],
    merge_r: zeroLin(2 * d, 1, 1.25),
    merge_d: zeroLin(2 * d, 1, -0.75),
    hdr: zeroLin(d, 1, 0.5),
    d,
  };
}

let seed = 7;
/** A deterministic value in [-0.5, 0.5). */
function rnd(): number {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed / 0x7fffffff - 0.5;
}
const randomArray = (n: number, scale: number): Float32Array =>
  Float32Array.from({ length: n }, () => rnd() * scale);

function randLin(nIn: number, nOut: number): Linear {
  return { w: randomArray(nIn * nOut, 0.4), b: randomArray(nOut, 0.2), n_out: nOut, n_in: nIn };
}

const randLn = (d: number): LayerNorm => ({
  g: randomArray(d, 1).map((v) => v + 1),
  b: randomArray(d, 0.2),
});

function randomHead(d: number, xDim: number, blocks: number): AxialGridHead {
  const blk = (): AxialBlock => ({
    rn: randLn(d),
    ra_in: randLin(d, 3 * d),
    ra_out: randLin(d, d),
    cn: randLn(d),
    ca_in: randLin(d, 3 * d),
    ca_out: randLin(d, d),
    fn_norm: randLn(d),
    ff0: randLin(d, 2 * d),
    ff2: randLin(2 * d, d),
    heads: 4,
  });
  return {
    cell_proj: randLin(xDim + 7, d),
    blocks: Array.from({ length: blocks }, blk),
    merge_r: randLin(2 * d, 1),
    merge_d: randLin(2 * d, 1),
    hdr: randLin(d, 1),
    d,
  };
}

describe("AxialGridHead::forward", () => {
  test("upstream: shapes are right and zero weights give the biases", () => {
    const [d, xDim, r, c] = [8, 16, 3, 4];
    const feats = new Float32Array(r * c * (xDim + 7)).fill(0.25);
    const [mr, md, hd] = axialGridHeadForward(zeroHead(d, xDim, 2), feats, r, c);
    expect([mr.length, md.length, hd.length]).toEqual([r * (c - 1), (r - 1) * c, r * c]);
    expect(mr.every((v) => Math.abs(v - 1.25) < 1e-5)).toBe(true);
    expect(md.every((v) => Math.abs(v + 0.75) < 1e-5)).toBe(true);
    expect(hd.every((v) => Math.abs(v - 0.5) < 1e-5)).toBe(true);
  });

  test("random weights stay within 1e-5 of the f64 head", () => {
    const [d, xDim, r, c] = [16, 12, 5, 6];
    const head = randomHead(d, xDim, 2);
    const feats = randomArray(r * c * (xDim + 7), 2);
    const got = axialGridHeadForward(head, feats, r, c);
    const want = axialHeadF64(head, feats, r, c);
    got.forEach((out, o) => {
      expect(out.length).toBe(want[o].length);
      out.forEach((v, i) => expect(Math.abs(v - want[o][i])).toBeLessThan(1e-5));
    });
  });
});

describe("loadAxialOnly", () => {
  const head = randomHead(8, 5, 2);

  test("reads the weights back (offsets are in bytes)", () => {
    const got = loadAxialOnly(axialFile(headTensors(head)));
    expect(got?.d).toBe(8);
    expect(got?.blocks.length).toBe(2);
    expect(got?.blocks[0].heads).toBe(4);
    const feats = randomArray(2 * 3 * 12, 2);
    expect(got).not.toBeNull();
    if (got === null) throw new Error("no head");
    expect(axialGridHeadForward(got, feats, 2, 3)).toEqual(axialGridHeadForward(head, feats, 2, 3));
  });

  test("a file without axial weights holds no head", () => {
    expect(loadAxialOnly(axialFile([["other.weight", [2], new Float32Array(2)]]))).toBeNull();
  });

  test("a file that is not TNET, is cut or lacks a tensor is an error", () => {
    const ok = axialFile(headTensors(head));
    expect(() => loadAxialOnly(axialFile(headTensors(head), "XNET"))).toThrow("not a TNET");
    expect(() => loadAxialOnly(ok.subarray(0, ok.length - 4))).toThrow("out of range");
    expect(() => loadAxialOnly(new Uint8Array(3))).toThrow("not a TNET");
    const missing = headTensors(head).filter(([n]) => n !== "axial.hdr.bias");
    expect(() => loadAxialOnly(axialFile(missing))).toThrow("missing tensor axial.hdr.bias");
  });
});

describe("tablenet_axial.bin of the release", () => {
  test("the net carries the head, and the head matches the f64 head", async () => {
    const net = await loadTableNet();
    expect(hasAxial(net)).toBe(true);
    const head = net.axial;
    if (head === null) throw new Error("no head");
    expect([head.d, head.blocks.length, head.cell_proj.n_in]).toEqual([128, 2, net.cfg.d + 7]);
    const [r, c] = [4, 5];
    const feats = randomArray(r * c * head.cell_proj.n_in, 2);
    const got = axialGrid(net, feats, r, c);
    if (got === null) throw new Error("no output");
    const want = axialHeadF64(head, feats, r, c);
    got.forEach((out, o) => {
      out.forEach((v, i) => expect(Math.abs(v - want[o][i])).toBeLessThan(1e-4));
    });
  });

  test("a grid under 2 x 2 has no result", async () => {
    const net = await loadTableNet();
    expect(axialGrid(net, new Float32Array(0), 1, 4)).toBeNull();
    expect(axialGrid(net, new Float32Array(0), 4, 1)).toBeNull();
    expect(axialGrid({ ...net, axial: null }, new Float32Array(0), 4, 4)).toBeNull();
  });
});

describe("fillBands", () => {
  test("no measured band gives equal bands", () => {
    const lo = new Float32Array(4).fill(Infinity);
    const hi = new Float32Array(4).fill(-Infinity);
    fillBands(lo, hi);
    expect(Array.from(lo)).toEqual([0, 0.25, 0.5, 0.75]);
    expect(Array.from(hi)).toEqual([0.25, 0.5, 0.75, 1]);
  });

  test("an unmeasured band takes the size of the one beside it, ends narrowed by 10%", () => {
    const lo = Float32Array.from([Infinity, 0.4, Infinity]);
    const hi = Float32Array.from([-Infinity, 0.6, -Infinity]);
    fillBands(lo, hi);
    const want: Array<[number, number]> = [
      [0.21, 0.39],
      [0.4, 0.6],
      [0.61, 0.79],
    ];
    want.forEach(([a, b], k) => {
      expect(lo[k]).toBeCloseTo(a, 5);
      expect(hi[k]).toBeCloseTo(b, 5);
    });
  });
});

/** A net whose axial head answers fixed merge logits: only the biases of `merge_r` / `merge_d` count. */
function fixedNet(mergeR: number, mergeD: number): TableNet {
  const d = 4;
  const head = zeroHead(d, d, 2);
  head.merge_r = zeroLin(2 * d, 1, mergeR);
  head.merge_d = zeroLin(2 * d, 1, mergeD);
  return {
    cfg: { d, layers: 1, heads: 1, pair_d: 1, stack_feats: true, rule_feats: true },
    feat_dim: 68,
    forward: () => Promise.reject(new Error("not used")),
    axial: head,
  };
}

function logitsWithX(n: number, d: number): Logits {
  return { ...neutralLogits(n), x: new Float32Array(n * d).fill(0.5) };
}

describe("refineGridAxial", () => {
  // a 2 x 3 grid with one filled cell, "A", at the top left
  const units: DUnit[] = [
    { bx: [0, 0, 10, 10], text: "A", h: 7 },
    { bx: [0, 20, 10, 30], text: "B", h: 7 },
    { bx: [40, 20, 50, 30], text: "C", h: 7 },
  ];
  const grid = (): Grid => ({
    cells: [
      { r0: 0, c0: 0, r1: 0, c1: 0, text: "A", bx: [0, 0, 10, 10] },
      { r0: 1, c0: 0, r1: 1, c1: 0, text: "B", bx: [0, 20, 10, 30] },
      { r0: 1, c0: 2, r1: 1, c1: 2, text: "C", bx: [40, 20, 50, 30] },
    ],
    head_rows: [0],
    n_rows: 2,
    n_cols: 3,
  });

  test("slots with no text of their own join the cell beside them when the head says so", () => {
    const got = refineGridAxial(fixedNet(5, -5), logitsWithX(3, 4), units, [0, 1, 2], grid());
    expect(got?.head_rows).toEqual([0]);
    expect(got?.cells.map((c) => [c.r0, c.r1, c.c0, c.c1, c.text])).toEqual([
      [0, 0, 0, 2, "A"],
      [1, 1, 0, 1, "B"],
      [1, 1, 2, 2, "C"],
    ]);
  });

  test("two cells with text never merge, and a low logit changes nothing", () => {
    const apart = refineGridAxial(fixedNet(-5, -5), logitsWithX(3, 4), units, [0, 1, 2], grid());
    expect(apart?.cells.map((c) => [c.r0, c.r1, c.c0, c.c1])).toEqual([
      [0, 0, 0, 0],
      [1, 1, 0, 0],
      [1, 1, 2, 2],
    ]);
  });

  test("a merge down logit under 99 changes nothing", () => {
    const low = refineGridAxial(fixedNet(-5, 50), logitsWithX(3, 4), units, [0, 1, 2], grid());
    expect(low?.cells.length).toBe(3);
  });

  test("a merge down logit over 99 joins empty slots, and the empty slot above a cell", () => {
    const got = refineGridAxial(fixedNet(-5, 150), logitsWithX(3, 4), units, [0, 1, 2], grid());
    expect(got?.cells.map((c) => [c.r0, c.r1, c.c0, c.c1, c.text])).toEqual([
      [0, 0, 0, 0, "A"],
      [0, 1, 2, 2, "C"],
      [1, 1, 0, 0, "B"],
    ]);
  });

  test("the grid is left alone without embeddings, without the head, or when it is too big", () => {
    const net = fixedNet(5, 5);
    const noX = { ...logitsWithX(3, 4), x: new Float32Array(0) };
    expect(refineGridAxial(net, noX, units, [0, 1, 2], grid())).toBeNull();
    expect(
      refineGridAxial({ ...net, axial: null }, logitsWithX(3, 4), units, [0, 1, 2], grid())
    ).toBeNull();
    expect(
      refineGridAxial(net, logitsWithX(3, 4), units, [0, 1, 2], { ...grid(), n_cols: 49 })
    ).toBeNull();
    expect(
      refineGridAxial(net, logitsWithX(3, 4), units, [0, 1, 2], { ...grid(), n_rows: 1 })
    ).toBeNull();
  });
});

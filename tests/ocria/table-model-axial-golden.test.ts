// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The axial head against LiteParse crates-v2.23.3's recorded `table.axial` (the grid features it
// is given, its three outputs) and `table.axial.grid` (the grid `refine_grid_axial` returns), on
// the unruled tables of the parse goldens. Upstream runs the head through Accelerate's GEMM
// (macOS); this port sums each dot product in f64, so the outputs differ by rounding.

import { describe, expect, test } from "bun:test";

import type { DUnit } from "../../src/ocria/table-model/decode.js";
import { axialGrid } from "../../src/ocria/table-model/net-onnx.js";
import { axialGridFeatures, refineGridAxial } from "../../src/ocria/table-model/refine-axial.js";
import { mainRotation, uprightInput } from "../../src/ocria/table-model/rotate.js";
import { framedUnits } from "../../src/ocria/table-model/run-page.js";
import type { Grid } from "../../src/ocria/table-model/types.js";
import { canon, loadParseGolden } from "./parse-golden.js";
import { loadTableNet, tableCase } from "./table-model-fixtures.js";

type AxialRecord = {
  d: number;
  n_rows: number;
  n_cols: number;
  units: number[];
  grid_feats: number[];
  merge_r: number[];
  merge_d: number[];
  hdr: number[];
  grid_in: Grid;
};

const maxDiff = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  expect(a.length).toBe(b.length);
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
  return m;
};

describe.each(["borderless", "sideways"])("%s", (name) => {
  const g = loadParseGolden(name);
  // SAFETY: the recorder writes these records with the shapes of AxialRecord and Grid.
  const rec = (g.stages.get("table.axial") ?? [])[0] as unknown as AxialRecord;
  const want = (g.stages.get("table.axial.grid") ?? [])[0] as unknown as Grid;
  const c = tableCase(name);
  const q = mainRotation(c.input);
  const framed = framedUnits(q === null ? c.input : uprightInput(c.input, null, null, q), c.sig);
  const du: DUnit[] = (framed?.units ?? []).map((u) => ({ bx: u.bx, text: u.text, h: u.h }));

  test("the grid features are the recorded ones", () => {
    const f = axialGridFeatures(rec.d, c.logits, du, rec.units, rec.grid_in);
    if (f === null) throw new Error("no axial features");
    const diff = maxDiff(f.gridFeats, Float32Array.from(rec.grid_feats));
    console.log(`${name}: max |grid_feats diff| ${diff}`);
    expect(diff).toBeLessThan(1e-6);
  });

  test("the head gives the recorded merge and header logits", async () => {
    const net = await loadTableNet();
    const out = axialGrid(net, Float32Array.from(rec.grid_feats), rec.n_rows, rec.n_cols);
    if (out === null) throw new Error("no axial output");
    const diffs = [rec.merge_r, rec.merge_d, rec.hdr].map((r, k) => maxDiff(out[k], r));
    console.log(`${name}: max |merge_r, merge_d, hdr diff| ${diffs.join(", ")}`);
    for (const d of diffs) expect(d).toBeLessThan(1e-4);
  });

  test("the refined grid is the recorded one", async () => {
    const net = await loadTableNet();
    const got = refineGridAxial(net, c.logits, du, rec.units, rec.grid_in);
    expect(canon(got)).toEqual(canon(want));
  });
});

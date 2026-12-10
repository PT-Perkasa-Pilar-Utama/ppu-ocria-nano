// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// `text_semantic_features` and `unit_features_ex` of liteparse
// crates/liteparse/src/table_model/features.rs (crates-v2.23.3). No golden records the text
// columns (the v1.5.0 LayoutNet does not read them) and upstream has no test for them, so the
// expectations follow the Rust by hand; the hash is cross-checked with a BigInt FNV-1a.

import { describe, expect, test } from "bun:test";

import type { FUnit } from "../../src/ocria/table-model/features.js";
import { FEAT_DIM, unitFeatures, unitFeaturesEx } from "../../src/ocria/table-model/features.js";
import { N_TEXT_FEATS, textSemanticFeatures } from "../../src/ocria/table-model/features-text.js";

const feats = (text: string): Float32Array => {
  const out = new Float32Array(N_TEXT_FEATS);
  textSemanticFeatures(text, out, 0);
  return out;
};
const flags = (text: string): number[] => Array.from(feats(text).subarray(0, 12));

/** The signed 64-bucket hash of "^" + text + "$" by BigInt FNV-1a, normalised as the Rust does. */
function hashRef(text: string): number[] {
  const bytes = new TextEncoder().encode(
    `^${Array.from(text.toLowerCase()).slice(0, 64).join("")}$`
  );
  const v = Array.from({ length: 64 }, () => 0);
  for (let k = 0; k + 2 < bytes.length; k++) {
    let h = 2166136261n;
    for (let m = 0; m < 3; m++) h = ((h ^ BigInt(bytes[k + m])) * 16777619n) & 0xffffffffn;
    v[Number(h & 63n)] += (h >> 6n) & 1n ? -1 : 1;
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return v.map((x) => Math.fround(x / norm));
}

describe("text_semantic_features", () => {
  test("the cue flags", () => {
    expect(flags("FY 2024 results")[0]).toBe(1);
    expect(flags("in 1999")[0]).toBe(1);
    // a year glued to letters or digits is no year
    expect(flags("A2024")[0]).toBe(0);
    expect(flags("20245")[0]).toBe(0);
    expect(flags("Q3 2023")[1]).toBe(1);
    expect(flags("H2")[1]).toBe(1);
    expect(flags("fy24")[1]).toBe(1);
    expect(flags("fy2024")[1]).toBe(1);
    expect(flags("fy242")[1]).toBe(0);
    expect(flags("Q5")[1]).toBe(0);
    expect(flags("$5")[2]).toBe(1);
    expect(flags("12 %")[3]).toBe(1);
    expect(flags("Sub-total")[4]).toBe(1);
    expect(flags("(Total)")[4]).toBe(1);
    expect(flags("Date of birth")[5]).toBe(1);
    expect(flags("*Source: bank")[6]).toBe(1);
    expect(flags("Notes")[6]).toBe(1);
    expect(flags("Table 3")[7]).toBe(1);
    expect(flags("See table 3")[7]).toBe(0);
    for (const d of ["-", "—", "N/A", "n.a.", "None"]) expect(flags(d)[8]).toBe(1);
    expect(flags("a-b")[8]).toBe(0);
  });

  test("bracketed numbers", () => {
    for (const t of ["(1,234.5)", "$(12%)", "€ (3)", "(7%)"]) expect(flags(t)[9]).toBe(1);
    for (const t of ["()", "(a)", "(,)", "12", "(12", "(1) x"]) expect(flags(t)[9]).toBe(0);
  });

  test("capitalisation", () => {
    expect(flags("ABC")[10]).toBe(1);
    expect(flags("A")[10]).toBe(0);
    expect(flags("AbC")[10]).toBe(0);
    expect(flags("Revenue")[11]).toBe(1);
    expect(flags("REVENUE")[11]).toBe(0);
    expect(flags("revenue")[11]).toBe(0);
  });

  test("the char 3-gram hash is a unit vector matching an independent FNV-1a", () => {
    for (const t of ["Total revenue", "x", "Ünïcode ñ", "a".repeat(80)]) {
      const got = Array.from(feats(t).subarray(12));
      expect(got).toEqual(hashRef(t));
      expect(Math.hypot(...got)).toBeCloseTo(1, 5);
    }
  });
});

describe("unit_features_ex", () => {
  const unit = (text: string, x: number): FUnit => ({
    bx: [x, 10, x + 40, 20],
    pbox: [x, 10, x + 40, 20],
    text,
    h: 10,
    bold: null,
    proj: { feat_text: null, flow: 1, lc: 1, rc: 1, cc: 0, snap: "L", block: 3, leaf: 4 },
  });
  const units = [unit("Total", 10), unit("2024", 80)];

  test("without text columns it is unit_features", () => {
    const a = unitFeatures(units, [200, 100], null);
    expect(a.length).toBe(2 * FEAT_DIM);
    expect(unitFeaturesEx(units, [200, 100], null, false)).toEqual(a);
  });

  test("with text columns they sit before the two id columns", () => {
    const a = unitFeatures(units, [200, 100], null);
    const b = unitFeaturesEx(units, [200, 100], null, true);
    const stride = FEAT_DIM + N_TEXT_FEATS;
    expect(b.length).toBe(2 * stride);
    for (let r = 0; r < 2; r++) {
      const row = b.subarray(r * stride, (r + 1) * stride);
      expect(Array.from(row.subarray(0, FEAT_DIM - 2))).toEqual(
        Array.from(a.subarray(r * FEAT_DIM, (r + 1) * FEAT_DIM - 2))
      );
      expect(Array.from(row.subarray(FEAT_DIM - 2, FEAT_DIM - 2 + N_TEXT_FEATS))).toEqual(
        Array.from(feats(units[r].text))
      );
      expect(Array.from(row.subarray(stride - 2))).toEqual([3, 4]);
    }
  });
});

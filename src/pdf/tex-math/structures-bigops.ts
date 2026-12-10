// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/tex_math/structures.rs (crates-v2.23.3, Apache-2.0).

// Display-style limits of big operators (`\sum`, `\prod`, `\int`, ...): the glyphs stacked above
// and below the operator fold into it before line grouping.

import { f32, trim } from "../../ocria/rust.js";
import { foldMax, foldMin, median } from "./helpers.js";
import { replace, standIn, texOf, width } from "./structures-parts.js";
import { PRE } from "./tables.js";
import { gCx } from "./types.js";
import type { G } from "./types.js";

const BIG_OPS: readonly string[] = [
  "\\sum",
  "\\prod",
  "\\coprod",
  "\\bigcup",
  "\\bigcap",
  "\\bigsqcup",
  "\\bigoplus",
  "\\bigotimes",
  "\\bigvee",
  "\\bigwedge",
  "\\int",
  "\\oint",
  "∑",
  "∏",
  "∫",
  "∮",
];

const UNICODE_BIG_OPS: ReadonlyMap<string, string> = new Map([
  ["∑", "\\sum"],
  ["∏", "\\prod"],
  ["∫", "\\int"],
  ["∮", "\\oint"],
]);

/** The glyph's text without the LaTeX marker, trimmed. */
function opText(g: G): string {
  return trim(g.t.startsWith(PRE) ? g.t.slice(PRE.length) : g.t);
}

function isBigOpGlyph(g: G): boolean {
  return BIG_OPS.includes(opText(g));
}

/**
 * Of the script-size glyphs near `op`, the ones stacked on one side of it: those within the
 * operator's horizontal band that pass `inBand`, and then only the baseline row closest to the
 * operator (`nearest` picks the extreme baseline).
 */
function stacked(
  all: readonly G[],
  live: readonly number[],
  op: number,
  opSz: number,
  band: readonly [x0: number, x1: number],
  skip: readonly number[],
  inBand: (g: G) => boolean,
  nearest: (bases: number[]) => number
): number[] {
  const cand = live.filter(
    (g) =>
      g !== op &&
      !skip.includes(g) &&
      all[g].size < f32(f32(0.88) * opSz) &&
      band[0] <= gCx(all[g]) &&
      gCx(all[g]) <= band[1] &&
      inBand(all[g])
  );
  if (cand.length === 0) return cand;
  const ref = nearest(cand.map((g) => all[g].base));
  return cand.filter((g) => Math.abs(f32(ref - all[g].base)) <= f32(f32(0.45) * opSz));
}

/**
 * Fold display-style above/below limits onto big operators (`\sum`, `\prod`, `\int`, `\bigcup`,
 * etc.) before line grouping so limits aren't stranded on orphan lines above/below the equation.
 */
export function foldBigOps(all: G[], live: number[], h: number): number[] {
  if (live.length === 0) return live;
  const body = median(live.map((g) => all[g].size));
  // Candidate big-op indices (Role::Ex or oversized operator glyphs).
  const ops = live.filter(
    (g) => isBigOpGlyph(all[g]) && (all[g].role === "Ex" || all[g].size >= f32(f32(0.9) * body))
  );
  for (const op of ops) {
    if (!live.includes(op)) continue;
    const og = all[op];
    const opSz = Math.max(og.size, body);
    // Horizontal band centered on the operator (limits like `i=1` can be wider than `\sum`, so
    // allow generous overhang).
    const band: [number, number] = [
      f32(og.x0 - f32(f32(0.85) * opSz)),
      f32(og.x1 + f32(f32(0.85) * opSz)),
    ];
    // Operator ink in y-up page space.
    const opTopUp = f32(h - og.top);
    const opBotUp = f32(h - og.bottom);
    // Script-size glyphs stacked directly below the op: keep the baseline band closest to the
    // operator bottom.
    const subCand = stacked(
      all,
      live,
      op,
      opSz,
      band,
      [],
      (gg) => {
        const topUp = f32(h - gg.top);
        return (
          topUp <= f32(opBotUp + f32(f32(0.35) * opSz)) &&
          f32(opBotUp - topUp) < f32(f32(1.1) * opSz)
        );
      },
      foldMax
    );
    // Script-size glyphs stacked directly above the op.
    const supCand = stacked(
      all,
      live,
      op,
      opSz,
      band,
      subCand,
      (gg) => {
        const botUp = f32(h - gg.bottom);
        return (
          botUp >= f32(opTopUp - f32(f32(0.35) * opSz)) &&
          f32(botUp - opTopUp) < f32(f32(1.1) * opSz)
        );
      },
      foldMin
    );
    if (subCand.length === 0 && supCand.length === 0) continue;
    const opTex = opText(og);
    let tex = UNICODE_BIG_OPS.get(opTex) ?? opTex;
    if (subCand.length > 0) {
      const subTex = texOf(all, subCand);
      if (subTex !== "") tex += `_{${subTex}}`;
    }
    if (supCand.length > 0) {
      const supTex = texOf(all, supCand);
      if (supTex !== "") tex += `^{${supTex}}`;
    }
    const parts = [op, ...subCand, ...supCand];
    const [px0, px1] = width(all, parts);
    const sy = standIn(all, tex, parts, px0, px1, og.base, og.size);
    // Preserve Role::Ex if the original op was cmex so lines() snaps its hanging origin onto the
    // equation's baseline.
    sy.role = og.role;
    live = replace(all, live, parts, sy);
  }
  return live;
}

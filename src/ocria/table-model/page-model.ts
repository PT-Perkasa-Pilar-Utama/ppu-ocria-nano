// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/mod.rs `run_page_framed` (crates-v2.23.3, Apache-2.0): logits to a page model.

import { f32, charCount } from "../rust.js";
import { blockGroups, maxByLast, splitAtGaps, splitParagraphs } from "./blocks.js";
import type { DecodeOptions } from "./decode.js";
import { readingOrder } from "./decode-link.js";
import { maskMinor } from "./page-input.js";
import type { Logits } from "./net.js";
import { logitOrder } from "./net.js";
import type { TableContext } from "./page-tables.js";
import { decodedTables, unionRect } from "./page-tables.js";
import type { ModelBlock, PageModel, UnitClass } from "./types.js";
import type { Unit } from "./units.js";

/** Every non-minor unit's block class probabilities: softmax over the class logits. */
function unitClasses(units: readonly Unit[], cl: Logits): UnitClass[] {
  const classes: UnitClass[] = [];
  if (cl.n_cls === 0) return classes;
  const c = cl.n_cls;
  units.forEach((u, i) => {
    if (u.minor) return;
    const z = cl.cls.subarray(i * c, (i + 1) * c);
    const m = z.reduce((a, b) => Math.max(a, b), -Infinity);
    const e = Array.from(z, (v) => f32(Math.exp(f32(v - m))));
    let sum = 0;
    for (const x of e) sum = f32(sum + x);
    const p = u.pbox;
    classes.push({
      bbox: { x: f32(p[0]), y: f32(p[1]), width: f32(p[2] - p[0]), height: f32(p[3] - p[1]) },
      chars: charCount(u.text),
      probs: e.map((v) => f32(v / sum)),
    });
  });
  return classes;
}

/** The summed class logits of a group of units, as the index of the largest. */
function groupClass(cl: Logits, g: readonly number[], fallback: number): number {
  const c = cl.n_cls;
  const sum: number[] = Array.from({ length: c }, () => 0);
  for (const i of g) {
    for (let k = 0; k < c; k++) sum[k] = f32(sum[k] + cl.cls[i * c + k]);
  }
  return maxByLast(sum) ?? fallback;
}

/** The layout blocks of a joint model: units grouped by the same_block head, labelled by their summed class probabilities. */
function layoutBlocks(units: readonly Unit[], cl: Logits): ModelBlock[] {
  const blocks: ModelBlock[] = [];
  const blockUnits: number[][] = [];
  const keep: number[] = [];
  units.forEach((u, i) => {
    if (!u.minor) keep.push(i);
  });
  const c = cl.n_cls;
  for (const g of blockGroups(cl, keep)) {
    const class0 = groupClass(cl, g, 0);
    // Groups split at wide horizontal gaps: running headers and footers are rows of
    // separate items (page number, title, section tabs) that the same_block head joins
    // into one page-wide block, and side-by-side text blocks get joined the same way;
    // also at paragraph breaks and heading / body changes.
    const parts = splitAtGaps(g, units).flatMap((part) => splitParagraphs(part, units, cl.cls, c));
    for (const part of parts) {
      // each part takes its own class
      const cls = groupClass(cl, part, class0);
      const text = readingOrder(part.map((i) => units[i].bx))
        .map((k) => units[part[k]].text)
        .join(" ");
      blocks.push({ bbox: unionRect(units, part), class: cls, text, prec: [] });
      blockUnits.push(part);
    }
  }
  setPrecedence(blocks, blockUnits, cl);
  return blocks;
}

/**
 * Pairwise reading-order preference between blocks (mean antisymmetric order logit over their
 * unit pairs: > 0 means block `a` precedes block `b`).
 */
function setPrecedence(blocks: ModelBlock[], blockUnits: readonly number[][], cl: Logits): void {
  if (cl.order.length === 0 || blocks.length <= 1) return;
  const nb = blocks.length;
  const prec = Array.from({ length: nb }, () => Array.from({ length: nb }, () => 0));
  for (let a = 0; a < nb; a++) {
    for (let b = a + 1; b < nb; b++) {
      let s = 0;
      let k = 0;
      for (const i of blockUnits[a]) {
        for (const j of blockUnits[b]) {
          s = f32(s + f32(f32(logitOrder(cl, i, j) - logitOrder(cl, j, i)) * 0.5));
          k += 1;
        }
      }
      if (k > 0) {
        const m = f32(s / k);
        prec[a][b] = m;
        prec[b][a] = -m;
      }
    }
  }
  prec.forEach((p, a) => {
    blocks[a].prec = p;
  });
}

/**
 * The page model from the logits: tables, block classes and layout blocks. `logits` are the
 * table model's own (masked here for minor units); `layoutLogits` are a separate layout model's,
 * when one ran. `hasLayoutNet` is whether a layout net was given at all. `ctx` is what the tables
 * are read against besides the logits (ruling lines, the axial head, the OCR signals).
 */
export function pageModelFromLogits(
  units: readonly Unit[],
  logits: Logits,
  layoutLogits: Logits | null,
  hasLayoutNet: boolean,
  opt: DecodeOptions,
  ctx: TableContext
): PageModel {
  maskMinor(
    logits,
    units.map((u) => u.minor)
  );
  const tables = decodedTables(units, logits, opt, ctx);
  // block classes: from the layout model when one is given (same units and features), else
  // from the table model's own class head (a joint model)
  const cl = layoutLogits ?? logits;
  const classes = unitClasses(units, cl);
  const blocks = cl.n_pair === 5 && cl.n_cls > 0 && !hasLayoutNet ? layoutBlocks(units, cl) : [];
  return { tables, classes, blocks };
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/resegment.rs (crates-v2.23.3, Apache-2.0): reorder_by_model_order.

import { NUMERIC_FOOTER_PATH } from "../projection/xy-cut.js";
import { f32, totalCmp } from "../rust.js";
import { samePath } from "../table-model/signals.js";
import { BLOCK_CLASSES } from "../table-model/types.js";
import type { ModelBlock } from "../table-model/types.js";
import type { ParsedPage, ProjectedLine } from "../types/page.js";

/**
 * Minimum absolute mean antisymmetric order logit required for the model's reading-order head
 * to override XY-cut order between a pair of layout blocks.
 */
const ORDER_CONFIDENCE_TAU = f32(2);

/** `usize::MAX` for a block no line falls in; only compared, never printed. */
const NO_LINE = Number.MAX_SAFE_INTEGER;

/** `u16::MAX - 1` and `u16::MAX`: no XY-cut path starts with the first. */
const BLOCK_PATH_PREFIX = 65534;
const NUMERIC_FOOTER_MARK = 65535;

/** The smallest block (`min_by` keeps the first of equal areas) holding the line's centre. */
function blockOf(
  blocks: readonly ModelBlock[],
  l: ProjectedLine,
  needsOrder: boolean
): number | null {
  const cx = f32(l.bbox.x + f32(l.bbox.width / 2));
  const cy = f32(l.bbox.y + f32(l.bbox.height / 2));
  let best: number | null = null;
  let bestArea = 0;
  blocks.forEach((b, i) => {
    const r = b.bbox;
    if (needsOrder && b.prec.length === 0) return;
    if (!(r.x <= cx && cx <= f32(r.x + r.width) && r.y <= cy && cy <= f32(r.y + r.height))) return;
    const area = f32(r.width * r.height);
    if (best === null || totalCmp(area, bestArea) < 0) {
      best = i;
      bestArea = area;
    }
  });
  return best;
}

/**
 * Reorder projected lines by the layout model's reading-order head when the loaded model carries
 * one (`ModelBlock.prec` populated).
 *
 * For each pair of blocks `(a, b)`, the model's order decision is accepted only when
 * `|prec[a][b]| > ORDER_CONFIDENCE_TAU`; otherwise XY-cut order (each block's first projected
 * line) is kept. Blocks are ranked by Copeland wins over those pairwise decisions (ties broken
 * by XY-cut order), and lines follow their block's rank while preserving XY-cut order inside
 * each block. Numeric page footers remain at the end of the page, and non-table region paths
 * are rebuilt from block indices so downstream markdown grouping follows the new order.
 *
 * Returns the number of lines whose index changed. Models without a reading-order head leave
 * `page.projected_lines` untouched and return `0`.
 */
export function reorderByModelOrder(page: ParsedPage): number {
  const blocks = page.model_blocks;
  const nl = page.projected_lines.length;
  if (blocks.length < 2 || nl < 2 || blocks.every((b) => b.prec.length === 0)) return 0;
  const nbk = blocks.length;
  const first: number[] = blocks.map(() => NO_LINE);
  page.projected_lines.forEach((l, k) => {
    const b = blockOf(blocks, l, true);
    if (b !== null) first[b] = Math.min(first[b], k);
  });
  const wins: number[] = blocks.map(() => 0);
  for (let a = 0; a < nbk; a++) {
    for (let b = a + 1; b < nbk; b++) {
      if (first[a] === NO_LINE || first[b] === NO_LINE) continue;
      const p = blocks[a].prec[b] ?? 0;
      const aFirst = Math.abs(p) > ORDER_CONFIDENCE_TAU ? p > 0 : first[a] < first[b];
      if (aFirst) wins[a] += 1;
      else wins[b] += 1;
    }
  }
  const bidx = blocks.map((_, i) => i);
  bidx.sort((a, b) => wins[b] - wins[a] || first[a] - first[b]);
  const grank: number[] = blocks.map(() => 4294967295);
  bidx.forEach((b, r) => {
    grank[b] = r;
  });
  let carry = -1;
  const bk = page.projected_lines.map((l) => {
    const b = blockOf(blocks, l, true);
    const r = b !== null ? f32(grank[b]) : f32(carry + f32(0.5));
    carry = r;
    return r;
  });
  const order = page.projected_lines.map((_, k) => k);
  order.sort((a, b) => totalCmp(bk[a], bk[b]) || a - b);
  const moved = order.filter((k, r) => r !== k).length;
  if (moved === 0) return 0;
  const old = page.projected_lines;
  const out: ProjectedLine[] = [];
  // never NUMERIC_FOOTER_PATH ([u16::MAX]): markdown splits the page at the first line carrying it
  let prevPath: number[] = [BLOCK_PATH_PREFIX, NUMERIC_FOOTER_MARK];
  const isFooter = (l: ProjectedLine): boolean => samePath(l.region_path, NUMERIC_FOOTER_PATH);
  const body = order.filter((k) => !isFooter(old[k]));
  const foot = order.filter((k) => isFooter(old[k])).sort((a, b) => a - b);
  for (const k of body) {
    const l = old[k];
    // Table and figure-text lines keep the projection's region path (table extraction groups
    // by it); other lines take their block's path under a prefix no XY-cut path uses.
    const b = blockOf(blocks, l, false);
    if (b === null) l.region_path = [...prevPath];
    else if (!["Table", "FigureText"].includes(BLOCK_CLASSES[blocks[b].class])) {
      l.region_path = [BLOCK_PATH_PREFIX, b];
    }
    prevPath = [...l.region_path];
    out.push(l);
  }
  for (const k of foot) out.push(old[k]);
  page.projected_lines = out;
  return moved;
}

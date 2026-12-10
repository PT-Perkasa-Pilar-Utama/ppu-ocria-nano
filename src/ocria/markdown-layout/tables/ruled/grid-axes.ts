// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/markdown_layout/tables.rs (crates-v2.23.3, Apache-2.0): build_ruled_table_from, column and row boundaries.

import { f32, totalCmp, trim } from "../../../rust.js";
import type { ProjectedLine } from "../../../types/page.js";
import { TABLE_GRID_CLUSTER_PT } from "../grid-segments.js";
import type { HSeg, VSeg } from "../grid-segments.js";
import { clusterBoundaries, dedupClose } from "./boundaries.js";
import { RULED_HLINE_MIN_COVERAGE, TABLE_COL_BOUNDARY_CLUSTER_PT } from "./constants.js";
import type { RuledPass } from "./constants.js";
import { collapseGutterColumns, extendToPerpendicularExtent } from "./grid-filters.js";

const F32_MAX = 3.4028234663852886e38;

function textSpans(lines: readonly ProjectedLine[]): ProjectedLine["spans"] {
  return lines.flatMap((l) => l.spans).filter((s) => trim(s.text) !== "");
}

/** The sorted, widened, clustered and gutter-collapsed column boundaries of one component. */
export function columnBoundaries(
  hs: readonly HSeg[],
  vs: readonly VSeg[],
  hIndices: readonly number[],
  vKept: readonly number[],
  lines: readonly ProjectedLine[]
): number[] {
  const xs = vKept.map((i) => vs[i].x).sort(totalCmp);
  const spans = textSpans(lines);
  extendToPerpendicularExtent(
    xs,
    hIndices.map((i) => hs[i].x_min),
    hIndices.map((i) => hs[i].x_max),
    0,
    (lo, hi) =>
      spans.some((s) => {
        const c = f32(s.x + f32(s.width * 0.5));
        return c >= lo && c < hi;
      })
  );
  // Coarser, mean-centered clustering for column boundaries: cell-border rects
  // contribute paired edges 4-6pt apart that would otherwise become phantom 5pt
  // "columns" the span splitter then shreds text into.
  clusterBoundaries(xs, TABLE_COL_BOUNDARY_CLUSTER_PT);
  collapseGutterColumns(xs, lines);
  return xs;
}

/** Distinct sorted row y-coordinates of the horizontals `idxs`, near-duplicates collapsed. */
function rawYs(hs: readonly HSeg[], idxs: readonly number[]): number[] {
  const v = idxs.map((i) => hs[i].y).sort(totalCmp);
  dedupClose(v, TABLE_GRID_CLUSTER_PT);
  return v;
}

/**
 * Outside the band of full-width rules, a short rule that covers no column
 * still bounds a row when it continues the table's row rhythm: title or header
 * rows stacked right on the grid. Walk outward from each edge of the band and
 * keep such rules while each is at most one typical row height from the last
 * kept boundary; a stray box set apart from the table by prose breaks the chain.
 */
function outsideRowRules(
  hs: readonly HSeg[],
  hIndices: readonly number[],
  fullYs: readonly number[],
  fullLo: number,
  fullHi: number,
  coversAColumn: (i: number) => boolean
): Set<number> {
  const kept = new Set<number>();
  const band = [...fullYs].sort(totalCmp);
  dedupClose(band, TABLE_GRID_CLUSTER_PT);
  const gaps: number[] = [];
  for (let k = 0; k + 1 < band.length; k++) gaps.push(f32(band[k + 1] - band[k]));
  gaps.sort(totalCmp);
  const rowH = gaps[Math.floor(gaps.length / 2)];
  if (rowH === undefined) return kept;
  const reach = f32(rowH + TABLE_GRID_CLUSTER_PT);
  const above = hIndices.filter((i) => hs[i].y < fullLo && !coversAColumn(i));
  above.sort((a, b) => totalCmp(hs[b].y, hs[a].y));
  let edge = band[0];
  for (const i of above) {
    if (f32(edge - hs[i].y) > reach) break;
    edge = hs[i].y;
    kept.add(i);
  }
  const below = hIndices.filter((i) => hs[i].y > fullHi && !coversAColumn(i));
  below.sort((a, b) => totalCmp(hs[a].y, hs[b].y));
  edge = band[band.length - 1];
  for (const i of below) {
    if (f32(hs[i].y - edge) > reach) break;
    edge = hs[i].y;
    kept.add(i);
  }
  return kept;
}

/**
 * The row boundaries of one component. First drop horizontal rules that span
 * only a small fraction of the column extent (see `RULED_HLINE_MIN_COVERAGE`).
 * The global pass drops every such rule; the per-region pass only those above
 * or below the rules that do span the table, so a partial rule inside the grid
 * (a column-group underline) still splits rows there. Outside the grid it also
 * keeps a partial border over whole columns and stubs that stack rows right on
 * the grid.
 */
export function rowBoundaries(
  hs: readonly HSeg[],
  vs: readonly VSeg[],
  hIndices: readonly number[],
  vKept: readonly number[],
  lines: readonly ProjectedLine[],
  xs: readonly number[],
  pass: RuledPass
): number[] {
  let ys: number[];
  if (xs.length >= 2) {
    const colLo = xs[0];
    const colHi = xs[xs.length - 1];
    const extent = Math.max(f32(colHi - colLo), 1);
    const spansTable = (i: number): boolean => {
      const h = hs[i];
      const ov = Math.max(f32(Math.min(h.x_max, colHi) - Math.max(h.x_min, colLo)), 0);
      return f32(ov / extent) >= RULED_HLINE_MIN_COVERAGE;
    };
    const fullYs = hIndices.filter(spansTable).map((i) => hs[i].y);
    const fullLo = f32(fullYs.reduce((a, b) => Math.min(a, b), Infinity) - TABLE_GRID_CLUSTER_PT);
    const fullHi = f32(fullYs.reduce((a, b) => Math.max(a, b), -Infinity) + TABLE_GRID_CLUSTER_PT);
    // A partial outer border still runs from one column boundary to the
    // next; a stray box edge (a heading accent) covers no whole column.
    const coversAColumn = (i: number): boolean => {
      const h = hs[i];
      return xs.some(
        (x, k) =>
          k + 1 < xs.length &&
          h.x_min <= f32(x + TABLE_GRID_CLUSTER_PT) &&
          h.x_max >= f32(xs[k + 1] - TABLE_GRID_CLUSTER_PT)
      );
    };
    const outsideKept =
      pass === "PerRegion" && Number.isFinite(fullLo) && Number.isFinite(fullHi)
        ? outsideRowRules(hs, hIndices, fullYs, fullLo, fullHi, coversAColumn)
        : new Set<number>();
    const kept = hIndices.filter(
      (i) =>
        spansTable(i) ||
        (pass === "PerRegion" &&
          ((hs[i].y >= fullLo && hs[i].y <= fullHi) || coversAColumn(i) || outsideKept.has(i)))
    );
    const filtered = rawYs(hs, kept);
    ys = filtered.length >= 3 ? filtered : rawYs(hs, hIndices);
  } else {
    ys = rawYs(hs, hIndices);
  }
  let minRowBand = F32_MAX;
  for (let i = 0; i + 1 < ys.length; i++) minRowBand = Math.min(minRowBand, f32(ys[i + 1] - ys[i]));
  const spans = textSpans(lines);
  extendToPerpendicularExtent(
    ys,
    vKept.map((i) => vs[i].y_min),
    vKept.map((i) => vs[i].y_max),
    minRowBand,
    (lo, hi) =>
      spans.some((s) => {
        const c = f32(s.y + f32(s.height * 0.5));
        return c >= lo && c < hi;
      })
  );
  dedupClose(ys, TABLE_GRID_CLUSTER_PT);
  return ys;
}

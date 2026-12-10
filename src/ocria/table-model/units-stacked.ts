// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/table_model/units.rs (crates-v2.23.3, Apache-2.0): split_stacked_gutters.

import { asInt, roundTiesEven } from "../rust.js";
import type { Unit } from "./units.js";
import { TIGHT_GUTTER } from "./units.js";

/** A row of nearby units: its key (centre over the unit's height, rounded), the left and right bounds around a probe. */
type RowBounds = { key: number; left: number; right: number };

const cy = (v: Unit): number => (v.bx[1] + v.bx[3]) / 2;

/**
 * Whether nearby rows confirm the gutter `l_edge..r_edge` of unit `i` at `probe`: another row
 * has a tight gap across the probe with an aligned edge (case A), or already-separate units on
 * both sides of it (case B). A unit crossing the probe disproves it.
 */
function probeConfirmed(
  i: number,
  units: readonly Unit[],
  hasRowMate: readonly boolean[],
  edges: { lEdge: number; rEdge: number; probe: number; alignRight: boolean; tol: number }
): boolean {
  const u = units[i];
  const h = Math.max(u.h, 1);
  const { lEdge, rEdge, probe, alignRight, tol } = edges;
  const cu = cy(u);
  const confirmedRows: number[] = [];
  const rowBounds: RowBounds[] = [];
  for (let j = 0; j < units.length; j++) {
    const v = units[j];
    if (j === i || v.minor || v.q !== u.q || !hasRowMate[j]) continue;
    const dy = Math.abs(cy(v) - cu);
    if (dy <= 0.5 * h || dy > 6 * h) continue;
    if (v.bx[2] < u.bx[0] - 2 * h || v.bx[0] > u.bx[2] + 2 * h) continue;
    const key = asInt(roundTiesEven(cy(v) / h));
    const vwCross =
      v.words.length === 0
        ? v.bx[0] < probe && probe < v.bx[2]
        : v.words.some((w) => w[0] < probe && probe < w[1]);
    if (vwCross) return false;
    // Case A: v itself has a matching tight gap spanning `probe` with an aligned edge.
    const vh = Math.max(v.h, 1);
    const internalMatch = v.words.some((w, k) => {
      const nx = v.words[k + 1];
      return (
        nx !== undefined &&
        w[1] < probe &&
        probe < nx[0] &&
        nx[0] - w[1] >= TIGHT_GUTTER * vh &&
        (alignRight ? Math.abs(nx[0] - rEdge) <= tol : Math.abs(w[1] - lEdge) <= tol)
      );
    });
    if (internalMatch && !confirmedRows.includes(key)) confirmedRows.push(key);
    // Track separate-unit left/right bounds around `probe` on row `key`.
    let entry = rowBounds.find((e) => e.key === key);
    if (entry === undefined) {
      entry = { key, left: -Infinity, right: Infinity };
      rowBounds.push(entry);
    }
    if (v.bx[2] <= probe) entry.left = Math.max(entry.left, v.bx[2]);
    if (v.bx[0] >= probe) entry.right = Math.min(entry.right, v.bx[0]);
  }
  for (const { key, left, right } of rowBounds) {
    const edgeOk = alignRight ? Math.abs(right - rEdge) <= tol : Math.abs(left - lEdge) <= tol;
    if (
      Number.isFinite(left) &&
      Number.isFinite(right) &&
      right - left >= TIGHT_GUTTER * h &&
      edgeOk &&
      !confirmedRows.includes(key)
    ) {
      confirmedRows.push(key);
    }
  }
  return confirmedRows.length > 0;
}

/**
 * Split fused multi-column runs whose tight (`>= TIGHT_GUTTER * h`, `< CELL_GAP * h`) internal
 * word gap aligns vertically with at least one nearby tabular row. Requiring a row-mate and
 * vertical edge alignment keeps isolated form/section labels ("1.1  Full name", "7.7  Hybrid
 * Securities"), chart labels, and spaced headings intact.
 */
export function splitStackedGutters(units: readonly Unit[]): Unit[] {
  const hasRowMate = units.map((u, i) => {
    if (u.minor) return false;
    const h = Math.max(u.h, 1);
    const c = cy(u);
    return units.some(
      (v, j) => j !== i && !v.minor && v.q === u.q && Math.abs(cy(v) - c) <= 0.5 * h
    );
  });
  const out: Unit[] = [];
  units.forEach((u, i) => {
    const nWords = u.words.length;
    if (u.minor || !hasRowMate[i] || nWords < 2 || nWords > 12) {
      out.push(u);
      return;
    }
    const h = Math.max(u.h, 1);
    const tol = Math.max(0.25 * h, 1.5);
    const cuts = [0];
    for (let k = 1; k < nWords; k++) {
      const lEdge = u.words[k - 1][1];
      const rEdge = u.words[k][0];
      if (rEdge - lEdge < TIGHT_GUTTER * h) continue;
      // Probe near the right column's left edge (for left-aligned right columns with
      // variable-width left text) and near the left column's right edge (for right-aligned
      // left columns). Either probe confirms a clean vertical gutter.
      const probes: Array<[number, boolean]> = [
        [rEdge - 0.5 * TIGHT_GUTTER * h, true],
        [lEdge + 0.5 * TIGHT_GUTTER * h, false],
      ];
      const confirmed = probes.some(([probe, alignRight]) =>
        probeConfirmed(i, units, hasRowMate, { lEdge, rEdge, probe, alignRight, tol })
      );
      if (confirmed) cuts.push(k);
    }
    if (cuts.length === 1) {
      out.push(u);
      return;
    }
    cuts.push(nWords);
    const [, y0, , y1] = u.bx;
    for (let p = 0; p + 1 < cuts.length; p++) {
      const ws = u.words.slice(cuts[p], cuts[p + 1]);
      const bx: Unit["bx"] = [ws[0][0], y0, ws[ws.length - 1][1], y1];
      out.push({
        bx,
        pbox: [...bx],
        text: ws.map((x) => x[2]).join(" "),
        h: u.h,
        size: u.size,
        bold: u.bold,
        q: u.q,
        minor: u.minor,
        words: ws,
      });
    }
  });
  return out;
}

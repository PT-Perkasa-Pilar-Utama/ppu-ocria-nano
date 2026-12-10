// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/markdown_layout/classify.rs (crates-v2.23.3, Apache-2.0): `vetoed_columns_reordered`.

import { chars, f32, isWhitespace, totalCmp, trim } from "../../rust.js";
import type { ProjectedLine } from "../../types/page.js";
import type { TextItem } from "../../types/text-item.js";
import type { TableRun } from "../tables/types.js";
import { residualLine } from "./model-page.js";

/** Minimum gap (points) in the union of a run's spans that separates two text columns. */
const GUTTER_MIN_GAP_PT = 8.0;

const NUMERIC_CHARS = new Set([".", ",", "%", "$", "-", "€"]);

/** Whether at least half of the non-blank characters of `text` are digits or number punctuation. */
function isNumeric(text: string): boolean {
  const cs = chars(text);
  const n = Math.max(cs.filter((c) => !isWhitespace(c)).length, 1);
  const numeric = cs.filter((c) => (c >= "0" && c <= "9") || NUMERIC_CHARS.has(c)).length;
  return numeric * 2 >= n;
}

/**
 * A heuristic table the layout model vetoed that is side-by-side text lists ("Common conditions
 * treated" | "Treatment techniques"): each of its lines spans both lists, so the vetoed lines read
 * across the gutter ("Arthritis & Joint Pain Bracing & Custom Splinting ..."). Split the lines at
 * the gutters (gaps of 8pt or more in the union of the run's spans) and return the region's lines
 * with the run's text column by column. Null when a column is mostly numbers (label / value
 * panels read row by row) or holds a single line.
 */
export function vetoedColumnsReordered(
  lines: readonly ProjectedLine[],
  run: TableRun
): ProjectedLine[] | null {
  if (run.end > lines.length || run.start > run.end) return null;
  const rl = lines.slice(run.start, run.end);
  if (rl.length < 2) return null;
  const iv: Array<[number, number]> = rl
    .flatMap((l) => l.spans)
    .filter((sp) => trim(sp.text) !== "")
    .map((sp): [number, number] => [sp.x, f32(sp.x + sp.width)]);
  iv.sort((a, b) => totalCmp(a[0], b[0]));
  const cuts: number[] = [];
  let reach = -Infinity;
  for (const [a, b] of iv) {
    if (Number.isFinite(reach) && f32(a - reach) >= GUTTER_MIN_GAP_PT) {
      cuts.push(f32(f32(a + reach) / 2));
    }
    reach = Math.max(reach, b);
  }
  if (cuts.length === 0) return null;
  const cols: ProjectedLine[][] = cuts.map(() => []).concat([[]]);
  for (const line of rl) {
    const parts: TextItem[][] = cols.map(() => []);
    for (const sp of line.spans) {
      const cx = f32(sp.x + f32(sp.width / 2));
      // `partition_point(|c| c < cx)`: the cuts are ascending
      parts[cuts.filter((c) => c < cx).length].push(structuredClone(sp));
    }
    parts.forEach((part, c) => {
      const l = residualLine(line, part);
      if (l !== null) cols[c].push(l);
    });
  }
  if (cols.some((c) => c.length < 2 || c.filter((l) => isNumeric(l.text)).length * 2 >= c.length)) {
    return null;
  }
  return [...lines.slice(0, run.start), ...cols.flat(), ...lines.slice(run.end)];
}

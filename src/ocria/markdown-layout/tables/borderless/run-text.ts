// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/markdown_layout/tables.rs (crates-v2.23.3, Apache-2.0): what a table run keeps of its lines.

import { isAsciiDigit, splitWhitespace } from "../../../rust-extra.js";
import { chars, f32, isWhitespace, trim } from "../../../rust.js";
import type { ProjectedLine } from "../../../types/page.js";
import type { Cell } from "../../block-types.js";
import type { TableRun } from "../types.js";

function nonSpaceChars(t: string): number {
  return chars(t).filter((c) => !isWhitespace(c)).length;
}

/** The cells of a `Table` block run (header, then rows), then its interstitials. */
function runCells(run: TableRun): Cell[] | null {
  const b = run.block;
  if (typeof b === "string" || !("Table" in b)) return null;
  return [...(b.Table.header ?? []), ...b.Table.rows.flat(), ...run.interstitials];
}

/**
 * Share of the non-space characters of the lines a run spans that its cells
 * and interstitials carry, or null for a run that is not a pipe table. The
 * classifier skips the whole span, so whatever the table leaves out is dropped
 * from the markdown. Header replication can push it above 1.
 */
export function runTextKept(run: TableRun, lines: ProjectedLine[]): number | null {
  const cells = runCells(run);
  if (cells === null) return null;
  if (run.start > run.end || run.end > lines.length) return null;
  let span = 0;
  for (const l of lines.slice(run.start, run.end)) span += nonSpaceChars(l.text);
  if (span === 0) return null;
  let kept = 0;
  for (const c of cells) kept += nonSpaceChars(c.text);
  return f32(kept / span);
}

/**
 * Lines inside a run's span that none of its cells or interstitials took
 * from. The classifier skips the span, so these would be dropped.
 *
 * A line that knows its source items is judged by them: it is left out when
 * no cell holds one of its items. Otherwise it falls back to words, where a
 * line that shares even one word with the table stays with it, so nothing
 * the table already shows is repeated. Words alone cannot tell a skipped row
 * from its neighbours when every row repeats the same values ("Active",
 * "Yes", "-40 to 125").
 */
export function linesLeftOut(run: TableRun, lines: ProjectedLine[]): number[] {
  const cells = runCells(run);
  if (cells === null) return [];
  const words = new Map<string, number>();
  const items = new Set<number>();
  for (const cell of cells) {
    for (const w of splitWhitespace(cell.text)) words.set(w, (words.get(w) ?? 0) + 1);
    for (const it of cell.text_item_indices) items.add(it);
  }
  const out: number[] = [];
  for (let i = run.start; i < Math.min(run.end, lines.length); i++) {
    const line = lines[i];
    if (trim(line.text) === "") continue;
    if (items.size > 0 && line.span_item_indices.length > 0) {
      if (!line.span_item_indices.some((it) => items.has(it))) {
        out.push(i);
        continue;
      }
    }
    let taken = false;
    for (const w of splitWhitespace(line.text)) {
      const n = words.get(w);
      if (n !== undefined && n > 0) {
        words.set(w, n - 1);
        taken = true;
      }
    }
    if (!taken) out.push(i);
  }
  return out;
}

/**
 * Measurement-value shape: a decimal number ("2.28"), currency/percent,
 * comma-grouped number ("1,240"), or a dash placeholder ("--" / em dash).
 * Bare integers (years, codes) deliberately do NOT match - they appear in
 * legitimate header layers.
 */
export function isValueLike(text: string): boolean {
  const t = trim(text);
  if (t === "") return false;
  const cs = chars(t);
  if (cs.every((c) => c === "-" || c === "—" || c === "–")) return true;
  if (t.includes("$") || t.includes("%") || t.includes("±")) return true;
  for (let i = 0; i + 2 < cs.length; i++) {
    if (
      isAsciiDigit(cs[i]) &&
      (cs[i + 1] === "." || cs[i + 1] === ",") &&
      isAsciiDigit(cs[i + 2])
    ) {
      return true;
    }
  }
  return false;
}

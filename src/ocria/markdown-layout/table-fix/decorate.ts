// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/markdown_layout/table_fix.rs (crates-v2.23.3, Apache-2.0): `decorate_table_cells`.

import { utf8Len } from "../../rust-extra.js";
import { f32, trim } from "../../rust.js";
import type { Rect } from "../../types/geometry.js";
import type { TextItem } from "../../types/text-item.js";
import type { Block } from "../block-types.js";

function wrap(s: string, underline: boolean, strike: boolean): string {
  const out = underline ? `<u>${s}</u>` : s;
  return strike ? `~~${out}~~` : out;
}

/** Wrap the decorated text of one cell, given the item pieces whose centres fall inside it. */
function decorateCell(text: string, bbox: Rect | null, pieces: readonly TextItem[]): string {
  const trimmed = trim(text);
  if (bbox === null || trimmed === "") return text;
  const x0 = f32(bbox.x - 2);
  const x1 = f32(f32(bbox.x + bbox.width) + 2);
  const y0 = f32(bbox.y - 2);
  const y1 = f32(f32(bbox.y + bbox.height) + 2);
  const inside = pieces.filter((p) => {
    const cx = f32(p.x + f32(p.width * 0.5));
    const cy = f32(p.y + f32(p.height * 0.5));
    return cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1;
  });
  if (!inside.some((p) => p.underline || p.strike)) return text;
  const first = inside[0];
  if (inside.every((p) => p.underline === first.underline && p.strike === first.strike)) {
    return wrap(trimmed, first.underline, first.strike);
  }
  // Mixed cell: wrap each decorated piece's trimmed text in place (longest first so shorter
  // substrings don't match inside already-wrapped pieces).
  const byLength = [...inside].sort((a, b) => utf8Len(trim(b.text)) - utf8Len(trim(a.text)));
  let cur = trimmed;
  for (const p of byLength) {
    if (!p.underline && !p.strike) continue;
    const pt = trim(p.text);
    if (pt === "") continue;
    const wrapped = wrap(pt, p.underline, p.strike);
    const pos = cur.indexOf(pt);
    if (!cur.includes(wrapped) && pos >= 0) {
      cur = cur.slice(0, pos) + wrapped + cur.slice(pos + pt.length);
    }
  }
  return cur.replaceAll("</u> <u>", " ").replaceAll("~~ ~~", " ");
}

/**
 * Apply underline (`<u>…</u>`) and strikethrough (`~~…~~`) decorations from the page's text items
 * onto cells of a `Table` or `MergedTable` block. Runs after `fixBlock` so table-structure rules
 * see plain cell text; zero work on pages without underlined or struck-through items.
 */
export function decorateTableCells(block: Block, items: readonly TextItem[]): void {
  if (typeof block === "string" || !("Table" in block || "MergedTable" in block)) return;
  const pieces = items
    .flatMap((it) => (it.style_pieces.length === 0 ? [it] : it.style_pieces))
    .filter((it) => trim(it.text) !== "");
  if (!pieces.some((p) => p.underline || p.strike)) return;
  const apply = (c: { text: string; bbox: Rect | null }): void => {
    c.text = decorateCell(c.text, c.bbox, pieces);
  };
  if ("Table" in block) {
    block.Table.header?.forEach(apply);
    for (const r of block.Table.rows) r.forEach(apply);
  } else {
    for (const r of block.MergedTable.rows) r.forEach(apply);
  }
}

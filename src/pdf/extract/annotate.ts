// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): assign_links.

import { f32, totalCmp } from "../../ocria/rust.js";
import type { TextItem } from "../../ocria/types/text-item.js";
import type { PdfLink } from "../pdfium/page-links.js";

/** A link rect taller than this many times the height of the text it covers is a multi-line union box with no per-line quad points. */
const MULTILINE_DROP_FACTOR = f32(1.8);

/**
 * Assign hyperlink URIs to text items whose bbox center falls inside a link annotation's
 * rectangle (both in viewport space); the first matching link wins. A multi-line annotation given
 * as a single union box has no recoverable anchor, so it is dropped rather than wrap a whole
 * sentence in a misleading link.
 */
export function assignLinks(items: TextItem[], links: readonly PdfLink[]): void {
  if (links.length === 0) return;
  for (const link of links) {
    const r = link.rect;
    const covered: number[] = [];
    items.forEach((it, i) => {
      const cx = f32(it.x + f32(it.width / 2));
      const cy = f32(it.y + f32(it.height / 2));
      if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) covered.push(i);
    });
    if (covered.length === 0) continue;
    const heights = covered.map((i) => items[i].height).sort(totalCmp);
    const medianH = heights[Math.floor(heights.length / 2)];
    if (medianH > 0 && f32(r.bottom - r.top) > f32(MULTILINE_DROP_FACTOR * medianH)) continue;
    for (const i of covered) {
      if (items[i].link == null) items[i].link = link.uri;
    }
  }
}

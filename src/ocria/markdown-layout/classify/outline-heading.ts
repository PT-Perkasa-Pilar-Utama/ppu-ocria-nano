// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/markdown_layout/classify.rs (crates-v2.23.3, Apache-2.0): `complete_outline_heading`.

import { charCount, trim } from "../../rust.js";
import type { OutlineTarget } from "../../types/document.js";
import type { ParsedPage, ProjectedLine } from "../../types/page.js";
import {
  HEADING_MAX_TEXT_CHARS,
  normalizeOutlineText,
  outlineHeadingMatch,
  structHeadingLevel,
} from "../headings/index.js";
import { parseListMarker } from "../lists/index.js";
import { continuesHeading } from "../paragraphs/index.js";
import { decorativeDividerKind } from "./divider.js";
import { isRotatedLine } from "./rotated.js";

/**
 * A short bounded lookahead avoids considering an entire paragraph as a title while supporting
 * ordinary wrapped headings.
 */
const MAX_OUTLINE_HEADING_LINES = 8;

/**
 * Find a complete wrapped bookmark title without consuming any lines on a partial match. The
 * normal heading-flow checks still decide how to emit it. Returns the index of the title's last
 * line, or null.
 */
export function completeOutlineHeading(
  lines: readonly ProjectedLine[],
  start: number,
  entry: OutlineTarget,
  page: ParsedPage,
  outline: OutlineTarget[],
  tableCovered: ReadonlySet<number>,
  interruptions: readonly number[]
): number | null {
  const title = normalizeOutlineText(entry.title);
  let matched = normalizeOutlineText(trim(lines[start].text));
  if (matched === "" || matched === title || !title.startsWith(matched)) return null;
  if (charCount(title) > HEADING_MAX_TEXT_CHARS) return null;
  const stop = Math.min(lines.length, start + MAX_OUTLINE_HEADING_LINES);
  for (let end = start + 1; end < stop; end++) {
    const previous = lines[end - 1];
    const next = lines[end];
    const text = trim(next.text);
    if (
      text === "" ||
      tableCovered.has(end) ||
      next.all_mono ||
      next.in_figure ||
      isRotatedLine(next) ||
      decorativeDividerKind(text) !== null ||
      parseListMarker(text) !== null ||
      structHeadingLevel(next, page.struct_nodes) !== null ||
      outlineHeadingMatch(next, page.page_height, outline, text, entry) !== null ||
      next.bbox.y <= previous.bbox.y ||
      interruptions.some((y) => y > previous.bbox.y && y <= next.bbox.y) ||
      !continuesHeading(previous, next)
    ) {
      return null;
    }
    matched += ` ${normalizeOutlineText(text)}`;
    if (matched === title) return end;
    if (!title.startsWith(matched)) return null;
  }
  return null;
}

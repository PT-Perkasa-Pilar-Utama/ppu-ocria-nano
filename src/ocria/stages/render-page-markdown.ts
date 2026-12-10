// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/stages.rs (crates-v2.23.3, Apache-2.0): render_page_markdown.

import type { PositionedBlock } from "../markdown-layout/block-types.js";
import { renderBlocks, renderPlainLines } from "../markdown-layout/render/index.js";
import type { ParsedPage } from "../types/page.js";
import { resolveSoftHyphens } from "./soft-hyphens.js";

/**
 * Render one page's markdown from its blocks. A page that classified to
 * `null` renders its projection text as plain lines so nothing is silently
 * dropped; a blank page renders empty.
 */
export function renderPageMarkdown(
  page: ParsedPage,
  blocks: readonly PositionedBlock[] | null
): string {
  if (blocks !== null) return resolveSoftHyphens(renderBlocks(blocks));
  // `str::lines` also drops a trailing "\r"; `renderPlainLines` trims every line anyway
  return renderPlainLines(page.text.split("\n"));
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/stages.rs (crates-v2.23.3, Apache-2.0): layout_blocks.

import { blocksForPage, withModelBlocks } from "../layout/index.js";
import type { LayoutBlock } from "../layout/types.js";
import type { PositionedBlock } from "../markdown-layout/block-types.js";
import type { ParsedPage } from "../types/page.js";
import { resolveSoftHyphens } from "./soft-hyphens.js";

/**
 * The public, flat view of a page's blocks (`ParsedPage::blocks`), with
 * block boxes mapped back from the projected frame into viewport space.
 * On a page `runLayoutModel` gave blocks, the model's text blocks replace
 * the heuristic ones; heuristic table and figure blocks stay.
 */
export function layoutBlocks(page: ParsedPage, blocks: readonly PositionedBlock[]): LayoutBlock[] {
  const heuristic = blocksForPage(page, blocks);
  const out = page.model_blocks.length === 0 ? heuristic : withModelBlocks(page, heuristic);
  // The blocks read the same words as the markdown: a model block's text and a wrapped
  // table cell keep a line-end hyphen as a SOFT HYPHEN plus a space (`meth\u{AD} ods`),
  // which the markdown resolves when it is rendered.
  for (const block of out) {
    if (block.text !== undefined) block.text = resolveSoftHyphens(block.text);
    for (const cell of [...(block.header ?? []), ...(block.rows ?? []).flat()]) {
      cell.text = resolveSoftHyphens(cell.text);
    }
  }
  return out;
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/stages.rs (crates-v2.23.3, Apache-2.0): mark_ocr_layout_inputs, project_with_signals, run_layout_model.

import { projectPagesForMarkdown, projectPagesToGrid } from "../projection/index.js";
import type { ProjSignals } from "../projection/signals.js";
import { reorderByModelOrder, resegmentByModelBlocks } from "../resegment/index.js";
import { isWhitespace } from "../rust.js";
import type { PageInput, TableNet } from "../table-model/index.js";
import { defaultDecodeOptions, runPage } from "../table-model/index.js";
import type { Page, ParsedPage } from "../types/page.js";

/** A page's layout-model input with its page number, as `layout_inputs` returns them. */
export type LayoutInputs = Array<[number, PageInput]>;

/**
 * Turn the inputs of pages whose text is now mostly OCR (80% of characters
 * or more) into OCR inputs. Run it after the OCR merge and the content
 * filters: an invisible old OCR layer or a garbled layer that fresh OCR
 * replaced would otherwise feed the model the discarded text.
 */
export function markOcrLayoutInputs(pages: readonly Page[], inputs: LayoutInputs): void {
  for (const [pageNumber, input] of inputs) {
    if (input.ocr) continue;
    const page = pages.find((p) => p.page_number === pageNumber);
    if (page === undefined) continue;
    let ocr = 0;
    let all = 0;
    for (const item of page.text_items) {
      let n = 0;
      for (const c of item.text) if (!isWhitespace(c)) n += 1;
      all += n;
      if (item.confidence != null) ocr += n;
    }
    if (all > 0 && ocr * 5 >= all * 4) {
      input.ocr = true;
      input.units = [];
    }
  }
}

/**
 * `projectPagesToGrid` (or `projectPagesForMarkdown` with `forMarkdown`) that also returns
 * each page's projection signals by page number, for `runLayoutModel`.
 */
export function projectWithSignals(
  pages: readonly Page[],
  forMarkdown: boolean
): [ParsedPage[], Map<number, ProjSignals>] {
  const signals = new Map<number, ProjSignals>();
  const parsed = forMarkdown
    ? projectPagesForMarkdown(pages, signals)
    : projectPagesToGrid(pages, signals);
  return [parsed, signals];
}

/**
 * Run the layout model on each page that has an input. It sets the page's `model_tables`,
 * `model_classes` and `model_blocks`, splits projected lines that run across two of the model's
 * blocks, and reorders blocks when the model ships a reading-order head. `extractBlocks` and
 * `layoutBlocks` read those fields.
 */
export async function runLayoutModel(
  model: TableNet,
  pages: ParsedPage[],
  inputs: LayoutInputs,
  signals: ReadonlyMap<number, ProjSignals>
): Promise<void> {
  const opt = defaultDecodeOptions();
  for (const [pageNumber, input] of inputs) {
    // a separate block-class model beside the table model (a two-model setup): none ships
    const pm = await runPage(model, null, input, signals.get(pageNumber) ?? null, opt);
    const pp = pages.find((p) => p.page_number === pageNumber);
    if (pp === undefined) continue;
    pp.model_tables = pm.tables;
    pp.model_classes = pm.classes;
    pp.model_blocks = pm.blocks;
    // split lines the projection ran across two of the model's blocks (narrow gutters)
    resegmentByModelBlocks(pp);
    // reorder blocks when the model ships a reading-order head (no-op otherwise)
    reorderByModelOrder(pp);
  }
}

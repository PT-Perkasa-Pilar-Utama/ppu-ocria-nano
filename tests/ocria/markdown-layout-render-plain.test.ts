// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The renderer tests added to liteparse markdown_layout/blocks.rs in crates-v2.23.3
// (`grid_fallback_renders_plain_lines`), plus checks of the new HTML cell decorations.

import { describe, expect, test } from "bun:test";

import type { Block, PositionedBlock } from "../../src/ocria/markdown-layout/block-types.js";
import { unlocatedBlock } from "../../src/ocria/markdown-layout/blocks/index.js";
import {
  escapeHtmlCell,
  renderBlocks,
  renderPlainLines,
} from "../../src/ocria/markdown-layout/render/index.js";

function render(blocks: Block[]): string {
  const positioned: PositionedBlock[] = blocks.map((b) => unlocatedBlock(b));
  return renderBlocks(positioned);
}

describe("render plain lines", () => {
  test("grid_fallback_renders_plain_lines", () => {
    const md = render([{ GridFallback: { lines: ["    Name      Qty", "Widget*     4"] } }]);
    expect(md).toBe("Name      Qty\nWidget\\*     4");
  });

  test("plain lines collapse blank lines to one paragraph break", () => {
    expect(renderPlainLines(["", "  one ", "", "", "two", "three", ""])).toBe("one\n\ntwo\nthree");
  });

  test("a headerless plain merged table renders as html", () => {
    const cellOf = (text: string) => ({
      text,
      colspan: 1,
      rowspan: 1,
      bbox: null,
      text_item_indices: [],
    });
    const md = render([{ MergedTable: { rows: [[cellOf("a"), cellOf("b")]], header_rows: 0 } }]);
    expect(md).toBe("<table>\n<tr>\n<td>a</td>\n<td>b</td>\n</tr>\n</table>");
  });

  test("escape_html_cell keeps underline tags and turns strike markers into s tags", () => {
    expect(escapeHtmlCell("<u>a & b</u> ~~gone~~ <b>")).toBe(
      "<u>a &amp; b</u> <s>gone</s> &lt;b&gt;"
    );
    // a lone marker with no partner stays literal
    expect(escapeHtmlCell("x ~~ y")).toBe("x ~~ y");
  });
});

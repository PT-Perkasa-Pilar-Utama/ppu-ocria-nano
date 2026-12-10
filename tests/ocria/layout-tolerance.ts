// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The goldens come from LiteParse running LayoutNet on ONNX Runtime for Node; the port runs it on
// the same ONNX file through another ONNX Runtime build. The two differ in the last bits of an f32
// (measured on the PDF and image goldens: at most 5.8e-6 absolute on logits up to about 10), which
// reaches only the numbers LayoutNet writes onto a page: the class probabilities
// (`model_classes[].probs`) and the reading-order logits (`model_blocks[].prec`).
// `splitLayoutFloats` takes those numbers out of a page list so a test can compare everything else
// exactly, with the lengths of the arrays included, and the numbers at `LAYOUT_TOLERANCE`.

import { expect } from "bun:test";

import { canon } from "./parse-golden.js";

/** Largest `|got - want| / max(1, |got|, |want|)` the layout numbers may differ by. */
export const LAYOUT_TOLERANCE = 2e-5;

type LayoutPage = {
  model_classes?: Array<{ probs: number[] }>;
  model_blocks?: Array<{ prec: number[] }>;
};

export type SplitPages = { rest: unknown; floats: number[] };

/** The pages with the layout numbers replaced by their lengths, and those numbers in order. */
export function splitLayoutFloats(pages: readonly unknown[]): SplitPages {
  const floats: number[] = [];
  const rest = canon(
    pages.map((p) => {
      const page = p as LayoutPage;
      return {
        ...(p as object),
        model_classes: page.model_classes?.map((c) => {
          floats.push(...c.probs);
          return { ...c, probs: c.probs.length };
        }),
        model_blocks: page.model_blocks?.map((b) => {
          floats.push(...b.prec);
          return { ...b, prec: b.prec.length };
        }),
      };
    })
  );
  return { rest, floats };
}

/** `got` equals `want` apart from the layout numbers, which agree within `LAYOUT_TOLERANCE`. */
export function expectPagesMatch(got: readonly unknown[], want: readonly unknown[]): void {
  const a = splitLayoutFloats(got);
  const b = splitLayoutFloats(want);
  expect(a.rest).toEqual(b.rest);
  expect(a.floats).toHaveLength(b.floats.length);
  let worst = 0;
  a.floats.forEach((v, i) => {
    const w = b.floats[i];
    worst = Math.max(worst, Math.abs(v - w) / Math.max(1, Math.abs(v), Math.abs(w)));
  });
  expect(worst).toBeLessThanOrEqual(LAYOUT_TOLERANCE);
}

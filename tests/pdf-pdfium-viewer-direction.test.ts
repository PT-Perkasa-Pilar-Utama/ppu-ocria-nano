// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// `Page::viewer_direction_is_r2l` (liteparse crates/pdfium/src/page.rs, crates-v2.23.3): the
// document's `/ViewerPreferences /Direction`, which extraction reads to restore the order of
// left-to-right runs that pdfium hands back right to left.

import { beforeAll, expect, test } from "bun:test";

import { Library } from "../src/pdf/pdfium/library.js";

function buildPdf(preferences: string): Uint8Array {
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${preferences} >>`,
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] >>",
  ];
  let pdf = "%PDF-1.7\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

let lib: Library;

beforeAll(async () => {
  lib = await Library.init();
});

function isR2l(preferences: string): boolean {
  const doc = lib.loadDocumentFromBytes(buildPdf(preferences), null);
  const page = doc.page(0);
  try {
    return page.viewerDirectionIsR2l();
  } finally {
    page.close();
    doc.close();
  }
}

test("a /Direction /R2L viewer preference is right to left", () => {
  expect(isR2l("/ViewerPreferences << /Direction /R2L >>")).toBe(true);
});

test("/Direction /L2R, no /Direction and no viewer preferences are not", () => {
  expect(isR2l("/ViewerPreferences << /Direction /L2R >>")).toBe(false);
  expect(isR2l("/ViewerPreferences << /HideToolbar true >>")).toBe(false);
  expect(isR2l("")).toBe(false);
});

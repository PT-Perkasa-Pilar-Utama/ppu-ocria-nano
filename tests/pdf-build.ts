// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// Builds the small PDFs the extract tests need, as the Rust tests of liteparse do in memory.

/** A stream object with a dictionary body and the content's length. */
export function streamObject(content: string, dict = ""): string {
  return `<< ${dict} /Length ${content.length} >>\nstream\n${content}\nendstream`;
}

/** A classic-xref PDF from its objects (object `n` is `objects[n - 1]`); every byte is ASCII. */
export function buildPdf(header: string, objects: readonly string[]): Uint8Array {
  let pdf = `${header}\n`;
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

/** One 595 x 842 page with the Type1 font `/F1` and `content`. */
export function type1PagePdf(baseFont: string, content: string, pageExtra = ""): Uint8Array {
  return buildPdf("%PDF-1.4", [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ${pageExtra} /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>`,
    `<< /Type /Font /Subtype /Type1 /BaseFont /${baseFont} >>`,
    streamObject(content),
  ]);
}

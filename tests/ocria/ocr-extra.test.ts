// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// Pages that reach the engine paths the shared OCR goldens do not: the second
// detection pass for small print, a sideways page turned and read upside down,
// a sideways page the low-confidence retry tries and rejects, and a table of
// symbols and lone digits. LiteParse crates-v2.23.3 with the OCRia-nano v1.5.0
// models wrote `tests/fixtures/golden/extra/ocr/*.ocr.json.gz` through its
// `ocria_dump` example (scripts/golden/README.md). The pages are drawn by this
// project with node-canvas, so the PNGs are the fixed inputs: do not redraw them.

import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { CanvasProcessor } from "ppu-ocv/canvas";

import { ModelLoader } from "../../src/core/model-loader.js";
import { OcriaEngine } from "../../src/ocria/ocr/engine.js";
import type { Img, Quad } from "../../src/ocria/ocr/img.js";
import { rgbaToRgb } from "../../src/ocria/ocr/pixels.js";
import { f32 } from "../../src/ocria/rust.js";
import { NodePlatformProvider } from "../../src/processor/platform.node.js";
import type { OcrGolden } from "./ocr-golden.js";
import { EXACT_OCR } from "./ocr-golden.js";

const DIR = join(import.meta.dir, "../fixtures/golden/extra/ocr");
const names = readdirSync(DIR)
  .filter((f) => f.endsWith(".ocr.json.gz"))
  .map((f) => f.replace(".ocr.json.gz", ""));

let engine: OcriaEngine;

beforeAll(async () => {
  engine = new OcriaEngine(
    await new ModelLoader(new NodePlatformProvider(), {}, () => {}).ocrModels()
  );
});

async function pixels(image: string): Promise<Img> {
  const bytes = readFileSync(join(DIR, image));
  const canvas = await CanvasProcessor.prepareCanvas(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  );
  const rgba = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  return { w: rgba.width, h: rgba.height, ch: 3, data: rgbaToRgb(rgba.data) };
}

function f32Box<T extends number[]>(b: T): T {
  // SAFETY: mapping a tuple of numbers gives a tuple of the same length.
  return b.map(f32) as T;
}

describe.each(names)("%s", (name) => {
  test.if(EXACT_OCR)("engine results, word boxes included", async () => {
    const g: OcrGolden = JSON.parse(
      gunzipSync(readFileSync(join(DIR, `${name}.ocr.json.gz`))).toString("utf8")
    );
    const img = await pixels(g.image);
    const got = await engine.run(img.data, img.w, img.h);
    const want = g.results.map((r) => ({
      text: r.text,
      bbox: r.bbox,
      confidence: f32(r.confidence),
      polygon: r.polygon ? (r.polygon.map(([x, y]) => [f32(x), f32(y)]) as Quad) : undefined,
      words: r.words.map((w) => ({ text: w.text, bbox: f32Box(w.bbox) })),
      faint: r.faint ?? false,
    }));
    expect(got.map((r) => r.text)).toEqual(want.map((r) => r.text));
    expect(got).toEqual(want);
  });
});

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The OCR stage against LiteParse's own values, stage by stage: each stage is
// fed upstream's input for that stage, so a mismatch names the stage that drifted.

import { beforeAll, describe, expect, test } from "bun:test";

import type { OcriaModels } from "../../src/ocria/ocr/engine.js";
import { OcriaEngine } from "../../src/ocria/ocr/engine.js";
import type { Img, Quad } from "../../src/ocria/ocr/img.js";
import { resizeArea, rot90 } from "../../src/ocria/ocr/img.js";
import { splitGutters } from "../../src/ocria/ocr/gutters.js";
import { crop } from "../../src/ocria/ocr/page.js";
import { ModelLoader } from "../../src/core/model-loader.js";
import { NodePlatformProvider } from "../../src/processor/platform.node.js";
import type { OcrWord } from "../../src/ocria/ocr/types.js";
import { f32 } from "../../src/ocria/rust.js";
import type {
  DetDetectRecord,
  DetPassRecord,
  ImgFacts,
  OcrGolden,
  PageRetryRecord,
  PageTurnRecord,
  RouteRecord,
} from "./ocr-golden.js";
import {
  EXACT_OCR,
  facts,
  goldenNames,
  loadGolden,
  pagePixels,
  sha,
  stages,
} from "./ocr-golden.js";

let models: OcriaModels;

beforeAll(async () => {
  models = await new ModelLoader(new NodePlatformProvider(), {}, () => {}).ocrModels();
});

/** Quads with every coordinate as the f32 the Rust recorded. */
function quads(v: unknown): Quad[] {
  return (v as Quad[]).map((q) => q.map(([x, y]) => [f32(x), f32(y)]) as Quad);
}

/** The page's own detection, before any quarter turn. */
function upright(g: OcrGolden): DetDetectRecord {
  return stages<DetDetectRecord>(g, "det.detect")[0];
}

/** The detection on the turned copy of the page the engine kept, if it turned the page. */
function turnedDetect(g: OcrGolden): DetDetectRecord | undefined {
  const turn = stages<PageTurnRecord>(g, "page.turn")[0];
  if (turn?.kept) return stages<DetDetectRecord>(g, "turn.det.detect")[0];
  const retry = stages<PageRetryRecord>(g, "page.retry")[0];
  return retry?.kept ? stages<DetDetectRecord>(g, "retry.det.detect")[0] : undefined;
}

function sideways(g: OcrGolden): boolean {
  return stages<boolean>(g, "page.sideways")[0] ?? false;
}

const names = goldenNames();

describe.each(names)("%s", (name) => {
  let g: OcrGolden;
  let img0: Img;
  /** The image the lines were read in (turned a quarter when the page was sideways). */
  let img: Img;

  beforeAll(async () => {
    g = loadGolden(name);
    img0 = await pagePixels(g.image);
    img = sideways(g) ? rot90(img0, 1) : img0;
  });

  test("decoded pixels", () => {
    expect(sha(img0.data)).toBe(g.pixels_sha);
  });

  test("detector input resize", () => {
    const want = stages<ImgFacts>(g, "det.small")[0];
    expect(facts(resizeArea(img0, want.w, want.h))).toEqual(want);
  });

  test("first detector pass", async () => {
    const want = stages<DetPassRecord>(g, "det.pass")[0];
    const got = await new OcriaEngine(models).det.detectCoarse(img0);
    expect(got).toEqual(quads(want.boxes));
  });

  test("detector boxes and faint candidates, with the small-print second pass", async () => {
    const want = stages<DetDetectRecord>(g, "det.detect")[0];
    const got = await new OcriaEngine(models).det.detectWithFaint(img0);
    expect(got.boxes).toEqual(quads(want.boxes));
    expect(got.faint).toEqual(quads(want.faint));
  });

  test("gutter split", () => {
    const want = quads(stages(g, "page.gutter")[0]);
    expect(splitGutters(img, quads(turnedDetect(g)?.boxes ?? upright(g).boxes))).toEqual(want);
  });

  test("line crops", () => {
    const boxes = quads(stages(g, "page.gutter")[0]);
    const want = stages<ImgFacts[]>(g, "read.crops")[0] ?? [];
    expect(boxes.map((b) => facts(crop(img, b)))).toEqual(want);
  });

  test("routing", async () => {
    const want = stages<RouteRecord>(g, "route")[0];
    if (!want) return;
    const boxes = quads(stages(g, "page.gutter")[0]);
    const got = await models.router.route(boxes.map((b) => crop(img, b)));
    expect(got.groups).toEqual(want.groups);
    expect(got.flip).toBe(want.flip);
    got.orientShare.forEach((s, k) =>
      expect(s).toBeCloseTo(want.orient_share[k], EXACT_OCR ? 9 : 7)
    );
    // Rust's f32::exp is the platform's expf, which can round the last bit
    // differently from Math.exp (macOS and glibc differ too): shares agree to
    // ~1e-11 on the recording platform and ~2e-9 on x86-64, where ONNX
    // Runtime's f32 kernels also differ; every routing decision exactly.
    got.share.forEach((s, k) => expect(s).toBeCloseTo(want.share[k], EXACT_OCR ? 9 : 7));
  });

  test.if(EXACT_OCR)("engine results", async () => {
    const engine = new OcriaEngine(models);
    const got = await engine.run(img0.data, img0.w, img0.h);
    const want = g.results.map((r) => ({
      text: r.text,
      bbox: r.bbox,
      confidence: f32(r.confidence),
      polygon: r.polygon ? quads([r.polygon])[0] : undefined,
      words: r.words.map((w): OcrWord => ({
        text: w.text,
        bbox: [f32(w.bbox[0]), f32(w.bbox[1]), f32(w.bbox[2]), f32(w.bbox[3])],
      })),
      faint: r.faint ?? false,
    }));
    expect(got.map((r) => r.text)).toEqual(want.map((r) => r.text));
    expect(got).toEqual(want);
  });
});

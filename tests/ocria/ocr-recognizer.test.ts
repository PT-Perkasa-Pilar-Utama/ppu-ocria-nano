// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama

// The recognizer and router of liteparse crates/liteparse/src/ocr/ocria/rec.rs
// (crates-v2.23.3) on a scripted model: model height and width scale from
// `rec_<group>.meta.json`, word spans, runs of a few lines, and the router's
// 4-way orientation vote. Upstream tests these only through its models.

import { describe, expect, test } from "bun:test";

import type { Img } from "../../src/ocria/ocr/img.js";
import type { Model } from "../../src/ocria/ocr/model.js";
import { Recognizer, Router, WASM_RUN_PIXELS } from "../../src/ocria/ocr/rec.js";

type Call = { dims: readonly number[] };
type Scripted = { model: Model; calls: Call[] };
type Reply = Record<string, { type: string; data: ArrayLike<number>; dims: number[] }>;

/** A model that records each run's input shape and answers with `reply(dims)`. */
function scripted(reply: (dims: readonly number[]) => Reply): Scripted {
  const calls: Call[] = [];
  class FakeTensor {
    public constructor(
      public readonly type: string,
      public readonly data: ArrayLike<number>,
      public readonly dims: readonly number[]
    ) {}
  }
  const session = {
    run: async (feeds: { x: FakeTensor }): Promise<Reply> => {
      const out = reply(feeds.x.dims);
      calls.push({ dims: feeds.x.dims });
      return out;
    },
  };
  // SAFETY: the pipeline reads only `dims`, `type` and `data` of the tensors and calls `run`.
  const model = { session, Tensor: FakeTensor } as unknown as Model;
  return { model, calls };
}

const CHARSET = ["a", "b", " "];

/** Recognizer replies: the same ids on every line, a stride of 4 input pixels per step. */
function recModel(ids: number[]): Scripted {
  return scripted((dims) => {
    const [n, , , w] = dims;
    const steps = w / 4;
    const row = Array.from({ length: steps }, (_, k) => ids[k] ?? 0);
    return {
      ids: { type: "int32", data: Array.from({ length: n }, () => row).flat(), dims: [n, steps] },
      conf: { type: "float32", data: new Float32Array(n * steps).fill(0.5), dims: [n, steps] },
    };
  });
}

/** A white crop. */
function crop(w: number, h: number): Img {
  return { w, h, ch: 3, data: new Uint8Array(w * h * 3).fill(255) };
}

describe("Recognizer", () => {
  // "ab" + " " + "ab": letters at steps 0 and 2, the space at 3, letters at 4 and 5
  const IDS = [1, 0, 2, 3, 1, 2];

  test("reads text, mean confidence and each word's share of the line", async () => {
    const { model } = recModel(IDS);
    const rec = await Recognizer.create(model, CHARSET, {});
    const [r] = await rec.read([crop(64, 32)]);
    expect(r.text).toBe("ab ab");
    expect(r.conf).toBe(0.5);
    // a step is 4 px of the 64 px line; a glyph spans a step either side of its own
    expect(r.spans).toEqual([
      [0, 0.25],
      [0.1875, 0.4375],
    ]);
  });

  test("probes and runs at the model's own height, and scales the width", async () => {
    const { model, calls } = recModel(IDS);
    const rec = await Recognizer.create(model, CHARSET, { input_h: 48, xscale: 2 / 3 });
    expect(calls[0].dims).toEqual([1, 1, 48, 64]);
    // 96 x 48 crop: width 96 * 48 * (2/3) / 48 = 64, padded to a 128 px bucket
    await rec.read([crop(96, 48)]);
    expect(calls[1].dims).toEqual([1, 1, 48, 128]);
  });

  test("widens the width cap with the model's input size", async () => {
    const { model, calls } = recModel(IDS);
    // H=48 at full width: 1280 * 48 / 32 = 1920
    const rec = await Recognizer.create(model, CHARSET, { input_h: 48 });
    await rec.read([crop(9000, 48)]);
    expect(calls[1].dims).toEqual([1, 1, 48, 1920]);
    const small = recModel(IDS);
    const rec32 = await Recognizer.create(small.model, CHARSET, {});
    await rec32.read([crop(9000, 32)]);
    expect(small.calls[1].dims).toEqual([1, 1, 32, 1280]);
  });

  test("runs a batch whole unless a run is capped, and gives the same readings", async () => {
    const lines = Array.from({ length: 4 }, () => crop(128, 32));
    const whole = recModel(IDS);
    const a = await (await Recognizer.create(whole.model, CHARSET, {})).read(lines);
    expect(whole.calls.slice(1).map((c) => c.dims[0])).toEqual([4]);
    // 2 lines of 32 x 128 px per run
    const capped = recModel(IDS);
    const b = await (await Recognizer.create(capped.model, CHARSET, {}, 2 * 32 * 128)).read(lines);
    expect(capped.calls.slice(1).map((c) => c.dims)).toEqual([
      [2, 1, 32, 128],
      [2, 1, 32, 128],
    ]);
    expect(b).toEqual(a);
  });

  test("a run is a power of two lines and at least one", async () => {
    const lines = Array.from({ length: 5 }, () => crop(128, 32));
    // room for 3 lines runs 2 at a time
    const three = recModel(IDS);
    await (await Recognizer.create(three.model, CHARSET, {}, 3 * 32 * 128)).read(lines);
    expect(three.calls.slice(1).map((c) => c.dims[0])).toEqual([2, 2, 1]);
    // a line wider than the cap still runs
    const one = recModel(IDS);
    await (await Recognizer.create(one.model, CHARSET, {}, 100)).read(lines.slice(0, 2));
    expect(one.calls.slice(1).map((c) => c.dims[0])).toEqual([1, 1]);
  });

  test("the WebAssembly cap is 4 lines of the default size", () => {
    expect(WASM_RUN_PIXELS).toBe(4 * 32 * 1280);
  });
});

describe("Router", () => {
  /** Router replies: every line is Latin; `flip` holds the orientation logits of every line. */
  function routerModel(flip: number[]): Scripted {
    return scripted((dims) => {
      const n = dims[0];
      const group = Array.from({ length: n }, () => [9, 0, 0, 0]).flat();
      return {
        group: { type: "float32", data: new Float32Array(group), dims: [n, 4] },
        flip: {
          type: "float32",
          data: new Float32Array(Array.from({ length: n }, () => flip).flat()),
          dims: [n, flip.length],
        },
      };
    });
  }

  const crops = [crop(200, 32), crop(200, 32), crop(200, 32)];

  test("a 4-way router flips a page on the 180 degree share", async () => {
    const r = await new Router(routerModel([0, 0, 9, 0]).model).route(crops);
    expect(r.flip).toBe(true);
    expect(r.orientShare[2]).toBeGreaterThan(0.99);
  });

  test("a 4-way router reports quarter turns as the 90 and 270 degree share", async () => {
    const r = await new Router(routerModel([0, 9, 0, 0]).model).route(crops);
    expect(r.flip).toBe(false);
    expect(r.orientShare[1]).toBeGreaterThan(0.99);
  });

  test("a legacy 2-way router maps to 0 and 180 degrees", async () => {
    const upside = await new Router(routerModel([0, 9]).model).route(crops);
    expect(upside.flip).toBe(true);
    expect(upside.orientShare[0] + upside.orientShare[1] + upside.orientShare[3]).toBeLessThan(
      0.01
    );
    const upright = await new Router(routerModel([9, 0]).model).route(crops);
    expect(upright.flip).toBe(false);
    expect(upright.orientShare[0]).toBeGreaterThan(0.99);
  });

  test("fewer than three lines never flip", async () => {
    const r = await new Router(routerModel([0, 0, 9, 0]).model).route(crops.slice(0, 2));
    expect(r.flip).toBe(false);
  });

  test("no lines: upright, and no model call", async () => {
    const { model, calls } = routerModel([9, 0]);
    expect(await new Router(model).route([])).toEqual({
      groups: [],
      flip: false,
      share: [0, 0, 0, 0],
      orientShare: [1, 0, 0, 0],
    });
    expect(calls).toEqual([]);
  });
});

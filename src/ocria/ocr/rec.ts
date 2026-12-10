// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/ocr/ocria/rec.rs (crates-v2.23.3, Apache-2.0).

// Line recognizers (CTC, decoded in-graph) and the script router.

import { asUsize, clamp, cp, f32, roundTiesEven, trim } from "../rust.js";
import { floats, ints } from "../util.js";
import { visualToLogical } from "./bidi-visual.js";
import type { Img } from "./img.js";
import { resizeArea, resizeLinear, toGray } from "./img.js";
import type { Model } from "./model.js";
import { infer } from "./model.js";

/** Default recognizer and router input height. */
export const H = 32;
const STRIDE = 4;
const MAX_W = 1280;
const BUCKET_W = 128;
const BATCH = 32;

/**
 * Most input pixels in one recognizer run on the WebAssembly build. A wide batch runs a few
 * lines at a time, at the batch's padded width, so its activations stay small. Lines don't
 * interact, so the readings are the same. Other builds run a batch whole.
 */
export const WASM_RUN_PIXELS: number = 4 * H * MAX_W;

/** The script groups, in the order of the router's `group` output. */
export const GROUPS = ["latin", "cjk", "rtl", "world"] as const;
export type ScriptGroup = (typeof GROUPS)[number];

/**
 * A line's text, mean character confidence (f32) and each word's horizontal extent as shares
 * (0..1, f32) of the line image, left to right: none for right-to-left readings, which are
 * reordered.
 */
export type Reading = { text: string; conf: number; spans: Array<[number, number]> };

/** A recognizer's `rec_<group>.meta.json`; a missing field means the default. */
export type RecMeta = {
  /** Exported in visual order: RTL readings are reordered to logical order. */
  visual_rtl?: boolean;
  /** Input height (32 for nano-1, 48 for H=48 models). */
  input_h?: number;
  /** Horizontal width multiplier (1 default; e.g. 2/3 for H=48 squeezed-width models). */
  xscale?: number;
};

/** Grey line image at height `h`, width scaled with the aspect ratio * `xscale`. */
function prep(crop: Img, h: number, xscale: number, minW: number, maxW: number): Img {
  const g = toGray(crop);
  const nw = clamp(asUsize(roundTiesEven((g.w * h * xscale) / Math.max(g.h, 1))), minW, maxW);
  return g.h > h ? resizeArea(g, nw, h) : resizeLinear(g, nw, h);
}

function isRtlChar(c: string): boolean {
  const u = cp(c);
  return (u >= 0x0590 && u <= 0x08ff) || (u >= 0xfb1d && u <= 0xfeff);
}

export class Recognizer {
  private constructor(
    public readonly model: Model,
    private readonly charset: readonly string[],
    private readonly visualRtl: boolean,
    private readonly inputH: number,
    private readonly xscale: number,
    /** Maximum scaled input width (1280 at H=32 or squeezed H=48, 1920 at full-width H=48). */
    private readonly maxW: number,
    /** Input pixels per output timestep (4 or 8). */
    private readonly stride: number,
    private readonly runPixels: number
  ) {}

  /**
   * A recognizer with its timestep stride measured by one probe run. A recognizer run at a
   * height it was not exported for fails, so `meta` is the model's own. `runPixels` caps the
   * input pixels of one run (`WASM_RUN_PIXELS`); unset runs a batch whole.
   */
  public static async create(
    model: Model,
    charset: readonly string[],
    meta: RecMeta,
    runPixels: number = Infinity
  ): Promise<Recognizer> {
    const inputH = meta.input_h ?? H;
    const xscale = meta.xscale ?? 1;
    const res = await infer(model, [1, 1, inputH, 64], new Float32Array(inputH * 64).fill(1), [
      "ids",
    ]);
    // SAFETY: infer returns every output it was asked for.
    const steps = Number(res.ids.dims[1]);
    const effScale = Math.max((inputH * xscale) / H, 1);
    const maxW = Math.max(Math.ceil(MAX_W * effScale), MAX_W);
    return new Recognizer(
      model,
      charset,
      meta.visual_rtl ?? false,
      inputH,
      xscale,
      maxW,
      Math.floor(64 / Math.max(steps, 1)),
      runPixels
    );
  }

  /**
   * Readings per crop. Lines are batched by width (sorted, 32 per batch, padded to a
   * multiple of 128 px) exactly as the reference does: a line's output depends on the
   * padded width it was run at.
   */
  public async read(crops: readonly Img[]): Promise<Reading[]> {
    const lines = crops.map((c) => prep(c, this.inputH, this.xscale, STRIDE * 2, this.maxW));
    const order = lines.map((_, i) => i).sort((a, b) => lines[a].w - lines[b].w);
    const out: Reading[] = lines.map(() => ({ text: "", conf: 0, spans: [] }));
    for (let start = 0; start < order.length; start += BATCH) {
      const batch = order.slice(start, start + BATCH);
      let maxw = 1;
      for (const i of batch) maxw = Math.max(maxw, lines[i].w);
      const w = Math.ceil(maxw / BUCKET_W) * BUCKET_W;
      // a power of two, as upstream: its tract build pads a run to one
      const fit = Math.max(Math.floor(this.runPixels / (this.inputH * w)), 1);
      const perRun = Number.isFinite(fit) ? 2 ** (31 - Math.clz32(fit)) : batch.length;
      for (let i = 0; i < batch.length; i += perRun) {
        await this.readRun(lines, batch.slice(i, i + perRun), w, out);
      }
    }
    return out;
  }

  /** Read the lines `idx` in one run, padded to width `w`, into `out`. */
  private async readRun(
    lines: readonly Img[],
    idx: readonly number[],
    w: number,
    out: Reading[]
  ): Promise<void> {
    const h = this.inputH;
    const x = new Float32Array(idx.length * h * w).fill(1);
    idx.forEach((i, j) => {
      const l = lines[i];
      for (let y = 0; y < h; y++) {
        for (let xx = 0; xx < l.w; xx++) {
          x[(j * h + y) * w + xx] = l.data[y * l.w + xx] / 127.5 - 1;
        }
      }
    });
    const res = await infer(this.model, [idx.length, 1, h, w], x, ["ids", "conf"]);
    // SAFETY: infer returns every output it was asked for.
    const ids = ints(res.ids);
    const conf = floats(res.conf);
    const tAll = Number(res.ids.dims[1]);
    idx.forEach((i, j) => {
      const t = Math.min(Math.floor(lines[i].w / this.stride), tAll);
      let text = "";
      let sum = 0;
      let n = 0;
      let prev = 0;
      // each word's first and last timestep: CTC emits a character at the step it is seen
      const steps: Array<[number, number]> = [];
      let inWord = false;
      for (let k = 0; k < t; k++) {
        const c = ids[j * tAll + k];
        if (c !== 0 && c !== prev) {
          const s = this.charset[c - 1];
          if (s !== undefined) {
            text += s;
            if (trim(s) === "") inWord = false;
            else if (inWord) steps[steps.length - 1][1] = k;
            else {
              steps.push([k, k]);
              inWord = true;
            }
          }
          sum += conf[j * tAll + k];
          n++;
        }
        prev = c;
      }
      let spans: Array<[number, number]> = [];
      if (this.visualRtl && Array.from(text).some(isRtlChar)) {
        text = visualToLogical(text);
      } else {
        // as shares of the line image: a step covers `stride` input pixels; a glyph spans
        // about a step either side of the one it is emitted at
        const wl = f32(Math.max(lines[i].w, 1));
        const px = f32(this.stride);
        spans = steps.map(([a, b]) => [
          f32(Math.max(f32(f32(a * px) - px), 0) / wl),
          f32(Math.min(f32(f32(f32(b + 1) * px) + px), wl) / wl),
        ]);
      }
      out[i] = { text, conf: n === 0 ? 0 : f32(sum / n), spans };
    });
  }
}

const ROUTER_W = 512;
const ROUTER_BATCH = 64;
const OVERRIDE = f32(0.9);
const MIN_ASPECT = 4;
const FLIP_MIN_LINES = 3;
const FLIP_VOTE = 0.7;
const OTHER_SHARE = 0.65;

/** The router's decision for a page's lines. */
export type Routing = {
  /** Group index per crop (into `GROUPS`). */
  groups: number[];
  /** Whether the page reads upside down. */
  flip: boolean;
  /** Each group's share of the line width (f64). */
  share: [number, number, number, number];
  /** Share of the line width read at 0, 90, 180 and 270 degrees (f64). */
  orientShare: [number, number, number, number];
};

function softmax(z: ArrayLike<number>): number[] {
  let m = -Infinity;
  for (let i = 0; i < z.length; i++) m = Math.max(m, z[i]);
  const e: number[] = [];
  let s = 0;
  for (let i = 0; i < z.length; i++) {
    const v = f32(Math.exp(f32(z[i] - m)));
    e.push(v);
    s = f32(s + v);
  }
  return e.map((v) => f32(v / s));
}

/** np.argmax: the first maximum. */
export function argmax(v: readonly number[]): number {
  let best = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[best]) best = i;
  return best;
}

export class Router {
  public constructor(public readonly model: Model) {}

  private static prep(crop: Img, x: Float32Array, at: number): void {
    const g = prep(crop, H, 1, 8, Number.MAX_SAFE_INTEGER);
    // tile short lines across the router width, then cut to it
    for (let y = 0; y < H; y++) {
      for (let xx = 0; xx < ROUTER_W; xx++) {
        x[at + y * ROUTER_W + xx] = f32(g.data[y * g.w + (xx % g.w)] / 127.5) - 1;
      }
    }
  }

  /**
   * Group probabilities per crop and 4-way orientation probabilities (0, 90, 180, 270
   * degrees). A legacy 2-class router (0, 180) maps to [p0, 0, p180, 0].
   */
  private async probs(crops: readonly Img[]): Promise<{ gs: number[][]; os: number[][] }> {
    const gs: number[][] = [];
    const os: number[][] = [];
    for (let start = 0; start < crops.length; start += ROUTER_BATCH) {
      const part = crops.slice(start, start + ROUTER_BATCH);
      const x = new Float32Array(part.length * H * ROUTER_W);
      part.forEach((c, j) => Router.prep(c, x, j * H * ROUTER_W));
      const res = await infer(this.model, [part.length, 1, H, ROUTER_W], x, ["group", "flip"]);
      // SAFETY: infer returns every output it was asked for.
      const g = floats(res.group);
      const f = floats(res.flip);
      const fDim = Math.max(Math.floor(f.length / Math.max(part.length, 1)), 2);
      for (let j = 0; j < part.length; j++) {
        gs.push(softmax(g.subarray(j * 4, j * 4 + 4)));
        const op = softmax(f.subarray(j * fDim, j * fDim + fDim));
        os.push(fDim === 4 ? [op[0], op[1], op[2], op[3]] : [op[0], 0, op[1], 0]);
      }
    }
    return { gs, os };
  }

  /**
   * Page-level routing: every line takes the page's dominant group unless it
   * is long enough to judge and confidently another; Latin unless another
   * group holds a clear majority of the line width. The page reads upside down
   * when the 180 degree share of the line width is over `FLIP_VOTE`.
   */
  public async route(crops: readonly Img[]): Promise<Routing> {
    if (crops.length === 0) {
      return { groups: [], flip: false, share: [0, 0, 0, 0], orientShare: [1, 0, 0, 0] };
    }
    const { gs, os } = await this.probs(crops);
    const w = crops.map((c) => c.w);
    let wsum = 0;
    for (const wi of w) wsum += wi;
    const share: [number, number, number, number] = [0, 0, 0, 0];
    const orientShare: [number, number, number, number] = [0, 0, 0, 0];
    gs.forEach((p, i) => {
      for (let k = 0; k < 4; k++) {
        share[k] += p[k] * w[i];
        orientShare[k] += os[i][k] * w[i];
      }
    });
    for (let k = 0; k < 4; k++) {
      share[k] /= wsum;
      orientShare[k] /= wsum;
    }
    let dom = argmax(share);
    if (dom !== 0 && share[dom] <= OTHER_SHARE) dom = 0;
    const groups = gs.map((p, i) => {
      const own = argmax(p);
      const pmax = Math.max(...p);
      const c = crops[i];
      return own !== dom && pmax > OVERRIDE && c.w >= MIN_ASPECT * c.h ? own : dom;
    });
    const flip = crops.length >= FLIP_MIN_LINES && orientShare[2] > FLIP_VOTE;
    return { groups, flip, share, orientShare };
  }
}

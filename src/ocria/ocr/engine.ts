// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of OcriaEngine in liteparse crates/liteparse/src/ocr/ocria/mod.rs (crates-v2.23.3, Apache-2.0).

// The OCR stage with the settings the benchmarks use: line detector (long
// side 1600, the detector's own threshold, collinear merge 0.6; a second,
// larger pass on pages of small print), column-gutter split, sideways-page
// retries, a script router feeding four recognizers (Latin, CJK, RTL, world)
// with the low-confidence script rescue, homoglyph folding and the junk filter.
// Not ported: `run_tiled` (reads a large page of dense small text in tiles),
// which upstream runs only on request (`--with-tiling`, `ocr_tiling`, off by
// default), and `OcriaEngine::stats`.

import { charCount, f32, totalCmp, trim } from "../rust.js";
import type { Adaptive, Faint } from "./det.js";
import { Detector } from "./det.js";
import type { Img, Quad } from "./img.js";
import { rot90 } from "./img.js";
import { splitGutters } from "./gutters.js";
import * as page from "./page.js";
import * as scripts from "./scripts.js";
import type { PageReads } from "./read.js";
import { readPage } from "./read.js";
import type { Reading, Recognizer, Router } from "./rec.js";
import type { Model } from "./model.js";
import type { OcrResult } from "./types.js";

/** A faint candidate is kept only at this confidence. */
const FAINT_CONF = f32(0.9);

/**
 * A page read at no more than this confidence, from at least `SIDEWAYS_RETRY_MIN_BOXES`
 * boxes, is tried a quarter turn round before its read is kept (see `run`).
 */
const SIDEWAYS_RETRY_MAX_CONF = f32(0.56);
const SIDEWAYS_RETRY_MIN_BOXES = 4;
/**
 * ...and at most this share of its boxes are long horizontal lines: a page read upright
 * has plenty, a page on its side has almost none.
 */
const SIDEWAYS_RETRY_MAX_LONG_SHARE = f32(0.45);
/** How much better the turned page's sample must read than the upright page did. */
const SIDEWAYS_RETRY_MARGIN = f32(0.15);

/** Detector thresholds for a model without `det.meta.json`. */
export const DET_THRESH = 0.5;
export const DET_MERGE = 0.6;

/**
 * The default second detection pass for small print. On 132 scanned control pages at 250
 * dpi it runs on two, a broadsheet page saved as letter (11,358 -> 27,252 characters read)
 * and a wiring diagram (695 -> 2,085), and leaves the others as they were; at a `quantile`
 * of 0.4 it no longer runs on the broadsheet page. `minCover` keeps it off pages whose small
 * lines are a few scattered labels: of the pages it ran on in a 2,300-page sample, 45 of 108
 * came out unchanged, and every page it improved had small lines over at least 0.3% of the
 * page.
 */
export const DEFAULT_DET_ADAPTIVE: Adaptive = {
  minH: 14,
  targetH: 22,
  maxSide: 3200,
  quantile: f32(0.25),
  minCover: f32(0.003),
};

/** Pipeline switches and thresholds. The defaults are the benchmarked configuration. */
export type OcriaOptions = {
  detLongSide: number;
  /** Detector probability threshold. Undefined: the model's `det.meta.json` "thresh", else 0.5. */
  detThresh?: number;
  /** Collinear box merge threshold. Undefined: `det.meta.json` "merge", else 0.6. */
  detMerge?: number;
  /** Second detection pass for pages of small print (undefined = one pass at `detLongSide`). */
  detAdaptive?: Adaptive;
  /** Cut boxes that run across a column gutter. */
  gutter: boolean;
  /** Retry pages that look sideways a quarter turn round. */
  orient: boolean;
  /** Re-read low-confidence "Latin" pages with the other recognizers. */
  rescue: boolean;
  /** Drop readings with no letter or digit, or 1-2 unsure characters. */
  junk: boolean;
  /** Read faint short tokens next to detected lines, kept at confidence 0.9 (undefined = off). */
  faint?: Faint;
};

export const DEFAULT_OCRIA_OPTIONS: OcriaOptions = {
  detLongSide: 1600,
  detAdaptive: DEFAULT_DET_ADAPTIVE,
  gutter: true,
  orient: true,
  rescue: true,
  junk: true,
  faint: { thresh: 0.1, max: 24 },
};

/**
 * The options of the WebAssembly build: no second detection pass, where a 3200 px detector
 * input does not fit a small WebAssembly memory (upstream's WebAssembly build leaves it off).
 */
export const WASM_OCRIA_OPTIONS: OcriaOptions = {
  ...DEFAULT_OCRIA_OPTIONS,
  detAdaptive: undefined,
};

/** The detector's recommended thresholds (`det.meta.json`). */
export type DetMeta = { thresh?: number; merge?: number };

/** The loaded models of an ocria-nano package. */
export type OcriaModels = {
  det: Model;
  detMeta: DetMeta;
  router: Router;
  /**
   * The recognizer of a script group (a `GROUPS` index). The service loads
   * each on first use; the engine asks only for the groups a page needs.
   */
  rec: (group: number) => Promise<Recognizer>;
};

/** Mean confidence of a page's reads, weighted by characters. */
export function readConf(reads: readonly Reading[]): number {
  let num = 0;
  let den = 0;
  for (const r of reads) {
    const n = f32(Math.max(charCount(trim(r.text)), 1));
    num = f32(num + f32(r.conf * n));
    den = f32(den + n);
  }
  return den > 0 ? f32(num / den) : 0;
}

/** Whether the upright reading of a page may be a sideways page (see `run`). */
function lowConfSideways(boxes: readonly Quad[], reads: readonly Reading[]): boolean {
  return (
    boxes.length >= SIDEWAYS_RETRY_MIN_BOXES &&
    readConf(reads) < SIDEWAYS_RETRY_MAX_CONF &&
    f32(page.longLines(boxes)) <= f32(SIDEWAYS_RETRY_MAX_LONG_SHARE * f32(boxes.length))
  );
}

export class OcriaEngine {
  /** The line detector with the engine's thresholds (the first stage of `run`). */
  public readonly det: Detector;

  public constructor(
    private readonly models: OcriaModels,
    private readonly opts: OcriaOptions = DEFAULT_OCRIA_OPTIONS
  ) {
    this.det = new Detector(models.det, {
      longSide: opts.detLongSide,
      thresh: opts.detThresh ?? models.detMeta.thresh ?? DET_THRESH,
      merge: opts.detMerge ?? models.detMeta.merge ?? DET_MERGE,
      adaptive: opts.detAdaptive,
      faint: opts.faint,
    });
  }

  /** OCR one page image (RGB or grey, row-major). */
  public async run(data: Uint8Array, width: number, height: number): Promise<OcrResult[]> {
    const w = width;
    const h = height;
    let img0: Img = { w, h, ch: data.length === w * h ? 1 : 3, data };
    if (img0.ch === 1) {
      // the reference decodes every page as RGB
      const rgb = new Uint8Array(w * h * 3);
      for (let i = 0; i < data.length; i++) {
        const v = data[i];
        rgb[i * 3] = v;
        rgb[i * 3 + 1] = v;
        rgb[i * 3 + 2] = v;
      }
      img0 = { w, h, ch: 3, data: rgb };
    }
    let { boxes, faint } = await this.det.detectWithFaint(img0);
    let sideways = false;
    let flipHint: boolean | undefined;
    let turned: Img | undefined;
    const tall = page.mostlyTall(boxes);
    if (this.opts.orient && (page.looksSideways(boxes) || tall)) {
      // maybe a page scanned on its side: detect again a quarter turn counter-clockwise and
      // keep that when it finds far more lines (the router's flip vote finishes 270 deg)
      const t = rot90(img0, 1);
      const tboxes = await this.det.detect(t);
      // a numeric table also has few long boxes, and turned, each stacked column of numbers
      // reads as one long line: the turn must also read better, not only find longer boxes.
      // a page of upright boxes needs no line count: the turn must read clearly better
      const longer = page.longLines(tboxes) > 2 * page.longLines(boxes) + 5;
      const margin = longer ? f32(0.05) : f32(0.1);
      if (longer || tall) {
        const turnedConf = await this.sampleConf(t, tboxes);
        if (turnedConf.conf > f32((await this.sampleConf(img0, boxes)).conf + margin)) {
          turned = t;
          boxes = tboxes;
          faint = [];
          sideways = true;
          // the sample's widest lines settle upside down (the whole page's vote can
          // miss on a page of short digit boxes, reading "1985" as "S86I")
          flipHint = turnedConf.flip;
        }
      }
    }
    if (this.opts.gutter) boxes = splitGutters(turned ?? img0, boxes);
    const empty: PageReads = { reads: [], flip: false, dom: 0, orientShare: [1, 0, 0, 0] };
    const first =
      boxes.length === 0
        ? empty
        : await readPage(this.models, this.opts, turned ?? img0, boxes, flipHint);
    const { orientShare } = first;
    let { reads, flip, dom } = first;
    // Dense small print on its side can merge into a few wide blobs that pass for lines,
    // so the box shapes above never suggest a turn; the read then comes out as garbage
    // with low confidence and few long lines, OR a 4-way router directly flags 90/270 deg.
    const routerSideways = orientShare[1] + orientShare[3] > 0.55;
    if (this.opts.orient && !sideways && (routerSideways || lowConfSideways(boxes, reads))) {
      const t = rot90(img0, 1);
      const coarse = await this.det.detectCoarse(t);
      if (routerSideways || page.longLines(coarse) > 2 * page.longLines(boxes) + 5) {
        const tboxes = await this.det.detect(t);
        const turnedConf = await this.sampleConf(t, tboxes);
        const margin = routerSideways ? f32(0.08) : SIDEWAYS_RETRY_MARGIN;
        if (turnedConf.conf > f32(readConf(reads) + margin)) {
          turned = t;
          boxes = this.opts.gutter ? splitGutters(t, tboxes) : tboxes;
          faint = [];
          sideways = true;
          ({ reads, flip, dom } = await readPage(
            this.models,
            this.opts,
            t,
            boxes,
            turnedConf.flip
          ));
        }
      }
    }
    const img = turned ?? img0;
    // a short token whose box reads as junk: read it again in its row's line band
    if (this.opts.junk && !flip && !sideways) {
      const retry: Array<[number, Quad]> = [];
      boxes.forEach((q, k) => {
        if (!scripts.isJunk(reads[k].text, reads[k].conf)) return;
        const r = page.rowBox(q, boxes, img);
        if (r) retry.push([k, r]);
      });
      if (retry.length > 0) {
        const res = await (
          await this.models.rec(dom)
        ).read(retry.map(([, b]) => page.crop(img, b)));
        retry.forEach(([k], j) => {
          const text = scripts.cleanLatin(res[j].text);
          const conf = res[j].conf;
          // a detected box: the bar any detected box clears, not the faint one. It
          // keeps its own box: the band is wider, and reaching into a column gutter
          // it joins the lines either side into one
          if (
            conf > reads[k].conf &&
            ((!scripts.isJunk(text, conf) && scripts.isShortToken(text)) ||
              scripts.isTableSymbol(text, conf)) &&
            !page.inGutter(boxes[k], boxes)
          ) {
            reads[k] = { text, conf, spans: [] };
          }
        });
      }
    }
    const nLines = boxes.length;
    // a cell's symbol in a row of text: no letter or digit, and still no junk
    const symbol = boxes.map(
      (q, k) =>
        !flip &&
        !sideways &&
        scripts.isTableSymbol(reads[k].text, reads[k].conf) &&
        page.rowBox(q, boxes, img) !== undefined &&
        !page.inGutter(q, boxes)
    );
    if (faint.length > 0 && !flip) {
      // with the page's recognizer: a lone glyph is too short for the router
      const res = await (await this.models.rec(dom)).read(faint.map((b) => page.crop(img, b)));
      boxes = boxes.slice();
      faint.forEach((quad, k) => {
        const text = scripts.cleanLatin(res[k].text);
        const conf = res[k].conf;
        // a faint candidate sits in a row by construction
        const sym = scripts.isTableSymbol(text, conf);
        if (
          ((conf >= FAINT_CONF && scripts.isShortToken(text)) || sym) &&
          !page.inGutter(quad, boxes.slice(0, nLines))
        ) {
          boxes.push(quad);
          reads.push({ text, conf, spans: [] });
          symbol.push(sym);
        }
      });
    }
    const out: OcrResult[] = [];
    boxes.forEach((quad, k) => {
      const { text, conf, spans } = reads[k];
      if (trim(text) === "" || (this.opts.junk && scripts.isJunk(text, conf) && !symbol[k])) return;
      const pts: Quad = this.opts.orient ? page.readingFrame(quad, flip, sideways, img0.w) : quad;
      const [x1, y1, x2, y2] = page.extent(pts);
      // upright lines only: merging places a rotated result's word boxes in another frame
      const upright =
        !flip &&
        !sideways &&
        pts[1][0] > pts[0][0] &&
        Math.abs(f32(pts[1][1] - pts[0][1])) < f32(f32(0.2) * f32(pts[1][0] - pts[0][0]));
      out.push({
        text,
        // the reference sends int() of each extent
        bbox: [Math.trunc(x1), Math.trunc(y1), Math.trunc(x2), Math.trunc(y2)],
        confidence: conf,
        polygon: pts,
        words: upright ? page.wordBoxes(text, spans, pts) : [],
        faint: k >= nLines,
      });
    });
    return out;
  }

  /**
   * Mean reading confidence over the widest boxes (up to 24), weighted by text length: how
   * well the page reads in this frame; and the sample's vote for upside down.
   */
  private async sampleConf(
    img: Img,
    boxes: readonly Quad[]
  ): Promise<{ conf: number; flip: boolean }> {
    const width = (q: Quad): number => {
      const [x0, , x1] = page.extent(q);
      return f32(x1 - x0);
    };
    // a stable sort, widest first
    const sample = boxes
      .slice()
      .sort((a, b) => totalCmp(width(b), width(a)))
      .slice(0, 24);
    if (sample.length === 0) return { conf: 0, flip: false };
    const { reads, flip } = await readPage(this.models, this.opts, img, sample);
    return { conf: readConf(reads), flip };
  }
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of OcriaEngine::read in liteparse crates/liteparse/src/ocr/ocria/mod.rs (crates-v2.23.3, Apache-2.0).

// Reading a page's boxes: route each line to a script's recognizer, rescue
// pages and lines the router sent to the wrong one, and clean the text.

import { f32 } from "../rust.js";
import type { OcriaModels, OcriaOptions } from "./engine.js";
import type { Img, Quad } from "./img.js";
import { rot90 } from "./img.js";
import * as page from "./page.js";
import type { Reading } from "./rec.js";
import { GROUPS } from "./rec.js";
import * as scripts from "./scripts.js";

/** Readings per box, whether the page was read upside down, and the page's script group. */
export type PageReads = {
  reads: Reading[];
  flip: boolean;
  dom: number;
  /** Share of the line width the router saw at 0, 90, 180 and 270 degrees. */
  orientShare: [number, number, number, number];
};

/** np.mean over Python floats: NaN for no values. */
function mean(v: readonly number[]): number {
  if (v.length === 0) return NaN;
  let s = 0;
  for (const x of v) s += x;
  return s / v.length;
}

/**
 * Readings per box, whether the page was read upside down (`server.read`) and the page's
 * script group. `flipHint` replaces the router's own vote for upside down.
 */
export async function readPage(
  models: OcriaModels,
  opts: OcriaOptions,
  img: Img,
  boxes: readonly Quad[],
  flipHint?: boolean
): Promise<PageReads> {
  let crops = boxes.map((b) => page.crop(img, b));
  const routed = await models.router.route(crops);
  const { groups, share, orientShare } = routed;
  const flip = flipHint ?? routed.flip;
  if (flip) crops = crops.map((c) => rot90(c, 2));
  const out: Reading[] = crops.map(() => ({ text: "", conf: 0, spans: [] }));
  const subset = (idx: readonly number[]): Img[] => idx.map((i) => crops[i]);
  for (let gi = 0; gi < GROUPS.length; gi++) {
    const idx = groups.flatMap((g, i) => (g === gi ? [i] : []));
    if (idx.length === 0) continue;
    const res = await (await models.rec(gi)).read(subset(idx));
    idx.forEach((i, j) => {
      out[i] = res[j];
    });
  }
  let dom = page.majority(groups);
  // a routed reading this confident is a real reading, not the 0.5-0.7 junk of the wrong recognizer
  const KEEP_CONF = f32(0.75);
  if (opts.rescue && dom === 0) {
    // a whole page of another script sent to the Latin recognizer reads as
    // confident-looking junk at 0.5-0.7; the right recognizer then scores 0.83-0.90
    const RESCUE_CONF = 0.75;
    const RESCUE_MARGIN = 0.15;
    // Only scripts the router saw a fair share of are tried. A page that needs the rescue
    // still carries its script in the router's shares (0.49 on the bilingual XFUND form
    // it fixes), while low-confidence Latin regions (chart labels, logos) carry almost
    // none: trying every script there switched them to other-script junk and made the
    // slowest pages ~13% slower.
    const RESCUE_SHARE = 0.2;
    const lat = groups.flatMap((g, i) => (g === dom ? [i] : []));
    if (lat.length > 0 && share.slice(1).some((s) => s >= RESCUE_SHARE)) {
      const latConf = mean(lat.map((i) => out[i].conf));
      if (latConf < RESCUE_CONF) {
        const sample = lat.slice(0, 40);
        let best: number | undefined;
        let bestConf = latConf + RESCUE_MARGIN;
        for (let gi = 1; gi < GROUPS.length; gi++) {
          if (share[gi] < RESCUE_SHARE) continue;
          const c = mean((await (await models.rec(gi)).read(subset(sample))).map((r) => r.conf));
          if (c >= bestConf) {
            best = gi;
            bestConf = c;
          }
        }
        if (best !== undefined) {
          const res = await (await models.rec(best)).read(subset(lat));
          lat.forEach((i, j) => {
            const r = res[j];
            // per line: a bilingual page keeps its confident Latin lines
            if (!(out[i].conf >= KEEP_CONF && out[i].conf >= r.conf)) {
              out[i] = r;
              groups[i] = best;
            }
          });
          dom = best;
        }
      }
    }
    // Per-line rescue when the page stays Latin: a map or form mixing English labels and
    // noise boxes with another script keeps the sample's mean below the page bar, though
    // each line of that script reads at 0.85-0.95 with its own recognizer. Every
    // Latin-routed line on a page carrying the script's share is re-read, not only weak
    // ones: Armenian reads as plausible Latin at 0.75+. A switch needs the margin and the
    // script's own characters, so English lines on a bilingual page stay Latin.
    if (dom === 0) {
      const LINE_MARGIN = f32(0.1);
      const LINE_SHARE = 0.15;
      const LINE_CONF = f32(0.8);
      for (let gi = 1; gi < GROUPS.length; gi++) {
        if (share[gi] < LINE_SHARE) continue;
        const weak = groups.flatMap((g, i) => (g === 0 ? [i] : []));
        if (weak.length === 0) break;
        const res = await (await models.rec(gi)).read(subset(weak));
        weak.forEach((i, j) => {
          const r = res[j];
          // a real line of the script reads at 0.83-0.95; specks and smudges on old scans
          // read as 2-character CJK at 0.1-0.77, a margin above the Latin junk they replace
          const sc = scripts.scriptChars(gi, r.text);
          if (
            r.conf >= f32(out[i].conf + LINE_MARGIN) &&
            r.conf >= LINE_CONF &&
            sc >= 3 &&
            sc > scripts.latinLetters(r.text)
          ) {
            out[i] = r;
            groups[i] = gi;
          }
        });
      }
    }
  }
  // lines routed away from the page's script are read with the page's recognizer too;
  // the off-script reading must win clearly
  const odd = groups.flatMap((g, i) => (g !== dom ? [i] : []));
  if (odd.length > 0) {
    const res = await (await models.rec(dom)).read(subset(odd));
    odd.forEach((i, j) => {
      const r = res[j];
      const cur = out[i];
      // A confident reading in the routed script stands: the page's recognizer cannot
      // write that script (Latin drops CJK characters, CJK misspells English) and still
      // scores high ... and is mostly that script: "REPՍBLQՍE" is a Latin line the world
      // recognizer read
      const sc = scripts.scriptChars(groups[i], cur.text);
      const routedOk = cur.conf >= KEEP_CONF && sc >= 2 && sc > scripts.latinLetters(cur.text);
      const replace = !routedOk && (cur.conf < f32(r.conf + f32(0.1)) || sc < 3);
      if (replace) out[i] = r;
    });
  }
  // every line, not only Latin-routed ones: lines re-read by the page's Latin recognizer
  // keep their routed group, and the world recognizer writes Latin lines with lookalikes
  const reads = out.map((o) => ({ ...o, text: scripts.cleanLatin(o.text) }));
  return { reads, flip, dom, orientShare };
}

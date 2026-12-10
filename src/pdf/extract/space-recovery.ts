// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): the space calibration and missing-space recovery of extract_page_text_items.

import { f32 } from "../../ocria/rust.js";
import type { RectF } from "../pdfium/types.js";
import { isAsciiAlphanumeric } from "./chars.js";
import { medianF32 } from "./misc.js";
import type { ObjTextMeta } from "./obj-meta.js";
import type { SegmentBuilder } from "./segment-builder.js";

/** Minimum genuine-space samples required before trusting per-font calibration. */
const MIN_SPACE_CAL_SAMPLES = 6;
/** Most samples kept per font. */
const MAX_SPACE_CAL_SAMPLES = 512;

/** `SpaceCal`: per font, the genuine inter-word gaps PDFium emitted (normalized by em height). */
export type SpaceCal = Map<string, number[]>;

const lastChar = (s: string): string | undefined => Array.from(s).at(-1);

/**
 * Per-font space calibration and the missing-space recovery that reads it. For fonts that expose no
 * space-glyph metric, the genuine inter-word gap is recovered from the spaces PDFium *does* emit
 * for that font (normalized by rendered em height) and fed through the same threshold rule the
 * metric path uses.
 */
export class SpaceRecovery {
  /** A font whose printed spaces are tighter than its space metric: the page needs a second pass. */
  tightSpacing = false;
  /** Whether `cal` came from an earlier pass: a seeded calibration is not extended. */
  private readonly seeded: boolean;
  readonly cal: SpaceCal;

  constructor(
    seed: SpaceCal | null,
    /** Per char index, the tracking (per em) of a letter-spaced line. */
    private readonly tracking: ReadonlyMap<number, number>
  ) {
    this.seeded = seed !== null;
    this.cal = seed ?? new Map();
  }

  /** A genuine inline space PDFium emitted: sample its size (loose gap / em height) per font, alpha-alpha only, to calibrate the no-space-metric recovery. */
  sample(seg: SegmentBuilder, c: string, vpLoose: RectF, vpStrict: RectF): void {
    if (seg.fontName === null) return;
    const prev = lastChar(seg.text);
    if (prev === undefined || !isAsciiAlphanumeric(prev) || !isAsciiAlphanumeric(c)) return;
    const emVp = Math.abs(f32(vpLoose.bottom - vpLoose.top));
    const looseGap = seg.looseGapTo(vpStrict, c);
    if (emVp > 0 && looseGap > 0) {
      const s = this.cal.get(seg.fontName) ?? [];
      this.cal.set(seg.fontName, s);
      if (!this.seeded && s.length < MAX_SPACE_CAL_SAMPLES) s.push(f32(looseGap / emVp));
    }
  }

  /**
   * Missing-space recovery: PDFium sometimes omits the space glyph between words ("of the" becomes
   * "ofthe"). Detect it from the advance-relative gap (against the previous char's LOOSE right edge,
   * so intra-word kerning and overhang are subtracted out) compared to the font's ASCII-space
   * advance. Only fires between two ASCII alphanumerics, which keeps abbreviation dots, hyphens, and
   * CJK untouched. When the font exposes no space-glyph metric (common in embedded subset fonts),
   * fall back to the calibrated per-font ratio, else a fraction of the rendered em height.
   */
  recover(
    seg: SegmentBuilder,
    i: number,
    c: string,
    vpLoose: RectF,
    vpStrict: RectF,
    meta: ObjTextMeta
  ): void {
    const emVp = Math.abs(f32(vpLoose.bottom - vpLoose.top));
    const spaceW = meta.fontSpaceWidth !== null ? f32(meta.fontSpaceWidth * emVp) : 0;
    // also from the next glyph's loose (advance) box: a "j" or "f" whose ink reaches back under
    // the previous letter hid a word space ("am just" read 0.27pt)
    const tracking = this.tracking.get(i);
    const looseGap = f32(
      Math.max(seg.looseGapTo(vpStrict, c), seg.looseGapTo(vpLoose, c)) -
        (tracking === undefined ? 0 : f32(tracking * emVp))
    );
    const prev = lastChar(seg.text);
    const bothAlnum = isAsciiAlphanumeric(c) && prev !== undefined && isAsciiAlphanumeric(prev);
    // Empirically-recovered space width: the median genuine-space ratio for this font x em height,
    // run through the same 0.7 factor as the metric path.
    const samples = seg.fontName === null ? undefined : this.cal.get(seg.fontName);
    const ratio = samples && samples.length >= MIN_SPACE_CAL_SAMPLES ? medianF32(samples) : null;
    const calibrated = ratio === null ? null : f32(f32(f32(0.7) * ratio) * emVp);
    let thresh: number;
    if (spaceW > 0) {
      // Tight setting squeezes word spaces below the font's space advance (2.3pt gaps against a
      // 4.2pt space fused "believeIamjust"); the spaces the page does print say how wide its word
      // spaces really are. Floor at max(0.35 * space_w, 0.12 * em_vp) so condensed/overlapping
      // spaces in another part of the page never collapse `thresh` into intra-word kerning.
      const floor = Math.max(f32(f32(0.35) * spaceW), f32(f32(0.12) * emVp));
      const metric = f32(f32(0.7) * spaceW);
      if (calibrated !== null && calibrated < metric && calibrated >= floor) {
        this.tightSpacing = true;
        thresh = calibrated;
      } else {
        thresh = metric;
      }
    } else {
      // No space-glyph metric: fall back to a fixed em fraction when we lack enough samples for the font.
      thresh =
        calibrated === null ? f32(f32(0.35) * emVp) : Math.max(calibrated, f32(f32(0.12) * emVp));
    }
    if (bothAlnum && thresh > 0 && looseGap > thresh) seg.insertWordSpace();
  }
}

// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 PT Perkasa Pilar Utama
// Port of liteparse crates/liteparse/src/extract.rs (crates-v2.23.3, Apache-2.0): extract_page_text_items_pass (the character loop).

// Character-level text extraction. Instead of pdfium's rect API (which splits text at every font
// attribute change), characters are grouped by spatial proximity. This keeps words like "A-MEM"
// together even when internal characters have different font sizes (small-caps), and keeps
// punctuation attached to adjacent text. Segments break at line changes (large vertical shift),
// column breaks (large horizontal gap) and explicit newline characters.

import { isRtlChar } from "../../ocria/bidi.js";
import { f32, isWhitespace } from "../../ocria/rust.js";
import type { TextItem } from "../../ocria/types/text-item.js";
import type { GlyphResolver } from "../glyph-resolver/index.js";
import type { Page } from "../pdfium/page.js";
import { transformBounds, transformPoint } from "../pdfium/page.js";
import type { CharInfo, TextPage } from "../pdfium/text-page.js";
import type { RectF } from "../pdfium/types.js";
import { TextClip } from "../text-clip/index.js";
import { CharInfoChunks, isGenerated, strictCharBox, textObject, textRenderMode } from "./chars.js";
import { CharTextResolver } from "./char-text.js";
import { GlyphDecoder } from "./glyph-decoder.js";
import { isCombiningMark } from "./misc.js";
import type { ObjTextMeta } from "./obj-meta.js";
import { ObjMetaCache } from "./obj-meta.js";
import type { ExtractionOutputOptions } from "./options.js";
import { lamAlefOrder, prescanPageBatched } from "./prescan.js";
import { fixReversedRuns } from "./reversed-runs.js";
import { charRotationDeg, frameYOf, runFrameOf, toFrame } from "./run-frame.js";
import { SegmentBuilder } from "./segment-builder.js";
import type { SpaceCal } from "./space-recovery.js";
import { SpaceRecovery } from "./space-recovery.js";
import type { Tracking } from "./tracking.js";
import { trackingGeneratedSpaces } from "./tracking.js";

/** Hard limit: gaps larger than this always cause a split (column breaks). */
const MAX_INLINE_GAP = 15;

/** Per-page state of the character loop. */
export class PageTextPass {
  readonly items: TextItem[] = [];
  readonly seg: SegmentBuilder;
  readonly objMeta: ObjMetaCache;
  readonly glyphDecoder: GlyphDecoder;
  readonly charText: CharTextResolver;
  readonly clips: TextClip;
  readonly chunks: CharInfoChunks;
  readonly skipInvisible: boolean;
  readonly pageRotation: number;
  readonly vp: ReturnType<Page["viewportTransform"]>;
  /** The viewer preferences set `/Direction /R2L`: PDFium reverses the pieces of a line that needs bidi reordering. */
  readonly viewerR2l: boolean;
  readonly tracking: Tracking;
  readonly spaces: SpaceRecovery;

  constructor(
    readonly page: Page,
    readonly textPage: TextPage,
    viewBox: RectF,
    resolver: GlyphResolver | null,
    readonly options: ExtractionOutputOptions,
    readonly charCount: number,
    readonly mathChars: ReadonlySet<number>,
    seedCal: SpaceCal | null
  ) {
    this.chunks = new CharInfoChunks(textPage);
    // Pre-scan: if ALL text is invisible (render mode 3) it is likely an OCR text layer that is the
    // content; detect garbage-CMap fonts too.
    const prescan = prescanPageBatched(page.lib, this.chunks, charCount);
    this.skipInvisible = prescan.skipInvisible;
    this.clips = new TextClip(page, textPage, options.keep_clipped_text);
    this.pageRotation = page.rotation();
    this.vp = page.viewportTransform(viewBox);
    this.viewerR2l = page.viewerDirectionIsR2l();
    this.seg = new SegmentBuilder(options.emit_word_boxes, options.extract_text_metadata);
    this.objMeta = new ObjMetaCache(page.lib, textPage);
    this.glyphDecoder = new GlyphDecoder(page.lib, prescan.garbageFonts, resolver);
    this.charText = new CharTextResolver(
      page.lib,
      textPage,
      charCount,
      this.objMeta,
      options.preserve_punctuation
    );
    this.tracking = trackingGeneratedSpaces(textPage, charCount);
    this.spaces = new SpaceRecovery(seedCal, this.tracking.perChar);
  }

  run(): void {
    const { seg, textPage, chunks, clips, items } = this;
    for (let i = 0; i < this.charCount; i++) {
      const rec = chunks.record(i);
      if (rec === undefined) continue;
      if (this.tracking.spaces.has(i)) continue;
      if (clips.hides(i) || this.mathChars.has(i)) {
        seg.flush(items);
        continue;
      }
      const unicode = lamAlefOrder(textPage, i, this.charCount, rec.unicode, rec.charCode);
      const generated = isGenerated(rec);

      // Skip invisible text only when the page also has visible text.
      if (this.skipInvisible && textRenderMode(rec) === 3) continue;

      // Glyph-name recovery: when the font's unicode mapping is missing or untrusted, resolve the
      // charcode's PostScript glyph name instead.
      const decoded = generated ? null : this.glyphDecoder.decode(rec, unicode);
      // A recovered glyph carries correct text even though PDFium still reports a /ToUnicode map
      // error for its raw char code: it does not count toward the item's unmapped-char tally.
      const recovered = decoded !== null;

      // Skip null / invalid sentinels (unless the glyph name recovered them)
      if (decoded === null && (unicode === 0 || unicode === 0xfffe || unicode === 0xffff)) continue;

      const text = this.charText.resolve(i, rec, unicode, generated, decoded);
      if (text === null) continue;
      const { c, tail } = text;

      // Newlines flush the current segment
      if (c === "\n" || c === "\r") {
        seg.flush(items);
        continue;
      }

      // Whitespace: a pending-space state, keeping the source character code and PDFium's generated distinction.
      if (isWhitespace(c)) {
        seg.markPendingSpace(generated, rec.charCode);
        // PDFium-generated gaps stay item boundaries so the item can retain the trailing-space-generated distinction.
        if (generated && this.options.extract_text_metadata) seg.flush(items);
        continue;
      }

      // Skip non-space generated characters (synthetic glyphs)
      if (generated) continue;

      // Loose bounds in viewport space for the item bounding box
      const looseView = transformBounds(this.vp, rec.looseBox);
      // Skip zero-height characters (phantom dots from dot leader decorations)
      if (f32(looseView.bottom - looseView.top) < f32(0.5)) continue;
      // The strict char box drives the gap calculation (stays in viewport space)
      const strictView = transformBounds(this.vp, strictCharBox(rec));
      // A quarter-turned character is compared in its run's reading frame (see `RunFrame`); a run
      // never mixes frames.
      const meta = this.objMeta.metaFor(i, textObject(rec));
      const rotationDeg = charRotationDeg(textPage.angle(i), meta.fontSize, this.pageRotation);
      const frame = runFrameOf(rotationDeg);
      if (seg.hasContent && seg.frame !== frame) seg.flush(items);
      const vpLoose = toFrame(frame, looseView);
      const vpStrict = toFrame(frame, strictView);
      const origin = textPage.origin(i);
      const baseline = origin
        ? frameYOf(frame, ...transformPoint(this.vp, f32(origin[0]), f32(origin[1])))
        : null;

      this.place(i, c, tail, rec, recovered, rotationDeg, vpLoose, vpStrict, baseline, meta);
    }
    seg.flush(items);
    fixReversedRuns(items, seg.reversedItems);
  }

  /** Put char `c` in the open segment, or break to a new one, by the gap rules. */
  private place(
    i: number,
    c: string,
    tail: string,
    rec: CharInfo,
    recovered: boolean,
    rotationDeg: number,
    vpLoose: RectF,
    vpStrict: RectF,
    baseline: number | null,
    meta: ObjTextMeta
  ): void {
    const { seg, items } = this;
    const start = (): void =>
      seg.start(c, vpLoose, vpStrict, baseline, rec, recovered, rotationDeg, meta);
    if (!seg.hasContent) {
      start();
      seg.appendLigatureTail(tail);
      return;
    }
    // Use viewport-space coordinates for gap/overlap checks
    const yTolerance = 2;
    const yOverlap =
      vpLoose.top < f32(seg.vpBottom + yTolerance) && vpLoose.bottom > f32(seg.vpTop - yTolerance);

    // Gaps are measured along the segment's writing direction: positive means further along the
    // line, negative means doubled back.
    const gap = seg.gapTo(vpStrict, c);

    // Line change, by complementary checks: strict vertical separation; a line wrap (the char goes
    // back against the writing direction while its strict top is below the last char's bottom); a
    // very large backward jump (a long run that jumps back by more than half its width, or any run
    // that jumps back by more than three character widths, at least 1.5em); a baseline step.
    const strictBelow = vpStrict.top > seg.lastCharBottom;
    const largeBackwardJump = gap < -5;
    const segWidth = f32(seg.vpRight - seg.vpLeft);
    // `font_size` is the raw `Tf` operand, which is 1 when the size lives in `Tm`/CTM (TeX output):
    // take the larger of that and what the run measures on the page so the cutoff is in page units.
    const vpHeight = Math.abs(f32(seg.vpBottom - seg.vpTop));
    const em = Math.max(seg.fontSize, vpHeight);
    const vpCharW = seg.charCount > 0 ? f32(segWidth / f32(seg.charCount)) : 0;
    const charW = Math.max(seg.avgCharWidth(), vpCharW, f32(em * f32(0.5)));
    // Combining marks (a separately drawn acute over an earlier "e") jump back by design.
    const mark = isCombiningMark(c);
    const backwardJump = charW > 0 && gap < -f32(charW * 3) && !mark;
    // In a document whose viewer preferences set `/Direction /R2L`, PDFium hands back the pieces of
    // a left-to-right line in right-to-left order once the line needs bidi reordering (a decomposed
    // trademark sign is enough), which turns "W.I.S.E.-CSI" into ".-E.S.I.WCSI". There, a glyph
    // that ends before the run so far begins is such a piece: start a new run so each piece keeps
    // its own position and projection puts them back in order. Other documents jump back like this
    // for ordinary reasons (a line number drawn after its line), and their spacing must stay as drawn.
    const midY = f32(f32(vpStrict.top + vpStrict.bottom) / 2);
    const reversedRun =
      this.viewerR2l &&
      !seg.dirIsRtl(c) &&
      !isRtlChar(c) &&
      !isRtlChar(Array.from(seg.text).at(-1) ?? "") &&
      !mark &&
      Math.abs(seg.rotationDeg) < 1 &&
      vpStrict.right > vpStrict.left &&
      vpStrict.right <= f32(Math.min(seg.vpLeft, seg.lastCharLeft) + f32(0.25)) &&
      yOverlap &&
      seg.vpTop <= midY &&
      midY <= seg.vpBottom;
    const veryLargeBackwardJump =
      (segWidth > 20 && gap < -f32(segWidth * f32(0.5))) || backwardJump || reversedRun;
    // Baseline step: the glyph sits on a baseline well above or below the previous glyph's, at a
    // size the strict boxes still overlap. Only upright horizontal runs at the run's own size.
    const curH = Math.abs(f32(vpLoose.bottom - vpLoose.top));
    const lastH = seg.lastCharLooseHeight;
    const sameSize = lastH > 0 && curH > f32(lastH * f32(0.9)) && lastH > f32(curH * f32(0.9));
    const baselineStep =
      Math.abs(seg.rotationDeg) < 1 &&
      sameSize &&
      !mark &&
      baseline !== null &&
      seg.lastCharBaseline !== null &&
      Math.abs(f32(baseline - seg.lastCharBaseline)) > f32(f32(0.4) * Math.min(curH, lastH));
    // A mark sits above or below its base by design (Thai sara u, Arabic kasra under the line):
    // only a far jump moves it to another line.
    const lineChanged = mark
      ? veryLargeBackwardJump
      : vpStrict.top > f32(seg.lastCharBottom + yTolerance) ||
        (strictBelow && largeBackwardJump) ||
        veryLargeBackwardJump ||
        baselineStep;

    // Dot leader detection: break at the boundary between dots and non-dots.
    let dotLeaderBreak: boolean;
    if (seg.pendingSpace) {
      dotLeaderBreak =
        (c === "." && seg.hasNonDotContent()) ||
        (c !== "." && !seg.hasNonDotContent() && seg.charCount >= 3);
    } else {
      // Without a pending space: break when a dot follows non-dot content with a gap larger than
      // typical intra-word spacing (leader dots are spaced apart, unlike periods in "U.S."); the 2x
      // cutoff avoids shearing the period off abbreviations. Content right after a dot-only run is
      // a leader's value; 4+ dots so a "...word" ellipsis stays whole.
      dotLeaderBreak =
        (c === "." && seg.hasNonDotContent() && gap > f32(seg.avgCharWidth() * 2)) ||
        (c !== "." && !seg.hasNonDotContent() && seg.charCount >= 4);
    }

    // A size step with a baseline shift (a superscript or subscript run, or back from one) starts a
    // new item so projection can tell the raised or lowered run from the text it follows. A declared
    // size change alone is no script.
    let sizeBreak = false;
    if (this.options.split_scripts && seg.fontHeight !== null) {
      const sh = seg.fontHeight;
      const fh =
        meta.fontSize > 0 && meta.scaleY !== null ? f32(meta.fontSize * meta.scaleY) : null;
      const shifted =
        Math.abs(f32(vpStrict.bottom - seg.lastCharBottom)) >
        f32(
          f32(0.15) *
            Math.max(Math.abs(f32(seg.vpBottom - seg.vpTop)), f32(vpStrict.bottom - vpStrict.top))
        );
      sizeBreak =
        shifted &&
        fh !== null &&
        sh > 0 &&
        fh > 0 &&
        (fh < f32(sh * f32(0.78)) || sh < f32(fh * f32(0.78)));
    }

    if (!yOverlap || lineChanged || gap >= MAX_INLINE_GAP || dotLeaderBreak || sizeBreak) {
      // A break for the size step alone into smaller type: the run keeps its host's band.
      const host: [number, number] | null =
        sizeBreak &&
        yOverlap &&
        !lineChanged &&
        gap < MAX_INLINE_GAP &&
        !dotLeaderBreak &&
        Math.abs(f32(vpLoose.bottom - vpLoose.top)) <
          f32(f32(0.85) * Math.abs(f32(seg.vpBottom - seg.vpTop)))
          ? [seg.vpTop, seg.vpBottom]
          : null;
      // The run being closed was split off the same reversed line.
      if (reversedRun) seg.reversed = true;
      seg.flush(items);
      start();
      seg.hostBand = host;
      seg.reversed = reversedRun;
      seg.appendLigatureTail(tail);
    } else if (seg.pendingSpace) {
      const avgCw = seg.avgCharWidth();
      if (gap > f32(avgCw * f32(2.2))) {
        seg.flush(items);
        start();
        seg.appendLigatureTail(tail);
      } else {
        this.spaces.sample(seg, c, vpLoose, vpStrict);
        seg.commitPendingSpace();
        seg.pushChar(c, vpLoose, vpStrict, baseline, rec, recovered);
        seg.appendLigatureTail(tail);
      }
    } else {
      this.spaces.recover(seg, i, c, vpLoose, vpStrict, meta);
      seg.pushChar(c, vpLoose, vpStrict, baseline, rec, recovered);
      seg.appendLigatureTail(tail);
    }
  }
}
